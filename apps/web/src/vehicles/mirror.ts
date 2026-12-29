// The three mirrors. A weak phone draws nothing a second time: dark glass with the cars behind as flat shapes and
// their lamps, which is what a driver looks for. Elsewhere it is the real picture, small, one piece of it each frame.
import * as THREE from 'three';

/** Inside the car: core's weather (wet, snow, puddles) leaves such a material alone. */
export const dry = <M extends THREE.Material>(m: M) => Object.assign(m, { defines: { SHELTERED: '' } });

export const GLASS = { width: 0.25, height: 0.075 };
export const SIDE_GLASS = { width: 0.18, height: 0.11 };
/** The picture of the middle mirror is drawn in this many strips, one a frame: no single frame carries it. */
export const STRIPS = 4;
/** Whose piece a frame draws: the middle mirror's next strip, or a whole side mirror. */
const TURNS = [0, 0, 1, 0, 0, 2];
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

/** Where a mirror looks from, in the car's own space, and how far out from straight back: + to the left. */
export interface View {
  x: number;
  y: number;
  z: number;
  out: number;
}

/**
 * `holders` carry the glasses, which face -z: the middle mirror first, then left and right. `cabin` is left out of the
 * mirrors' pictures.
 */
export function createMirror(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  low: boolean,
  holders: readonly THREE.Object3D[],
  cabin: THREE.Object3D,
) {
  const M = new THREE.Matrix4(),
    P = new THREE.Matrix4(),
    at = new THREE.Vector3(),
    colour = new THREE.Color();
  const mirrors = holders.map((holder, i) => {
    const size = i ? SIDE_GLASS : GLASS,
      strips = i ? 1 : STRIPS,
      /** The vertical field, degrees; the half of it on a plane a metre away, up and across. */
      fov = i ? 24 : 20,
      up = Math.tan((fov * Math.PI) / 360),
      across = (up * size.width) / size.height;
    const target = low ? undefined : new THREE.WebGLRenderTarget(i ? 144 : 256, i ? 88 : 96);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(size.width, size.height).rotateY(Math.PI),
      dry(
        new THREE.MeshBasicMaterial(
          target ? { map: target.texture, fog: false } : { color: 0x151c28, toneMapped: false },
        ),
      ),
    );
    glass.position.z = -0.012;
    holder.add(glass);
    // The sky, the road, and for every car its body and two lamps: one draw call.
    const shapes = target
      ? undefined
      : new THREE.InstancedMesh(
          new THREE.PlaneGeometry(1, 1).rotateY(Math.PI),
          dry(new THREE.MeshBasicMaterial({ toneMapped: false, fog: false })),
          2 + CARS * 3,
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
    const camera = new THREE.PerspectiveCamera(fov, size.width / size.height, i ? 0.1 : 0.5, 200);
    return { size, strips, up, across, target, shapes, camera, drawn: 0 };
  });
  type Mirror = (typeof mirrors)[number];

  /** A rectangle on the glass, in halves of it: -1..1 across (+1 to the driver's left) and up; cut at the rim. */
  const rect = ({ shapes, size }: Mirror, l: number, r: number, b: number, t: number, hex: number) => {
    const [x0, x1, y0, y1] = [Math.max(-1, l), Math.min(1, r), Math.max(-1, b), Math.min(1, t)];
    if (!shapes || x0 >= x1 || y0 >= y1) return;
    M.makeScale(((x1 - x0) * size.width) / 2, ((y1 - y0) * size.height) / 2, 1);
    M.setPosition(((x0 + x1) * size.width) / 4, ((y0 + y1) * size.height) / 4, 0);
    shapes.setMatrixAt(shapes.count, M);
    shapes.setColorAt(shapes.count++, colour.setHex(hex));
  };

  function paint(mirror: Mirror, view: View, car: THREE.Matrix4, night: boolean, cars: readonly Behind[]) {
    const { shapes, up, across } = mirror;
    if (!shapes) return;
    shapes.count = 0;
    // the sky and the road, so that the glass reads as a mirror
    rect(mirror, -1, 1, -0.1, 1, night ? 0x1b2436 : 0x93abc9);
    rect(mirror, -1, 1, -1, -0.1, night ? 0x0b0d11 : 0x565a61);
    P.copy(car).invert();
    const cos = Math.cos(view.out),
      sin = Math.sin(view.out);
    const near: { far: number; x: number; y: number; car: Behind }[] = [];
    for (const c of cars) {
      at.setFromMatrixPosition(c.at).applyMatrix4(P);
      const dx = at.x - view.x,
        dz = at.z - view.z,
        // along the looking line, and to its left
        far = dx * sin - dz * cos,
        x = dx * cos + dz * sin;
      if (far > 1 && far < SEEN && Math.abs(x) < far * across + c.width) near.push({ far, x, y: at.y, car: c });
    }
    // the farther first, so that the nearer are drawn over them; past `CARS` the farthest are left out
    near.sort((a, b) => b.far - a.far);
    for (const { far, x, y: road, car: c } of near.slice(-CARS)) {
      const { width, height, lamps } = c,
        u = x / (far * across),
        half = (BIG * width) / 2 / (far * across),
        // the looking line falls 2 cm a metre
        v = (y: number) => (road + BIG * y - (view.y - 0.02 * far)) / (far * up);
      rect(mirror, u - half, u + half, v(0.2), v(height), night ? 0x3a414c : 0x8d949e);
      // never so small that a far lamp is lost between two pixels
      const lamp = Math.max(half * 0.22, 0.045),
        tall = Math.max((v(height) - v(0)) * 0.08, 0.08),
        middle = v(height * 0.42);
      for (const side of [-0.66, 0.66])
        rect(
          mirror,
          u + side * half - lamp,
          u + side * half + lamp,
          middle - tall,
          middle + tall,
          lamps ? 0xfff4cc : 0xd5dae2,
        );
    }
    shapes.instanceMatrix.needsUpdate = true;
    if (shapes.instanceColor) shapes.instanceColor.needsUpdate = true;
  }

  /** The next piece of one mirror's real picture. */
  function picture(mirror: Mirror, view: View, car: THREE.Matrix4) {
    const { target, camera, strips } = mirror;
    if (!target) return;
    camera.position.set(view.x, view.y, view.z).applyMatrix4(car);
    camera.up.setFromMatrixColumn(car, 1).normalize();
    camera.lookAt(
      at.set(view.x + Math.sin(view.out) * 20, view.y - 0.4, view.z - Math.cos(view.out) * 20).applyMatrix4(car),
    );
    const wide = target.width / strips,
      x = (mirror.drawn++ % strips) * wide;
    target.viewport.set(x, 0, wide, target.height);
    target.scissor.copy(target.viewport);
    // The camera takes in this strip only, so what is beside it is not drawn this frame.
    camera.setViewOffset(target.width, target.height, x, 0, wide, target.height);
    // The shadows drawn for this frame serve here too; drawn again they would cost as much as the picture.
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    cabin.visible = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    cabin.visible = true;
  }

  let turn = 0;
  return {
    /** Compiles the city's shaders as the mirrors need them, so that the first look does not stop the game. */
    prepare(): Promise<unknown> {
      const [{ target, camera }] = mirrors;
      if (!target) return Promise.resolve();
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      return done;
    },
    /** Every frame of the driver's view, `views` as many as there are mirrors; `cars` for the dark glass only. */
    update(car: THREE.Matrix4, views: readonly View[], night: boolean, cars: () => readonly Behind[]) {
      if (low) {
        const behind = cars();
        for (const [i, view] of views.entries()) paint(mirrors[i], view, car, night, behind);
        return;
      }
      const i = views.length > 1 ? TURNS[turn++ % TURNS.length] : 0;
      picture(mirrors[i], views[i], car);
    },
  };
}
