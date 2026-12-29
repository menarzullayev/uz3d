import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { packModels, precompress } from './precompress.mjs';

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

test('the large models of the heavy files get a .br, the city none', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [root, into] = [path.join(dir, 'aktivlar'), path.join(dir, 'br')];
  const model = Buffer.from('glTF'.repeat(10_000));
  for (const name of ['cars/a.glb', 'people/deep/b.glb', 'city/tile.glb', 'cars/notes.txt']) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), model);
  }
  assert.deepEqual(packModels(root, into), ['cars', 'people']);
  assert.deepEqual(
    fs
      .readdirSync(into, { recursive: true })
      .filter((f) => f.endsWith('.br'))
      .map((f) => f.replaceAll('\\', '/'))
      .sort(),
    ['cars/a.glb.br', 'people/deep/b.glb.br'],
  );
  assert.deepEqual(zlib.brotliDecompressSync(fs.readFileSync(path.join(into, 'cars/a.glb.br'))), model);
  const seconds = (file) => Math.trunc(fs.statSync(file).mtimeMs / 1000);
  assert.equal(seconds(path.join(into, 'cars/a.glb.br')), seconds(path.join(root, 'cars/a.glb')));
});
