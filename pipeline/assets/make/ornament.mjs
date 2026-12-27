// National ornament drawn by rule, each a 1 m (or so) square that repeats on all sides:
//   girih   straps of stars, by the "polygons in contact" method: from the middle of every side of a tiling two rays
//           go in at `angle` to the side, and each stops where it meets the ray from the next side
//   islimi  scrolling stems with leaves and flowers
//   panjara the girih lines as a wooden lattice over the dark of a room
//   adras   ikat silk: stripes and figures whose edges feather along the warp
// Painted as glaze, carved plaster (ganch) or wood: the palette says which, the lines stay.
import sharp from 'sharp';
import MATERIALS from '../specs/materials.json' with { type: 'json' };
import { bumps, tile } from './material.mjs';

const SIZE = 1024;

export const PALETTES = {
  cobalt: { ground: '#1d3c8c', star: '#1f9fa0', heart: '#caa04a', strap: '#efe9da' },
  sand: { ground: '#c3a57c', star: '#1d3c8c', heart: '#efe9da', strap: '#5b3b26' },
  brick: { ground: '#9a4f36', star: '#c3a57c', heart: '#1f9fa0', strap: '#efe9da' },
  ganch: { ground: '#a2957c', star: '#d6ccb6', heart: '#e2dac8', strap: '#efe8da' },
  wood: { ground: '#1c120c', star: '#1c120c', heart: '#1c120c', strap: '#8a5a32' },
  // The carved skin of a wooden column (ustun.mjs).
  carved: { ground: '#6b4226', star: '#8a5a32', heart: '#a5713f', strap: '#b9854f' },
  // Gold lines on painted iron (gates.mjs).
  iron: { ground: '#27566b', star: '#27566b', heart: '#2f7f8c', strap: '#d8c48a' },
  // Colours of single halls: the same lines in their own stone, glaze or wood.
  ivory: { ground: '#efe6cf', star: '#e2d3ab', heart: '#8c1f2b', strap: '#c49a3f' },
  mirror: { ground: '#9fb2b8', star: '#f4f2ea', heart: '#c9d6da', strap: '#ffffff' },
  khiva: { ground: '#17567a', star: '#2f9ea6', heart: '#d4a84a', strap: '#e9f4f2' },
  alabaster: { ground: '#a5a29a', star: '#d8d6cf', heart: '#b8964e', strap: '#f4f3ee' },
  window: { ground: '#fff6df', star: '#fff6df', heart: '#fff6df', strap: '#5a3822' },
  silk: ['#8c1c2b', '#e7b93c', '#f2ead8', '#2c6b4f', '#5a2a6b', '#1f4f8c'],
  silkDark: ['#161b3d', '#b8323a', '#efe3c6', '#d98a2b', '#1d6f74', '#161b3d'],
};

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const path = (points) => `M${points.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join(' L')} Z`;

/** The star inside one convex polygon whose corners run counter-clockwise (y down or up alike). */
export function hankin(corners, angle) {
  const n = corners.length;
  const centre = corners.reduce((c, p) => add(c, p, 1 / n), [0, 0]);
  const sides = corners.map((from, i) => {
    const to = corners[(i + 1) % n];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const along = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const mid = add(from, along, length / 2);
    let inward = [-along[1], along[0]];
    if (inward[0] * (centre[0] - mid[0]) + inward[1] * (centre[1] - mid[1]) < 0) inward = [along[1], -along[0]];
    return { mid, along, inward };
  });
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return sides.flatMap((side, i) => {
    const next = sides[(i + 1) % n];
    const a = add([side.along[0] * cos, side.along[1] * cos], side.inward, sin);
    const b = add([-next.along[0] * cos, -next.along[1] * cos], next.inward, sin);
    const gap = add(next.mid, side.mid, -1);
    const t = (gap[0] * b[1] - gap[1] * b[0]) / (a[0] * b[1] - a[1] * b[0]);
    return [side.mid, add(side.mid, a, t)];
  });
}

