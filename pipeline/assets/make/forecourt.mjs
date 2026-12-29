// What stands before a front one drives up to and walks into: posts, lamps, benches, bushes, the taxis' rank, a clock
// and framed doors. Whatever stands on the ground reaches below the model's zero, so that no slope leaves it in the air.
import * as THREE from 'three';
import { block, patch } from './facade.mjs';

const SUNK = -0.8;
const METAL = '#5a6068';
const LAMP = '#fff2c9';

/** The terrain before a front: `grade` holds its height above zero every quarter of the front, 0, 8, 16, 24 m out. */
export function terrain(side, grade) {
  return (u, d) => {
    const i = Math.min(Math.max((u / side.length) * 4, 0), 4);
    const j = Math.min(Math.max(d / 8, 0), 3);
    const [a, b] = [Math.min(Math.floor(i), 3), Math.min(Math.floor(j), 2)];
    const [s, t] = [i - a, j - b];
    const row = (r) => grade[r][a] * (1 - s) + grade[r][a + 1] * s;
    return row(b) * (1 - t) + row(b + 1) * t;
  };
}

/** A post from below the ground to `high` above the terrain's `y`. */
export function post(k, side, u, d, y, high, radius, sides, colour) {
  k.cylinder(radius, radius, y + high - SUNK, sides, colour, side.at(u, SUNK, d));
}

export function bollard(k, side, u, d, y) {
  block(k, side, u, SUNK, 0.34, y + 0.7 - SUNK, 0.34, '#d9d6cf', d - 0.17);
  block(k, side, u, y + 0.7, 0.42, 0.12, 0.42, METAL, d - 0.21);
}

/** A street lamp: `globes` round lamps on arms, or one flat head over the road. */
export function lamp(k, side, u, d, y, globes) {
  post(k, side, u, d, y, 4.8, 0.09, 8, METAL);
  block(k, side, u, y, 0.45, 0.35, 0.45, METAL, d - 0.22);
  if (!globes) {
    block(k, side, u, y + 4.7, 0.16, 0.16, 1.3, METAL, d - 1.2);
    block(k, side, u, y + 4.55, 0.5, 0.18, 0.7, LAMP, d - 1.5);
    return;
  }
  block(k, side, u, y + 4.2, 1.5, 0.1, 0.1, METAL, d - 0.05);
  for (const [off, up] of [
    [-0.7, 4.45],
    [0, 4.95],
    [0.7, 4.45],
  ])
    k.add(new THREE.IcosahedronGeometry(0.22, 0), LAMP, side.at(u + off, y + up, d));
}

export function bench(k, side, u, d, y) {
  for (const off of [-0.9, 0.9]) block(k, side, u + off, SUNK, 0.12, y + 0.45 - SUNK, 0.5, METAL, d - 0.25);
  block(k, side, u, y + 0.45, 2.2, 0.08, 0.55, '#8b5a34', d - 0.27);
  block(k, side, u, y + 0.5, 2.2, 0.5, 0.08, '#8b5a34', d - 0.3);
}

/** A round bush in a stone tub. */
export function bush(k, side, u, d, y) {
  block(k, side, u, SUNK, 1, y + 0.45 - SUNK, 1, '#bdb5a6', d - 0.5);
  k.add(new THREE.IcosahedronGeometry(0.55, 1), '#3f6b3a', side.at(u, y + 0.9, d));
}

/** Where the taxis stand: a shelter with its bench, and a yellow board on a post at each end. */
export function rank(k, side, u, d, y) {
  for (const off of [-3, 3]) for (const back of [-0.8, 0.8]) post(k, side, u + off, d + back, y, 2.6, 0.06, 6, METAL);
  block(k, side, u, y + 2.45, 6.6, 0.5, 2.2, '#e8b21e', d - 1.1);
  block(k, side, u, y + 0.5, 6, 1.4, 0.05, '#a9c6d8', d - 0.85);
  bench(k, side, u, d - 0.35, y);
  k.text('TAKSI', 0.42, '#1b1b1b', side.at(u, y + 2.7, d + 1.12), side.turn);
  for (const off of [-4.6, 4.6]) {
    post(k, side, u + off, d, y, 2.5, 0.06, 6, METAL);
    block(k, side, u + off, y + 2.5, 1.6, 0.6, 0.12, '#e8b21e', d - 0.06);
    k.text('TAKSI', 0.3, '#1b1b1b', side.at(u + off, y + 2.8, d + 0.08), side.turn);
  }
}

/** A round clock facing out, its middle at height `y`, `d` out: ten past ten. */
export function clock(k, side, u, y, d, radius) {
  const flat = (r, deep) => new THREE.CylinderGeometry(r, r, deep, 24).rotateX(Math.PI / 2);
  k.add(flat(radius, 0.2), METAL, side.at(u, y, d), side.turn);
  k.add(flat(radius * 0.86, 0.04), '#f7f5ee', side.at(u, y, d + 0.11), side.turn);
  for (let h = 0; h < 12; h++) {
    const a = (h * Math.PI) / 6;
    const [x, up] = [Math.sin(a) * radius * 0.7, Math.cos(a) * radius * 0.7];
    block(k, side, u + x, y + up - radius * 0.05, radius * 0.1, radius * 0.1, 0.03, '#1b1b1b', d + 0.12);
  }
  for (const [angle, long, wide] of [
    [(150 * Math.PI) / 180, 0.45, 0.1],
    [(30 * Math.PI) / 180, 0.66, 0.07],
  ]) {
    const hand = new THREE.PlaneGeometry(radius * long, radius * wide).translate((radius * long) / 2, 0, 0);
    k.add(hand.rotateZ(angle), '#1b1b1b', side.at(u, y, d + 0.155), side.turn);
  }
}

/** A door of `leaves` framed glass leaves, its sill at height `y`, on the front at `d`. */
export function door(k, side, u, y, wide, tall, leaves, frame, glass, d) {
  const leaf = wide / leaves;
  patch(k, side, u, y, wide, tall, glass, d + 0.01);
  for (let i = 0; i <= leaves; i++) block(k, side, u - wide / 2 + i * leaf, y, 0.1, tall, 0.12, frame, d);
  for (const [up, high] of [
    [0, 0.14],
    [tall - 0.5, 0.07],
    [tall, 0.18],
  ])
    block(k, side, u, y + up, wide + 0.1, high, 0.14, frame, d);
  for (let i = 0; i < leaves; i++)
    block(k, side, u - wide / 2 + (i + (i % 2 ? 0.18 : 0.82)) * leaf, y + 1, 0.05, 0.45, 0.06, '#e3c36a', d + 0.12);
}
