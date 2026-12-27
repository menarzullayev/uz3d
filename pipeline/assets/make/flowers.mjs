// Flower beds, 1.2 x 1.2 m: every plant is two crossed pictures of its side and one of its bloom seen from above.
// Atlas, 1024 px: the side view (384 x 768), then the bloom and a mat of leaves (384 x 384 each) to its right.
import sharp from 'sharp';
import { Vector3 } from 'three';
import { builder, cluster, random } from '../plants.mjs';

const BEDS = {
  rose: { height: 0.5, bloom: '#c4233c', heart: '#8e1228', petals: 14, heads: 3 },
  tulip: { height: 0.36, bloom: '#e8412c', heart: '#f2b01e', petals: 6, heads: 1 },
  petunia: { height: 0.22, bloom: '#9a4bb5', heart: '#f4e6f7', petals: 5, heads: 4 },
  velvet: { height: 0.27, bloom: '#f08a12', heart: '#b4530a', petals: 24, heads: 3 },
};
const SIDE = [0, 0, 0.375, 0.75];
const TOP = [0.375, 0, 0.75, 0.375];
const MAT = [0.375, 0.375, 0.75, 0.75];

/** A bloom of `r` pixels seen from above. */
const head = ({ bloom, heart, petals }, x, y, r) => {
  const leaf = (i) =>
    `<ellipse cx="${x}" cy="${y - r * 0.55}" rx="${r * Math.min(0.5, 2.6 / petals + 0.08)}" ry="${r * 0.45}" fill="${bloom}" stroke="${heart}" stroke-width="${r * 0.02}" transform="rotate(${(i * 360) / petals} ${x} ${y})"/>`;
  return `${Array.from({ length: petals }, (_, i) => leaf(i)).join('')}<circle cx="${x}" cy="${y}" r="${r * 0.24}" fill="${heart}"/>`;
};

async function picture(kind, rnd) {
  const parts = [];
  const apart = Math.min(95, 188 / (kind.heads - 1)); // the side view is 384 px wide
  // Stems with leaves, then the blooms on top of them: the tallest in the middle.
  for (let i = 0; i < kind.heads; i++) {
    const x = 192 + (i - (kind.heads - 1) / 2) * apart + rnd(-20, 20);
    const y = i === Math.floor(kind.heads / 2) ? 105 : rnd(150, 300);
    parts.push(`<path d="M192,768 Q${x},560 ${x},${y}" stroke="#3f6b2a" stroke-width="16" fill="none"/>`);
    parts.push(head(kind, x, y, kind.heads === 1 ? 110 : 78));
  }
  for (let i = 0; i < 16; i++) {
    const x = rnd(90, 294);
    const y = rnd(400, 740);
    parts.push(
      `<ellipse cx="${x}" cy="${y}" rx="28" ry="72" fill="${i % 2 ? '#4e7f30' : '#3f6b2a'}" transform="rotate(${rnd(-60, 60)} ${x} ${y})"/>`,
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${parts.join('')}<g transform="translate(384 0)">${head(kind, 192, 192, 180)}</g></svg>`;
  const mat = await cluster({ shape: 'oval', colours: ['#3f6b2a', '#4e7f30'], leaves: 150, size: 34 }, rnd, 384);
  return sharp(Buffer.from(svg))
    .composite([{ input: mat, left: 384, top: 384 }])
    .png()
    .toBuffer();
}

export default async function make(_, level, { bed }) {
  const kind = BEDS[bed];
  if (!kind) throw new Error(`no flower bed "${bed}"`);
  const rnd = random(`${bed}${level}`);
  const mesh = builder();
  const up = new Vector3(0, 1, 0);
  const flat = (at, size, turn, uv) =>
    mesh.card(
      at,
      new Vector3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(size),
      new Vector3(Math.sin(turn), 0, -Math.cos(turn)).multiplyScalar(size),
      up,
      uv,
    );
  if (level) flat(new Vector3(0, 0.05, 0), 0.6, 0, MAT);
  else
    for (let i = 0; i < 16; i++)
      flat(
        new Vector3((i % 4) * 0.3 - 0.45, 0.03 + rnd(0, 0.03), Math.floor(i / 4) * 0.3 - 0.45),
        0.21,
        rnd(0, 6),
        MAT,
      );

  // Plants stand on a jittered grid, so that the bed has no holes and no heaps.
  const columns = level ? 4 : 8;
  const count = level ? 14 : 60;
  const rows = Math.ceil(count / columns);
  const grow = level ? 1.6 : 1;
  for (let i = 0; i < count; i++) {
    const x = ((i % columns) + 0.5 + rnd(-0.3, 0.3)) * (1.1 / columns) - 0.55;
    const z = (Math.floor(i / columns) + 0.5 + rnd(-0.3, 0.3)) * (1.1 / rows) - 0.55;
    const tall = kind.height * rnd(0.8, 1.15);
    const turn = rnd(0, Math.PI);
    for (const angle of level ? [turn] : [turn, turn + Math.PI / 2]) {
      const right = new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(tall * 0.25 * grow);
      const normal = new Vector3(-Math.sin(angle) * 0.4, 1, Math.cos(angle) * 0.4).normalize();
      mesh.card(new Vector3(x, tall / 2, z), right, new Vector3(0, tall / 2, 0), normal, SIDE);
    }
    flat(new Vector3(x, tall * 0.84, z), Math.min(0.09, tall * 0.22) * grow, rnd(0, 6), TOP);
  }
  return mesh.document(await picture(kind, random(bed)));
}
