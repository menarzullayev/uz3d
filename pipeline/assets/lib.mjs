// One source GLB in; three quality tiers with detail levels, KTX2 textures, meshopt and a registry entry out.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import {
  cloneDocument,
  compactPrimitive,
  meshopt,
  metalRough,
  prune,
  unpartition,
  weld,
} from '@gltf-transform/functions';
import { assetEntry, TIERS } from '@uz3d/core/assets';
import { toLonLat } from '@uz3d/core/geo';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { Color, Matrix3, Matrix4, SRGBColorSpace, Vector3 } from 'three';
import { kit } from './kit.mjs';

/** A spec holds the catalogue's budgets, measured for the cheap phone: the other tiers get a multiple of them. */
const SCALE = {
  low: { triangles: 1, texture: 1 },
  mid: { triangles: 2, texture: 1 },
  high: { triangles: 4, texture: 2 },
};
/** Each further detail level halves the texture. */
export const limits = (spec, tier, level) => ({
  triangles: spec.budget[level] * SCALE[tier].triangles,
  texture: Math.max(64, Math.min(2048, spec.texture * SCALE[tier].texture) >> level),
});
export const FOLDERS = { prop: 'props', plant: 'plants', material: 'materials', landmark: 'landmarks' };

export function loadSpecs(dir = path.join(import.meta.dirname, 'specs')) {
  const all = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')))
    for (const [code, spec] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))) {
      if (all[code]) throw new Error(`${code} is defined twice`);
      all[code] = spec;
    }
  return all;
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  .setLogger(new Logger(Logger.Verbosity.ERROR));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const primitives = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives());
const count = (doc) => primitives(doc).reduce((a, p) => a + p.getIndices().getCount() / 3, 0);

/** The name a maker's polished metal goes by (kit.metal). */
const POLISHED = 'polished-metal';

/**
 * Rebuilds the model as one mesh, one primitive per material, in metres, standing on y = 0 around the origin.
 * Materials without a picture become vertex colours of one shared material, so they cost one draw call together.
 */
