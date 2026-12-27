// The Independence monument: a red granite stele carrying a gilded globe with Uzbekistan on it, and in front of it a
// seated mother with her child. Faces +z; the registry's heading turns it towards the square's arch.
import * as THREE from 'three';
import { seated } from '../figures.mjs';

const GRANITE = '#7f3f38';
const STEP = '#a8a39a';
const GOLD = '#c99a3d';
const LAND = '#f0cf6a';
const BRONZE = '#8b8d86';
const SHADE = '#74766f';
const EMBLEM = '#e8e2cf';

const GLOBE = { y: 14.6, r: 2.3 };

export default function globe(k, level) {
  const sides = [16, 8, 4][level];
  const square = (w, y, h, colour) => k.box(w, h, w, colour, [0, y, 0]);
  square(9, 0, 0.5, STEP);
  square(7, 0.5, 0.5, STEP);
  square(4, 1, 0.8, GRANITE);
  // The stele narrows towards the top.
  k.cylinder(1.35, 1.75, 9.6, 4, GRANITE, [0, 1.8, 0], [0, Math.PI / 4, 0]);
  square(2.3, 11.4, 0.45, GRANITE);
  k.cylinder(0.4, 0.75, 0.55, sides, GOLD, [0, 11.85, 0]);
  k.add(new THREE.SphereGeometry(GLOBE.r, sides * 2, sides), GOLD, [0, GLOBE.y, 0]);
  // Mother and child on their own block in front of the stele.
  k.box(2.4, 1.3, 1.8, GRANITE, [0, 1, 2.6]);
  seated(k, [0, 2.3, 2.4], { scale: 1.5, sides: level ? 5 : 10, colour: BRONZE, shade: SHADE, child: level < 2 });
  if (level > 1) return;
  // The state emblem on the face of the stele, and the equator.
  const disc = (r, colour, out) =>
    k.face(
      Array.from({ length: level ? 8 : 24 }, (_, i) => {
        const a = (i / (level ? 8 : 24)) * Math.PI * 2;
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
      colour,
      // The face leans back with the taper of the stele: 0.4 m over 9.6 m, divided by the square root of two.
      [0, 8.8, 1.75 / Math.SQRT2 - (8.8 - 1.8) * (0.4 / 9.6 / Math.SQRT2) + out],
      [-Math.atan(0.4 / 9.6 / Math.SQRT2), 0, 0],
    );
  disc(0.75, EMBLEM, 0.015);
  disc(0.45, GOLD, 0.03);
  const ring = (radius, y) =>
    k.add(new THREE.TorusGeometry(radius, 0.035, 3, level ? 16 : 48).rotateX(Math.PI / 2), LAND, [0, GLOBE.y + y, 0]);
  ring(GLOBE.r, 0);
  if (level > 0) return;
  // Parallels, meridians and the country's outline on the side that looks at the square.
  for (const y of [-1.5, -0.8, 0.8, 1.5]) ring(Math.sqrt(GLOBE.r ** 2 - y ** 2), y);
  for (let i = 0; i < 6; i++)
    k.add(new THREE.TorusGeometry(GLOBE.r, 0.025, 3, 48), LAND, [0, GLOBE.y, 0], [0, (i * Math.PI) / 6, 0]);
  const map = [
    [-1.3, -0.05],
    [-0.9, 0.55],
    [-0.35, 0.4],
    [0.05, 0.05],
    [0.45, 0.2],
    [0.75, 0.55],
    [0.95, 0.35],
    [1.35, 0.3],
    [0.95, 0.05],
    [0.55, -0.1],
    [0.45, -0.55],
    [0.15, -0.5],
    [-0.05, -0.25],
    [-0.55, 0],
  ];
  // Laid on the sphere: every point of the flat outline is pushed out to just above the skin.
  const flat = new THREE.ShapeGeometry(new THREE.Shape(map.map(([x, y]) => new THREE.Vector2(x, y))), 1);
  const p = flat.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), 0);
    v.z = Math.sqrt(GLOBE.r ** 2 - v.x ** 2 - v.y ** 2);
    v.multiplyScalar(1.04);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  flat.computeVertexNormals();
  k.add(flat, LAND, [0, GLOBE.y, 0]);
}
