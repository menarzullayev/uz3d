/**
 * Every building of the city with its outline, height, floors, kind and roof.
 *   pnpm --filter @uz3d/pipeline-city buildings
 * Reads the frozen OSM clip and Overture buildings and <assets>/build/city/terrain.*,
 * writes <assets>/build/city/buildings.ndjson, one building a line. Needs Docker.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DuckDBInstance } from '@duckdb/node-api';
import { assets, docker, sourceFile, sources } from './env.ts';
import { loadGrid, sample } from './grid.ts';
import { type Footprint, fromOsmium, fromWkt, merge } from './merge.ts';

const start = performance.now();
const stage = (n: number, name: string) =>
  console.log(`Progress: ${n}/4 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
const out = path.join(assets, 'build', 'city');
const work = path.join(out, 'buildings-work');
fs.mkdirSync(work, { recursive: true });

stage(1, 'OSM buildings out of the clip');
const osmFile = sourceFile('osm-city');
docker(work, [
  'sh',
  '-c',
  `osmium tags-filter /src/${osmFile} wr/building wr/building:part -o /tmp/b.pbf --overwrite && ` +
    'osmium export /tmp/b.pbf -f geojsonseq -x print_record_separator=false --geometry-types=polygon -u type_id -o /out/b.geojsonseq --overwrite',
]);
const osm: Footprint[] = [];
for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(work, 'b.geojsonseq')) }))
  if (line) osm.push(...fromOsmium(line));

stage(2, 'machine-drawn footprints from Overture');
const db = await DuckDBInstance.create(':memory:');
const connection = await db.connect();
const file = path.join(sources, sourceFile('overture-building')).replaceAll('\\', '/').replaceAll("'", "''");
const rows = await connection.runAndReadAll(
  `select id, ST_AsText(geometry) as wkt from read_parquet('${file}') where sources[1].dataset <> 'OpenStreetMap' order by id`,
);
const others = rows.getRowObjectsJson().flatMap((r) => fromWkt(`o${r.id}`, r.wkt as string));
connection.closeSync();

stage(3, `merging ${osm.length} and ${others.length}`);
const terrain = loadGrid(out, 'terrain');
const { buildings, added, dropped } = merge(osm, others, (x, z) => sample(terrain, x, z));

stage(4, 'writing');
const tally = (key: 'kind' | 'source' | 'roof') => {
  const t: Record<string, number> = {};
  for (const b of buildings) t[b[key]] = (t[b[key]] ?? 0) + 1;
  return t;
};
const file2 = fs.openSync(path.join(out, 'buildings.ndjson'), 'w');
for (let i = 0; i < buildings.length; i += 10_000)
  fs.writeSync(
    file2,
    buildings
      .slice(i, i + 10_000)
      .map((b) => `${JSON.stringify(b)}\n`)
      .join(''),
  );
fs.closeSync(file2);
fs.rmSync(work, { recursive: true, force: true });
const stats = {
  osm: osm.length,
  addedFromOverture: added,
  overlappingOsm: dropped,
  buildings: buildings.length,
  kind: tally('kind'),
  heightFrom: tally('source'),
  roof: tally('roof'),
};
fs.writeFileSync(path.join(out, 'buildings.stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
console.log(stats);
console.log(`done in ${((performance.now() - start) / 1000).toFixed(0)} s`);