function bake(doc, spec) {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const turn = new Matrix4().makeRotationY(((spec.yaw ?? 0) * Math.PI) / 180);
  const parts = new Map();
  const flat = new Map();
  // Polished metal (kit.metal) keeps its shine, in a shared material of its own; its colours share one roughness.
  const shared = (two, metal) => {
    const key = `${two}${!!metal}`;
    if (!flat.has(key))
      flat.set(
        key,
        doc
          .createMaterial(metal ? POLISHED : two ? 'flat-two-sided' : 'flat')
          .setMetallicFactor(metal ? 1 : 0)
          .setRoughnessFactor(metal ? metal.getRoughnessFactor() : 0.85)
          .setDoubleSided(two),
      );
    return flat.get(key);
  };
  const v = new Vector3();
  const e = [];
  const dropped = new Set();
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    // Both would come out wrong without a word: a skin ignores the node transform, instancing keeps one copy.
    if (node.getSkin() || node.getExtension('EXT_mesh_gpu_instancing'))
      throw new Error(`${node.getName()}: skinned and instanced meshes are not supported`);
    const M = turn.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()));
    const NM = new Matrix3().getNormalMatrix(M);
    const mirrored = M.determinant() < 0;
    for (const prim of mesh.listPrimitives()) {
      const mode = prim.getMode();
      if (mode === 5 || mode === 6) throw new Error('triangle strips and fans are not supported');
      if (mode !== 4) continue; // points and lines
      const [pos, nor, uv, col] = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].map((s) => prim.getAttribute(s));
      const own = prim.getMaterial();
      const drop = spec.drop?.find((d) => node.getName().startsWith(d) || own?.getName().startsWith(d));
      if (drop) {
        dropped.add(drop);
        continue;
      }
      const pictures = own && [own.getBaseColorTextureInfo(), own.getEmissiveTextureInfo(), own.getNormalTextureInfo()];
      if (pictures?.some((t) => t?.getTexCoord()))
        throw new Error(`${own.getName()}: only the first UV set is supported`);
      const plain =
        !own ||
        (!own.getBaseColorTexture() &&
          !own.getEmissiveTexture() &&
          own.getAlphaMode() === 'OPAQUE' &&
          own.getEmissiveFactor().every((c) => c === 0));
      const metal = own?.getName() === POLISHED ? own : undefined;
      const material = plain ? shared(!!own?.getDoubleSided(), metal) : own;
      if (!parts.has(material)) parts.set(material, { P: [], N: [], UV: [], C: [], colours: plain });
      const part = parts.get(material);
      if (col && !part.colours) {
        part.colours = true;
        for (let i = 0; i < part.P.length; i++) part.C.push(1);
      }
      const tint = plain && own ? own.getBaseColorFactor() : [1, 1, 1];
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      // One vertex per corner: unused vertices do not count for the size, and weld() merges the equal ones later.
      for (let i = 0; i + 2 < n; i += 3) {
        const corners = [0, 1, 2].map((k) => (idx ? idx.getScalar(i + k) : i + k));
        if (mirrored) corners.reverse();
        const [a, b, c] = corners.map((q) => new Vector3().fromArray(pos.getElement(q, e)).applyMatrix4(M));
        const face = nor ? null : b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        for (const [k, point] of [a, b, c].entries()) {
          part.P.push(point.x, point.y, point.z);
          const normal = face ?? v.fromArray(nor.getElement(corners[k], e)).applyMatrix3(NM).normalize();
          part.N.push(normal.x, normal.y, normal.z);
          const t = uv ? uv.getElement(corners[k], e) : [0, 0];
          part.UV.push(t[0], t[1]);
          if (part.colours) {
            const rgb = col ? col.getElement(corners[k], e) : [1, 1, 1];
            part.C.push(rgb[0] * tint[0], rgb[1] * tint[1], rgb[2] * tint[2]);
          }
        }
      }
    }
  });
  if (!parts.size) throw new Error('the source has no triangles');
  const unused = spec.drop?.filter((d) => !dropped.has(d));
  if (unused?.length) throw new Error(`nothing to drop called ${unused.join(', ')}`);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { P } of parts.values())
    for (let i = 0; i < P.length; i++) {
      min[i % 3] = Math.min(min[i % 3], P[i]);
      max[i % 3] = Math.max(max[i % 3], P[i]);
    }
  // Downloaded models are sized and centred; code-made ones already are in metres around their own origin.
  let k = 1;
  let shift = [0, 0, 0];
  if (!spec.make) {
    const [axis, metres] = Object.entries(spec.fit)[0];
    const a = { width: 0, height: 1, length: 2 }[axis];
    k = metres / (max[a] - min[a]);
    shift = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  }

  for (const extension of root.listExtensionsUsed())
    if (extension.extensionName === 'KHR_lights_punctual') extension.dispose();
  for (const list of [root.listAnimations(), root.listSkins(), root.listNodes(), root.listMeshes(), root.listCameras()])
    for (const item of list) item.dispose();
  const buffer = root.listBuffers()[0] ?? doc.createBuffer();
  const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const mesh = doc.createMesh('model');
  for (const [material, part] of parts) {
    const prim = doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute(
        'POSITION',
        accessor(
          'VEC3',
          Float32Array.from(part.P, (x, i) => (x - shift[i % 3]) * k),
        ),
      )
      .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(part.N)))
      .setIndices(
        accessor(
          'SCALAR',
          Uint32Array.from({ length: part.P.length / 3 }, (_, i) => i),
        ),
      );
    if (material.getBaseColorTexture() || material.getEmissiveTexture() || material.getNormalTexture())
      prim.setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(part.UV)));
    if (part.colours) prim.setAttribute('COLOR_0', accessor('VEC3', Float32Array.from(part.C)));
    mesh.addPrimitive(prim);
  }
  scene.addChild(doc.createNode('model').setMesh(mesh));
  for (const material of root.listMaterials()) {
    for (const extension of material.listExtensions()) material.setExtension(extension.extensionName, null);
    // No environment map in the city: metal would be black. Ambient occlusion and roughness pictures are not worth their memory.
    if (material.getMetallicRoughnessTexture()) material.setMetallicRoughnessTexture(null).setRoughnessFactor(0.85);
    material.setOcclusionTexture(null);
    if (material.getName() !== POLISHED) material.setMetallicFactor(0);
  }
  return [(max[2] - min[2]) * k, (max[0] - min[0]) * k, (max[1] - min[1]) * k].map((x) => +x.toFixed(3));
}

