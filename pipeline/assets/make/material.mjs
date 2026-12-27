// Surfaces that repeat: one square of `metres` x `metres` facing up, carrying the picture and its normal map.
// This maker repaints photographs from the source folder; koshin.mjs, glass.mjs and atlas.mjs draw with its helpers.
import fs from 'node:fs';
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';

/** The glTF document of one tile. `glow` is a night picture: it is stored, but its strength starts at zero. */
export function tile({ metres, colour, normal, glow, roughness = 0.85, extras }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const picture = (name, image) =>
    doc
      .createTexture(name)
      .setImage(image)
      .setMimeType(image[0] === 0x89 ? 'image/png' : 'image/jpeg');
  const material = doc
    .createMaterial('surface')
    .setBaseColorTexture(picture('colour', colour))
    .setMetallicFactor(0)
    .setRoughnessFactor(roughness);
  if (normal) material.setNormalTexture(picture('normal', normal));
  if (glow) material.setEmissiveTexture(picture('glow', glow)).setEmissiveFactor([0, 0, 0]);
  if (extras) material.setExtras(extras);
  const half = metres / 2;
  const primitive = doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute(
      'POSITION',
      accessor('VEC3', new Float32Array([-half, 0, half, half, 0, half, half, 0, -half, -half, 0, -half])),
    )
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array([0, 1, 1, 1, 1, 0, 0, 0])))
    .setIndices(accessor('SCALAR', new Uint32Array([0, 1, 2, 0, 2, 3])));
  doc.createScene().addChild(doc.createNode('tile').setMesh(doc.createMesh('tile').addPrimitive(primitive)));
  return doc;
}

/** A photograph repainted: its light and shade stay, its colour becomes `hex`. */
export async function repaint(image, hex) {
  const to = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const { data, info } = await sharp(image).greyscale().extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (const v of data) sum += v;
  const mean = sum / data.length;
  const out = Buffer.alloc(data.length * 3);
  for (let i = 0; i < data.length; i++)
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(255, (to[c] * data[i]) / mean);
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
}

/** Normal map (OpenGL convention) of a grey height picture that repeats on all sides; `depth` is the slope. */
export async function bumps(height, depth) {
  const { data, info } = await sharp(height)
    .greyscale()
    .blur(2)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const at = (x, y) => data[((y + h) % h) * w + ((x + w) % w)] / 255;
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = [(at(x - 1, y) - at(x + 1, y)) * depth, (at(x, y + 1) - at(x, y - 1)) * depth, 1];
      const length = Math.hypot(...n);
      for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = Math.round((n[c] / length) * 127.5 + 127.5);
    }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

/** The colour picture of a photographed material, repainted if its spec asks for it. */
export async function colourOf(spec, assets) {
  const image = fs.readFileSync(path.join(assets, spec.maps.color));
  return spec.recolour ? repaint(image, spec.recolour) : image;
}

export default async function make(_, _level, spec, assets) {
  return tile({
    metres: spec.metres,
    roughness: spec.roughness,
    colour: await colourOf(spec, assets),
    normal: fs.readFileSync(path.join(assets, spec.maps.normal)),
  });
}
