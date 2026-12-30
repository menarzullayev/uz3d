// The driver's view: eyes inside every vehicle, a level head, a cabin that shows what the car does, and the mirror.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import { bodyTop, cowlOf, createCockpit, eyeOf, headerOf, type Ride } from '../../src/vehicles/cockpit.ts';
import type { Behind } from '../../src/vehicles/mirror.ts';
import { clock, drawGauges, STYLES } from '../../src/vehicles/salon.ts';

const sizeOf = ([length, width, height]: readonly number[]) => ({ length, width, height });
const cobalt = sizeOf(VEHICLES.cobalt.size);
const ride = (changes: Partial<Ride> = {}): Ride => ({
  kind: 'cobalt',
  hour: 12,
  steer: 0,
  speed: 0,
  dt: 1 / 60,
  steady: false,
  night: false,
  behind: () => [],
  ...changes,
});

/** A renderer that only notes what it is asked. */
function renderer() {
  const pictures: { wide: number | undefined; from: number | undefined; shadows: boolean; cabin: boolean }[] = [],
    compiled: { what: THREE.Object3D; offScreen: boolean }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const fake = {
    shadowMap: { autoUpdate: true },
    setRenderTarget(t: THREE.WebGLRenderTarget | null) {
      target = t;
    },
    render(scene: THREE.Scene) {
      pictures.push({
        wide: target?.width,
        from: target?.viewport.x,
        shadows: fake.shadowMap.autoUpdate,
        cabin: scene.getObjectByName('cockpit')?.visible ?? true,
      });
    },
    compileAsync(what: THREE.Object3D) {
      compiled.push({ what, offScreen: target !== null });
      return Promise.resolve(what);
    },
  };
  return { fake, webgl: fake as unknown as THREE.WebGLRenderer, pictures, compiled };
}

test('the eyes of every vehicle are inside it, high enough to see over the bonnet, on the left', () => {
  for (const [kind, { size }] of Object.entries(VEHICLES)) {
    const s = sizeOf(size),
      eye = eyeOf(s);
    assert.ok(eye.x > 0.2 && eye.x < s.width / 2 - 0.15, `${kind} x ${eye.x}`);
    assert.ok(eye.y >= Math.min(1.15, s.height * 0.85) && eye.y < s.height - 0.1, `${kind} y ${eye.y}`);
    // half a metre of cabin is in front of them before the car ends
    assert.ok(Math.abs(eye.z) < s.length / 2 - 0.7, `${kind} z ${eye.z}`);
    // the windscreen begins below the eyes and ahead of them, inside the car
    const cowl = cowlOf(s);
    assert.ok(eye.y - cowl.y > 0.15 && cowl.z - eye.z > 0.6 && cowl.z < s.length / 2, `${kind} ${cowl.y} ${cowl.z}`);
    assert.ok(bodyTop(s) >= cowl.y && bodyTop(s) < eye.y - 0.1, `${kind} body up to ${bodyTop(s)}`);
    // and ends above them, under the roof
    const header = headerOf(s);
    assert.ok(header.y > eye.y + 0.08 && header.y < s.height && header.z - eye.z > 0.45, `${kind} ${header.y}`);
  }
});

test('the cabin follows the car, the steering wheel follows the driving', () => {
  const cockpit = createCockpit(new THREE.Scene(), renderer().webgl, true),
    camera = new THREE.PerspectiveCamera();
  assert.equal(cockpit.group.visible, false);
  // ten metres along x, heading along +x
  const car = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(10, 0, 0);
  cockpit.drive(car, cobalt, camera, ride({ steer: 0.2, speed: 20 }));
  assert.equal(cockpit.group.visible, true);
  const eye = eyeOf(cobalt);
  assert.ok(camera.position.distanceTo(new THREE.Vector3(10 + eye.z, eye.y, -eye.x)) < 1e-6);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).x > 0.98, 'looks where the car goes');
  const turned: number[] = [];
  cockpit.group.traverse((o) => {
    if (Math.abs(o.rotation.z + 0.2 * 14) < 1e-9) turned.push(o.id);
  });
  assert.equal(turned.length, 1, 'the steering wheel');
});