/** The source document, either downloaded or made by code for one detail level, baked into its final shape. */
async function prepare(spec, assets, level, phone = false, fine = false) {
  let doc;
  if (spec.make) {
    const maker = await import(`./make/${spec.make}.mjs`);
    const make = phone ? maker.phone : maker.default;
    const solids = kit();
    // A maker either draws with the kit or returns a finished document of its own (textured plants).
    doc = (await make(solids, level, { ...spec, fine }, assets)) ?? solids.document();
  } else doc = await io.read(path.join(assets, spec.model));
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(metalRough());
  for (const material of doc.getRoot().listMaterials()) {
    if (spec.opaque) material.setAlphaMode('OPAQUE');
    // Photographs on small or repeated surfaces are not worth a draw call each: keep their average colour.
    const picture = spec.paint === 'average' && material.getBaseColorTexture();
    if (!picture) continue;
    const { channels } = await sharp(picture.getImage()).stats();
    const mean = new Color().setRGB(...channels.slice(0, 3).map((c) => c.mean / 255), SRGBColorSpace);
    const [r, g, b, a] = material.getBaseColorFactor();
    material
      .setBaseColorFactor([r * mean.r, g * mean.g, b * mean.b, a])
      .setBaseColorTexture(null)
      .setNormalTexture(null);
  }
  const size = bake(doc, spec);
  await doc.transform(weld(), prune());
  return { doc, size };
}

/** Brings the model to at most `budget` triangles. Only far levels may break the shape to get there. */
function simplify(doc, budget, sloppy) {
  let rest = count(doc);
  if (rest <= budget) return;
  let left = budget;
  const parts = primitives(doc).sort((a, b) => a.getIndices().getCount() - b.getIndices().getCount());
  for (const prim of parts) {
    const indices = Uint32Array.from(prim.getIndices().getArray());
    const positions = Float32Array.from(prim.getAttribute('POSITION').getArray());
    const own = indices.length / 3;
    // In proportion to its size, but a small part keeps at least the triangles of a box.
    const target = Math.min(own, left, Math.max(12, Math.floor((left * own) / rest))) * 3;
    rest -= own;
    let out = indices;
    if (target < indices.length) {
      // Normals and texture coordinates weigh in, so that pictures are not smeared across their seams.
      const [normals, uv] = ['NORMAL', 'TEXCOORD_0'].map((name) => prim.getAttribute(name)?.getArray());
      const n = positions.length / 3;
      const attributes = new Float32Array(n * 5);
      for (let i = 0; i < n; i++) {
        if (normals) attributes.set(normals.subarray(i * 3, i * 3 + 3), i * 5);
        if (uv) attributes.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
      }
      const reduce = (flags) =>
        MeshoptSimplifier.simplifyWithAttributes(
          indices,
          positions,
          3,
          attributes,
          5,
          [0.3, 0.3, 0.3, 2, 2],
          null,
          target,
          1,
          flags,
        )[0];
      out = reduce([]);
      if (out.length > target) out = reduce(['Permissive']);
      if (out.length > target && sloppy)
        [out] = MeshoptSimplifier.simplifySloppy(indices, positions, 3, null, target, 1);
    }
    left = Math.max(0, left - out.length / 3);
    if (!out.length) prim.dispose();
    else {
      prim.getIndices().setArray(out);
      compactPrimitive(prim);
    }
  }
}

