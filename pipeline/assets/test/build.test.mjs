import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { assetEntry, TIERS } from '@uz3d/core/assets';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { buildAsset, limits, loadSpecs } from '../lib.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-assets-'));
const out = { assets: path.join(dir, 'aktivlar'), registry: path.join(dir, 'registry') };
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A textured ball of 3 968 triangles on a flat coloured box, in arbitrary units, far from the origin. */
before(async () => {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const add = (name, material, P, N, UV, I, at) => {
    const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
    const prim = doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(P)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(N)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(UV)))
      .setIndices(accessor('SCALAR', new Uint16Array(I)));
    const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setTranslation(at);
    (doc.getRoot().listScenes()[0] ?? doc.createScene()).addChild(node);
  };
  const [P, N, UV, I] = [[], [], [], []];
  const W = 64;
  const H = 32;
  for (let j = 0; j <= H; j++)
    for (let i = 0; i <= W; i++) {
      const [a, b] = [(i / W) * Math.PI * 2, (j / H) * Math.PI];
      const n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
      N.push(...n);
      P.push(...n.map((c) => c * 50));
      UV.push(i / W, j / H);
    }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const a = j * (W + 1) + i;
      if (j) I.push(a, a + 1, a + W + 1);
      if (j < H - 1) I.push(a + 1, a + W + 2, a + W + 1);
    }
  const pixels = Buffer.alloc(512 * 512 * 3, (_, i) => (i * 7) % 251);
  const png = await sharp(pixels, { raw: { width: 512, height: 512, channels: 3 } })
    .png()
    .toBuffer();
  const picture = doc.createTexture('skin').setImage(png).setMimeType('image/png');
  add('ball', doc.createMaterial('skin').setBaseColorTexture(picture), P, N, UV, I, [1000, 150, 0]);

  const box = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x * 100, y * 50, z * 100])));
  const faces = [
    0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3,
  ];
  add(
    'foot',
    doc.createMaterial('stone').setBaseColorFactor([0.5, 0.2, 0.1, 1]),
    box.flat(),
    box.flat(),
    new Array(16).fill(0),
    faces,
    [1000, 50, 0],
  );
  fs.mkdirSync(path.join(out.assets, 'source'), { recursive: true });
  await new NodeIO().write(path.join(out.assets, 'source', 'ball.glb'), doc);
});

const spec = {
  kind: 'prop',
  name: { uz: 'Şar', ru: 'Шар', en: 'Ball' },
  model: 'source/ball.glb',
  fit: { height: 2 },
  budget: [600, 60],
  texture: 128,
  source: [{ title: 'Ball', author: 'test', date: '2026-12-27' }],
};

test('builds every tier within its budget, with KTX2 textures and a valid registry entry', {
  timeout: 120_000,
}, async () => {
  await buildAsset('prop-ball', spec, out);
  const entry = assetEntry.parse(JSON.parse(fs.readFileSync(path.join(out.registry, 'prop-ball.json'), 'utf8')));
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  for (const tier of TIERS) {
    assert.equal(entry.files[tier].length, 2, 'one file per detail level');
    for (const [level, file] of entry.files[tier].entries()) {
      const limit = limits(spec, tier, level);
      const bytes = fs.readFileSync(path.join(out.assets, file.path));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
      assert.equal(bytes.length, file.bytes);
      const doc = await io.readBinary(bytes);
      const prims = doc
        .getRoot()
        .listMeshes()
        .flatMap((m) => m.listPrimitives());
      const triangles = prims.reduce((a, p) => a + p.getIndices().getCount() / 3, 0);
      assert.equal(triangles, file.triangles);
      assert.ok(triangles > 0 && triangles <= limit.triangles, `${tier}/${level}: ${triangles} <= ${limit.triangles}`);
      assert.ok(prims.length <= 2, 'textured part and flat colour part');
      for (const texture of doc.getRoot().listTextures()) {
        assert.equal(texture.getMimeType(), 'image/ktx2');
        assert.ok(Math.max(...texture.getSize()) <= limit.texture);
      }
      const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
      if (level === 0) {
        assert.ok(Math.abs(max[1] - min[1] - 2) < 0.02, `height ${max[1] - min[1]}`);
        assert.ok(Math.abs(min[1]) < 0.01 && Math.abs(min[0] + max[0]) < 0.05, 'stands on the origin');
      }
    }
  }
  assert.ok(entry.files.low[0].triangles < entry.files.high[0].triangles, 'a computer gets more detail');
  assert.equal(entry.size[2], 2);
});

test('refuses a model that cannot meet the near budget, and writes nothing', { timeout: 60_000 }, async () => {
  await assert.rejects(buildAsset('prop-tiny', { ...spec, budget: [4] }, out), /over budget|nothing left/);
  assert.ok(!fs.existsSync(path.join(out.registry, 'prop-tiny.json')));
  assert.ok(!fs.existsSync(path.join(out.assets, 'props', 'prop-tiny')));
});

/** Guards the committed registry: CI has no model files, but it can read the numbers. */
test('every spec has a registry entry that keeps its budgets', () => {
  const registry = path.join(import.meta.dirname, '../../../assets/registry');
  for (const [code, s] of Object.entries(loadSpecs())) {
    const file = path.join(registry, `${code}.json`);
    assert.ok(fs.existsSync(file), `${code}: not built, run: node build.mjs ${code}`);
    const entry = assetEntry.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    assert.equal(entry.code, code);
    for (const tier of TIERS) {
      assert.equal(entry.files[tier].length, s.budget.length, `${code} ${tier}: rebuild after changing the budget`);
      for (const [level, f] of entry.files[tier].entries())
        assert.ok(f.triangles <= limits(s, tier, level).triangles, `${code} ${tier}/${level}: ${f.triangles}`);
    }
  }
});
