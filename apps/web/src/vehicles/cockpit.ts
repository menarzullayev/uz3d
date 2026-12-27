// The driver's view: where the eyes are in each vehicle, and the cabin round them — dashboard, steering wheel,
// speedometer and a rear-view mirror that shows what is behind. The car's own body stays: its bonnet is seen ahead.
import * as THREE from 'three';

export interface Size {
  length: number;
  width: number;
  height: number;
}

/** The eyes in the car's own space: wheels on the road at y = 0, front towards +z, left towards +x. */
export function eyeOf({ length, width, height }: Size) {
  // Small cars sit low behind a bonnet. The high ones sit near the front, a van with a bonnet a little further back.
  if (height <= 1.8) return new THREE.Vector3(width * 0.2, Math.max(1.2, height * 0.83), -0.15);
  const back = length > 5 && length < 6 ? 1.8 : 1;
  return new THREE.Vector3(width * 0.2, Math.min(height * 0.72, 2.35), length / 2 - back);
}

/** Where the windscreen begins, in the car's own space: its height, and how far ahead of the middle. */
export function cowlOf(size: Size) {
  const { length, height } = size;
  if (height <= 1.8) return { y: Math.min(height * 0.7, eyeOf(size).y - 0.2), z: length * 0.21 };
  return { y: eyeOf(size).y - 0.35, z: length / 2 - 0.15 };
}

/** The top of the windscreen, likewise. */
export function headerOf(size: Size) {
  const { length, height } = size;
  if (height <= 1.8) return { y: height - 0.04, z: length * 0.14 };
  return { y: eyeOf(size).y + 0.25, z: length / 2 - 0.35 };
}

/** How far the steering wheel turns for a radian of the front wheels. */
const RATIO = 14;

