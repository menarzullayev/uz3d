import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createGates, type Gate } from '../../src/landmarks/gates.ts';

const { gates, doors } = JSON.parse(
  readFileSync(new URL('../../../../assets/places/metro-kosmonavtlar.json', import.meta.url), 'utf8'),
) as { gates: Gate[]; doors: { inside: { x: number; z: number; yaw: number } }[] };

/** Where the two leaves of gate `i` reach to, as distances from its middle. */
function tips({ mesh }: ReturnType<typeof createGates>, i: number) {
  const m = new THREE.Matrix4();
  return [0, 1].map((side) => {
    mesh.getMatrixAt(2 * i + side, m);
    const tip = new THREE.Vector3(1, 0, 0).applyMatrix4(m);
    return Math.hypot(tip.x - gates[i].x, tip.z - gates[i].z);
  });
}

test('the gates are shut until the camera comes, then open, then shut again', () => {
  const line = createGates(gates);
  assert.equal(gates.length, 4);
  for (const gap of tips(line, 0)) assert.ok(gap < 0.01, `the leaves meet, not ${gap} apart`);
  // A walker a metre short of the first gate: the camera 5 m away.
  const eye = { x: gates[0].x, z: gates[0].z + 5 };
  for (let i = 0; i < 60; i++) line.update(1 / 60, eye);
  for (const gap of tips(line, 0)) assert.ok(gap > gates[0].width / 2 - 0.1, `open to ${gap}`);
  for (let i = 0; i < 60; i++) line.update(1 / 60, { x: eye.x, z: eye.z + 30 });
  for (const gap of tips(line, 0)) assert.ok(gap < 0.01, 'shut again');
});

test('the gates are shut for someone who has just come in at the door', () => {
  const line = createGates(gates);
  const [{ inside }] = doors;
  // The walking camera, 4 m behind the walker.
  line.update(1, { x: inside.x - Math.sin(inside.yaw) * 4, z: inside.z - Math.cos(inside.yaw) * 4 });
  for (const i of gates.keys()) for (const gap of tips(line, i)) assert.ok(gap < 0.01, `gate ${i} is open`);
});
