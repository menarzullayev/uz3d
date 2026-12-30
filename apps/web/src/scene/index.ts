// The first scene of a visit: a known place of Tashkent, one's hero by the car, and one button. It goes through the
// phases below, and every team hangs its part on them: nobody asks another how far it is.
// shortcut: until its parts are there it is seen only with `?scene=tower` (temur, chorsu); a visit opens as before.
// The line opens as the hero gets in (src/net): until then nobody takes up the place. The server starts a newcomer right
// there; whoever is to stand elsewhere goes behind the curtain of tiles.
import * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { createLean } from './lean.ts';
import { frame, hourOf, openingOf, PLACES, type PlaceName } from './places.ts';

/**
 * `still`: the picture of the place, while the city loads and the hero comes to the car; nothing moves. `living`: the same
 * frame, drawn live. `asking`: a card lies over it. `boarding`: the hero gets into the car. `flying`: the camera goes to its place behind the car, the hour to the
 * city's. `driving`: the scene is over, or there was none; also when somebody else took the camera in the middle of it.
 * core tells `living`, `flying` and `driving`, the page (src/ui) is to tell `asking` and `boarding`; with `?debug` a press
 * boards.
 */
export type Phase = 'still' | 'living' | 'asking' | 'boarding' | 'flying' | 'driving';
/** Seconds the hero has to get in, and the camera to fly. */
export const [BOARDING, FLYING] = [2.2, 6];
/** The flight of whoever asked their device for less motion, s. */
const HOP = 1.5;
/** The people come late, after the city: the picture waits for the hero this long at most, ms. */
export const HERO = 8000;
/** Closer than this the server has the car where the scene shows it, m. */
const SAME = 3;
/** The ground of another place is waited for this long, ms. */
const GROUND = 12_000;

export interface Scene {
  readonly phase: Phase;
  readonly place: PlaceName | undefined;
  /** Goes on to a later phase; one that is over does not come back. */
  go(phase: Phase): void;
  /** The hour to light the picture by while the scene lasts, given the city's; core's clock asks. */
  hour(city: number): number;
}
export interface SceneService extends Scene {
  /**
   * The server has said where the player stands, and `put` tells the game. Once one drives it is called at once. Before
   * that never where the car stands there already, and otherwise when nobody can see it: then it returns true.
   */
  arrive(at: { x: number; z: number }, put: () => void): boolean;
}
/** Of src/light. */
interface Curtain {
  shut(): Promise<void>;
  open(): Promise<void>;
}
declare module '../engine/feature.ts' {
  interface Services {
    scene: SceneService;
  }
  interface Events {
    'scene:phase': { phase: Phase; place: PlaceName };
    /** The hero of the first scene stands by the car (src/people). */
    'hero:ready': undefined;
  }
}
const ORDER: Phase[] = ['still', 'living', 'asking', 'boarding', 'flying', 'driving'];

/** The phases alone: forward only, each told once. */
export function createScene(
  place: PlaceName | undefined,
  tell: (phase: Phase, place: PlaceName) => void,
  flown = () => 0,
): Scene {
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
    hour: (city) => (phase === 'driving' ? city : hourOf(phase === 'flying' ? flown() : 0, city)),
  };
}

const { smootherstep } = THREE.MathUtils;

const scene: Feature = {
  name: 'scene',
  // Whoever listens for the place asks for the line then, and a newcomer's place is told only here: all of them are to be
  // there by now, or they would never hear a word of the server's.
  after: ['net', 'ui'],
  start(ctx) {
    const name = openingOf(ctx.params);
    let flown = 0;
    const mine = createScene(
      name,
      (phase, place) => ctx.emit('scene:phase', { phase, place }),
      () => flown,
    );
    const seated = new Promise<void>((done) => {
      ctx.on('scene:phase', ({ phase }) => (phase === 'flying' || phase === 'driving') && done());
    });
    const move = async (x: number, z: number, put: () => void) => {
      await seated;
      const tiles = ctx.find('tiles' as never) as Curtain | undefined;
      if (!tiles) mine.go('driving'); // then the loading screen hides it (engine/arrival.ts)
      await tiles?.shut().catch(() => {}); // the player is put there in any case
      try {
        put();
        mine.go('driving');
        await Promise.race([ctx.find('world')?.settled?.(x, z), new Promise((late) => setTimeout(late, GROUND))]);
      } finally {
        await tiles?.open(); // whatever failed behind it, nobody is left before a wall
      }
    };
    const service = Object.assign(mine, {
      arrive({ x, z }: { x: number; z: number }, put: () => void) {
        const shown = mine.phase !== 'driving' && mine.place && PLACES[mine.place].car;
        if (!shown) put();
        else if (Math.hypot(x - shown.x, z - shown.z) >= SAME) {
          void move(x, z, put).catch((e) => console.error('the way to another place failed, the game goes on:', e));
          return true;
        }
        return false;
      },
    });
    ctx.provide('scene', service);
    if (!name) return;
    const place = PLACES[name];
    ctx.emit('net:place', { ...place.car, y: 0, onFoot: false });
    const press = (e: Event) => {
      if (ctx.params.has('debug') && mine.phase === 'living' && !(e.target as Element).closest?.('dialog'))
        mine.go('boarding');
    };
    const hero = new Promise<void>((there) => ctx.on('hero:ready', there));
    ctx.on('ready', () => {
      if (mine.phase === 'driving') return; // ended before it was seen
      void Promise.race([hero, new Promise((late) => setTimeout(late, HERO))]).then(() => mine.go('living'));
      const fx = ctx.find('fx');
      const calm = fx?.calm;
      const lean = createLean(() => fx?.on('parallax') ?? true);
      const long = calm ? HOP : FLYING;
      for (const kind of ['keydown', 'pointerdown'] as const) addEventListener(kind, press);
      const [turn, view, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
      let [since, last, all]: [number, Phase, number] = [0, mine.phase, 0];
      ctx.use('director').take(
        (camera, dt) => {
          if (mine.phase === 'driving') return false; // told by somebody else
          if (last !== mine.phase) [since, last] = [0, mine.phase];
          since += dt;
          if (last !== 'still' && !calm) all += dt;
          if (last === 'boarding' && since > BOARDING) mine.go('flying');
          const { eye, aim } = frame(place, ctx.find('ground')?.(place.car.x, place.car.z) ?? 0, camera.aspect);
          // The camera is never quite still: half a metre to every side, slowly.
          eye.x += Math.sin(all * 0.21) * 0.5;
          eye.y += Math.sin(all * 0.17) * 0.12;
          eye.z += (Math.cos(all * 0.19) - 1) * 0.5; // it sets off from the very frame of the still picture
          if (last !== 'still') lean.move(eye, aim, dt);
          view.setFromRotationMatrix(turn.lookAt(eye, aim, up));
          flown = last === 'flying' ? Math.min(since / long, 1) : 0;
          const home = smootherstep(flown, 0, 1);
          camera.position.lerpVectors(eye, camera.position, home);
          camera.quaternion.slerpQuaternions(view, camera.quaternion, home);
          return last !== 'flying' || since < long;
        },
        () => {
          for (const kind of ['keydown', 'pointerdown'] as const) removeEventListener(kind, press);
          lean.stop();
          mine.go('driving');
        },
      );
    });
  },
};
export default scene;
