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
import { Box3, Vector3 } from 'three';
import { kit } from '../kit.mjs';
import { buildAsset, limits, loadSpecs } from '../lib.mjs';
import instrument from '../make/instrument.mjs';
import kazan from '../make/kazan.mjs';
import varrak from '../make/varrak.mjs';
import weddingCar, { CARS, height } from '../make/wedding-car.mjs';
import weddingGate from '../make/wedding-gate.mjs';
import { builder } from '../plants.mjs';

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
  const pixels = Buffer.from(Uint8Array.from({ length: 512 * 512 * 3 }, (_, i) => (i * 7) % 251));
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
      assert.equal(doc.getRoot().listTextures().length, 1, `${tier}/${level}: the ball keeps its picture`);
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

/** A level that fails after others have passed must leave nothing behind either. */
test('writes nothing when a later level is over budget', { timeout: 60_000 }, async () => {
  await assert.rejects(buildAsset('prop-half', { ...spec, budget: [600, 0] }, out), /level 1/);
  assert.ok(!fs.existsSync(path.join(out.registry, 'prop-half.json')));
  assert.ok(!fs.existsSync(path.join(out.assets, 'props', 'prop-half')));
});

/** One triangle pair without normals, changed by `tweak`, saved as a source model. */
async function quad(name, tweak) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const prim = doc
    .createPrimitive()
    .setMaterial(doc.createMaterial('m'))
    .setAttribute('POSITION', accessor('VEC3', new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, -9, 0])))
    .setIndices(accessor('SCALAR', new Uint16Array([0, 1, 2, 0, 2, 3])));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  doc.createScene().addChild(node);
  await tweak?.(doc, prim, node);
  await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(path.join(out.assets, 'source', `${name}.glb`), doc);
  return { ...spec, model: `source/${name}.glb`, fit: { height: 1 }, budget: [100] };
}

test('computes missing normals and ignores vertices no triangle uses', { timeout: 60_000 }, async () => {
  const entry = await buildAsset('prop-quad', await quad('quad'), out);
  assert.deepEqual(entry.size, [0, 1, 1]);
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(path.join(out.assets, entry.files.low[0].path));
  assert.ok(doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('NORMAL'));
});

test('refuses sources it would get wrong without a word', { timeout: 60_000 }, async () => {
  const pixel = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  for (const [name, tweak, message] of [
    ['strip', (_, prim) => prim.setMode(5), /strips/],
    ['skin', (doc, _, node) => node.setSkin(doc.createSkin().addJoint(node)), /skinned/],
    [
      'second-uv',
      (doc, prim) => {
        const texture = doc.createTexture('t').setImage(pixel).setMimeType('image/png');
        prim.getMaterial().setBaseColorTexture(texture).getBaseColorTextureInfo().setTexCoord(1);
      },
      /first UV set/,
    ],
  ])
    await assert.rejects(buildAsset(`prop-${name}`, await quad(name, tweak), out), message);
});

/** Code-made models need no downloaded file, so CI builds every one of them and compares with the committed entry. */
test('every code-made model builds within its budgets and matches its registry entry', {
  timeout: 900_000,
}, async () => {
  const registry = path.join(import.meta.dirname, '../../../assets/registry');
  // Seeded variants run the same maker, so CI rebuilds one of each; the next test still checks all their numbers.
  for (const [code, s] of Object.entries(loadSpecs()).filter(([, s]) => s.make && !s.seed && !s.maps && !s.cells)) {
    const built = await buildAsset(code, s, out);
    const committed = JSON.parse(fs.readFileSync(path.join(registry, `${code}.json`), 'utf8'));
    assert.deepEqual(built.size, committed.size, `${code}: run node build.mjs ${code}`);
    // Plants are drawn to the phone's budget: simplifying leaf cards would tear them and slide their pictures.
    // A maker with a phone shape of its own has other counts there, so the two better tiers are compared.
    if (s.kind === 'plant')
      assert.deepEqual(
        built.files[s.make === 'tree' ? 'mid' : 'low'].map((f) => f.triangles),
        built.files.high.map((f) => f.triangles),
        `${code}: leaf cards were simplified`,
      );
    for (const tier of TIERS)
      assert.deepEqual(
        built.files[tier].map((f) => f.triangles),
        committed.files[tier].map((f) => f.triangles),
        `${code} ${tier}: run node build.mjs ${code}`,
      );
  }
});

