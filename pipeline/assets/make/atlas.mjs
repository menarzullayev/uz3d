// Several materials in one picture, so that walls or ground of many kinds can be drawn in one call. Cells go left to
// right, top to bottom. Each cell has a margin that continues the picture, so that filtering never reads the neighbour.
// The material's extras name the cells and give their size:
//   uv = (cell + inset + fract(metres / size) * (1 - 2 * inset)) / [columns, rows]
// Sample with the gradients of the unwrapped metres (textureGrad), or the wrap shows as a thin line.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { colourOf, tile } from './material.mjs';

const CELL = 512;
const COLUMNS = 4;
const GUTTER = 16;

export default async function make(_, _level, { cells }, assets) {
  const all = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../specs/materials.json'), 'utf8'));
  const rows = Math.ceil(cells.length / COLUMNS);
  const [colours, normals] = [[], []];
  for (const [i, code] of cells.entries()) {
    const spec = all[code];
    if (!spec?.maps) throw new Error(`atlas: ${code} is not a photographed material`);
    const at = { left: (i % COLUMNS) * CELL, top: Math.floor(i / COLUMNS) * CELL };
    const inner = CELL - 2 * GUTTER;
    const margin = { top: GUTTER, bottom: GUTTER, left: GUTTER, right: GUTTER, extendWith: 'repeat' };
    const fit = (image) => sharp(image).resize(inner, inner).removeAlpha().extend(margin).png().toBuffer();
    colours.push({ input: await fit(await colourOf(spec, assets)), ...at });
    normals.push({ input: await fit(fs.readFileSync(path.join(assets, spec.maps.normal))), ...at });
  }
  const sheet = (layers) =>
    sharp({ create: { width: CELL * COLUMNS, height: CELL * rows, channels: 3, background: '#808080' } })
      .composite(layers)
      .png()
      .toBuffer();
  return tile({
    metres: 4,
    colour: await sheet(colours),
    normal: await sheet(normals),
    extras: { cells, columns: COLUMNS, rows, inset: GUTTER / CELL, metres: cells.map((code) => all[code].metres) },
  });
}
