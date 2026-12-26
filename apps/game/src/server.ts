import uWS from 'uWebSockets.js';
import { randomUUID } from 'node:crypto';
import {
  inOrder,
  MAX_SEEN,
  PROTOCOL,
  readInput,
  readSlow,
  type SlowFromServer,
  slowFromClient,
  snapshotBytes,
  TICK,
  writeSlow,
  writeSnapshot,
} from '@uz3d/core';
import type { GameCtx, GameFeature, Player } from './feature.ts';
import { type Body, World } from './world.ts';

export interface Options {
  host: string;
  port: number;
  maxPlayers: number;
  city: string;
  /** x, y, z, yaw */
  spawn: [number, number, number, number];
  features?: GameFeature[];
}
interface Client {
  player?: Player;
  /** Whom this client already knows by name, and in which look. */
  known: Map<number, { body: Body; look: number }>;
  /** Slow messages left in this second. */
  budget: number;
}
type Socket = uWS.WebSocket<Client>;

export async function startServer(o: Options) {
  const world = new World();
  const sockets = new Set<Socket>();
  const players = new Map<number, Socket>();
  const features = inOrder(o.features ?? []);
  const started = performance.now();
  const clock = () => performance.now() - started;
  const out = new DataView(new ArrayBuffer(snapshotBytes(MAX_SEEN)));
  let tickMs = 0;
  let listening: uWS.us_listen_socket | false = false;

  /** One team's mistake must not stop the city. The same mistake is printed once, then counted. */
  const mistakes = new Map<string, number>();
  const guard = <T>(name: string, f: () => T): T | undefined => {
    try {
      return f();
    } catch (e) {
      const key = `${name}: ${e instanceof Error ? e.message : e}`;
      const n = (mistakes.get(key) ?? 0) + 1;
      if (mistakes.size < 1000 || n > 1) mistakes.set(key, n);
      if (n === 1) console.error(`feature ${name} failed`, e);
      return undefined;
    }
  };

  const say = (ws: Socket, m: SlowFromServer) => void ws.send(writeSlow(m), true);
  const ctx: GameCtx = {
    world,
    now: () => Date.now(),
    say(id, m) {
      const ws = players.get(id);
      if (ws) say(ws, m);
    },
  };
  for (const f of features) await f.start?.(ctx);

  const app = uWS.App();
  app.get('/health', (res) => {
    const failures = [...mistakes.values()].reduce((a, b) => a + b, 0);
    res.writeHeader('Content-Type', 'application/json').end(
      JSON.stringify({
        ok: true,
        players: players.size,
        bodies: world.bodies.size,
        tickMs: +tickMs.toFixed(3),
        failures,
      }),
    );
  });
  app.ws<Client>('/ws', {
    maxPayloadLength: 16 * 1024,
    maxBackpressure: 64 * 1024,
    idleTimeout: 30,
    upgrade(res, req, context) {
      const data: Client = { known: new Map(), budget: 10 };
      res.upgrade(
        data,
        req.getHeader('sec-websocket-key'),
        req.getHeader('sec-websocket-protocol'),
        req.getHeader('sec-websocket-extensions'),
        context,
      );
    },
    open: (ws) => void sockets.add(ws),
    message(ws, raw) {
      const c = ws.getUserData();
      if (c.player) {
        const input = readInput(raw);
        if (input) return void world.apply(c.player.body, input, clock());
      }
      if (c.budget-- <= 0) return;
      const m = readSlow(slowFromClient, raw);
      if (!m) return say(ws, { type: 'error', code: 'bad-message' });
      if (m.type === 'hello') {
        if (c.player) return say(ws, { type: 'error', code: 'already-in' });
        if (m.protocol !== PROTOCOL) return say(ws, { type: 'error', code: 'old-client' });
        if (players.size >= o.maxPlayers) return say(ws, { type: 'error', code: 'full' });
        const [x, y, z, yaw] = o.spawn;
        const body = world.add(x, y, z, clock());
        body.yaw = yaw;
        const player: Player = { body, account: `guest:${randomUUID()}` };
        c.player = player;
        players.set(body.id, ws);
        say(ws, { type: 'welcome', id: body.id, city: o.city, spawn: o.spawn });
        for (const f of features) guard(f.name, () => f.join?.(player));
        return;
      }
      const { player } = c;
      if (!player) return say(ws, { type: 'error', code: 'hello-first' });
      if (m.type === 'ping') return say(ws, { type: 'pong', at: m.at, server: clock() });
      if (m.type === 'chat') {
        world.index();
        const packet = writeSlow({ type: 'chat', from: player.body.id, text: m.text });
        ws.send(packet, true);
        for (const b of world.near(player.body)) players.get(b.id)?.send(packet, true);
        return;
      }
      if (!features.some((f) => guard(f.name, () => f.message?.(player, m))))
        say(ws, { type: 'error', code: 'nobody-listens' });
    },
    close(ws) {
      sockets.delete(ws);
      const { player } = ws.getUserData();
      if (!player) return;
      players.delete(player.body.id);
      for (const f of features) guard(f.name, () => f.leave?.(player));
      world.remove(player.body.id);
    },
  });

  let ticks = 0;
  const tick = () => {
    const t = performance.now();
    const time = clock();
    const fresh = ++ticks % TICK === 0;
    for (const f of features) guard(f.name, () => f.tick?.(1 / TICK));
    world.index();
    for (const ws of sockets) {
      const c = ws.getUserData();
      if (fresh) c.budget = 10;
      if (!c.player) continue;
      const me = c.player.body;
      const others = world.near(me);
      const news = others.filter((b) => {
        const k = c.known.get(b.id);
        return !k || k.body !== b || k.look !== b.lookVersion;
      });
      if (news.length) {
        say(ws, { type: 'seen', list: news.map((b) => ({ id: b.id, ...b.look })) });
        for (const b of news) c.known.set(b.id, { body: b, look: b.lookVersion });
      }
      const gone = [...c.known].filter(([id, k]) => world.bodies.get(id) !== k.body).map(([id]) => id);
      if (gone.length) {
        say(ws, { type: 'gone', ids: gone });
        for (const id of gone) c.known.delete(id);
      }
      const n = writeSnapshot(out, { time, ack: me.ack, me, others });
      ws.send(out.buffer.slice(0, n) as ArrayBuffer, true);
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
  return {
    world,
    port: uWS.us_socket_local_port(listening as unknown as uWS.us_listen_socket),
    stop() {
      clearTimeout(timer);
      app.close();
    },
  };
}