test('the head takes a third of the pitch, smoothly, and no roll; a steady view takes none', () => {
  const cockpit = createCockpit(new THREE.Scene(), renderer().webgl, true),
    camera = new THREE.PerspectiveCamera(),
    // nose up by 0.3 rad and leaning by 0.2
    tilted = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.3, 0, 0.2, 'YXZ')),
    flat = new THREE.Matrix4();
  /** How much the look climbs a metre ahead, and how much the picture leans. */
  const seen = () => {
    const to = camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    return { climb: to.y / Math.hypot(to.x, to.z), lean: right.y };
  };
  cockpit.drive(tilted, cobalt, camera, ride());
  assert.ok(Math.abs(seen().climb - (Math.tan(0.1) - 0.17)) < 1e-6, `${seen().climb}`);
  assert.ok(Math.abs(seen().lean) < 1e-9);
  // the road levels out: the head follows in a while, not at once
  cockpit.drive(flat, cobalt, camera, ride({ dt: 0.1 }));
  const climb = seen().climb;
  assert.ok(climb < Math.tan(0.1) - 0.17 - 0.02 && climb > -0.17 + 0.02, `${climb}`);
  cockpit.drive(tilted, cobalt, camera, ride({ steady: true }));
  assert.ok(Math.abs(seen().climb + 0.17) < 1e-6, `${seen().climb}`);
});

test('getting out leaves the cabin and the wide view behind', () => {
  const cockpit = createCockpit(new THREE.Scene(), renderer().webgl, true),
    camera = new THREE.PerspectiveCamera(68);
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride());
  cockpit.leave(camera);
  assert.equal(cockpit.group.visible, false);
  assert.equal(camera.fov, 60);
  const wide = camera.projectionMatrix.elements[5];
  assert.ok(Math.abs(wide - 1 / Math.tan(Math.PI / 6)) < 1e-6, 'the projection is updated too');
});

test('a weak phone draws nothing twice: dark glass with the cars behind and their lamps', () => {
  const scene = new THREE.Scene(),
    { webgl, pictures } = renderer(),
    cockpit = createCockpit(scene, webgl, true),
    camera = new THREE.PerspectiveCamera();
  const car = (x: number, z: number, lamps: boolean): Behind => ({
    at: new THREE.Matrix4().makeTranslation(x, 0, z),
    width: 1.7,
    height: 1.5,
    lamps,
  });
  // on the left near, on the right farther, one ahead and one too far to matter
  const cars = [car(2, -12, true), car(-3, -22, false), car(0, 10, true), car(0, -90, true)];
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride({ night: true, behind: () => cars }));
  assert.equal(pictures.length, 0);
  const shapes = cockpit.group.getObjectByName('mirror')?.children.find((o) => o instanceof THREE.InstancedMesh);
  assert.ok(shapes instanceof THREE.InstancedMesh);
  assert.equal(shapes.count, 2 + 2 * 3, 'the sky and the road, then a body and two lamps a car');
  const M = new THREE.Matrix4(),
    colour = new THREE.Color();
  const shape = (i: number) => {
    shapes.getMatrixAt(i, M);
    shapes.getColorAt(i, colour);
    return { x: M.elements[12], width: M.elements[0], colour: colour.getHex() };
  };
  // the farther first, the nearer over it; the driver's left is the mirror's +x
  assert.ok(shape(2).x < 0 && shape(5).x > 0, `${shape(2).x} ${shape(5).x}`);
  assert.ok(shape(5).width > shape(2).width, 'near looks large');
  assert.equal(camera.userData.lookBack, undefined, 'no trees are asked for behind');
  assert.equal(shape(6).colour, 0xfff4cc);
  assert.equal(shape(3).colour, 0xd5dae2);
  for (let i = 0; i < shapes.count; i++) assert.ok(Math.abs(shape(i).x) + shape(i).width / 2 <= 0.125 + 1e-9);
});

test('elsewhere the real pictures are drawn a piece a frame, without the cabin and without new shadows', () => {
  const scene = new THREE.Scene(),
    { fake, webgl, pictures } = renderer(),
    cockpit = createCockpit(scene, webgl, false),
    camera = new THREE.PerspectiveCamera();
  for (let i = 0; i < 7; i++) cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride());
  // the middle mirror a strip at a time, each side mirror whole in between
  assert.deepEqual(
    pictures.map((p) => [p.wide, p.from]),
    [
      [256, 0],
      [256, 64],
      [144, 0],
      [256, 128],
      [256, 192],
      [144, 0],
      [256, 0],
    ],
  );
  assert.ok(pictures.every((p) => !p.shadows && !p.cabin));
  assert.equal(fake.shadowMap.autoUpdate, true);
  assert.equal(cockpit.group.visible, true);
  assert.equal(camera.userData.lookBack, 200, 'the trees behind are asked for');
  cockpit.leave(camera);
  assert.equal('lookBack' in camera.userData, false, 'and no longer after getting out');
});

