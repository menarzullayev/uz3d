import uWS from 'uWebSockets.js';
import {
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
import { type Body, World } from './world.ts';

export interface Options {
  host: string;
  port: number;
  maxPlayers: number;
  city: string;
  spawn: [number, number, number];
}
interface Client {
  body?: Body;
  /** Ids this client already knows by name. */
  known: Set<number>;
  /** Slow messages left in this second. */
  budget: number;
}
type Socket = uWS.WebSocket<Client>;

export async function startServer(o: Options) {
  const world = new World();
  const sockets = new Set<Socket>();
  const started = performance.now();
  const clock = () => performance.now() - started;
  const out = new DataView(new ArrayBuffer(snapshotBytes(MAX_SEEN)));
  let tickMs = 0;
  let listening: uWS.us_listen_socket | false = false;

  const say = (ws: Socket, m: SlowFromServer) => void ws.send(writeSlow(m), true);
  const app = uWS.App();
  app.get('/health', (res) => {
    res
      .writeHeader('Content-Type', 'application/json')
      .end(JSON.stringify({ ok: true, players: world.bodies.size, tickMs: +tickMs.toFixed(3) }));
  });
  app.ws<Client>('/ws', {
    maxPayloadLength: 16 * 1024,
    maxBackpressure: 64 * 1024,
    idleTimeout: 30,
    upgrade(res, req, context) {
      const data: Client = { known: new Set(), budget: 10 };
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
      if (c.body) {
        const input = readInput(raw);
        if (input) return void world.apply(c.body, input, clock());
      }
      if (c.budget-- <= 0) return;
      const m = readSlow(slowFromClient, raw);
      if (!m) return say(ws, { type: 'error', code: 'bad-message' });
      if (m.type === 'hello') {
        if (c.body) return say(ws, { type: 'error', code: 'already-in' });
        if (m.protocol !== PROTOCOL) return say(ws, { type: 'error', code: 'old-client' });
        if (world.bodies.size >= o.maxPlayers) return say(ws, { type: 'error', code: 'full' });
        c.body = world.add(...o.spawn, clock());
        return say(ws, { type: 'welcome', id: c.body.id, city: o.city, spawn: o.spawn });
      }
      if (!c.body) return say(ws, { type: 'error', code: 'hello-first' });
      if (m.type === 'ping') return say(ws, { type: 'pong', at: m.at, server: clock() });
      world.index();
      const heard = new Set(world.near(c.body).map((b) => b.id)).add(c.body.id);
      const packet = writeSlow({ type: 'chat', from: c.body.id, text: m.text });
      for (const s of sockets) if (heard.has(s.getUserData().body?.id ?? -1)) s.send(packet, true);
    },
    close(ws) {
      sockets.delete(ws);
      const { body } = ws.getUserData();
      if (body) world.remove(body.id);
    },
  });

  let ticks = 0;
  const tick = () => {
    const t = performance.now();
    const time = clock();
    const fresh = ++ticks % TICK === 0;
    world.index();
    for (const ws of sockets) {
      const c = ws.getUserData();
      if (fresh) c.budget = 10;
      if (!c.body) continue;
      const others = world.near(c.body);
      const unknown = others.filter((b) => !c.known.has(b.id));
      if (unknown.length) {
        say(ws, {
          type: 'seen',
          list: unknown.map((b) => ({ id: b.id, name: `Mehmon ${b.id}`, kind: 'player', model: 'car-cobalt' })),
        });
        for (const b of unknown) c.known.add(b.id);
      }
      const gone = [...c.known].filter((id) => !world.bodies.has(id));
      if (gone.length) {
        say(ws, { type: 'gone', ids: gone });
        for (const id of gone) c.known.delete(id);
      }
      const n = writeSnapshot(out, { time, ack: c.body.ack, me: c.body, others });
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
