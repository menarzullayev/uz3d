// The light cars throw on the road at night.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBeams, cutOff, DUSK, PATCHES } from '../../src/vehicles/night.ts';

const meshOf = (scene: THREE.Scene) =>
  scene.children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;

test('patches: none by day, at most twenty-one, lying on the road ahead of the bumper', () => {
  const scene = new THREE.Scene();
  // A road that climbs one metre in ten towards +z.
  const beams = createBeams(scene, false, (_x, z) => z / 10);
  assert.ok(!scene.children.some((c) => c instanceof THREE.SpotLight), 'no real light on a low tier');
  const mesh = meshOf(scene),
    car = new THREE.Matrix4().makeTranslation(5, 0.5, 5);
  beams.begin(DUSK);
  assert.equal((mesh.material as THREE.MeshBasicMaterial).opacity, 0);
  beams.begin(1);
  assert.ok((mesh.material as THREE.MeshBasicMaterial).opacity > 0.4);
  for (let i = 0; i < 30; i++) beams.patch(car, 4, 1.7);
  assert.equal(mesh.count, PATCHES);
  const M = new THREE.Matrix4();
  mesh.getMatrixAt(0, M);
  const start = new THREE.Vector3(0, 0, 0).applyMatrix4(M),
    end = new THREE.Vector3(0, 0, 1).applyMatrix4(M);
  assert.ok(Math.abs(start.z - 7) < 1e-4 && Math.abs(start.y - 0.78) < 1e-4, `from ${start.toArray()}`);
  assert.ok(end.z > 23.5 && Math.abs((end.y - start.y) / (end.z - start.z) - 0.1) < 1e-3, `to ${end.toArray()}`);
  // Behind a car that looks the other way.
  beams.begin(1);
  beams.patch(new THREE.Matrix4().makeRotationY(Math.PI), 4, 1.7);
  mesh.getMatrixAt(0, M);
  assert.ok(new THREE.Vector3(0, 0, 1).applyMatrix4(M).z < -10);
});

test('the real light is there from the start and only its strength changes', () => {
  const scene = new THREE.Scene();
  const beams = createBeams(scene, true, () => undefined);
  const spot = scene.children.find((c) => c instanceof THREE.SpotLight) as THREE.SpotLight;
  assert.equal(spot.intensity, 0);
  beams.lamp(new THREE.Matrix4().makeTranslation(1, 0, 2), 4);
  assert.ok(spot.intensity > 0 && !spot.castShadow);
  assert.ok(spot.position.z > 3.5 && spot.target.position.z > 14);
  beams.lamp(undefined, 4);
  assert.equal(spot.intensity, 0);
  assert.ok(scene.children.includes(spot));
});

test('the low beam is cut off above a line, in three as it is', () => {
  const chunks = { lights_pars_begin: THREE.ShaderChunk.lights_pars_begin };
  cutOff(chunks);
  assert.match(chunks.lights_pars_begin, /spotAttenuation \*= 1\.0 - 0\.92/);
  const once = chunks.lights_pars_begin;
  cutOff(chunks);
  assert.equal(chunks.lights_pars_begin, once, 'written twice');
  assert.throws(() => cutOff({ lights_pars_begin: 'another three' }));
});