test('a fine near level has 8 000 to 12 000 triangles, on a computer only', () => {
  const registry = path.join(import.meta.dirname, '../../../assets/registry');
  const fine = Object.entries(loadSpecs()).filter(([, s]) => s.fine);
  assert.ok(fine.length > 0);
  for (const [code] of fine) {
    const { files } = JSON.parse(fs.readFileSync(path.join(registry, `${code}.json`), 'utf8'));
    const near = files.high[0].triangles;
    assert.ok(near >= 8000 && near <= 12000, `${code}: ${near} triangles`);
    assert.ok(files.low[0].triangles < near && files.mid[0].triangles < near, `${code}: fine only on high`);
  }
});

/** Every part of a model must touch the ground, or a part that does (bounding boxes, 2 cm of slack). */
test('no part of a code-made prop or landmark floats in the air', async () => {
  const touches = (a, b) => ['x', 'y', 'z'].every((i) => a.min[i] <= b.max[i] + 0.02 && b.min[i] <= a.max[i] + 0.02);
  // A spec with a fine level has its nearest one drawn twice: plain, and fine for a computer.
  for (const [code, s] of Object.entries(loadSpecs()).filter(
    ([, s]) => s.make && ['prop', 'landmark'].includes(s.kind),
  ))
    for (const [level, fine] of [...s.budget.keys()].map((l) => [l, false]).concat(s.fine ? [[0, true]] : [])) {
      const solids = kit();
      await (await import(`../make/${s.make}.mjs`)).default(solids, level, { ...s, fine });
      // What a car wears stands on the car: its bonnet, roof and boot are the ground, and the sides of its doors.
      const car = CARS[s.car];
      const ground = (part) => {
        if (!car) return 0;
        const z = (part.min.z + part.max.z) / 2;
        if (Math.max(part.max.x, -part.min.x) >= car.side) return Infinity;
        if (z >= car.bonnet.at(-1)[0]) return height(car.bonnet, z);
        return z <= car.boot.at(-1)[0] ? height(car.boot, z) : car.roof[1];
      };
      const stands = (part) => part.min.y <= ground(part) + (car ? 0.03 : 0.02);
      const held = solids.parts.filter(stands);
      const loose = solids.parts.filter((part) => !stands(part));
      // `held` grows while it is walked, so the support spreads from part to part.
      for (const part of held)
        for (const other of loose.filter((o) => touches(part, o))) held.push(...loose.splice(loose.indexOf(other), 1));
      assert.deepEqual(
        loose.map((p) => p.min.toArray()),
        [],
        `${code} level ${level}${fine ? ' fine' : ''}: parts hang in the air`,
      );
    }
});

test('a plant is one cut-out, two-sided draw with a compressed texture', { timeout: 120_000 }, async () => {
  const entry = await buildAsset('plant-hedge', loadSpecs()['plant-hedge'], out);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const root = (await io.read(path.join(out.assets, entry.files.low[0].path))).getRoot();
  const [material] = root.listMaterials();
  assert.equal(root.listMeshes()[0].listPrimitives().length, 1);
  assert.equal(material.getAlphaMode(), 'MASK');
  assert.ok(material.getDoubleSided());
  assert.equal(material.getBaseColorTexture().getMimeType(), 'image/ktx2');
});