test('the shaders are compiled before the view is offered, the city as the mirror draws it too', async () => {
  for (const low of [true, false]) {
    const scene = new THREE.Scene(),
      { webgl, compiled } = renderer(),
      cockpit = createCockpit(scene, webgl, low),
      car = new THREE.Group();
    await cockpit.prepare(new THREE.PerspectiveCamera(), car);
    assert.deepEqual(
      compiled.map((c) => [c.what, c.offScreen]),
      [[cockpit.group, false], [car, false], ...(low ? [] : [[scene, true]])],
    );
  }
});

test('the mirror and the dial are on the screen of every vehicle, held upright or on its side', () => {
  const scene = new THREE.Scene();
  const cockpit = createCockpit(scene, renderer().webgl, false);
  for (const aspect of [375 / 812, 4 / 3, 812 / 375])
    for (const [kind, { size }] of Object.entries(VEHICLES)) {
      // as wide a view as driving gives it when standing
      const camera = new THREE.PerspectiveCamera(68, aspect);
      cockpit.drive(new THREE.Matrix4(), sizeOf(size), camera, ride());
      camera.updateMatrixWorld();
      scene.updateMatrixWorld(true);
      for (const name of ['mirror', 'dial']) {
        const part = cockpit.group.getObjectByName(name) as THREE.Object3D;
        const seen = part.getWorldPosition(new THREE.Vector3()).project(camera);
        assert.ok(Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1, `${kind} ${name} ${aspect}: ${seen.x} ${seen.y}`);
      }
    }
});

test('the instruments tell the speed, the gear and the city hour, and the needles move with them', () => {
  const words: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (held, key) => (key === 'fillText' ? (word: string) => words.push(word) : (held[key as string] ?? (() => {}))),
  }) as unknown as CanvasRenderingContext2D;
  drawGauges(context, { kmh: 63, gear: 3, hour: 18 + 40 / 60 + 1e-9 });
  for (const word of ['63', '3', '18:40', '200', '8']) assert.ok(words.includes(word), word);
  assert.equal(clock(0), '00:00');
  assert.equal(clock(24), '00:00');

  const cockpit = createCockpit(new THREE.Scene(), renderer().webgl, true),
    camera = new THREE.PerspectiveCamera();
  const needle = (name: string) => cockpit.group.getObjectByName(name)?.rotation.z ?? Number.NaN;
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride());
  const still = [needle('speed'), needle('turns')];
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride({ speed: 100 / 3.6 }));
  // clockwise: half the scale is straight up
  assert.ok(Math.abs(needle('speed') - Math.PI / 2) < 1e-6, `${needle('speed')}`);
  assert.ok(needle('speed') < still[0] && needle('turns') < still[1]);
});

test('the Cobalt has its side mirrors in view of a wide screen; a car whose mirrors are not measured has none', () => {
  const scene = new THREE.Scene(),
    cockpit = createCockpit(scene, renderer().webgl, false),
    camera = new THREE.PerspectiveCamera(68, 812 / 375);
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride());
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  const left = cockpit.group.getObjectByName('mirror-left') as THREE.Object3D;
  const seen = left.getWorldPosition(new THREE.Vector3()).project(camera);
  assert.ok(Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1, `${seen.x} ${seen.y}`);
  cockpit.drive(new THREE.Matrix4(), sizeOf(VEHICLES.isuzu.size), camera, ride({ kind: 'isuzu' }));
  assert.equal(left.visible, false);
});

test('each saloon has its own instruments: a Matiz has one dial and a plain radio, no dial of turns', () => {
  // a saloon for a car the game does not have would never be seen
  for (const kind of Object.keys(STYLES)) assert.ok(kind in VEHICLES, kind);
  const words: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (held, key) => (key === 'fillText' ? (word: string) => words.push(word) : (held[key as string] ?? (() => {}))),
  }) as unknown as CanvasRenderingContext2D;
  drawGauges(context, { kmh: 40, gear: 2, hour: 8.5 }, STYLES.matiz);
  assert.ok(words.includes('FM  08:30') && !words.includes('Radio') && !words.includes('×1000'), words.join());
  words.length = 0;
  drawGauges(context, { kmh: 40, gear: 2, hour: 8.5 }, STYLES.spark);
  assert.ok(words.includes('40') && words.includes('Radio') && !words.includes('×1000'), words.join());

  const cockpit = createCockpit(new THREE.Scene(), renderer().webgl, true),
    camera = new THREE.PerspectiveCamera();
  const turns = () => cockpit.group.getObjectByName('turns')?.visible;
  cockpit.drive(new THREE.Matrix4(), sizeOf(VEHICLES.matiz.size), camera, ride({ kind: 'matiz' }));
  assert.equal(turns(), false);
  cockpit.drive(new THREE.Matrix4(), cobalt, camera, ride());
  assert.equal(turns(), true);
});
