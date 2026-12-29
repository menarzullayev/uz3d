// Beside every large built script, style and wasm a .br and a .gz of it, which the web server hands out as they are
// (Caddyfile): packed once and as small as they go, not on the fly for every visitor.
//   node deploy/precompress.mjs <built folder>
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

if (import.meta.main) precompress(process.argv[2]);