test('a tree on the phone is solid: opaque, one-sided, lit from outside, and within budget', {
  timeout: 300_000,
}, async () => {
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  // A round crown and a cone: the two ways a phone tree is shaped.
  for (const code of ['plant-mulberry', 'plant-spruce']) {
    const spec = loadSpecs()[code];
    const entry = await buildAsset(code, spec, out);
    for (const [level, file] of entry.files.low.entries()) {
      assert.match(file.path, new RegExp(`solid2-${level}\\.glb$`));
      assert.ok(file.triangles <= spec.budget[level], `${code} ${level}: ${file.triangles}`);
      const [material] = (await io.read(path.join(out.assets, file.path))).getRoot().listMaterials();
      assert.deepEqual([material.getAlphaMode(), material.getDoubleSided()], ['OPAQUE', false]);
    }
    // The better tiers keep their cut-out leaves, in files of their own.
    assert.match(entry.files.mid[0].path, /low(v2)?-0\.glb$/);
    const [leaves] = (await io.read(path.join(out.assets, entry.files.mid[0].path))).getRoot().listMaterials();
    assert.equal(leaves.getAlphaMode(), 'MASK');
  }
});

test('a phone tree keeps its faces outwards and its crown on its trunk', { timeout: 120_000 }, async () => {
  // One triangle given both ways round: from outside, both must turn anticlockwise.
  const corners = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  const mesh = builder();
  mesh.shell(
    [...corners, ...corners.toReversed()],
    new Vector3(),
    (p) => p,
    () => [0, 0, 0.5],
  );
  const shell = mesh.document(
    await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } })
      .png()
      .toBuffer(),
    true,
  );
  const [made] = shell.getRoot().listMeshes()[0].listPrimitives();
  const index = made.getIndices().getArray();
  const point = (i) => new Vector3().fromArray(made.getAttribute('POSITION').getElement(i, []));
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [point(index[i]), point(index[i + 1]), point(index[i + 2])];
    assert.ok(b.sub(a).cross(c.sub(a)).dot(a) > 0, 'faces outwards');
  }

  const { phone, SPECIES } = await import('../make/tree.mjs');
  for (const species of Object.keys(SPECIES))
    for (let level = 0; level < 3; level++) {
      const [part] = (await phone(null, level, { species })).getRoot().listMeshes()[0].listPrimitives();
      const [at, uv] = [part.getAttribute('POSITION'), part.getAttribute('TEXCOORD_0')];
      let [trunk, crown] = [-Infinity, Infinity];
      for (let i = 0; i < at.getCount(); i++) {
        const y = at.getElement(i, [])[1];
        // The right quarter of the picture is bark, the rest leaves.
        if (uv.getElement(i, [])[0] > 0.75) trunk = Math.max(trunk, y);
        else crown = Math.min(crown, y);
      }
      assert.ok(
        trunk >= crown,
        `${species} ${level}: the crown floats ${(crown - trunk).toFixed(2)} m above the trunk`,
      );
    }
});

/** Photo materials in CI use made-up pictures: the real ones are downloaded, not committed. */
test('a material is a flat tile with its colour everywhere and relief only on better tiers', {
  timeout: 120_000,
}, async () => {
  const folder = path.join(out.assets, 'source', 'material', 'test');
  fs.mkdirSync(folder, { recursive: true });
  // Not a single colour: the pipeline turns those into a plain factor and drops the picture.
  const pixels = Buffer.from(Uint8Array.from({ length: 512 * 512 * 3 }, (_, i) => (i < 512 * 256 * 3 ? 60 : 190)));
  for (const name of ['color', 'normal'])
    await sharp(pixels, { raw: { width: 512, height: 512, channels: 3 } })
      .jpeg()
      .toFile(path.join(folder, `${name}.jpg`));
  const maps = { color: 'source/material/test/color.jpg', normal: 'source/material/test/normal.jpg' };
  const entry = await buildAsset(
    'mat-test',
    { ...loadSpecs()['mat-asphalt'], maps, texture: 256, normalTexture: 128 },
    out,
  );
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  for (const tier of TIERS) {
    assert.equal(entry.files[tier][0].triangles, 2);
    const root = (await io.read(path.join(out.assets, entry.files[tier][0].path))).getRoot();
    const [material] = root.listMaterials();
    assert.equal(material.getBaseColorTexture().getMimeType(), 'image/ktx2');
    assert.equal(Boolean(material.getNormalTexture()), tier !== 'low', `${tier}: relief`);
    if (material.getNormalTexture()) assert.ok(material.getNormalTexture().getSize()[0] <= 128);
  }
});

