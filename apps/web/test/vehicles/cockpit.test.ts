// The driver's view: eyes inside every vehicle, and a cabin that shows what the car does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import { cowlOf, createCockpit, eyeOf, headerOf } from '../../src/vehicles/cockpit.ts';

const sizeOf = ([length, width, height]: readonly number[]) => ({ length, width, height });

test('the eyes of every vehicle are inside it, high enough to see over the bonnet, on the left', () => {
  for (const [kind, { size }] of Object.entries(VEHICLES)) {
    const s = sizeOf(size),
      eye = eyeOf(s);
    assert.ok(eye.x > 0.2 && eye.x < s.width / 2 - 0.15, `${kind} x ${eye.x}`);
    assert.ok(eye.y >= 1.15 && eye.y < s.height - 0.1, `${kind} y ${eye.y}`);
    // half a metre of cabin is in front of them before the car ends
    assert.ok(Math.abs(eye.z) < s.length / 2 - 0.7, `${kind} z ${eye.z}`);
    // the windscreen begins below the eyes and ahead of them, inside the car
    const cowl = cowlOf(s);
    assert.ok(eye.y - cowl.y > 0.15 && cowl.z - eye.z > 0.6 && cowl.z < s.length / 2, `${kind} ${cowl.y} ${cowl.z}`);
    // and ends above them, under the roof
    const header = headerOf(s);
    assert.ok(header.y > eye.y + 0.08 && header.y < s.height && header.z - eye.z > 0.45, `${kind} ${header.y}`);
  }
});

test('the cabin follows the car, the wheel and the dial follow the driving, the mirror is drawn now and then', () => {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  let pictures = 0,
    shadows: boolean | undefined;
  const renderer = {
    shadowMap: { autoUpdate: true },
    setRenderTarget() {},
    render() {
      pictures++;
      shadows = renderer.shadowMap.autoUpdate;
    },
  };
  const cockpit = createCockpit(scene, renderer as unknown as THREE.WebGLRenderer, true);
  assert.equal(cockpit.group.visible, false);
  const cobalt = sizeOf(VEHICLES.cobalt.size),
    // ten metres along x, heading along +x
    car = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(10, 0, 0);
  for (let i = 0; i < 8; i++) cockpit.drive(car, cobalt, 0.2, 20, camera);
  assert.equal(pictures, 2, 'every fourth frame on a low tier');
  assert.equal(shadows, false);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  assert.equal(cockpit.group.visible, true);
  const eye = eyeOf(cobalt);
  assert.ok(camera.position.distanceTo(new THREE.Vector3(10 + eye.z, eye.y, -eye.x)) < 1e-6);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).x > 0.98, 'looks where the car goes');
  const turned: number[] = [];
  cockpit.group.traverse((o) => {
    if (Math.abs(o.rotation.z + 0.2 * 14) < 1e-9) turned.push(o.id);
  });
  assert.equal(turned.length, 1, 'the steering wheel');
  cockpit.hide();
  assert.equal(cockpit.group.visible, false);
});

test('the mirror and the dial are on the screen of every vehicle, held upright or on its side', () => {
  const scene = new THREE.Scene();
  const renderer = { shadowMap: { autoUpdate: true }, setRenderTarget() {}, render() {} };
  const cockpit = createCockpit(scene, renderer as unknown as THREE.WebGLRenderer, false);
  for (const aspect of [375 / 812, 4 / 3, 812 / 375])
    for (const [kind, { size }] of Object.entries(VEHICLES)) {
      // as wide a view as driving gives it when standing
      const camera = new THREE.PerspectiveCamera(68, aspect);
      cockpit.drive(new THREE.Matrix4(), sizeOf(size), 0, 0, camera);
      camera.updateMatrixWorld();
      scene.updateMatrixWorld(true);
      for (const name of ['mirror', 'dial']) {
        const part = cockpit.group.getObjectByName(name) as THREE.Object3D;
        const seen = part.getWorldPosition(new THREE.Vector3()).project(camera);
        assert.ok(Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1, `${kind} ${name} ${aspect}: ${seen.x} ${seen.y}`);
      }
    }
});
