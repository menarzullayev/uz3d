// The driver's view: where the eyes are in each vehicle, and the cabin round them — dashboard, steering wheel,
// speedometer and the rear-view mirror (mirror.ts). The car's own body stays: its bonnet is seen ahead.
import * as THREE from 'three';
import { type Behind, createMirror, dry } from './mirror.ts';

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
/** The share of the car's pitch the head takes; none of its roll. */
const NOD = 1 / 3;
/** The picture looks this far down from level, on a plane a metre ahead. */
const DOWN = 0.13;

export interface Ride {
  /** The angle of the front wheels, rad. */
  steer: number;
  /** m/s. */
  speed: number;
  dt: number;
  /** The player's choice: the head takes none of the car's pitch either. */
  steady: boolean;
  /** Whether it is dark enough for lamps. */
  night: boolean;
  /** The cars the dark mirror of a weak phone shows. */
  behind: () => readonly Behind[];
}

export function createCockpit(scene: THREE.Scene, renderer: THREE.WebGLRenderer, low: boolean) {
  const group = new THREE.Group();
  group.name = 'cockpit';
  group.visible = false;
  group.matrixAutoUpdate = false;
  scene.add(group);
  const paint = (color: number) => dry(new THREE.MeshLambertMaterial({ color })),
    dash = paint(0x4a4e56),
    black = paint(0x17181a),
    trim = paint(0x33363c),
    lining = paint(0xa9a69d),
    white = dry(new THREE.MeshBasicMaterial({ color: 0xe8e8e0 })),
    red = dry(new THREE.MeshBasicMaterial({ color: 0xff3a20 }));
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

  const holder = new THREE.Group(),
    rim = box(black, holder);
  holder.name = 'mirror';
  rim.scale.set(0.27, 0.092, 0.02);
  group.add(holder);
  const mirror = createMirror(scene, renderer, low, holder, group);

  const eye = new THREE.Vector3(),
    M = new THREE.Matrix4(),
    ahead = new THREE.Vector3(),
    forward = new THREE.Vector3();
  /** The pitch of the head, rad; unset while nobody sits. */
  let level: number | undefined;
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

  /** The camera told how far behind it the trees are wanted, while the mirror shows the real picture. */
  let told: THREE.Camera | undefined;
  const hide = () => {
    group.visible = false;
    level = undefined;
    delete told?.userData.lookBack;
  };
  return {
    group,
    hide,
    /** Getting out: the cabin goes, and the wider view of the driver's seat, or of speed, is left in the car. */
    leave(camera: THREE.PerspectiveCamera) {
      hide();
      if (camera.fov === 60) return;
      camera.fov = 60;
      camera.updateProjectionMatrix();
    },
    /**
     * Compiles everything this view adds, before it is offered: the cabin, `car` as it is drawn right now, and the
     * city for the mirror. Never at the moment of switching.
     */
    prepare(camera: THREE.Camera, car: THREE.Object3D) {
      return Promise.all([
        renderer.compileAsync(group, camera, scene),
        renderer.compileAsync(car, camera, scene),
        mirror.prepare(),
      ]);
    },
    /** Shows the cabin of the car standing at `car` and puts the camera at the driver's eyes. */
    drive(car: THREE.Matrix4, size: Size, camera: THREE.PerspectiveCamera, ride: Ride) {
      fit(size);
      group.visible = true;
      group.matrix.copy(car).multiply(M.makeTranslation(eye.x, eye.y, eye.z));
      group.matrixWorldNeedsUpdate = true;
      wheel.rotation.z = -ride.steer * RATIO;
      // The mirror is as near the middle of the car as the screen is wide, turned to the driver: a phone held
      // upright sees little to the side.
      const room = holder.position.z * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect - 0.14;
      holder.position.x = -Math.max(0, Math.min(eye.x, 0.2, room));
      holder.rotation.y = Math.atan2(holder.position.x, holder.position.z);
      needle.rotation.z = angle(Math.abs(ride.speed) * 3.6);
      // The eyes sit where the car has them, but a head stays level: it turns with the car, nods a little with it
      // and does not roll. The cabin does all three, as it does before a real driver.
      forward.setFromMatrixColumn(car, 2).normalize();
      const nod = ride.steady ? 0 : Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)) * NOD;
      level = level === undefined || ride.steady ? nod : level + (nod - level) * (1 - Math.exp(-ride.dt * 5));
      const yaw = Math.atan2(forward.x, forward.z);
      camera.position.copy(eye).applyMatrix4(car);
      camera.lookAt(ahead.set(Math.sin(yaw), Math.tan(level) - DOWN, Math.cos(yaw)).add(camera.position));
      // team map's trees keep them that far behind (world/trees.ts), as far as the mirror's camera sees
      if (!low) (told = camera).userData.lookBack = 200;
      mirror.update(car, size.length, eye.y, ride.night, ride.behind);
    },
  };
}
