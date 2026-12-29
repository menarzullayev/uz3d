import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { flat, propped } from '../../src/people/props.ts';

/** A triangle as art's files hold it: packed shorts and bytes, put in its place by its node. */
function model() {
  const g = new THREE.BufferGeometry();
  const short = (v: number[]) => new THREE.BufferAttribute(new Int16Array(v), 3, true);
  g.setAttribute('position', short([0, 0, 0, 32767, 0, 0, 0, 32767, 0]));
  g.setAttribute('normal', short([0, 0, 32767, 0, 0, 32767, 0, 0, 32767]));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12).fill(255), 4, true));
  g.setIndex([0, 1, 2]);
  const node = new THREE.Mesh(g);
  node.position.y = 2;
  node.scale.setScalar(3);
  return new THREE.Group().add(node);
}

test('a model comes out as floats, where its node puts it', () => {
  const g = flat(model());
  assert.equal(g.index, null);
  assert.deepEqual([...g.getAttribute('position').array], [0, 2, 0, 3, 2, 0, 0, 5, 0]);
  assert.deepEqual([...g.getAttribute('normal').array], [0, 0, 1, 0, 0, 1, 0, 0, 1]);
  assert.deepEqual([...g.getAttribute('color').array], Array(9).fill(1));
});

test('a thing is unseen until its model has come, and stays so without one', async () => {
  const shape = flat(model());
  const asked: string[] = [];
  const mesh = propped(new THREE.Mesh(), 'kazan', async (name) => {
    asked.push(name);
    return shape;
  });
  assert.equal(mesh.visible, false);
  await new Promise((r) => setImmediate(r));
  assert.ok(mesh.visible && mesh.geometry === shape);
  assert.deepEqual(asked, ['kazan']);
  assert.equal(propped(new THREE.Mesh(), 'gate', undefined).visible, false);
});
