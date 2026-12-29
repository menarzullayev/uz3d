import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRibbons } from '../../src/vehicles/ribbons.ts';

test('the ribbons are drawn on the cars told this frame, on the models that have them', async () => {
  const scene = new THREE.Scene(),
    asked: string[] = [];
  const ribbons = createRibbons(scene, async (entry) => {
    asked.push(entry.code);
    const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    part.position.y = 1;
    return new THREE.Group().add(part);
  });
  const car = new THREE.Matrix4().makeTranslation(10, 0, 0);
  const frame = () => {
    ribbons.add('malibu', car, 20);
    ribbons.add('damas', car, 20);
    ribbons.add('cobalt', car, 900);
    ribbons.flush();
  };
  frame();
  await new Promise((done) => setImmediate(done));
  frame();
  assert.deepEqual(asked, ['prop-wedding-car-malibu']);
  const [mesh] = scene.children as THREE.InstancedMesh[];
  assert.equal(mesh.count, 1);
  const at = new THREE.Matrix4();
  mesh.getMatrixAt(0, at);
  // the car's place with the part's own place in it
  assert.deepEqual([at.elements[12], at.elements[13]], [10, 1]);
  ribbons.flush();
  assert.equal(mesh.visible, false);
});
