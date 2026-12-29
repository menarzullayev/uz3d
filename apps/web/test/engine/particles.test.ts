import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createParticles, type Puff } from '../../src/engine/particles.ts';

const SMOKE: Puff = { look: 'smoke', life: [1, 2], size: [0.2, 1], colour: 0xffffff, alpha: 0.5 };
function open(much = 1) {
  const scene = new THREE.Scene();
  const light = { sky: new THREE.Color(), warmth: new THREE.Color() };
  const particles = createParticles(scene, 'low', light, () => much);
  const [lit, shining] = scene.children as THREE.Mesh<THREE.InstancedBufferGeometry>[];
  return { particles, lit, shining };
}

test('nothing is drawn until something flies, nor after the last has gone', () => {
  const { particles, lit, shining } = open();
  const smoke = particles.kind(SMOKE);
  assert.deepEqual([lit.visible, shining.visible], [false, false]);
  smoke.emit(1, 2, 3, 0, 1, 0, 0.5, 10);
  assert.deepEqual([lit.visible, shining.visible, lit.geometry.instanceCount], [true, false, 10]);
  particles.step(0.9);
  assert.equal(lit.visible, true);
  particles.step(1.2);
  assert.deepEqual([lit.visible, lit.geometry.instanceCount], [false, 0]);
});

test('what shines is drawn apart from what is lit, and the oldest go when there are too many', () => {
  const { particles, lit, shining } = open();
  const spark = particles.kind({ ...SMOKE, look: 'spark', shine: 4, stretch: 0.05 });
  spark.emit(0, 0, 0, 0, 0, 0, 1, 900);
  assert.equal(lit.visible, false);
  assert.equal(shining.geometry.instanceCount, 500);
});

test('a weak device draws a part, and a small part is a chance', () => {
  const { particles, lit } = open(0.3);
  const smoke = particles.kind(SMOKE);
  for (let i = 0; i < 1000; i++) smoke.emit(0, 0, 0, 0, 0, 0, 0, 0.5);
  const n = lit.geometry.instanceCount;
  assert.ok(n > 100 && n < 200, `${n} of 1000`);
});