/** Gives fully transparent pixels the picture's average colour, so that smaller mip levels get no dark rim. */
function bleed(rgba) {
  const sum = [0, 0, 0];
  let solid = 0;
  for (let i = 0; i < rgba.length; i += 4)
    if (rgba[i + 3] > 200) {
      for (let c = 0; c < 3; c++) sum[c] += rgba[i + c];
      solid++;
    }
  if (!solid) return;
  const mean = sum.map((x) => x / solid);
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] === 0) rgba.set(mean, i);
}

/** Power-of-two KTX2 no larger than `size`. */
async function ktx2(image, size, normal) {
  const imageDecoder = async (bytes) => {
    const meta = await sharp(bytes).metadata();
    // The longer side fits `size` and the shorter keeps its proportion.
    const k = Math.min(1, size / Math.max(meta.width, meta.height));
    const fit = (n) => Math.max(4, 2 ** Math.round(Math.log2(n * k)));
    const { data, info } = await sharp(bytes)
      .resize(fit(meta.width), fit(meta.height), { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    bleed(data);
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  };
  const log = console.log;
  console.log = () => {}; // the encoder prints every mip level
  try {
    return await encodeToKTX2(image, {
      isUASTC: normal,
      isNormalMap: normal,
      isPerceptual: !normal,
      isSetKTX2SRGBTransferFunc: !normal,
      generateMipmap: true,
      qualityLevel: 180,
      compressionLevel: 2,
      imageDecoder,
    });
  } finally {
    console.log = log;
  }
}

const encoded = new Map(); // picture, size and kind -> KTX2 bytes

async function variant(base, spec, tier, level) {
  const limit = limits(spec, tier, level);
  const doc = cloneDocument(base);
  // The phone has no sky to mirror: metal would be black there.
  if (tier === 'low')
    for (const m of doc.getRoot().listMaterials())
      if (m.getName() === POLISHED) m.setMetallicFactor(0).setRoughnessFactor(0.5);
  // Normal maps cost memory: models keep them for computers only, surfaces say which tiers get them.
  if (level > 0 || !(spec.normals ?? ['high']).includes(tier))
    for (const m of doc.getRoot().listMaterials()) m.setNormalTexture(null);
  simplify(doc, limit.triangles, level > 0);
  await doc.transform(prune());
  for (const texture of doc.getRoot().listTextures()) {
    const image = texture.getImage();
    const normal = doc
      .getRoot()
      .listMaterials()
      .some((m) => m.getNormalTexture() === texture);
    const { width, height } = await sharp(image).metadata();
    const cap = normal ? (spec.normalTexture ?? Infinity) : Infinity; // normal maps are big and slow to pack
    const size = Math.min(limit.texture, cap, 2 ** Math.ceil(Math.log2(Math.max(width, height))));
    const key = `${sha(image)} ${size} ${normal}`;
    if (!encoded.has(key)) encoded.set(key, await ktx2(image, size, normal));
    texture.setImage(encoded.get(key)).setMimeType('image/ktx2').setURI('');
  }
  if (doc.getRoot().listTextures().length) doc.createExtension(KHRTextureBasisu).setRequired(true);
  // Positions are snapped to a grid of the model's own size: 14 bits over 200 m are 1.2 cm, too coarse for the small
  // letters of a fine level.
  const fit = { encoder: MeshoptEncoder, level: 'medium', quantizePosition: spec.bits ?? 14 };
  await doc.transform(meshopt(fit), unpartition());

  const triangles = count(doc);
  const draws = primitives(doc).length;
  const where = `${tier} level ${level}`;
  if (!triangles) throw new Error(`${where}: nothing left of the model at ${limit.triangles} triangles`);
  if (triangles > limit.triangles) throw new Error(`${where}: ${triangles} triangles, over budget ${limit.triangles}`);
  if (draws > (spec.draws ?? 2)) throw new Error(`${where}: ${draws} draw calls, over budget ${spec.draws ?? 2}`);
  return { triangles, bytes: await io.writeBinary(doc) };
}

/** JSON as biome formats it: lists of plain values on one line. */
const json = (value) =>
  `${JSON.stringify(value, null, 2).replace(/\[\s+([^[\]{}]*?)\s+\]/g, (_, items) => `[${items.replace(/,\s+/g, ', ')}]`)}\n`;

/** Builds one asset. Nothing is written unless every tier and level fits its budget. */
export async function buildAsset(code, spec, { assets, registry }) {
  const bases = [];
  for (let level = 0; level < (spec.make ? spec.budget.length : 1); level++)
    bases.push(await prepare(spec, assets, level));
  // A maker may shape the phone's model itself, where thinning or shrinking the good one is not enough.
  const own = spec.make && (await import(`./make/${spec.make}.mjs`)).phone;
  const phones = [];
  for (let level = 0; own && level < spec.budget.length; level++) phones.push(await prepare(spec, assets, level, true));
  // `fine` in a spec asks for a richer nearest level on a computer: the maker draws it when it is told `fine`.
  const fine = spec.fine && (await prepare(spec, assets, 0, false, true));
  const folder = `${FOLDERS[spec.kind]}/${code}`;
  const written = new Map(); // sha256 -> [name, bytes]: identical results share one file
  const files = {};
  for (const tier of TIERS) {
    files[tier] = [];
    for (let level = 0; level < spec.budget.length; level++) {
      const phone = own && tier === 'low';
      const base = phone ? phones[level] : fine && tier === 'high' && !level ? fine : bases[spec.make ? level : 0];
      const { bytes, triangles } = await variant(base.doc, base === fine ? { ...spec, bits: 16 } : spec, tier, level);
      const hash = sha(bytes);
      // Beside a phone shape the others keep the file name they had, so that no entry built earlier loses its file.
      // Numbered: a changed phone shape gets the next number, for main reads the older files from the same folder.
      // `files` in a spec numbers a rebuild that changes the shapes: the files of earlier entries stay as they were.
      const version = spec.files && !phone ? `v${spec.files}` : '';
      const name = `${phone ? 'solid2' : own && tier === 'mid' ? 'low' : tier}${version}`;
      if (!written.has(hash)) written.set(hash, [`${name}-${level}.glb`, bytes]);
      files[tier].push({ path: `${folder}/${written.get(hash)[0]}`, bytes: bytes.length, sha256: hash, triangles });
    }
  }
  // Landmarks stand at `at` (world metres, x east, z south), turned `heading` degrees about the up axis.
  const place = spec.at && { ...toLonLat(...spec.at), yaw: spec.heading ?? 0, replaces: spec.replaces ?? [] };
  const entry = { code, kind: spec.kind, name: spec.name, files, size: bases[0].size, place, source: spec.source };
  assetEntry.parse(entry);

  const out = path.join(assets, folder);
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(registry, { recursive: true });
  // New files first, then the entry that names them, then the stale ones: a failure half way loses nothing.
  const put = (file, data) => {
    fs.writeFileSync(`${file}.tmp`, data);
    // Windows will not replace a file that a running viewer is reading at that moment: try again for two seconds.
    for (let left = 20; ; left--)
      try {
        return fs.renameSync(`${file}.tmp`, file);
      } catch (e) {
        if (e.code !== 'EPERM' || !left) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      }
  };
  const names = new Set();
  // Only what this numbering wrote before is ever removed.
  const stale = spec.files ? new RegExp(`^(low|mid|high)v${spec.files}-\\d\\.glb$`) : /^(low|mid|high|solid2)-\d\.glb$/;
  for (const [name, bytes] of written.values()) {
    put(path.join(out, name), bytes);
    names.add(name);
  }
  put(path.join(registry, `${code}.json`), json(entry));
  for (const file of fs.readdirSync(out)) if (stale.test(file) && !names.has(file)) fs.rmSync(path.join(out, file));
  return entry;
}