/** The polygons of a periodic tiling over the picture and a ring round it: `cells` of it across. */
export function tiling(kind, cells) {
  const size = SIZE / cells;
  const polygons = [];
  for (let i = -1; i <= cells; i++)
    for (let j = -1; j <= cells; j++) {
      const [x, y] = [i * size, j * size];
      if (kind === 'square') {
        polygons.push([
          [x, y],
          [x + size, y],
          [x + size, y + size],
          [x, y + size],
        ]);
        continue;
      }
      // Octagons and, at every corner of the grid, the small square standing on its point between four of them.
      const side = size / (1 + Math.SQRT2);
      const cut = side / Math.SQRT2;
      polygons.push([
        [x + cut, y],
        [x + size - cut, y],
        [x + size, y + cut],
        [x + size, y + size - cut],
        [x + size - cut, y + size],
        [x + cut, y + size],
        [x, y + size - cut],
        [x, y + cut],
      ]);
      polygons.push([
        [x, y - cut],
        [x + cut, y],
        [x, y + cut],
        [x - cut, y],
      ]);
    }
  return polygons;
}

function girih({ tiling: kind, cells, angle, strap }, colours) {
  const stars = tiling(kind, cells).map((corners) => path(hankin(corners, angle)));
  const width = strap * (SIZE / cells);
  const hearts = tiling(kind, cells)
    .filter((c) => c.length === 8 || kind === 'square')
    .map((corners) => {
      const centre = corners.reduce((c, p) => add(c, p, 1 / corners.length), [0, 0]);
      return `<circle cx="${centre[0].toFixed(1)}" cy="${centre[1].toFixed(1)}" r="${(SIZE / cells / 9).toFixed(1)}" fill="${colours.heart}" stroke="${colours.strap}" stroke-width="${width / 2}"/>`;
    });
  return `<rect width="${SIZE}" height="${SIZE}" fill="${colours.ground}"/>
<path d="${stars.join('')}" fill="${colours.star}" stroke="${colours.strap}" stroke-width="${width}" stroke-linejoin="round"/>${hearts.join('')}`;
}

/** Stems that wave across and roll into scrolls, one way in one cell and the other way in the next. */
function islimi({ cells }, colours) {
  // The scrolls turn the other way in the next cell, so an odd number would not repeat.
  if (cells % 2) throw new Error(`islimi needs an even number of cells, not ${cells}`);
  const size = SIZE / cells;
  const out = [`<rect width="${SIZE}" height="${SIZE}" fill="${colours.ground}"/>`];
  const stem = (points, width) =>
    `<path d="${path(points).slice(0, -2)}" fill="none" stroke="${colours.strap}" stroke-width="${width}" stroke-linecap="round"/>`;
  const leaf = ([x, y], turn, long, fill = colours.star) =>
    `<path d="M0 0 Q${long * 0.45} ${-long * 0.42} ${long} 0 Q${long * 0.45} ${long * 0.2} 0 0 Z" fill="${fill}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((turn * 180) / Math.PI).toFixed(1)})"/>`;
  const dot = ([x, y], r, fill) =>
    `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}"/>`;
  const flower = (at, long, petals) =>
    Array.from({ length: petals }, (_, k) => leaf(at, (k * Math.PI * 2) / petals, long, colours.heart)).join('') +
    dot(at, long * 0.28, colours.strap);
  for (let i = -1; i <= cells; i++)
    for (let j = -1; j <= cells; j++) {
      const way = (((i + j) % 2) + 2) % 2 ? -1 : 1;
      const centre = [(i + 0.5) * size, (j + 0.5) * size];
      const roll = Array.from({ length: 49 }, (_, k) => {
        const t = k / 48;
        const a = Math.PI / 2 + way * t * Math.PI * 2.6;
        const r = size * 0.4 * (1 - 0.62 * t);
        return [centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r];
      });
      out.push(stem(roll, size * 0.05));
      // Leaves stop before the inner turn: two inside one ring read as eyes.
      for (let k = 3; k < 28; k += 6) {
        const [from, to] = [roll[k], roll[k + 1]];
        const heading = Math.atan2(to[1] - from[1], to[0] - from[0]);
        const side = k % 12 === 3 ? 1 : -1;
        out.push(leaf(from, heading - side * way * 1.1, size * 0.27 * (1 - k / 90)));
      }
      // The waving stem that joins the scrolls of one row.
      const wave = Array.from({ length: 25 }, (_, k) => [
        i * size + (k / 24) * size,
        (j + 1) * size + Math.cos((k / 24) * Math.PI * 2) * size * 0.08 - size * 0.02,
      ]);
      out.push(stem(wave, size * 0.035));
      out.push(flower(roll.at(-1), size * 0.22, 8));
      // A small flower where four scrolls leave a gap.
      out.push(flower([i * size, j * size + size * 0.04], size * 0.11, 6));
    }
  return out.join('');
}

