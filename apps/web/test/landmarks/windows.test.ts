import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { shineAt, shining } from '../../src/landmarks/windows.ts';

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');
const { lit } = JSON.parse(read('pipeline/assets/specs/landmarks.json'))['lm-tsum'];

test('the shop floors are lit after dark and until ten at night', () => {
  assert.equal(shineAt(lit, 13, 0), 0, 'nothing to see by day');
  assert.equal(shineAt(lit, 21.9, 1), 1);
  assert.equal(shineAt(lit, 22, 1), 0, 'shut');
  assert.equal(shineAt(lit, 3, 1), 0);
});

test('only the panes are marked, in the mesh that is there already', () => {
  const colours = [lit.colours[0], '#d8d0c2'].flatMap((c) => new THREE.Color(c).toArray());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colours), 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  shining(mesh, lit.colours, { value: 1 });
  const [pane, stone] = geometry.getAttribute('glow').array;
  assert.ok(pane > 0.3);
  assert.equal(stone, 0);
});

test('every colour the maker paints its glass with is one that shines', () => {
  const panes = /const PANES = \[([^\]]+)\]/.exec(read('pipeline/assets/make/tsum.mjs'))?.[1].match(/#[0-9a-f]{6}/g);
  assert.ok(panes?.length);
  for (const colour of panes) assert.ok(lit.colours.includes(colour), colour);
});
