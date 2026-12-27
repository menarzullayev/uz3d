// Several materials in one picture, so that walls or ground of many kinds can be drawn in one call. Cells go left to
// right, top to bottom; the material's extras name them and give their size, for uv = (cell + fract(metres / size)) / grid.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { colourOf, tile } from './material.mjs';

const CELL = 512;
const COLUMNS = 4;

export default async function make(_, _level, { cells }, assets) {
  const all = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../specs/materials.json'), 'utf8'));
  const rows = Math.ceil(cells.length / COLUMNS);
  const [colours, normals] = [[], []];
  for (const [i, code] of cells.entries()) {
    const spec = all[code];
    if (!spec?.maps) throw new Error(`atlas: ${code} is not a photographed material`);
    const at = { left: (i % COLUMNS) * CELL, top: Math.floor(i / COLUMNS) * CELL };
    const fit = (image) => sharp(image).resize(CELL, CELL).removeAlpha().png().toBuffer();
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
    extras: { cells, columns: COLUMNS, rows, metres: cells.map((code) => all[code].metres) },
  });
}