export function createCockpit(scene: THREE.Scene, renderer: THREE.WebGLRenderer, low: boolean) {
  const group = new THREE.Group();
  group.name = 'cockpit';
  group.visible = false;
  group.matrixAutoUpdate = false;
  scene.add(group);
  const paint = (color: number) => new THREE.MeshLambertMaterial({ color }),
    dash = paint(0x4a4e56),
    black = paint(0x17181a),
    trim = paint(0x33363c),
    lining = paint(0xa9a69d),
    white = new THREE.MeshBasicMaterial({ color: 0xe8e8e0 }),
    red = new THREE.MeshBasicMaterial({ color: 0xff3a20 });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const box = (material: THREE.Material, parent: THREE.Object3D = group) => {
    const m = new THREE.Mesh(unit, material);
    parent.add(m);
    return m;
  };
  /** Everything as wide as the cabin is placed by `fit`. */
  const top = box(dash),
    face = box(dash),
    floor = box(black),
    header = box(trim),
    ceiling = box(lining),
    pillars = [box(trim), box(trim)],
    sills = [box(trim), box(trim)],
    doors = [box(dash), box(dash)];

  // The instruments stand before the driver: a hood, a dial with ticks from 0 to 180 and a needle.
  const visor = box(dash);
  visor.scale.set(0.34, 0.03, 0.1);
  const dial = new THREE.Group();
  dial.rotation.y = Math.PI; // towards the driver
  dial.add(new THREE.Mesh(new THREE.CircleGeometry(0.062, 24), black));
  /** The angle on the dial of a speed in km/h: clockwise from the lower left. */
  const angle = (kmh: number) => Math.PI * 1.25 - (Math.min(kmh, 180) / 180) * Math.PI * 1.5;
  for (let kmh = 0; kmh <= 180; kmh += 20) {
    const tick = box(white, dial),
      a = angle(kmh);
    tick.scale.set(0.012, 0.003, 0.001);
    tick.position.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.002);
    tick.rotation.z = a;
  }
  dial.name = 'dial';
  const needle = new THREE.Group(),
    hand = box(red, needle);
  hand.scale.set(0.052, 0.004, 0.001);
  hand.position.x = 0.022;
  needle.position.z = 0.004;
  needle.rotation.z = angle(0);
  dial.add(needle);
  group.add(dial);

  // The steering wheel: its top leans away from the driver, and it turns about its own column.
  const column = new THREE.Group(),
    wheel = new THREE.Group();
  column.rotation.x = 0.45;
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 28), black));
  const spoke = box(black, wheel);
  spoke.scale.set(0.32, 0.03, 0.015);
  const down = box(black, wheel);
  down.scale.set(0.03, 0.16, 0.015);
  down.position.y = -0.085;
  box(trim, wheel).scale.set(0.09, 0.06, 0.03);
  column.add(wheel);
  group.add(column);

  // The mirror: a second camera looks back from the tail, a few times a second is enough for so small a picture.
  const target = new THREE.WebGLRenderTarget(low ? 160 : 320, low ? 48 : 96);
  // left and right change places in a mirror
  target.texture.repeat.x = -1;
  target.texture.offset.x = 1;
  const holder = new THREE.Group(),
    rim = box(black, holder);
  holder.name = 'mirror';
  rim.scale.set(0.27, 0.092, 0.02);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.25, 0.075).rotateY(Math.PI),
    new THREE.MeshBasicMaterial({ map: target.texture, fog: false }),
  );
  glass.position.z = -0.012;
  holder.add(glass);
  group.add(holder);
  const rear = new THREE.PerspectiveCamera(20, 0.25 / 0.075, 0.5, low ? 90 : 160),
    EVERY = low ? 4 : 2;
  let frame = 0;

  const eye = new THREE.Vector3(),
    M = new THREE.Matrix4(),
    ahead = new THREE.Vector3();
  let fitted = '';
  const fit = (size: Size) => {
    const key = `${size.length} ${size.width} ${size.height}`;
    eye.copy(eyeOf(size));
    if (key === fitted) return;
    fitted = key;
    const wide = size.width - 0.14,
      middle = -eye.x, // of the car, as seen from the driver
      across = (m: THREE.Mesh, y: number, z: number, h: number, d: number) => {
        m.position.set(middle, y, z);
        m.scale.set(wide, h, d);
      };
    // The dashboard reaches the foot of the windscreen: the body is hollow, and a gap would show its inside.
    const cowl = cowlOf(size),
      high = cowl.y - eye.y,
      near = 0.52,
      far = Math.max(cowl.z - eye.z, near + 0.15);
    across(top, high - 0.03, (near + far) / 2, 0.06, far - near);
    across(face, high - 0.33, near + 0.03, 0.56, 0.05);
    across(floor, -0.95, 0.1, 0.04, 1.4);
    // The body's own roof is not drawn from inside: the header and the lining stand in its place.
    const roof = headerOf(size),
      up = roof.y - eye.y,
      reach = roof.z - eye.z;
    across(header, up + 0.035, reach, 0.07, 0.05);
    across(ceiling, up + 0.075, (reach - 0.6) / 2, 0.025, reach + 0.6);
    visor.position.set(0, high + 0.012, near + 0.03);
    dial.position.set(0, high - 0.07, near - 0.01);
    column.position.set(0, high - 0.22, near - 0.09);
    for (const [i, side] of [1, -1].entries()) {
      const x = middle + side * (size.width / 2 - 0.05);
      // from the corner of the dashboard up and back to the roof
      const foot = new THREE.Vector3(x, high, far - 0.08),
        head = new THREE.Vector3(x - side * 0.09, up + 0.02, reach);
      pillars[i].position.addVectors(foot, head).multiplyScalar(0.5);
      pillars[i].scale.set(0.08, foot.distanceTo(head), 0.08);
      pillars[i].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), head.sub(foot).normalize());
      sills[i].position.set(x + side * 0.02, -0.36, 0.2);
      sills[i].scale.set(0.06, 0.07, 1.2);
      doors[i].position.set(x + side * 0.02, -0.63, 0.2);
      doors[i].scale.set(0.03, 0.48, 1.2);
    }
    holder.position.set(0, up - 0.05, reach - 0.05); // hung under the header
  };

  return {
    group,
    hide() {
      group.visible = false;
    },
    /**
     * Shows the cabin of the car standing at `car` and puts the camera at the driver's eyes. `steer` is the angle of
     * the front wheels, `speed` in m/s.
     */
    drive(car: THREE.Matrix4, size: Size, steer: number, speed: number, camera: THREE.PerspectiveCamera) {
      fit(size);
      group.visible = true;
      group.matrix.copy(car).multiply(M.makeTranslation(eye.x, eye.y, eye.z));
      group.matrixWorldNeedsUpdate = true;
      wheel.rotation.z = -steer * RATIO;
      // The mirror is as near the middle of the car as the screen is wide, turned to the driver: a phone held
      // upright sees little to the side.
      const room = holder.position.z * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect - 0.14;
      holder.position.x = -Math.max(0, Math.min(eye.x, 0.2, room));
      holder.rotation.y = Math.atan2(holder.position.x, holder.position.z);
      needle.rotation.z = angle(Math.abs(speed) * 3.6);
      // The eyes are the car's: they pitch and roll with it.
      camera.position.copy(eye).applyMatrix4(car);
      camera.up.setFromMatrixColumn(car, 1).normalize();
      camera.lookAt(ahead.set(eye.x, eye.y - 0.13, eye.z + 1).applyMatrix4(car));
      if (frame++ % EVERY) return;
      const back = -size.length / 2 - 0.3;
      rear.position.set(0, eye.y + 0.1, back).applyMatrix4(car);
      rear.up.copy(camera.up);
      rear.lookAt(ahead.set(0, eye.y - 0.3, back - 20).applyMatrix4(car));
      // The shadows drawn for this frame serve here too; drawn again they would cost as much as the picture.
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      group.visible = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, rear);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = auto;
      group.visible = true;
    },
  };
}
