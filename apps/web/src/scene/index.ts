// The first scene of a visit: a known place of Tashkent, one's hero by the car, and one button. It goes through the
// phases below, and every team hangs its part on them: nobody asks another how far it is.
// shortcut: until its parts are there it is seen only with `?scene=tower` (temur, chorsu); a visit opens as before.
import * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { frame, isPlace, PLACES, type PlaceName } from './places.ts';

/**
 * `still`: the picture of the place, while the city loads. `living`: the same frame, drawn live. `asking`: a card lies over
 * it. `boarding`: the hero gets into the car. `flying`: the camera goes to its place behind the car, the hour to the
 * city's. `driving`: the scene is over, or there was none.
 */
export type Phase = 'still' | 'living' | 'asking' | 'boarding' | 'flying' | 'driving';
/** Seconds the hero has to get in, and the camera to fly. */
export const [BOARDING, FLYING] = [2.2, 6];

export interface Scene {
  readonly phase: Phase;
  readonly place: PlaceName | undefined;
  /** Goes on to a later phase; one that is over does not come back. */
  go(phase: Phase): void;
}
declare module '../engine/feature.ts' {
  interface Services {
    scene: Scene;
  }
  interface Events {
    'scene:phase': { phase: Phase; place: PlaceName };
  }
}
const ORDER: Phase[] = ['still', 'living', 'asking', 'boarding', 'flying', 'driving'];

/** The phases alone: forward only, each told once. */
export function createScene(place: PlaceName | undefined, tell: (phase: Phase, place: PlaceName) => void): Scene {
  let phase: Phase = place ? 'still' : 'driving';
  return {
    get phase() {
      return phase;
    },
    place,
    go(next) {
      if (!place || ORDER.indexOf(next) <= ORDER.indexOf(phase)) return;
      phase = next;
      tell(phase, place);
    },
  };
}

const { smootherstep } = THREE.MathUtils;

const scene: Feature = {
  name: 'scene',
  after: ['vehicles'],
  start(ctx) {
    const asked = ctx.params.get('scene');
    const name = isPlace(asked) ? asked : undefined;
    const mine = createScene(name, (phase, place) => ctx.emit('scene:phase', { phase, place }));
    ctx.provide('scene', mine);
    if (!name) return;
    const place = PLACES[name];
    ctx.emit('net:place', { ...place.car, y: 0, onFoot: false });
    const press = (e: Event) => {
      if (mine.phase === 'living' && !(e.target as Element).closest?.('dialog')) mine.go('boarding');
    };
    ctx.on('ready', () => {
      mine.go('living');
      for (const kind of ['keydown', 'pointerdown'] as const) addEventListener(kind, press);
      const [turn, view, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
      let [since, last, all]: [number, Phase, number] = [0, mine.phase, 0];
      ctx.use('director').take(
        (camera, dt) => {
          if (last !== mine.phase) [since, last] = [0, mine.phase];
          since += dt;
          all += dt;
          if (last === 'boarding' && since > BOARDING) mine.go('flying');
          const { eye, aim } = frame(place, ctx.find('ground')?.(place.car.x, place.car.z) ?? 0, camera.aspect);
          // The camera is never quite still: a hand's breadth to every side, slowly.
          eye.x += Math.sin(all * 0.21) * 0.5;
          eye.y += Math.sin(all * 0.17) * 0.12;
          eye.z += Math.cos(all * 0.19) * 0.5;
          view.setFromRotationMatrix(turn.lookAt(eye, aim, up));
          const home = last === 'flying' ? smootherstep(since, 0, FLYING) : 0;
          camera.position.lerpVectors(eye, camera.position, home);
          camera.quaternion.slerpQuaternions(view, camera.quaternion, home);
          return last !== 'flying' || since < FLYING;
        },
        () => {
          for (const kind of ['keydown', 'pointerdown'] as const) removeEventListener(kind, press);
          mine.go('driving');
        },
      );
    });
  },
};
export default scene;
