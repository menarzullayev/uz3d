/** The line to the game server. Without a server the city still works alone, and the line keeps trying. */

import {
  type Appearance,
  Flag,
  PROTOCOL,
  readSlow,
  readSnapshot,
  type Seen,
  type SlowFromClient,
  type SlowFromServer,
  slowFromServer,
  TICK,
  writeInput,
  writeSlow,
} from '@uz3d/core';
import { HTML_LANG, LANGS, translate } from '@uz3d/i18n';
import type { Ctx, Feature } from '../engine/feature.ts';
import type {} from '../scene/index.ts'; // its service and event, also where only this file is checked
import { openingOf } from '../scene/places.ts';
import { type Account, account } from './account.ts';
import { Claims, Disagreement, Smoother } from './smooth.ts';
import { accounts, friendLink, KEY, keptSession } from './ticket.ts';

export interface Remote extends Seen {
  look: Appearance;
}
export interface Link {
  /**
   * off: built without a server address. full: tried again later. old: only reloading the page helps.
   * elsewhere: the account came in from another window or device. closed: the account may not play.
   * signed-out: the session of a signed-in account has ended; signing in again is the way back.
   */
  readonly state: 'off' | 'connecting' | 'in' | 'full' | 'old' | 'elsewhere' | 'closed' | 'signed-out';
  /** Own id on the server while `in`. */
  readonly id: number | undefined;
  /** False when there is no line at the moment; nothing is kept for later. */
  send(m: SlowFromClient): boolean;
  on<T extends SlowFromServer['type']>(type: T, f: (m: Extract<SlowFromServer, { type: T }>) => void): () => void;
  /** Everybody else in sight, at the place to draw them in this frame. */
  others(): readonly Remote[];
}
export interface Place {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The place is the person's, whatever this client believes: the server refuses getting in away from the car. */
  onFoot: boolean;
}
declare module '../engine/feature.ts' {
  interface Services {
    link: Link;
    /** Not there when the build has no account service: take it with `find`. */
    account: Account;
  }
  interface Events {
    /** The server decides where the player is: at the start, and when a movement was not accepted. */
    'net:place': Place;
  }
}

/** Set at build time, never from the page address: a link must not be able to send players to a foreign server. */
const ADDRESS: string | undefined =
  import.meta.env.VITE_GAME_URL || (import.meta.env.DEV ? 'ws://127.0.0.1:4500/ws' : undefined);
/** The account service. Without one the player is a nameless guest, which a server with a ticket key refuses. */
const API: string | undefined = import.meta.env.VITE_API_URL;
/** Smaller differences are rounding and the way between two messages. */
const TOLERANCE = 3;

let frame: ((dt: number) => void) | undefined;

