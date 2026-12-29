// A game server with a test track, and a player's page that drives on it: shared by the race tests.
import type { RaceNews, SlowFromServer } from '@uz3d/core';
import { writeInput } from '@uz3d/core';
import type { GameFeature, GameServices } from '../src/feature.ts';
import { type Finish, raceFeature, type Track } from '../src/race/index.ts';
import { startServer } from '../src/server.ts';
import { connect, until } from './client.ts';

export const gate = (z: number) => ({ x: 0, y: 0, z, heading: 0, width: 20 });
export const TRACK: Track = { code: 'test', kind: 'sprint', laps: 1, gates: [gate(0), gate(40), gate(80)] };
// wide enough apart that a loaded machine still does each thing in its own window
export const FAST = {
  lobbyMs: 3000,
  gridMs: 2500,
  settleMs: 300,
  readyMs: 300,
  spareMs: 3000,
  awayMs: 8000,
  newsMs: 100,
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const news = <S extends RaceNews['state']>(slow: SlowFromServer[], state: S) =>
  slow.filter((m): m is Extract<RaceNews, { state: S }> => m.type === 'race' && m.state === state);

export async function world(rules: Parameters<typeof raceFeature>[0] = {}, url?: string) {
  const finishes: Finish[] = [];
  let service: GameServices['race'];
  const track: GameFeature = {
    name: 'tracks',
    after: ['race'],
    start(c) {
      service = c.find('race')!;
      service.add([TRACK]);
      service.onFinish((f) => finishes.push(f));
    },
  };
  // as the real one: who has been here is put back where they were last saved
  const been = new Set<string>();
  const save: GameFeature = {
    name: 'save',
    async spawn(who) {
      const again = been.has(who.account);
      been.add(who.account);
      return again ? [90, 0, 90, 0] : undefined;
    },
  };
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 40,
    city: 'test',
    spawn: [0, 0, -20, 0],
    features: [save, raceFeature({ ...FAST, ...rules }, url), track],
    identify: async (token) => (token ? { account: token, guest: false, name: token, adult: true } : undefined),
  });

  /** A player's page: it drives the car it has, and takes the place the server puts it on. */
  async function car(account: string) {
    const c = await connect(server.port);
    c.hello(account);
    const welcome = (await c.welcome()) as Extract<SlowFromServer, { type: 'welcome' }>;
    const [x, y, z, yaw] = welcome.spawn;
    const at = { x, y, z, yaw };
    let seq = 0;
    const send = (flags = 0) => c.ws.send(writeInput({ seq: ++seq, gas: 1, steer: 0, flags, ...at }));
    const grid = async () => {
      const g = await until(() => news(c.slow, 'grid').at(-1), `grid for ${account}`, 8000);
      Object.assign(at, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
      send();
      return g;
    };
    /** At `speed` m/s to the point, in steps as a page sends them. */
    const drive = async (toX: number, toZ: number, speed: number) => {
      for (let last = performance.now(); Math.hypot(toX - at.x, toZ - at.z) > 0.01 && c.ws.readyState === 1; ) {
        await sleep(40);
        const step = (speed * (performance.now() - last)) / 1000;
        last = performance.now();
        const left = Math.hypot(toX - at.x, toZ - at.z);
        const k = Math.min(1, step / left);
        at.x += (toX - at.x) * k;
        at.z += (toZ - at.z) * k;
        send();
      }
    };
    return {
      ...c,
      account,
      id: welcome.id,
      at,
      send,
      grid,
      drive,
      join: () => c.say({ type: 'race', do: 'join', track: 'test' }),
    };
  }
  return { server, finishes, car, racing: (account: string) => service.racing(account) };
}
