// Glazed Timurid tiles, drawn by rule: 1 m squares that repeat on all sides. The same drawing in black and white
// gives the height for the normal map (the joints lie lower than the glaze).
import sharp from 'sharp';
import { bumps, tile } from './material.mjs';

const GLAZE = { cobalt: '#1d3c8c', turquoise: '#1f9fa0', white: '#efe9da', ochre: '#caa04a', buff: '#c3a57c' };

const poly = (points, fill, joint, width) =>
  `<polygon points="${points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${fill}" stroke="${joint}" stroke-width="${width}"/>`;
/** `n` points on a circle; with two radii they alternate and make a star. */
const star = (x, y, radii, n, turn = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = turn + (i * Math.PI * 2) / n;
    const r = radii[i % radii.length];
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });
const grid = (count, draw) =>
  Array.from({ length: count }, (_, i) => Array.from({ length: count }, (_, j) => draw(i, j)).join('')).join('');

/** Every pattern gets its colours and returns SVG shapes on a 1024 px square. */
const PATTERNS = {
  // Eight-pointed stars whose tips meet; what is left between them are the crosses.
  star: (c, joint) =>
    `<rect width="1024" height="1024" fill="${c.cobalt}"/>${grid(4, (i, j) => {
      const [x, y] = [i * 256 + 128, j * 256 + 128];
      // Two squares, one turned by 45 degrees: the inner corners lie at 0.765 of the radius.
      return (
        poly(star(x, y, [128, 98], 16), c.turquoise, joint, 9) +
        poly(star(x, y, [70, 38], 16), c.white, joint, 5) +
        poly(star(x, y, [30], 8), c.ochre, joint, 4)
      );
    })}`,
  // Bannoi: glazed and plain bricks laid so that the colours draw diamonds.
  bannoi: (c, joint) =>
    grid(16, (i, j) => {
      const d = Math.abs((i % 8) - 4) + Math.abs((j % 8) - 4);
      const fill = d === 4 ? c.turquoise : d < 2 || d > 6 ? c.cobalt : c.buff;
      return `<rect x="${i * 64}" y="${j * 64}" width="64" height="64" fill="${fill}" stroke="${joint}" stroke-width="6"/>`;
    }),
  // Eight-petalled flowers on cobalt, with turquoise diamonds where four squares meet.
  flower: (c, joint) =>
    `<rect width="1024" height="1024" fill="${c.cobalt}"/>${grid(2, (i, j) => {
      const [x, y] = [i * 512 + 256, j * 512 + 256];
      const petals = Array.from(
        { length: 8 },
        (_, k) =>
          `<ellipse cx="${x}" cy="${y - 130}" rx="50" ry="100" fill="${c.white}" stroke="${joint}" stroke-width="8" transform="rotate(${k * 45} ${x} ${y})"/>`,
      );
      return `${petals.join('')}<circle cx="${x}" cy="${y}" r="62" fill="${c.turquoise}" stroke="${joint}" stroke-width="8"/><circle cx="${x}" cy="${y}" r="24" fill="${c.ochre}"/>`;
    })}${grid(3, (i, j) => poly(star(i * 512, j * 512, [110], 4), c.turquoise, joint, 8))}`,
  // Octagons with a small square between every four of them.
  octagon: (c, joint) =>
    `<rect width="1024" height="1024" fill="${c.cobalt}"/>${grid(4, (i, j) => {
      const [x, y] = [i * 256 + 128, j * 256 + 128];
      return (
        poly(star(x, y, [138.5], 8, Math.PI / 8), c.turquoise, joint, 9) +
        poly(star(x, y, [80, 46], 8), c.cobalt, joint, 6) +
        poly(star(x, y, [34], 4, Math.PI / 4), c.ochre, joint, 5)
      );
    })}`,
};

const render = (shapes) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${shapes}</svg>`))
    .removeAlpha()
    .png()
    .toBuffer();

export default async function make(_, _level, { pattern, metres }) {
  const draw = PATTERNS[pattern];
  if (!draw) throw new Error(`no koshin pattern "${pattern}"`);
  const flat = Object.fromEntries(Object.keys(GLAZE).map((name) => [name, '#ffffff']));
  return tile({
    metres,
    roughness: 0.25,
    colour: await render(draw(GLAZE, '#d9d0bb')),
    normal: await bumps(await render(draw(flat, '#000000')), 3),
  });
}
