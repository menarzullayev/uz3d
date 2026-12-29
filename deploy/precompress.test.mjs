import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { precompress } from './precompress.mjs';

test('a large built file gets a .br and a .gz of the same content, the rest none', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const large = Buffer.from('const a = 1;\n'.repeat(3000));
  fs.mkdirSync(path.join(dir, 'sub'));
  for (const name of ['a.js', 'sub/b.wasm', 'c.png']) fs.writeFileSync(path.join(dir, name), large);
  fs.writeFileSync(path.join(dir, 'small.js'), 'const a = 1;');
  precompress(dir);
  for (const name of ['a.js', 'sub/b.wasm']) {
    assert.deepEqual(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir, `${name}.br`))), large);
    assert.deepEqual(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${name}.gz`))), large);
  }
  for (const name of ['c.png.br', 'small.js.br', 'small.js.gz']) assert.ok(!fs.existsSync(path.join(dir, name)), name);
});