test('an atlas cell continues its picture into the margin, so that no neighbour bleeds in', async () => {
  const { maps } = loadSpecs()['mat-asphalt'];
  const half = (i) => (i % (512 * 3) < 256 * 3 ? 60 : 190);
  const pixels = Buffer.from(Uint8Array.from({ length: 512 * 512 * 3 }, (_, i) => half(i)));
  for (const file of Object.values(maps)) {
    fs.mkdirSync(path.dirname(path.join(out.assets, file)), { recursive: true });
    await sharp(pixels, { raw: { width: 512, height: 512, channels: 3 } })
      .jpeg()
      .toFile(path.join(out.assets, file));
  }
  const { default: atlas } = await import('../make/atlas.mjs');
  const [material] = (await atlas(null, 0, { cells: ['mat-asphalt'] }, out.assets)).getRoot().listMaterials();
  const { data, info } = await sharp(material.getBaseColorTexture().getImage())
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x) => data[(256 * info.width + x) * info.channels];
  assert.ok(at(8) > 150, 'left of the cell: the picture wrapped from its light right side');
  assert.ok(at(24) < 100, 'inside the cell: the dark left side');
  assert.equal(material.getExtras().inset, 16 / 512);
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

test("a phone's far crown is closed: no street sees into it", async () => {
  const { phone } = await import('../make/tree.mjs');
  const doc = await phone(null, 2, { species: 'chinar' });
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const at = prim.getAttribute('POSITION');
  const uv = prim.getAttribute('TEXCOORD_0');
  const index = prim.getIndices().getArray();
  const edges = new Map();
  for (let i = 0; i < index.length; i += 3) {
    // Bark is the right hand quarter of the picture: the trunk is not the crown.
    if (uv.getElement(index[i], [])[0] >= 0.75) continue;
    const p = [0, 1, 2].map((k) =>
      at
        .getElement(index[i + k], [])
        .map((v) => v.toFixed(2))
        .join(),
    );
    for (let k = 0; k < 3; k++) {
      const edge = [p[k], p[(k + 1) % 3]].sort().join(' ');
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  assert.equal(edges.size, 27, 'eighteen faces');
  for (const n of edges.values()) assert.equal(n, 2);
});

test('a broadleaf near: within budget, on a root collar, its bark with relief and its leaves flat', async () => {
  const make = (await import('../make/tree.mjs')).default;
  const doc = await make(null, 0, { species: 'chinar', budget: [2600] });
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  assert.ok(prim.getIndices().getCount() / 3 <= 2600);
  const at = prim.getAttribute('POSITION');
  const uv = prim.getAttribute('TEXCOORD_0');
  // Bark is the right hand quarter of the picture. At the foot it flares well past the girth of the trunk (0.36 m).
  const foot = Array.from({ length: at.getCount() }, (_, i) => i)
    .filter((i) => uv.getElement(i, [])[0] >= 0.75)
    .map((i) => at.getElement(i, []))
    .filter(([, y]) => y < 0.1)
    .map(([x, , z]) => Math.hypot(x, z));
  assert.ok(Math.max(...foot) > 1.5 * 0.36, 'no root collar');

  const normal = doc.getRoot().listMaterials()[0].getNormalTexture();
  const { data, info } = await sharp(Buffer.from(normal.getImage())).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => [
    ...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3),
  ];
  assert.deepEqual(pixel(100, 500), [128, 128, 255], 'leaves stay flat');
  let bumps = 0;
  for (let y = 0; y < info.height; y += 4) if (pixel(900, y)[0] !== 128 || pixel(900, y)[1] !== 128) bumps++;
  assert.ok(bumps > 20, 'no relief on the bark');
});

test('the wedding instruments are held where the people team expects: mouthpiece at the origin, along +z', () => {
  const reach = (code) => {
    const k = kit();
    instrument(k, 0, loadSpecs()[code]);
    return k.parts.reduce((all, box) => all.union(box), new Box3());
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
  for (const [code, long] of [
    ['prop-karnay', 2.22],
    ['prop-surnay', 0.5],
  ]) {
    const box = reach(code);
    near(box.min.z, 0);
    near(box.max.z, long);
    near(box.min.x, -box.max.x);
  }
  const drum = reach('prop-doira');
  for (const axis of ['x', 'y', 'z']) near(drum.min[axis], -drum.max[axis]);
});

test('polished brass shines on a computer and is matte on the phone, which has no sky to mirror', async () => {
  const entry = await buildAsset('prop-karnay', loadSpecs()['prop-karnay'], out);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const metal = async (tier, level) => {
    const doc = await io.read(path.join(out.assets, entry.files[tier][level].path));
    return doc
      .getRoot()
      .listMaterials()
      .map((m) => m.getMetallicFactor())
      .sort();
  };
  assert.deepEqual(await metal('high', 0), [0, 1]);
  assert.deepEqual(await metal('low', 0), [0, 0]);
  assert.deepEqual(await metal('high', 1), [0]);
});

test("the wedding's gate leaves the couple's way open, and the kazan's sumalak is where the paddle reaches", () => {
  const boxes = (maker, level) => {
    const k = kit();
    maker(k, level);
    return k.parts;
  };
  for (const level of [0, 1]) {
    for (const b of boxes(weddingGate, level))
      if (b.min.y < 2.4) assert.ok(b.min.x > 1.4 || b.max.x < -1.4, `level ${level}: something at x ${b.min.x}`);
    const pot = boxes(kazan, level);
    assert.ok(
      pot.some((b) => Math.abs(b.max.y - 0.72) < 0.01),
      'the rim',
    );
    assert.ok(
      pot.some((b) => b.min.y === b.max.y && Math.abs(b.max.y - 0.62) < 0.001),
      'the face of the sumalak',
    );
    const kite = boxes(varrak, level).reduce((all, b) => all.union(b), new Box3());
    assert.ok(kite.max.y > 0.5 && kite.min.y < -1.5 && kite.max.z < 0.05, 'a flat sail over a long tail');
  }
});

test("a wedding car's decor lies on its own car: rings above the roof, bows outside the doors", () => {
  for (const [code, spec] of Object.entries(loadSpecs()).filter(([, s]) => s.make === 'wedding-car')) {
    const { roof, side, bonnet } = CARS[spec.car];
    for (const level of [0, 1]) {
      const k = kit();
      weddingCar(k, level, spec);
      const top = Math.max(...k.parts.map((b) => b.max.y));
      assert.ok(top > roof[1] + 0.3 && top < roof[1] + 0.45, `${code}: rings at ${top}`);
      for (const b of k.parts) {
        assert.ok(b.min.y > 0.65, `${code} ${level}: something ${b.min.y} m over the road`);
        assert.ok(Math.max(b.max.x, -b.min.x) <= side + 0.03, `${code} ${level}: something beside the car`);
        assert.ok(b.max.z <= bonnet[0][0] + 0.1, `${code} ${level}: something before the car`);
        // A rose or a leaf of the bonnet's bunch neither floats nor sinks on the slope.
        const z = (b.min.z + b.max.z) / 2;
        if (z > 1.3 && b.max.z - b.min.z < 0.25) {
          const over = b.min.y - height(bonnet, z);
          assert.ok(over > -0.07 && over < 0.07, `${code} ${level}: ${over} m over the bonnet at ${z}`);
        }
      }
    }
  }
});
