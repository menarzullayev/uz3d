// Glass curtain wall, 6 x 6 m: four panes of 1.5 m in each of two storeys. A second picture holds the lit windows
// for the night; its strength is zero until the game raises it.
import sharp from 'sharp';
import { random } from '../plants.mjs';
import { tile } from './material.mjs';

const TINTS = {
  blue: ['#9fc4dd', '#3d6c92', '#22455f'],
  bronze: ['#cdbb9a', '#8a6f4e', '#4d3d2c'],
};
const LIT = ['#ffd58a', '#ffe9bd', '#f4c675', '#dbe8ff'];

const render = (shapes) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${shapes}</svg>`))
    .removeAlpha()
    .png()
    .toBuffer();

export default async function make(_, _level, { tint, metres }) {
  const [sky, middle, deep] = TINTS[tint] ?? [];
  if (!sky) throw new Error(`no glass tint "${tint}"`);
  const rnd = random(tint);
  const day = [
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="0.55" stop-color="${middle}"/><stop offset="1" stop-color="${deep}"/></linearGradient></defs>`,
    '<rect width="1024" height="1024" fill="#3a3f45"/>',
  ];
  const night = ['<rect width="1024" height="1024" fill="#000"/>'];
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 4; col++) {
      const [x, y] = [col * 256, row * 512];
      // The pane, the opaque band that hides the floor slab, and a soft reflection that differs from pane to pane.
      const pane = `x="${x + 5}" y="${y + 90}" width="246" height="416"`;
      day.push(
        `<rect ${pane} fill="url(#g)"/>`,
        `<rect x="${x + 5}" y="${y + 6}" width="246" height="78" fill="${deep}"/>`,
        `<polygon points="${x + rnd(20, 90)},${y + 90} ${x + rnd(110, 200)},${y + 90} ${x + rnd(30, 120)},${y + 506} ${x + 8},${y + 506}" fill="#fff" opacity="${rnd(0.03, 0.12).toFixed(2)}"/>`,
      );
      if (rnd() < 0.4)
        night.push(
          `<rect ${pane} fill="${LIT[Math.floor(rnd(0, LIT.length))]}" opacity="${rnd(0.55, 1).toFixed(2)}"/>`,
        );
    }
  return tile({ metres, roughness: 0.1, colour: await render(day.join('')), glow: await render(night.join('')) });
}