function start(ctx: Ctx) {
  const heard = new Map<string, Set<(m: never) => void>>();
  /** The weather as it was last told. */
  let sky: Extract<SlowFromServer, { type: 'weather' }> | undefined;
  const looks = new Map<number, Appearance>();
  const smooth = new Smoother();
  const claims = new Claims();
  const footing = new Disagreement();
  let state: Link['state'] = ADDRESS ? 'connecting' : 'off';
  let id: number | undefined;
  let ws: WebSocket | undefined;
  let pause = 1000;
  let seq = 0;
  let due = 0;
  let quietUntil = 0;
  let remotes: Remote[] = [];
  /** The first scene shows the car elsewhere than the server has it: nothing is claimed until it is put there. */
  let held = false;
  // The line opens as the hero of the first scene gets in: who only looks at the picture takes up no place.
  const opening = openingOf(ctx.params);
  let boarded = !opening;

  const leave = () => {
    id = undefined;
    looks.clear();
    smooth.clear();
    claims.clear();
    remotes = [];
    held = false;
  };
  const slow = (m: SlowFromServer) => {
    if (m.type === 'welcome') {
      state = 'in';
      id = m.id;
      seq = 0;
      pause = 1000;
      const [x, y, z, yaw] = m.spawn;
      const mine = turn;
      const put = () => {
        if (mine !== turn) return;
        held = false;
        ctx.emit('net:place', { x, y, z, yaw, onFoot: false });
      };
      const scene = ctx.find('scene');
      if (scene) held = scene.arrive({ x, z }, put);
      else put();
    } else if (m.type === 'seen') for (const l of m.list) looks.set(l.id, l);
    else if (m.type === 'gone') for (const i of m.ids) looks.delete(i);
    else if (m.type === 'error' && m.code === 'old-client') state = 'old';
    else if (m.type === 'error' && m.code === 'full') state = 'full';
    else if (m.type === 'error' && m.code === 'elsewhere') state = 'elsewhere';
    if (m.type === 'weather') sky = m;
    for (const f of heard.get(m.type) ?? []) f(m as never);
  };
  const kept = keptSession(() => localStorage);
  // the page's language is set as the menus are loaded, before anything starts
  const lang = LANGS.find((l) => HTML_LANG[l] === document.documentElement.lang) ?? 'uz';
  const link = friendLink(
    new URL(location.href),
    () => sessionStorage,
    (rest) => history.replaceState(history.state, '', rest),
    () => confirm(translate(lang, 'net.friend.confirm')),
  );
  const ticket = API ? accounts(API, kept, undefined, undefined, link) : undefined;
  /** Counts the attempts: what an earlier one still hears or plans is void. */
  let turn = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const hangUp = () => {
    turn++;
    clearTimeout(retry);
    ws?.close();
    leave();
  };
  const connect = async () => {
    hangUp();
    if (!boarded) return;
    const mine = turn;
    if (state === 'in') state = 'connecting';
    // asked right before the line is opened: a ticket lives for a minute and works once
    const token = await ticket?.();
    if (mine !== turn) return;
    if (token === null || token === false) {
      state = token === null ? 'closed' : 'signed-out';
      return;
    }
    const socket = new WebSocket(ADDRESS!);
    ws = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => socket.send(writeSlow({ type: 'hello', protocol: PROTOCOL, token, scene: opening }));
    socket.onmessage = (e) => {
      if (mine !== turn) return;
      const s = readSnapshot(e.data);
      if (!s) {
        const m = readSlow(slowFromServer, e.data, 1 << 20);
        if (m) slow(m);
        return;
      }
      const now = performance.now();
      smooth.push(s, now);
      // on foot for one and in the car for the other: with places that agree nothing else would set it right
      const onFoot = (s.me.flags & Flag.OnFoot) !== 0;
      const stuck = footing.lasted(ctx.find('player')?.onFoot ?? onFoot, onFoot, now);
      if (stuck || (now > quietUntil && claims.error(s.ack, s.me.x, s.me.z) > TOLERANCE)) {
        quietUntil = now + 1000; // answers to inputs already on their way are about the old place
        claims.clear();
        ctx.emit('net:place', { ...s.me, onFoot });
      }
    };
    socket.onclose = () => {
      if (mine !== turn) return;
      leave();
      // two windows of one account would otherwise keep throwing each other out
      if (state === 'old' || state === 'elsewhere') return;
      // Everybody loses the line at once when a server restarts; the random part keeps them from returning at once.
      retry = setTimeout(connect, pause * (0.5 + Math.random()));
      pause = Math.min(pause * 2, 30_000);
    };
  };
  if (ADDRESS) void connect();
  ctx.on('scene:phase', ({ phase }) => {
    if (boarded || !(phase === 'boarding' || phase === 'flying' || phase === 'driving')) return;
    boarded = true;
    if (ADDRESS && state === 'connecting') void connect();
  });
  /** The account has changed: the line starts again with its ticket. */
  const restart = () => {
    if (!ADDRESS || state === 'old') return;
    state = 'connecting';
    void connect();
  };
  // Another window signed in or out: this one stops, rather than play on as who the player no longer is. A first
  // visit is no change (there was nothing before).
  addEventListener('storage', (e) => {
    if (e.key !== KEY || e.oldValue === null) return;
    // a friend's link agreed to here was agreed to by who was playing then
    link.done();
    if (!ADDRESS || state === 'old') return;
    hangUp();
    state = 'elsewhere';
  });
  if (API) {
    ctx.provide(
      'account',
      account({
        api: API,
        kept,
        ids: {
          google: import.meta.env.VITE_GOOGLE_CLIENT_ID,
          telegram: import.meta.env.VITE_TELEGRAM_CLIENT_ID,
        },
        changed: restart,
        forget: link.done,
      }),
    );
  }

  frame = (dt) => {
    remotes = smooth.sample(performance.now()).flatMap((s) => {
      const look = looks.get(s.id);
      return look ? [{ ...s, look }] : [];
    });
    const player = ctx.find('player');
    due -= dt;
    if (id === undefined || held || !player || due > 0 || ws?.readyState !== WebSocket.OPEN) return;
    due = Math.max(due + 1 / TICK, 0);
    const { x, y, z } = player.position;
    claims.add(++seq, x, z);
    const { gas, steer, yaw, onFoot } = player;
    const flags = player.flags | (onFoot ? Flag.OnFoot : 0);
    ws.send(writeInput({ seq, gas, steer, flags, x, y, z, yaw }));
  };

  ctx.provide('link', {
    get state() {
      return state;
    },
    get id() {
      return id;
    },
    send(m) {
      if (id === undefined || ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(writeSlow(m));
      return true;
    },
    on(type, f) {
      const set = heard.get(type) ?? new Set();
      heard.set(type, set.add(f as never));
      // it was perhaps told before anybody listened, and is not told again until it changes
      if (type === 'weather' && sky) f(sky as never);
      return () => void set.delete(f as never);
    },
    others: () => remotes,
  });
}

const net: Feature = { name: 'net', after: ['vehicles'], start, update: (dt) => frame?.(dt) };
export default net;
