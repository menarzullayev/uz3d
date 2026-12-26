/**
 * Fetches the city's sources into <assets>/source/city and checks them against sources.json.
 *   pnpm --filter @uz3d/pipeline-city sources
 * A source without a recorded sha256 is fetched and recorded; to move to newer data, change its url, date and file
 * and drop bytes, rows and sha256. Needs Docker (to clip OSM) and the network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { docker, project, sources } from './env.ts';
import { BBOX, download, freeze, type Source } from './sources.ts';

const listFile = path.join(project, 'sources.json');
const list: Source[] = JSON.parse(fs.readFileSync(listFile, 'utf8'));
const dir = sources;
fs.mkdirSync(dir, { recursive: true });

const [west, south, east, north] = BBOX;

async function clip(source: Source, to: string) {
  const whole = list.find((s) => s.name === source.from);
  if (!whole) throw new Error(`${source.name}: no source "${source.from}"`);
  // "smart" keeps ways and multipolygons that cross the border whole. The tool's version must not change the bytes.
  const extract = [
    'osmium',
    'extract',
    '-b',
    BBOX.join(','),
    '-s',
    'smart',
    '-f',
    'pbf',
    '--overwrite',
    '--generator=uz3d',
  ];
  docker(dir, [...extract, '-o', `/out/${path.basename(to)}`, `/src/${whole.file}`]);
}

/** Sorted by id, so that the same release gives the same bytes. The threads are for the many small requests. */
async function overture(source: Source, to: string) {
  // The downloaded extension is a tool, not a source: it stays out of the backed-up asset folder.
  const extensions = path.join(project, 'node_modules', '.duckdb');
  const db = await DuckDBInstance.create(':memory:', { extension_directory: extensions, threads: '16' });
  const c = await db.connect();
  try {
    await c.run("install httpfs; load httpfs; set s3_region='us-west-2'");
    const box = `bbox.xmax > ${west} and bbox.xmin < ${east} and bbox.ymax > ${south} and bbox.ymin < ${north}`;
    const index = await c.runAndReadAll(
      `select assets.aws.href as href from read_parquet('${source.url}') where collection = '${source.overture}' and ${box} order by 1`,
    );
    const files = index.getRowObjectsJson().map((r) => `'${r.href}'`);
    if (!files.length) throw new Error(`${source.name}: the release index names no file for this area`);
    console.log(`  ${files.length} release files`);
    const target = to.replaceAll('\\', '/').replaceAll("'", "''");
    await c.run(
      `copy (select * from read_parquet([${files}], hive_partitioning = false) where ${box} order by id) to '${target}' (format parquet, compression zstd)`,
    );
    const count = await c.runAndReadAll(`select count(*)::integer as n from read_parquet('${target}')`);
    source.rows = Number(count.getRowObjectsJson()[0].n);
  } finally {
    c.closeSync();
  }
}

// ETA by bytes, once every size is on record; before that there is nothing to estimate from.
const total = list.every((s) => s.bytes) ? list.reduce((sum, s) => sum + (s.bytes ?? 0), 0) : 0;
let bytes = 0;
const start = performance.now();
for (const [i, source] of list.entries()) {
  console.log(`${source.name}: ${source.file}`);
  const done = await freeze(source, dir, (to) =>
    source.from ? clip(source, to) : source.overture ? overture(source, to) : download(source.url, to),
  );
  // Written after every step: an interrupted run goes on where it stopped.
  fs.writeFileSync(`${listFile}.tmp`, `${JSON.stringify(list, null, 2)}\n`);
  fs.renameSync(`${listFile}.tmp`, listFile);
  bytes += source.bytes ?? 0;
  const s = (performance.now() - start) / 1000;
  console.log(
    `Progress: ${i + 1}/${list.length} (${((100 * (i + 1)) / list.length).toFixed(0)}%) ${done}, ` +
      `${((source.bytes ?? 0) / 1e6).toFixed(1)} MB${source.rows ? `, ${source.rows} rows` : ''}, elapsed ${s.toFixed(0)} s, ` +
      `ETA ${total ? `${(((total - bytes) / bytes) * s).toFixed(0)} s` : 'unknown (sizes not recorded yet)'}`,
  );
}
