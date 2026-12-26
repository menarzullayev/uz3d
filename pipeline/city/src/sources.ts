/** The frozen inputs of the city: what they are, where they came from and that they are still the same bytes. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Tashkent and its surroundings: west, south, east, north in degrees. */
export const BBOX = [69.05, 41.15, 69.5, 41.45] as const;

export interface Source {
  name: string;
  /** Date of the data, or the release day. */
  date: string;
  url: string;
  /** Name in the source folder; it carries the version, so a newer release never passes for an older one. */
  file: string;
  /** Overture feature type to cut out of the release whose index is at `url`. */
  overture?: string;
  /** Name of the source this one is clipped from. */
  from?: string;
  rows?: number;
  bytes?: number;
  sha256?: string;
}

export async function digest(file: string) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of fs.createReadStream(file)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { bytes, sha256: hash.digest('hex') };
}

/** Keeps a file that matches the record, makes a missing one, and never replaces one with other bytes. */
export async function freeze(
  source: Source,
  dir: string,
  make: (to: string) => Promise<void>,
): Promise<'kept' | 'made'> {
  const file = path.join(dir, source.file);
  if (source.sha256 && fs.existsSync(file)) {
    if ((await digest(file)).sha256 !== source.sha256)
      throw new Error(`${source.name}: ${file} differs from sources.json; delete it to fetch it again`);
    return 'kept';
  }
  const part = `${file}.part`;
  fs.rmSync(part, { force: true });
  await make(part);
  const got = await digest(part);
  if (source.sha256 && got.sha256 !== source.sha256)
    throw new Error(`${source.name}: got sha256 ${got.sha256}, sources.json says ${source.sha256}; see ${part}`);
  if (fs.existsSync(file) && (await digest(file)).sha256 !== got.sha256)
    throw new Error(`${source.name}: ${file} exists with other bytes; delete it, or see ${part}`);
  fs.renameSync(part, file);
  Object.assign(source, got);
  return 'made';
}

export async function download(url: string, to: string) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'uz3d-pipeline' },
    signal: AbortSignal.timeout(30 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = Number(res.headers.get('content-length'));
  const start = performance.now();
  let done = 0;
  let said = start;
  const count = new Transform({
    transform(chunk, _, next) {
      done += chunk.length;
      const now = performance.now();
      if (total && now - said > 5000) {
        said = now;
        const s = (now - start) / 1000;
        console.log(
          `  ${(done / 1e6).toFixed(0)}/${(total / 1e6).toFixed(0)} MB (${((100 * done) / total).toFixed(1)}%), ` +
            `${(done / 1e6 / s).toFixed(1)} MB/s, elapsed ${s.toFixed(0)} s, ETA ${(((total - done) / done) * s).toFixed(0)} s`,
        );
      }
      next(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(to));
  if (total && done !== total) throw new Error(`${url}: stopped at ${done} of ${total} bytes`);
}
