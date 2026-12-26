/** A height grid in world metres: node (i, j) is at (x0 + i * step, z0 + j * step), rows go from north to south. */
import fs from 'node:fs';
import path from 'node:path';
import { type TileId, tileBounds } from '@uz3d/core';

export interface Grid {
  x0: number;
  z0: number;
  step: number;
  w: number;
  h: number;
  data: Float32Array;
}

/** Height between the nodes; outside the grid the edge goes on. */
export function sample(g: Grid, x: number, z: number): number {
  const fx = Math.min(g.w - 1, Math.max(0, (x - g.x0) / g.step));
  const fz = Math.min(g.h - 1, Math.max(0, (z - g.z0) / g.step));
  const i = Math.min(g.w - 2, Math.floor(fx));
  const j = Math.min(g.h - 2, Math.floor(fz));
  const u = fx - i;
  const v = fz - j;
  const k = j * g.w + i;
  return (
    (g.data[k] * (1 - u) + g.data[k + 1] * u) * (1 - v) + (g.data[k + g.w] * (1 - u) + g.data[k + g.w + 1] * u) * v
  );
}

/** The 17 x 17 ground heights of a tile of any level, row by row from its north-west corner. */
export function tileHeights(g: Grid, t: TileId): number[] {
  const { x, z, size } = tileBounds(t);
  const out: number[] = [];
  for (let j = 0; j <= 16; j++)
    for (let i = 0; i <= 16; i++) out.push(sample(g, x + (i * size) / 16, z + (j * size) / 16));
  return out;
}

/** `<name>.bin` holds the heights as 32 bit floats, little endian; `<name>.json` the rest and `meta`. */
export function saveGrid(dir: string, name: string, g: Grid, meta: Record<string, unknown> = {}) {
  const { data, ...head } = g;
  fs.writeFileSync(path.join(dir, `${name}.bin`), new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  fs.writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify({ ...head, ...meta }, null, 2)}\n`);
}

export function loadGrid(dir: string, name: string): Grid {
  const head = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  const data = new Float32Array(new Uint8Array(fs.readFileSync(path.join(dir, `${name}.bin`))).buffer);
  if (data.length !== head.w * head.h) throw new Error(`${name}.bin does not match ${name}.json`);
  return { x0: head.x0, z0: head.z0, step: head.step, w: head.w, h: head.h, data };
}
