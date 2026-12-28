// The rear-view mirror. A weak phone draws nothing a second time: dark glass with the cars behind as flat shapes and
// their lamps, which is what a driver looks for. Elsewhere it is the real picture, small, a strip of it each frame.
import * as THREE from 'three';

/** Inside the car: core's weather (wet, snow, puddles) leaves such a material alone. */
export const dry = <M extends THREE.Material>(m: M) => Object.assign(m, { defines: { SHELTERED: '' } });

export const GLASS = { width: 0.25, height: 0.075 };
/** The picture is drawn in this many strips, one a frame: no single frame carries it. */
export const STRIPS = 4;
/** The mirror's vertical field, degrees, and the half of it on a plane a metre away, up and across. */
const FOV = 20,
  UP = Math.tan((FOV * Math.PI) / 360),
  ACROSS = (UP * GLASS.width) / GLASS.height;
/** On the dark glass: so many cars, as far back as this, m. */
const CARS = 8,
  SEEN = 60,
  // drawn larger than life: a car far behind must still read as one on a phone
  BIG = 1.5;

/** A car the driver may see behind: wheels on the road at y = 0, and whether its head lamps are on. */
export interface Behind {
  at: THREE.Matrix4;
  width: number;
  height: number;
  lamps: boolean;
}

/** `holder` carries the glass, which faces -z; `cabin` is left out of the mirror's picture. */
export function createMirror(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  low: boolean,
  holder: THREE.Object3D,
  cabin: THREE.Object3D,
) {
  const target = low ? undefined : new THREE.WebGLRenderTarget(256, 96);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(GLASS.width, GLASS.height).rotateY(Math.PI),
    dry(
      new THREE.MeshBasicMaterial(
        target ? { map: target.texture, fog: false } : { color: 0x151c28, toneMapped: false },
      ),
    ),
  );
  glass.position.z = -0.012;
  holder.add(glass);
  // The road, and for every car its body and two lamps: one draw call.
  const shapes = target
    ? undefined
    : new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1).rotateY(Math.PI),
        dry(new THREE.MeshBasicMaterial({ toneMapped: false, fog: false })),
        1 + CARS * 3,
      );
  if (shapes) {
    shapes.frustumCulled = false;
    shapes.position.z = -0.0125;
    holder.add(shapes);
  }
  if (target) {
    // left and right change places in a mirror
    target.texture.repeat.x = -1;
    target.texture.offset.x = 1;
    target.scissorTest = true;
  }
  const rear = new THREE.PerspectiveCamera(FOV, GLASS.width / GLASS.height, 0.5, 200);
  const M = new THREE.Matrix4(),
    P = new THREE.Matrix4(),
    at = new THREE.Vector3(),
    colour = new THREE.Color();
  let strip = 0;

  /** A rectangle on the glass, in halves of it: -1..1 across (+1 to the driver's left) and up; cut at the rim. */
  const rect = (l: number, r: number, b: number, t: number, hex: number) => {
    const [x0, x1, y0, y1] = [Math.max(-1, l), Math.min(1, r), Math.max(-1, b), Math.min(1, t)];
    if (!shapes || x0 >= x1 || y0 >= y1) return;
    M.makeScale(((x1 - x0) * GLASS.width) / 2, ((y1 - y0) * GLASS.height) / 2, 1);
    M.setPosition(((x0 + x1) * GLASS.width) / 4, ((y0 + y1) * GLASS.height) / 4, 0);
    shapes.setMatrixAt(shapes.count, M);
    shapes.setColorAt(shapes.count++, colour.setHex(hex));
  };

  /** `eyes` and `back` are the height of the looking point and its place along the car, in the car's own space. */
  function paint(car: THREE.Matrix4, eyes: number, back: number, night: boolean, cars: readonly Behind[]) {
    if (!shapes) return;
    shapes.count = 0;
    rect(-1, 1, -1, -0.1, 0x0b0d11);
    P.copy(car).invert();
    const near: { far: number; x: number; y: number; car: Behind }[] = [];
    for (const c of cars) {
      at.setFromMatrixPosition(c.at).applyMatrix4(P);
      const far = back - at.z;
      if (far > 1 && far < SEEN && Math.abs(at.x) < far * ACROSS + c.width)
        near.push({ far, x: at.x, y: at.y, car: c });
    }
    // the farther first, so that the nearer are drawn over them; past `CARS` the farthest are left out
    near.sort((a, b) => b.far - a.far);
    for (const { far, x, y: road, car: c } of near.slice(-CARS)) {
      const { width, height, lamps } = c,
        u = x / (far * ACROSS),
        half = (BIG * width) / 2 / (far * ACROSS),
        // the looking line falls 2 cm a metre
        v = (y: number) => (road + BIG * y - (eyes - 0.02 * far)) / (far * UP);
      rect(u - half, u + half, v(0.2), v(height), night ? 0x3a414c : 0x8d949e);
      // never so small that a far lamp is lost between two pixels
      const lamp = Math.max(half * 0.22, 0.045),
        tall = Math.max((v(height) - v(0)) * 0.08, 0.08),
        middle = v(height * 0.42);
      for (const side of [-0.66, 0.66])
        rect(u + side * half - lamp, u + side * half + lamp, middle - tall, middle + tall, lamps ? 0xfff4cc : 0xd5dae2);
    }
    shapes.instanceMatrix.needsUpdate = true;
    if (shapes.instanceColor) shapes.instanceColor.needsUpdate = true;
  }

  /** The next strip of the real picture, seen from `rear`. */
  function picture() {
    if (!target) return;
    const wide = target.width / STRIPS,
      x = (strip++ % STRIPS) * wide;
    target.viewport.set(x, 0, wide, target.height);
    target.scissor.copy(target.viewport);
    // The camera takes in this strip only, so what is beside it is not drawn this frame.
    rear.setViewOffset(target.width, target.height, x, 0, wide, target.height);
    // The shadows drawn for this frame serve here too; drawn again they would cost as much as the picture.
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    cabin.visible = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, rear);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    cabin.visible = true;
  }

  return {
    /** Compiles the city's shaders as the mirror needs them, so that the first look into it does not stop the game. */
    prepare(): Promise<unknown> {
      if (!target) return Promise.resolve();
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync(scene, rear);
      renderer.setRenderTarget(null);
      return done;
    },
    /** Every frame of the driver's view; `cars` is asked for on the dark glass only. */
    update(car: THREE.Matrix4, length: number, eyes: number, night: boolean, cars: () => readonly Behind[]) {
      const back = -length / 2 - 0.3;
      if (!target) return paint(car, eyes + 0.1, back, night, cars());
      rear.position.set(0, eyes + 0.1, back).applyMatrix4(car);
      rear.up.setFromMatrixColumn(car, 1).normalize();
      rear.lookAt(at.set(0, eyes - 0.3, back - 20).applyMatrix4(car));
      picture();
    },
  };
}
