/**
 * The road graph of the whole city, laid on the terrain.
 *   pnpm --filter @uz3d/pipeline-city roads
 * Reads the frozen OSM clip and <assets>/build/city/terrain.*, writes <assets>/build/city/roads.json. Needs Docker.
 */

import fs from 'node:fs';
import path from 'node:path';
import { encodeRoads } from '@uz3d/core/roadfile';
import { assets, docker, sourceFile } from './env.ts';
import { buildGraph, connected, length } from './graph.ts';
import { loadGrid, sample } from './grid.ts';
import { clearance, gap, lift } from './lift.ts';
import { parseOpl } from './opl.ts';

const start = performance.now();
const stage = (n: number, name: string) =>
  console.log(`Progress: ${n}/4 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
const out = path.join(assets, 'build', 'city');
const work = path.join(out, 'roads-work');
fs.mkdirSync(work, { recursive: true });

stage(1, 'roads out of the OSM clip');
const osmFile = sourceFile('osm-city');
docker(work, [
  'sh',
  '-c',
  `osmium tags-filter /src/${osmFile} w/highway r/type=restriction nw/addr:street -o /tmp/r.pbf --overwrite && ` +
    'osmium cat /tmp/r.pbf -f opl,add_metadata=false -o /out/roads.opl --overwrite',
]);

stage(2, 'graph');
const graph = buildGraph(parseOpl(fs.readFileSync(path.join(work, 'roads.opl'), 'utf8')));

stage(3, 'heights');
const terrain = loadGrid(out, 'terrain');
const { roads, crossings } = lift(graph.edges, (x, z) => sample(terrain, x, z));

stage(4, 'connectivity and writing');
const share = connected(graph);
const drive = roads.filter((r) => r.drive);
// A metre less than wanted is still passable.
const low = crossings.filter((c) => gap(roads, c) < clearance(roads[c.under]) - 1).length;
const stats = {
  edges: roads.length,
  drivableKm: Math.round(drive.reduce((sum, r) => sum + length(r.line), 0) / 1000),
  walkKm: Math.round(roads.reduce((sum, r) => sum + (r.drive ? 0 : length(r.line)), 0) / 1000),
  turns: graph.turns.length,
  skippedTurns: graph.skippedTurns,
  signals: graph.signals.length,
  zebras: graph.zebras.length,
  bridges: roads.filter((r) => r.bridge).length,
  tunnels: roads.filter((r) => r.tunnel).length,
  crossings: crossings.length,
  lowCrossings: low,
  connected: +share.toFixed(4),
};
fs.writeFileSync(
  path.join(out, 'roads.json'),
  JSON.stringify({ stats, turns: graph.turns, signals: graph.signals, zebras: graph.zebras, roads }),
);
// The same roads for the game server, without the cost of parsing them.
fs.writeFileSync(path.join(out, 'roads.bin'), encodeRoads({ roads, turns: graph.turns, signals: graph.signals }));
fs.rmSync(work, { recursive: true, force: true });
console.log(stats);
console.log(`done in ${((performance.now() - start) / 1000).toFixed(0)} s`);
if (share < 0.97) {
  console.error(`only ${(100 * share).toFixed(1)}% of the drivable length is connected, 97% is required`);
  process.exitCode = 1;
}
