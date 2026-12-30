import uWS from 'uWebSockets.js';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  createRegistry,
  Flag,
  inOrder,
  MAX_SEEN,
  PROTOCOL,
  readInput,
  readSlow,
  type SlowFromClient,
  type SlowFromServer,
  slowFromClient,
  snapshotBytes,
  TICK,
  writeSlow,
  writeSnapshot,
} from '@uz3d/core';
import { plateFor } from '@uz3d/core/physics/plates';
import { VEHICLES, type VehicleSpec } from '@uz3d/core/physics/vehicles';
import { createChat, fit } from './chat.ts';
import type { GameCtx, GameFeature, GameServices, Identity, Player } from './feature.ts';
import type { Ground } from './ground.ts';
import { network } from './network.ts';
import { createPace } from './pace.ts';
import { type Body, World } from './world.ts';

export interface Options {
  host: string;
  port: number;
  maxPlayers: number;
  city: string;
  /** `version` of the city's manifest the server has read, told in `welcome`: a page with another one reloads. */
  tiles?: string;
  /** x, y, z, yaw */
  spawn: [number, number, number, number];
  /** The height of the ground under a place: without it claimed heights are not checked. */
  ground?: Ground;
  /** Moves a start that somebody stands on to a free place: `others` are all the bodies in the world. */
  place?: (wanted: Options['spawn'], others: Iterable<{ x: number; y: number; z: number }>) => Options['spawn'];
  features?: GameFeature[];
  /** Turns the token of `hello` into a person. `undefined` = the token is not valid. Without it everybody is a guest. */
  identify?(token: string | undefined): Promise<Identity | undefined>;
  /** The 18+ group: only people said to be adults come in. */
  adultsOnly?: boolean;
  /**
   * Lines without a ticket from one address that have said hello, 40. With `identify` every line that gets in is one
   * account's ticket, and a mobile provider puts hundreds of players behind one address: then half of `maxPlayers`, if
   * that is more. Not the whole city: guest accounts are free.
   */
  maxPerAddress?: number;
  /**
   * Lines that have not said hello yet, from one address, one network (/24, IPv6 /48) and everybody. Below half of
   * `all` nobody is turned away. Above it a newcomer over a share is refused (the client tries again), unless that
   * share's oldest line has been silent for longer than `grace`: a real client says hello at once. At `all` the oldest
   * line of the most crowded network makes way.
   */
  silent?: { address?: number; network?: number; all?: number; grace?: number };
  /**
   * Header that carries the visitor's address when a trusted proxy stands in front, best one the proxy overwrites
   * (`cf-connecting-ip`). Of a list only the last entry counts: the ones before it are written by the visitor.
   */
  addressHeader?: string;
  /** Milliseconds a line may stay open without a valid hello. */
  helloWithin?: number;
  /** Milliseconds a newcomer is in the world before their chat is taken, two seconds unless said. */
  chatAfter?: number;
  /** Milliseconds a feature may take for one join, leave or stop before the server goes on without it. */
  hookWithin?: number;
  /** A tick slower than this on average, in ms, halves how often the state is told, 45 unless said (`pace.ts`). */
  slowTickMs?: number;
}
interface Client {
  address: string;
  block: string;
  opened: number;
  state: 'new' | 'joining' | 'in' | 'closed';
  player?: Player;
  /** When the player came into the world. */
  entered: number;
  /** Lets the next session of the same account in. */
  over(): void | Promise<void>;
  /** Finished when every feature has seen the player come in. */
  joined: Promise<unknown>;
  /** Who is near, as last asked: every `NEAR_EVERY` ticks (`NEAR_EVERY_CROWDED` in a crowd), their places every tick. */
  near?: Body[];
  /** Whom this client already knows by name, and in which look. */
  known: Map<number, { body: Body; look: number; hidden: boolean }>;
  /** Of those near, whose horn this client does not hear: the hidden ones, as of the last look around. */
  hushed: Set<number>;
  /** Of those, who has left and this client has not been told of yet. */
  gone: number[];
  /** Left in this second. */
  slowLeft: number;
  inputsLeft: number;
}
type Socket = uWS.WebSocket<Client>;

