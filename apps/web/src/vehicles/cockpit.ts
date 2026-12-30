// The driver's view: where the eyes are in each vehicle, the cabin round them (salon.ts) and the three mirrors
// (mirror.ts). The car's own body stays: its bonnet is seen ahead.
import * as THREE from 'three';
import { motorOf, revs } from '../audio/engine.ts';
import { type Behind, createMirror, dry, type View } from './mirror.ts';
import { createSalon, PLAIN, STYLES } from './salon.ts';

export interface Size {
  length: number;
  width: number;
  height: number;
}

/** The eyes in the car's own space: wheels on the road at y = 0, front towards +z, left towards +x. */
export function eyeOf({ length, width, height }: Size) {
  // Small cars sit low behind a bonnet. The high ones sit near the front, a van with a bonnet a little further back.
  // In a sports car one lies: the eyes are a hand's breadth under the roof.
  if (height <= 1.8)
    return new THREE.Vector3(width * 0.2, Math.min(Math.max(1.2, height * 0.83), height - 0.15), -0.15);
  const back = length > 5 && length < 6 ? 1.8 : 1;
  return new THREE.Vector3(width * 0.2, Math.min(height * 0.72, 2.35), length / 2 - back);
}

/** Where the windscreen begins, in the car's own space: its height, and how far ahead of the middle. */
export function cowlOf(size: Size) {
  const { length, height } = size;
  if (height <= 1.8) return { y: Math.min(height * 0.7, eyeOf(size).y - 0.2), z: length * 0.21 };
  return { y: eyeOf(size).y - 0.35, z: length / 2 - 0.15 };
}

/**
 * The body is drawn up to here from inside: a hand above the windscreen's foot, so that the side mirrors stay. In a low
 * car the glass lies flat and would show there in shreds.
 */
export const bodyTop = (size: Size) => cowlOf(size).y + (size.height < 1.3 ? 0 : 0.08);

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
const DOWN = 0.17;

/**
 * The glass of the left side mirror in the car's own space, measured on each model (the right one is its likeness).
 * The vehicles not here keep the body's own mirrors.
 */
const MIRRORS: Record<string, [number, number, number]> = {
  cobalt: [0.945, 1.035, 0.6],
  taksi: [0.945, 1.035, 0.6],
  gentra: [0.885, 1.005, 0.5],
  spark: [0.855, 1.02, 0.362],
  matiz: [0.82, 1.0, 0.344],
  damas: [0.795, 1.38, 1.06],
  nexia2: [0.9, 1.07, 0.55],
  nexia3: [0.9, 1.022, 0.568],
};

export interface Ride {
  kind: string;
  /** The city's hour, for the clock. */
  hour: number;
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
  const salon = createSalon(group);
  const holders = ['mirror', 'mirror-left', 'mirror-right'].map((name) => {
    const holder = new THREE.Group();
    holder.name = name;
    group.add(holder);
    return holder;
  });
  const [holder, left, right] = holders;
  // the middle mirror's rim and the stem it hangs by
  const black = dry(new THREE.MeshLambertMaterial({ color: 0x141518 }));
  for (const [w, h, d, y, z] of [
    [0.27, 0.092, 0.022, 0, 0],
    [0.018, 0.05, 0.018, 0.06, 0.02],
  ])
    holder.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, y, z), black));
  const mirror = createMirror(scene, renderer, low, holders, group);
  /** Where each mirror looks from; the side ones only for a car that has them. */
  let views: View[] = [];

  const eye = new THREE.Vector3(),
    M = new THREE.Matrix4(),
    ahead = new THREE.Vector3(),
    forward = new THREE.Vector3();
  /** The pitch of the head, rad; unset while nobody sits. */
  let level: number | undefined;
  let fitted = '';
  const fit = (size: Size, kind: string) => {
    const key = `${kind} ${size.length} ${size.width} ${size.height}`;
    eye.copy(eyeOf(size));
    if (key === fitted) return;
    fitted = key;
    const cowl = cowlOf(size),
      roof = headerOf(size),
      at = MIRRORS[kind];
    const frame = {
      wide: size.width - 0.14,
      // the eyes are on the left, so the middle of the car is to their right
      middle: -eye.x,
      high: cowl.y - eye.y,
      far: Math.max(cowl.z - eye.z, 0.67),
      up: roof.y - eye.y,
      reach: roof.z - eye.z,
      mirrors: at ? [1, -1].map((side) => new THREE.Vector3(side * at[0], at[1], at[2]).sub(eye)) : [],
    };
    salon.fit(frame, STYLES[kind] ?? PLAIN);
    holder.position.set(0, frame.up - 0.05, frame.reach - 0.05); // hung under the header
    for (const [i, side] of [left, right].entries()) {
      side.visible = !!at;
      if (!at) continue;
      side.position.copy(frame.mirrors[i]);
      side.rotation.y = Math.atan2(side.position.x, side.position.z);
    }
    // behind the car's tail, and at each side mirror looking back and a little out
    views = [{ x: 0, y: eye.y + 0.1, z: -size.length / 2 - 0.3, out: 0 }];
    if (at) for (const side of [1, -1]) views.push({ x: side * at[0], y: at[1], z: at[2] - 0.02, out: side * 0.2 });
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
      fit(size, ride.kind);
      group.visible = true;
      group.matrix.copy(car).multiply(M.makeTranslation(eye.x, eye.y, eye.z));
      group.matrixWorldNeedsUpdate = true;
      const motor = motorOf(ride.kind),
        { rpm, gear } = revs(ride.speed, motor);
      salon.update(-ride.steer * RATIO, rpm, ride.night, {
        kmh: Math.round(Math.abs(ride.speed) * 3.6),
        gear: motor === 'electric' ? 'D' : gear,
        hour: ride.hour,
      });
      // The mirror is as near the middle of the car as the screen is wide, turned to the driver: a phone held
      // upright sees little to the side.
      const room = holder.position.z * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect - 0.14;
      holder.position.x = -Math.max(0, Math.min(eye.x, 0.2, room));
      holder.rotation.y = Math.atan2(holder.position.x, holder.position.z);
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
      mirror.update(car, views, ride.night, ride.behind);
    },
  };
}
