// Who holds the camera while a film runs: the opening flight, the replay, the photographer. The car and the walker go on
// setting it as always; whoever has taken it has the last word before the picture is drawn.
import type { PerspectiveCamera } from 'three';

/** Sets the camera for a frame; dt in seconds. Returns whether the film goes on. */
export type Shot = (camera: PerspectiveCamera, dt: number) => boolean;
export interface Director {
  readonly busy: boolean;
  /** Takes the camera, from another film too. `over` is called once, however it ends. Returns what ends it. */
  take(shot: Shot, over?: () => void): () => void;
}
declare module './feature.ts' {
  interface Services {
    director: Director;
  }
}

/** While a film runs, `body.is-film` hides what lies over the picture. */
export function createDirector(camera: PerspectiveCamera, body: Pick<HTMLElement, 'classList'>) {
  let film: { shot: Shot; over?: () => void } | undefined;
  function end(which = film) {
    if (!which || film !== which) return;
    film = undefined;
    body.classList.remove('is-film');
    which.over?.();
  }
  return {
    get busy() {
      return !!film;
    },
    take(shot: Shot, over?: () => void) {
      end();
      const mine = { shot, over };
      film = mine;
      body.classList.add('is-film');
      return () => end(mine);
    },
    /** After everybody's part of the frame, before it is drawn. */
    frame(dt: number) {
      const mine = film;
      if (!mine) return;
      let goes = false;
      try {
        goes = mine.shot(camera, dt);
      } catch (e) {
        console.error('a film failed, the game goes on:', e); // the camera must come back to the player
      }
      if (!goes) end(mine);
    },
  };
}