/** Who is near somebody is looked up every this many ticks: the search is most of a tick in a crowd. */
const NEAR_EVERY = 3;
const NEAR_EVERY_CROWDED = 5;
/** Players on the server from which it counts as a crowd. */
const CROWD = 500;
const SLOW_PER_SECOND = 10;
const CHAT_AFTER = 2000;
/** A chat line goes to everybody near, so it costs more than other messages. */
const CHAT_COST = 5;
const INPUTS_PER_SECOND = TICK * 2;
/**
 * The longest message the protocol allows is `hello` with a token of 4096 characters. A crowd that sends larger ones
 * delays everybody (qa: 1100 lines of 16 KB, a ping of 21 ms instead of 1).
 */
const MAX_MESSAGE = 5 * 1024;
/** Answer of uWebSockets.js when the message was thrown away because the client does not read. */
const DROPPED = 2;

const guest = async (): Promise<Identity> => ({
  account: `guest:${randomUUID()}`,
  guest: true,
  name: '',
  adult: false,
});

export async function startServer(o: Options) {
  const identify = o.identify ?? guest;
  const untold = o.maxPerAddress ?? 40;
  const maxPerAddress = o.identify ? Math.max(untold, o.maxPlayers >> 1) : untold;
  const share = { address: 10, network: 60, all: 300, grace: 3000, ...o.silent };
  const helloWithin = o.helloWithin ?? 10_000;
  const hookWithin = o.hookWithin ?? 5000;
  const world = new World(o.ground);
  const sockets = new Set<Socket>();
  /** Lines that have not said hello, oldest first. Counted apart: they cannot take a player's place. */
  const silent = new Set<Socket>();
  /** Lines that have said hello, by address. */
  const addresses = new Map<string, number>();
  const players = new Map<number, Socket>();
  /** Players whose features are still saving. */
  const leavings = new Set<Promise<void>>();
  const started = performance.now();
  const clock = () => performance.now() - started;
  const out = new DataView(new ArrayBuffer(snapshotBytes(MAX_SEEN)));
  let tickMs = 0;
  const pace = createPace(o.slowTickMs);
  let half = false;
  let listening: uWS.us_listen_socket | false = false;

  /** One team's mistake must not stop the city. The same mistake is printed once, then counted. */
  const mistakes = new Map<string, number>();
  const mistake = (name: string, e: unknown) => {
    const key = `${name}: ${e instanceof Error ? e.message : e}`;
    const n = (mistakes.get(key) ?? 0) + 1;
    if (mistakes.size < 1000 || n > 1) mistakes.set(key, n);
    if (n === 1) console.error(`feature ${name} failed`, e);
  };
  const guard = <T>(name: string, f: () => T): T | undefined => {
    try {
      const r = f();
      if (r instanceof Promise) return r.catch((e) => mistake(name, e)) as T;
      return r;
    } catch (e) {
      mistake(name, e);
      return undefined;
    }
  };

  /** A hook that never ends must not hold a player, or the shutdown and with it everybody else's saving. */
  const hook = async (name: string, f: () => unknown) => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((done) => {
      timer = setTimeout(() => {
        mistake(name, new Error(`no answer within ${hookWithin} ms`));
        done();
      }, hookWithin);
    });
    await Promise.race([guard(name, f), late]);
    clearTimeout(timer);
  };
  /**
   * One account is in the city once. A new session sends the old one away and waits until it has been saved,
   * otherwise it would load what is about to change.
   */
  const sessions = new Map<string, { ws: Socket; client: Client; over: Promise<void> }>();
  const send = (ws: Socket, m: SlowFromServer) => ws.send(writeSlow(m), true) !== DROPPED;
  /** Who has left is said before anything about who is there: the number may already be a newcomer's. */
  const saidGone = (ws: Socket) => {
    const c = ws.getUserData();
    if (c.gone.length && !send(ws, { type: 'gone', ids: c.gone })) return false;
    c.gone = [];
    return true;
  };
  const ctx: GameCtx = {
    ...createRegistry<GameServices>(),
    world,
    now: () => Date.now(),
    say(id, m) {
      const ws = players.get(id);
      return ws !== undefined && send(ws, m);
    },
    kick(id, code) {
      const ws = players.get(id);
      if (ws) refuse(ws, code);
    },
  };
  const chat = createChat();
  ctx.provide('chat', chat);
  const features: GameFeature[] = [];
  for (const f of inOrder(o.features ?? [])) {
    if (f.after?.some((n) => !features.some((g) => g.name === n))) {
      mistake(f.name, new Error(`left out: one of ${f.after} did not start`));
      continue;
    }
    try {
      await f.start?.(ctx);
      features.push(f);
    } catch (e) {
      // not the error itself: a database address that does not parse is carried in it, password and all
      mistake(f.name, e instanceof Error ? e.stack : e);
      if (f.required) throw new Error(`${f.name} did not start: ${(e as Error).message}`);
    }
  }

  /** Says why and hangs up. */
  const refuse = (ws: Socket, code: string) => {
    send(ws, { type: 'error', code });
    ws.end(1000, code);
  };
  /** Whether a new line may stand at the door; closes an older one for it where that is right. */
  const admit = (address: string, block: string, time: number) => {
    if (silent.size < share.all / 2) return true;
    let own = 0;
    let oldest: Socket | undefined;
    /** Silent lines of each network and the oldest of them. */
    const networks = new Map<string, { n: number; oldest: Socket }>();
    for (const ws of silent) {
      const c = ws.getUserData();
      const found = networks.get(c.block);
      if (found) found.n++;
      else networks.set(c.block, { n: 1, oldest: ws });
      if (c.address === address) {
        own++;
        oldest ??= ws;
      }
    }
    const near = networks.get(block);
    const over = own >= share.address ? oldest : near && near.n >= share.network ? near.oldest : undefined;
    if (over) {
      // one that may be about to speak is not cut off for one that just came
      if (time - over.getUserData().opened <= share.grace) return false;
      over.close();
    } else if (silent.size >= share.all) {
      let most: { n: number; oldest: Socket } | undefined;
      for (const x of networks.values()) if (!most || x.n > most.n) most = x;
      most?.oldest.close();
    }
    return true;
  };
  const hello = async (ws: Socket, c: Client, m: Extract<SlowFromClient, { type: 'hello' }>) => {
    if (c.state !== 'new') return void send(ws, { type: 'error', code: 'already-in' });
    if (m.protocol !== PROTOCOL) return refuse(ws, 'old-client');
    c.state = 'joining';
    silent.delete(ws);
    const held = (addresses.get(c.address) ?? 0) + 1;
    addresses.set(c.address, held);
    if (held > maxPerAddress) return refuse(ws, 'full');
    let who: Identity | undefined;
    try {
      who = await identify(m.token);
    } catch (e) {
      mistake('identify', e);
      if ((c.state as Client['state']) !== 'closed') refuse(ws, 'try-later');
      return;
    }
    // The line may have closed while the account was looked up; a closed socket must not be touched.
    if ((c.state as Client['state']) === 'closed') return;
    if (!who) return refuse(ws, 'bad-token');
    if (o.adultsOnly && !who.adult) return refuse(ws, 'adults-only');
    // before the account's open line is touched: who is turned away must not push it off
    for (const f of features) {
      const no = guard(f.name, () => f.turnsAway?.(who!));
      if (no) return refuse(ws, no);
    }
    const old = sessions.get(who.account);
    let over = () => {};
    const mine = { ws, client: c, over: new Promise<void>((done) => (over = done)) };
    sessions.set(who.account, mine);
    // A session that is sent away while it still waits is over only when the one before it is.
    c.over = async () => {
      await old?.over;
      if (sessions.get(who.account) === mine) sessions.delete(who.account);
      over();
    };
    if (old) {
      if (old.client.state !== 'closed') refuse(old.ws, 'elsewhere');
      await old.over;
      if ((c.state as Client['state']) === 'closed') return; // `close` has already called over()
    }
    if (players.size >= o.maxPlayers) return refuse(ws, 'full');
    let spawn = o.spawn;
    const known = who;
    for (const f of features) {
      if (f.spawn)
        await hook(f.name, async () => {
          spawn = (await f.spawn?.(known, m.scene)) ?? spawn;
        });
    }
    if ((c.state as Client['state']) === 'closed') return;
    if (players.size >= o.maxPlayers) return refuse(ws, 'full');
    // Came by a friend's link: beside the friend, if they are here. The account service has checked who may; a block
    // made since the ticket was signed counts as well.
    const friend = who.near && [...sessions].find(([account]) => who.near?.(account));
    const host =
      friend && !ctx.find('moderation')?.blocked(who.account, friend[0]) ? friend[1].client.player?.body : undefined;
    // the friend's own place is taken, so `place` gives the nearest free one; without it, a car's width or two aside
    if (host) spawn = [o.place ? host.x : host.x + 4, host.y, host.z, host.yaw];
    // nobody appears inside another car; nothing is awaited from here to `add`, so two joins cannot take one place
    spawn = o.place?.(spawn, world.bodies.values()) ?? spawn;
    const [x, y, z, yaw] = spawn;
    // The number of the player's own car. A guest's is of this visit only, like the code: one that came back with them
    // would let somebody follow them from day to day.
    const of = who.guest ? randomInt(2 ** 31) : createHash('sha256').update(who.account).digest().readUInt32BE();
    const plate = plateFor(of);
    const body = world.add(x, y, z, clock(), {
      name: who.name,
      code: who.code,
      kind: 'player',
      model: 'car-cobalt',
      plate,
    });
    body.yaw = yaw;
    const player: Player = { ...who, body };
    players.set(body.id, ws);
    c.player = player;
    c.entered = clock();
    send(ws, { type: 'welcome', id: body.id, city: o.city, spawn, plate, tiles: o.tiles });
    c.joined = (async () => {
      for (const f of features) await hook(f.name, () => f.join?.(player));
      if (c.state === 'joining') c.state = 'in';
    })();
  };

  const app = uWS.App();
  app.get('/health', (res) => {
    const failures = [...mistakes.values()].reduce((a, b) => a + b, 0);
    res.writeHeader('Content-Type', 'application/json').end(
      JSON.stringify({
        ok: true,
        lines: sockets.size,
        players: players.size,
        bodies: world.bodies.size,
        tickMs: +tickMs.toFixed(3),
        snapshotsPerSecond: half ? TICK / 2 : TICK,
        failures,
      }),
    );
  });
  app.ws<Client>('/ws', {
    maxPayloadLength: MAX_MESSAGE,
    maxBackpressure: 64 * 1024,
    idleTimeout: 30,
    upgrade(res, req, context) {
      const told = o.addressHeader ? req.getHeader(o.addressHeader).split(',').at(-1)!.trim() : '';
      const ip = told || Buffer.from(res.getRemoteAddressAsText()).toString();
      const address = network(ip);
      if ((addresses.get(address) ?? 0) >= maxPerAddress) {
        res.writeStatus('429 Too Many Requests').end();
        return;
      }
      const wide = network(ip, 48);
      const block = wide.includes('.') ? wide.slice(0, wide.lastIndexOf('.')) : wide;
      const opened = clock();
      if (!admit(address, block, opened)) {
        res.writeStatus('429 Too Many Requests').end();
        return;
      }
      const data: Client = {
        address,
        block,
        opened,
        state: 'new',
        over: () => {},
        joined: Promise.resolve(),
        known: new Map(),
        hushed: new Set(),
        entered: 0,
        gone: [],
        slowLeft: SLOW_PER_SECOND,
        inputsLeft: INPUTS_PER_SECOND,
      };
      res.upgrade(
        data,
        req.getHeader('sec-websocket-key'),
        req.getHeader('sec-websocket-protocol'),
        req.getHeader('sec-websocket-extensions'),
        context,
      );
    },
    open(ws) {
      sockets.add(ws);
      silent.add(ws);
    },
    message(ws, raw) {
      const c = ws.getUserData();
      if (c.player) {
        const input = readInput(raw);
        if (input) {
          if (c.inputsLeft-- > 0) world.apply(c.player.body, input, clock());
          return;
        }
      }
      if (c.slowLeft <= 0) return;
      c.slowLeft--;
      const m = readSlow(slowFromClient, raw);
      if (!m) return void send(ws, { type: 'error', code: 'bad-message' });
      if (m.type === 'hello') return void hello(ws, c, m);
      const { player } = c;
      if (!player) return void send(ws, { type: 'error', code: 'hello-first' });
      if (m.type === 'ping') return void send(ws, { type: 'pong', at: m.at, server: Date.now() });
      // whoever has not said their age talks to nobody, is talked to by nobody, and asks no one to be a friend
      const social = m.type === 'chat' || (m.type === 'play' && m.cmd.type === 'social' && m.cmd.do !== 'unfriend');
      if (social && player.undeclared) return void send(ws, { type: 'error', code: 'say-age-first' });
      if (m.type === 'chat') {
        c.slowLeft -= CHAT_COST - 1;
        // adults and those under 18 do not hear each other, as they cannot be friends; nobody is told that this is why
        const hears = (to: Player) =>
          !to.undeclared &&
          to.adult === player.adult &&
          features.every((f) => !f.hears || guard(f.name, () => f.hears!(to, player)) === true);
        if (!hears(player)) return void send(ws, { type: 'error', code: 'muted' });
        // whoever has only just come in has not been seen by anybody yet
        if (clock() - c.entered < (o.chatAfter ?? CHAT_AFTER))
          return void send(ws, { type: 'error', code: 'chat-too-fast' });
        // paced before it is looked at: making a line fit to be heard costs more than refusing it
        const line = chat.say(player.account);
        if (!line) return void send(ws, { type: 'error', code: 'chat-too-fast' });
        line.text = fit(m.text);
        if (!line.text) return;
        const { body } = player;
        const said = { type: 'chat', from: body.id, text: line.text } as const;
        send(ws, { ...said, name: body.look.name });
        // neighbours as of the last tick
        for (const b of world.near(body, true)) {
          const other = players.get(b.id);
          const to = other?.getUserData().player;
          if (!other || !to || !hears(to)) continue;
          const hide = hidden(body, to);
          const { name, code } = shown(body, hide, other.getUserData());
          // who has not been told who speaks (on the same bus, or only just come near) is told first
          const { known } = other.getUserData();
          const k = known.get(body.id);
          if (!k || k.body !== body || k.look !== body.lookVersion || k.hidden !== hide) {
            if (!saidGone(other) || !send(other, { type: 'seen', list: [shown(body, hide, other.getUserData())] }))
              continue;
            known.set(body.id, { body, look: body.lookVersion, hidden: hide });
          }
          // one who reads too slowly is not sent it, and so has not heard it
          if (send(other, { ...said, name, ...(code && { code }) })) line.heard.add(to.account);
        }
        return;
      }
      if (m.type === 'car') {
        const change = () => {
          if ((c.state as Client['state']) === 'closed') return;
          const { body } = player;
          const key = /^(?:car|bus)-(.+)$/.exec(m.model)?.[1] ?? '';
          // On foot the car stands parked with the look it had. The name says what it is: the sizes go by the whole name.
          const vehicle = Object.hasOwn(VEHICLES, key) ? (VEHICLES[key as keyof typeof VEHICLES] as VehicleSpec) : null;
          if (body.car || !vehicle || m.model !== `${vehicle.bus ? 'bus' : 'car'}-${key}`)
            return void send(ws, { type: 'error', code: 'no-such-car' });
          const { look } = body;
          const { model, paint, damage = 0 } = m;
          if (look.model === model && look.paint === paint && (look.damage ?? 0) === damage) return;
          // a colour of the shop is for who has it; a check that fails refuses
          if (
            paint !== undefined &&
            features.some((f) => f.mayPaint && guard(f.name, () => f.mayPaint!(player, paint)) !== true)
          )
            return void send(ws, { type: 'error', code: 'no-such-paint' });
          world.dress(body, { ...look, model, paint, damage: damage || undefined });
        };
        // asked for right after the welcome, it waits for what the features load: which colours are theirs
        return c.state === 'joining' ? void c.joined.then(change) : change();
      }
      if (c.state !== 'in') return void send(ws, { type: 'error', code: 'not-ready' });
      for (const f of features) {
        const no = guard(f.name, () => f.refuses?.(player, m));
        if (no) return void send(ws, { type: 'play', events: [{ type: 'refused', code: no }] });
      }
      if (!features.some((f) => guard(f.name, () => f.message?.(player, m)) === true))
        send(ws, { type: 'error', code: 'nobody-listens' });
    },
    close(ws) {
      const c = ws.getUserData();
      c.state = 'closed';
      sockets.delete(ws);
      if (!silent.delete(ws)) {
        const left = (addresses.get(c.address) ?? 1) - 1;
        if (left > 0) addresses.set(c.address, left);
        else addresses.delete(c.address);
      }
      const { player } = c;
      if (!player) return c.over();
      players.delete(player.body.id);
      world.remove(player.body.id);
      const leaving = c.joined
        .then(async () => {
          for (const f of features) await hook(f.name, () => f.leave?.(player));
        })
        .finally(() => {
          leavings.delete(leaving);
          c.over();
        });
      leavings.add(leaving);
    },
  });

  /** Whether `me` is not told who drives, or parked, this body. */
  const hiding = features.filter((f) => f.hides);
  const hidden = (b: Body, me: Player) => {
    const driver = b.owner ?? b;
    // for all but the few with a block this ends it: two fields read for every body in sight
    if (me.body.plain && driver.plain) return false;
    const of = players.get(driver.id)?.getUserData().player;
    if (!of || of === me) return false;
    return hiding.some((f) => guard(f.name, () => f.hides!(of, me)) !== false);
  };

  const aliasKey = randomBytes(32);
  /** What a viewer is told of a body. */
  const shown = (b: Body, hide: boolean, viewer: Client) => {
    if (!hide) return { id: b.id, ...b.look };
    const { plate, code, ...look } = b.look;
    // Somebody hidden looks like any guest, or being hidden would say who blocked: no name, and a made-up number that
    // stays for this pair while the hidden one is here, also when the viewer comes again.
    const driver = b.owner ?? b;
    const theirs = players.get(driver.id)?.getUserData().player?.veil ?? driver.id;
    const seed = createHmac('sha256', aliasKey).update(`${viewer.player!.account}\n${theirs}`).digest();
    const made = plateFor(seed.readUInt32BE(0) >>> 1);
    // whoever blocked, or is blocked, can still be reported: by a code of this visit that does not say who it is
    const veil = code && players.get(b.id)?.getUserData().player?.veil;
    return { ...look, id: b.id, name: '', ...(plate && { plate: made }), ...(veil && { code: veil }) };
  };

  let ticks = 0;
  const tick = () => {
    const t = performance.now();
    const time = clock();
    const fresh = ++ticks % TICK === 0;
    if (fresh) chat.sweep();
    for (const f of features) guard(f.name, () => f.tick?.(1 / TICK));
    for (const ws of sockets) {
      const p = ws.getUserData().player;
      if (p) p.body.plain = hiding.every((f) => guard(f.name, () => f.plain?.(p)) === true);
    }
    world.index();
    // Found once, when a body leaves: looking through all that everybody knows, every tick, grew with the city.
    for (const b of world.takeLeft())
      for (const ws of sockets) {
        const c = ws.getUserData();
        const at = c.near?.indexOf(b) ?? -1;
        if (at >= 0) c.near!.splice(at, 1);
        if (c.known.get(b.id)?.body !== b) continue;
        c.known.delete(b.id);
        c.gone.push(b.id);
      }
    // a crowd is asked about its neighbours less often: the search, and what has to be told of them, grows with it
    const every = players.size > CROWD ? NEAR_EVERY_CROWDED : NEAR_EVERY;
    half = pace(tickMs, t);
    for (const ws of [...sockets]) {
      const c = ws.getUserData();
      if (fresh) {
        c.slowLeft = Math.min(SLOW_PER_SECOND, c.slowLeft + SLOW_PER_SECOND);
        c.inputsLeft = INPUTS_PER_SECOND;
        if (c.state === 'new' && time - c.opened > helloWithin) {
          ws.end(1000, 'no-hello');
          continue;
        }
      }
      const { player } = c;
      // in a slow server every other tick is theirs; their neighbours are then looked up half as often too
      if (!player || (half && (player.body.id + ticks) % 2)) continue;
      // one system call for all this tick has for them
      ws.cork(() => {
        const me = player.body;
        // What a slow reader did not get is not marked as told, so it is sent again.
        const told = saidGone(ws);
        // the neighbours of a part of the players are looked up each tick
        if (!c.near || (me.id + ticks) % every === 0) {
          c.near = world.near(me).slice();
          const news: [Body, boolean][] = [];
          c.hushed.clear();
          for (const b of c.near) {
            const hide = hidden(b, player);
            if (hide) c.hushed.add(b.id);
            const k = c.known.get(b.id);
            if (!k || k.body !== b || k.look !== b.lookVersion || k.hidden !== hide) news.push([b, hide]);
          }
          const list = news.map(([b, hide]) => shown(b, hide, c));
          if (told && news.length && send(ws, { type: 'seen', list }))
            for (const [b, hide] of news) c.known.set(b.id, { body: b, look: b.lookVersion, hidden: hide });
        }
        // on foot the same bit is a gesture, which is seen like everything else about them
        const others = c.hushed.size
          ? c.near.map((b) =>
              c.hushed.has(b.id) && (b.flags & (Flag.Horn | Flag.OnFoot)) === Flag.Horn
                ? { ...b, flags: b.flags & ~Flag.Horn }
                : b,
            )
          : c.near;
        const n = writeSnapshot(out, { time, ack: me.ack, me, others });
        // a view, not a copy: what cannot be written at once is copied by the library
        ws.send(new Uint8Array(out.buffer, 0, n), true);
      });
    }
    tickMs += (performance.now() - t - tickMs) * 0.05;
  };
  // setInterval drifts; the next moment is always counted from the start.
  let next = performance.now();
  let timer: NodeJS.Timeout;
  const loop = () => {
    tick();
    next = Math.max(next + 1000 / TICK, performance.now() - 200);
    timer = setTimeout(loop, Math.max(0, next - performance.now()));
  };
  await new Promise<void>((ok, no) => {
    app.listen(o.host, o.port, (s) => {
      listening = s;
      if (s) ok();
      else no(new Error(`port ${o.port} is busy`));
    });
  });
  loop();
  let stopped: Promise<void> | undefined;
  return {
    world,
    port: uWS.us_socket_local_port(listening as unknown as uWS.us_listen_socket),
    /** Hangs up, lets every feature save, then ends. A second call waits for the first. */
    stop: () =>
      (stopped ??= (async () => {
        clearTimeout(timer);
        app.close();
        while (leavings.size) await Promise.all(leavings);
        for (const f of [...features].reverse()) await hook(f.name, () => f.stop?.());
      })()),
  };
}
