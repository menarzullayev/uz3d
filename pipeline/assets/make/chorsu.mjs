// The great dome of Chorsu bazaar: a low ribbed turquoise cap on a ring of white pointed arches over glass.
import * as THREE from 'three';
import { arch, GOLD } from '../oriental.mjs';

const WHITE = '#e9e6dc';
const GLASS = '#3f5f70';
const STONE = '#b9ae9c';
const TILES = ['#2f9ea6', '#63b9b4'];

export default function chorsu(k, level, { radius }) {
  const bays = 24;
  const round = [48, 48, 16][level];
  const base = 9;
  const rise = 21;
  k.cylinder(radius + 1.5, radius + 1.5, 0.8, round, STONE);
  // Both walls of glass and drum are open: the bazaar's inside (chorsu-inside.mjs) is seen from within them.
  const open = (r, high, colour, at) =>
    k.add(new THREE.CylinderGeometry(r, r, high, round, 1, true).translate(0, high / 2, 0), colour, at);
  open(radius - 2.4, base + 0.4, GLASS);
  // The hood over every bay, and the piers between them.
  if (level < 2) {
    const width = 2 * radius * Math.sin(Math.PI / bays);
    for (let i = 0; i < bays; i++) {
      const a = (i / bays) * Math.PI * 2;
      const [sin, cos] = [Math.sin(a), Math.cos(a)];
      const points = arch(width, 3.5, base + 2, [5, 2][level]).map(([x, y]) => [
        sin * radius + cos * x,
        y,
        cos * radius - sin * x,
      ]);
      k.tube(
        points,
        points.map(() => 0.75),
        [5, 3][level],
        WHITE,
      );
      const half = a + Math.PI / bays;
      k.box(1.6, 3.8, 4, WHITE, [Math.sin(half) * (radius - 1.4), 0, Math.cos(half) * (radius - 1.4)], [0, half, 0]);
    }
  }
  open(radius - 1, 1, WHITE, [0, base, 0]);
  // Under the drum, out from the glass: without it one looks up through the gap into the dome.
  k.add(new THREE.RingGeometry(radius - 2.4, radius - 1, round), WHITE, [0, base, 0], [Math.PI / 2, 0, 0]);
  k.add(new THREE.RingGeometry(radius - 1.3, radius - 1, round), WHITE, [0, base + 1, 0], [-Math.PI / 2, 0, 0]);
  const rings = [10, 6, 4][level];
  const profile = Array.from({ length: rings + 1 }, (_, i) => {
    const phi = (i / rings) * (Math.PI / 2);
    return new THREE.Vector2((radius - 1.2) * Math.cos(phi), base + 0.8 + rise * Math.sin(phi));
  });
  if (level === 2) k.add(new THREE.LatheGeometry(profile, round), TILES[0]);
  else
    for (let i = 0; i < bays; i++)
      k.add(new THREE.LatheGeometry(profile, 2, (i / bays) * Math.PI * 2, (Math.PI * 2) / bays), TILES[i % 2]);
  // Ribs on the seams between the panels.
  for (let i = 0; i < (level < 2 ? bays : 0); i += level + 1) {
    const a = (i / bays) * Math.PI * 2;
    k.tube(
      profile.slice(0, -1).map((p) => [Math.sin(a) * (p.x + 0.1), p.y, Math.cos(a) * (p.x + 0.1)]),
      profile.slice(0, -1).map(() => 0.35),
      [4, 3][level],
      WHITE,
    );
  }
  const top = base + 0.8 + rise;
  k.cylinder(3.6, 4.4, 2.8, [16, 8, 6][level], WHITE, [0, top - 0.6, 0]);
  k.cylinder(0.3, 3.8, 2.6, [16, 8, 6][level], TILES[0], [0, top + 2.2, 0]);
  if (level === 0) k.cylinder(0.08, 0.2, 3, 4, GOLD, [0, top + 4.6, 0]);
}
