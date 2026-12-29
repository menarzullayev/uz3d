// Beside every large built script, style and wasm a .br and a .gz of it, which the web server hands out as they are
// (Caddyfile): packed once and as small as they go, not on the fly for every visitor.
//   node deploy/precompress.mjs <built folder>
// Models get a .br the same way, made where they are sent from (staging.mjs assets): the server's publish.py has no
// brotli, and packs the .gz itself.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Smaller files are left to the web server's own packing: they save little, and every one is three files. */
const OVER = 20_000;

export const brotli = (data) =>
  zlib.brotliCompressSync(data, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length },
  });

export function precompress(folder) {
  for (const name of fs.readdirSync(folder, { recursive: true })) {
    if (!/\.(js|css|wasm)$/.test(name)) continue;
    const file = path.join(folder, name);
    const data = fs.readFileSync(file);
    if (data.length <= OVER) continue;
    fs.writeFileSync(`${file}.br`, brotli(data));
    fs.writeFileSync(`${file}.gz`, zlib.gzipSync(data, { level: 9 }));
  }
}

/** The folders of the heavy files whose models are packed. Not the city: its tens of thousands of tiles take hours. */
export const MODELS = ['cars', 'landmarks', 'people', 'plants', 'props'];

/** A .br of every large model of `root`, at the same place under `into`. */
export function packModels(root, into) {
  for (const folder of MODELS.filter((m) => fs.existsSync(path.join(root, m))))
    for (const name of fs.readdirSync(path.join(root, folder), { recursive: true })) {
      if (!name.endsWith('.glb')) continue;
      // taken before the model is read: the .br bears its model's time, by which publish.py knows an outdated one
      const made = fs.statSync(path.join(root, folder, name));
      const data = fs.readFileSync(path.join(root, folder, name));
      if (data.length <= OVER) continue;
      const packed = path.join(into, folder, `${name}.br`);
      fs.mkdirSync(path.dirname(packed), { recursive: true });
      fs.writeFileSync(packed, brotli(data));
      // whole seconds, rounded down as publish.py reads both: a Date may round up into the next one
      const stamp = Math.floor(made.mtimeMs / 1000);
      fs.utimesSync(packed, stamp, stamp);
    }
  return MODELS.filter((m) => fs.existsSync(path.join(into, m)));
}

if (import.meta.main) precompress(process.argv[2]);
