// Hedges and bushes: leaf cards over the surface of a box or a ball, around a dense core. Level 1 has a few large ones.
import { Vector3 } from 'three';
import { atlas, builder, random } from '../plants.mjs';

const GREEN = ['#3f6a2a', '#4e7c31', '#35592a'];

/** Metres: [length, height, width]. */
export const SHRUBS = {
  clipped: { size: [2, 0.8, 0.6], box: true, card: 0.3, leaf: { colours: GREEN, leaves: 420, size: 34 } },
  ball: { size: [0.9, 0.85, 0.9], card: 0.3, leaf: { colours: GREEN, leaves: 420, size: 34 } },
  loose: {
    size: [1.5, 1.2, 1.4],
    ragged: true,
    card: 0.5,
    leaf: { colours: ['#557d33', '#6b9340', '#47692d'], leaves: 190, size: 52 },
  },
  bloom: {
    size: [1.2, 1, 1.2],
    card: 0.42,
    leaf: { colours: GREEN, leaves: 260, size: 44, flowers: [['#e0608a', 90, 40]] },
  },
};
const UP = new Vector3(0, 1, 0);

export default async function make(_, level, { shrub }) {
  const kind = SHRUBS[shrub];
  if (!kind) throw new Error(`no shrub "${shrub}"`);
  const rnd = random(`${shrub}${level}`);
  const [length, height, width] = kind.size;
  const [x, y, z] = [length / 2, height / 2, width / 2];
  const mesh = builder();
  const inside = [0.2, 0.2, 0.55, 0.55];
  if (kind.box) {
    const [cx, cy, cz] = [x * 0.93, height * 0.92, z * 0.85];
    const side = new Vector3(0, cy / 2, 0);
    for (const s of [-1, 1]) {
      mesh.card(new Vector3(0, cy / 2, s * cz), new Vector3(s * cx, 0, 0), side, new Vector3(0, 0.3, s), inside);
      mesh.card(new Vector3(s * cx, cy / 2, 0), new Vector3(0, 0, -s * cz), side, new Vector3(s, 0.3, 0), inside);
    }
    mesh.card(new Vector3(0, cy, 0), new Vector3(cx, 0, 0), new Vector3(0, 0, -cz), UP, inside);
  } else
    for (let i = 0; i < (kind.ragged && !level ? 0 : 3); i++) {
      const angle = (i * Math.PI) / 3;
      const right = new Vector3(Math.cos(angle) * x, 0, Math.sin(angle) * z).multiplyScalar(0.85);
      mesh.card(new Vector3(0, y * 0.92, 0), right, new Vector3(0, y * 0.92, 0), UP);
    }

  const cards = level ? 20 : 165;
  const half = (kind.card * (level ? 2.1 : 1)) / 2;
  for (let i = 0; i < cards; i++) {
    let at;
    let out;
    if (kind.box) {
      // A face chosen by its area (two long sides, two ends, the top), then a point on it.
      const areas = [length * height, length * height, width * height, width * height, length * width];
      let pick = rnd(
        0,
        areas.reduce((a, b) => a + b),
      );
      const face = areas.findIndex((a) => {
        pick -= a;
        return pick < 0;
      });
      at = new Vector3(rnd(-x, x), rnd(0, height), rnd(-z, z));
      out = [new Vector3(0, 0, 1), new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(-1, 0, 0), UP][face];
      if (face < 2) at.z = out.z * z;
      else if (face < 4) at.x = out.x * x;
      else at.y = height;
      out = out.clone();
      at.addScaledVector(out, -half * 0.25);
    } else {
      out = new Vector3(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).normalize();
      const r = rnd(0.75, 0.95) * (kind.ragged ? rnd(0.75, 1.3) : 1);
      at = new Vector3(out.x * x * r, y + out.y * y * r, out.z * z * r);
    }
    const face = out
      .clone()
      .add(new Vector3(rnd(-0.5, 0.5), rnd(-0.5, 0.5), rnd(-0.5, 0.5)))
      .normalize();
    const right = UP.clone().cross(face);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize().applyAxisAngle(face, rnd(-0.8, 0.8));
    const up = face.clone().cross(right);
    // Leaves never go under the ground: the lowest corner of the tilted card stays above it.
    at.y = Math.max(at.y, half * (Math.abs(right.y) + Math.abs(up.y)));
    mesh.card(at, right.multiplyScalar(half), up.multiplyScalar(half), out.addScaledVector(UP, 0.5).normalize());
  }
  return mesh.document((await atlas({ shape: 'oval', ...kind.leaf }, '#5b4a3c', random(shrub))).picture);
}