/** Stripes along the warp with a figure in every second one. */
function adras(_, colours) {
  const [a, b, c, d, e, f] = colours;
  const out = [`<rect width="${SIZE}" height="${SIZE}" fill="${a}"/>`];
  const diamond = (x, y, w, h, fill) =>
    `<path d="${path([
      [x, y - h],
      [x + w, y],
      [x, y + h],
      [x - w, y],
    ])}" fill="${fill}"/>`;
  // Half the picture across, then the same again.
  for (const offset of [0, SIZE / 2]) {
    for (const [x, w, fill] of [
      [0, 40, c],
      [40, 24, d],
      [64, 208, b],
      [272, 24, d],
      [296, 40, c],
      [430, 36, e],
    ])
      out.push(`<rect x="${offset + x}" y="0" width="${w}" height="${SIZE}" fill="${fill}"/>`);
    for (let k = -1; k <= 4; k++) {
      const y = k * 256 + 128;
      const x = offset + 168;
      out.push(diamond(x, y, 96, 118, a), diamond(x, y, 60, 74, c), diamond(x, y, 30, 36, d));
      out.push(diamond(offset + 383, y + 128, 40, 100, f), diamond(offset + 383, y + 128, 18, 48, b));
    }
  }
  return out.join('');
}

const DRAW = { girih, islimi, panjara: girih, adras };

/** A number in -1..1 that is the same for the same thread. */
const jitter = (n) => (Math.sin(n * 127.1) * 43758.5453) % 1;

/** Ikat: each bundle of warp threads slid a little along itself, round the picture. */
async function feather(image) {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const out = Buffer.alloc(data.length);
  for (let x = 0; x < width; x++) {
    const slide = Math.round(jitter(Math.floor(x / 4) + 1) * 16 + jitter(x + 7) * 5);
    for (let y = 0; y < height; y++) {
      const from = (((y + slide) % height) + height) % height;
      data.copy(out, (y * width + x) * channels, (from * width + x) * channels, (from * width + x + 1) * channels);
    }
  }
  return sharp(out, { raw: { width, height, channels } }).png().toBuffer();
}

const render = (shapes) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${shapes}</svg>`))
    .removeAlpha()
    .png()
    .toBuffer();

/**
 * A library material as an SVG paint for the painted sheet of a hall, `tile` px to a repeat: put the result in
 * <defs> and fill with url(#id). `over` changes its spec, mostly the palette.
 */
export async function paint(id, code, tile, over) {
  const { colour } = await ornament({ ...MATERIALS[code], ...over });
  const png = await sharp(colour).resize(tile, tile).png().toBuffer();
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${tile}" height="${tile}"><image width="${tile}" height="${tile}" href="data:image/png;base64,${png.toString('base64')}"/></pattern>`;
}

/** The colour picture of an ornament, and for carved or laid ones the height its relief follows. */
export async function ornament(spec) {
  const { pattern, palette } = spec;
  const draw = DRAW[pattern];
  const colours = PALETTES[palette];
  if (!draw || !colours) throw new Error(`no ornament "${pattern}" in "${palette}"`);
  const painted = await render(draw(spec, colours));
  if (pattern === 'adras') return { colour: await feather(painted) };
  // Height: the straps stand highest, what lies inside the stars lower, the ground lowest.
  const height = { ground: '#202020', star: '#707070', heart: '#a0a0a0', strap: '#ffffff' };
  if (pattern === 'panjara') Object.assign(height, { star: '#202020', heart: '#202020' });
  return { colour: painted, height: await render(draw(spec, height)) };
}

export default async function make(_, _level, spec) {
  const { colour, height } = await ornament(spec);
  return tile({
    metres: spec.metres,
    roughness: spec.roughness ?? 0.6,
    colour,
    normal: height && (await bumps(height, spec.depth ?? 2.5)),
  });
}
