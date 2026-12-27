// The National Bank tower, 100 m: a glass shaft with a white spine and a stepped crown over a low base.
import { offset } from '../plan.mjs';
import { glassTower } from './skyline.mjs';

const WHITE = '#dfe2e2';
const GLASS = '#45708a';
const STONE = '#c3bcae';

export default function nbu(k, level, { outline }) {
  k.prism(offset(outline, 5), 0, 9, STONE);
  k.prism(offset(outline, 5.6), 9, 1, WHITE);
  glassTower(k, outline, 90, { glass: GLASS, every: [8, 22, 0][level], rib: level ? 0 : 5 });
  k.prism(offset(outline, -5), 91.4, 5, GLASS);
  k.prism(offset(outline, -5.5), 96.4, 1, WHITE);
  const front = Math.max(...outline.map(([, z]) => z));
  k.box(7, 100, 3, WHITE, [0, 0, front - 0.5]);
  if (level === 0) k.cylinder(0.25, 0.4, 9, 6, WHITE, [0, 97.4, 0]);
}
