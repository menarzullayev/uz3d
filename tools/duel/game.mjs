// A checkout's game server inside this process, for pictures with traffic and people. The server takes no claim from
// farther than a car can drive, so a page that joins is put where the view wants its car.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assetsDir } from '../home.mjs';

/** Without `play` there is no job: no marker and no arrows in the streets, which would tell whose picture it is. */
export async function startGame(root, traffic, play) {
  const saves = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-duel-game-'));
  // no database, no tickets, no weather from outside: the sky of the pictures is the page's own
  delete process.env.DATABASE_URL;
  delete process.env.TICKET_PUBLIC_KEY;
  Object.assign(process.env, {
    GAME_CITY: 'whole',
    GAME_TRAFFIC: String(traffic),
    GAME_WEATHER_URL: '',
    GAME_SAVE_DIR: saves,
  });
  const src = (file) => import(pathToFileURL(path.join(path.resolve(root), 'apps/game/src', file)).href);
  const [{ cityDefaults, cityVersion }, { findFeatures }, { cityGround }, { startServer }] = await Promise.all(
    ['city.ts', 'feature.ts', 'ground.ts', 'server.ts'].map(src),
  );
  const assets = assetsDir();
  cityDefaults(process.env, assets, console.log);
  const ground = cityGround(assets);
  let start;
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 8,
    city: 'whole',
    tiles: cityVersion(assets, console.error),
    spawn: [0, 0, 0, 0],
    ground,
    features: [
      ...(await findFeatures()).filter((f) => play || f.name !== 'play'),
      { name: 'duel', spawn: async () => start },
    ],
  });
  return {
    url: `ws://127.0.0.1:${server.port}/ws`,
    /** Whoever joins next starts in this car. */
    at({ x, z, yaw }) {
      start = [x, ground(x, z) ?? 0, z, yaw];
    },
    async stop() {
      await server.stop();
      fs.rmSync(saves, { recursive: true, force: true });
    },
  };
}
