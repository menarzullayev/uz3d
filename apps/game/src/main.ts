// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../tools/home.mjs';
import { cityDefaults, cityVersion, type Spawn, startPlaces, streetSpawn } from './city.ts';
import { findFeatures } from './feature.ts';
import { cityGround, type Ground } from './ground.ts';
import { ticketIdentify } from './identify.ts';
import { roadGraph } from './roadgraph.ts';
import { startServer } from './server.ts';
import { checkingKey } from './ticket.ts';

const number = (name: string, fallback: number) => {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} must be a whole number`);
  return v;
};
let assets: string | undefined;
try {
  assets = assetsDir() as string;
} catch {
  // neither UZ3D_ASSETS nor a git checkout: only what is named by hand
}
const roads = cityDefaults(process.env, assets, console.log);
// The straightest street near Amir Temur square, for the prototype and when the city's roads are not built.
let spawn: Spawn = [43.63, 0.7, -191.71, 2.9696];
const graph = process.env.GAME_ROADS || roads;
let place: ReturnType<typeof startPlaces> | undefined;
if (graph && process.env.GAME_CITY !== 'prototype')
  try {
    const streets = roadGraph(graph).roads;
    spawn = streetSpawn(streets) ?? spawn;
    place = startPlaces(streets);
  } catch (e) {
    console.error(`start: the road graph ${graph} is not readable,`, (e as Error).message);
  }
console.log(`start: ${spawn.map((v) => v.toFixed(1)).join(' ')}`);
const features = await findFeatures();
// Only where the server knows which city the page draws: one on the prototype may be played by a page with the real
// city, and flat ground would then put its players back all over the hills.
let ground: Ground | undefined;
if (assets && process.env.GAME_CITY === 'whole') {
  try {
    ground = cityGround(assets);
  } catch (e) {
    console.error('heights: the city is not readable,', (e as Error).message);
  }
}
if (!ground) console.warn('claimed heights are not checked: the server has no ground to hold them against');
const adults = process.env.GAME_ADULTS_ONLY || '0';
// `true` or `yes` must not quietly open an 18+ server to everybody
if (adults !== '0' && adults !== '1') throw new Error('GAME_ADULTS_ONLY must be 0 or 1');
const key = process.env.TICKET_PUBLIC_KEY;
const host = process.env.GAME_HOST ?? '127.0.0.1';
// Without the key anybody comes in, and without the database no ban holds: fine on one's own machine alone.
const missing = ['TICKET_PUBLIC_KEY', 'DATABASE_URL'].filter((name) => !process.env[name]);
if (missing.length && !/^(127(\.\d+){3}|::1|localhost)$/.test(host))
  throw new Error(`GAME_HOST "${host}" can be reached by others: set ${missing.join(' and ')}`);
if (!key) console.warn('TICKET_PUBLIC_KEY is not set: login is off, everybody is a guest');
const server = await startServer({
  host,
  port: number('GAME_PORT', 4500),
  maxPlayers: number('GAME_MAX_PLAYERS', 600),
  city: process.env.GAME_CITY as string,
  tiles: assets && process.env.GAME_CITY === 'whole' ? cityVersion(assets, console.error) : undefined,
  spawn,
  place,
  ground,
  features,
  identify: key ? ticketIdentify(checkingKey(key)) : undefined,
  adultsOnly: adults === '1',
  addressHeader: process.env.GAME_ADDRESS_HEADER?.toLowerCase(),
});
console.log(`game server on port ${server.port}, features: ${features.map((f) => f.name).join(', ') || 'none'}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void server.stop().then(() => process.exit(0)));
