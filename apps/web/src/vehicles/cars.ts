// The cars of this frame as data, and a way to draw others in their place: the clip of the last seconds keeps what
// `states` gives and plays it back through `show`, so lamps, damage and shadows come out as they did.
import type { Pose } from '@uz3d/core/physics';
import type { Remote } from '../net/index.ts';

/** One's own car as it was drawn. */
export interface Mine {
  me: true;
  pose: Pose;
  flags: number;
}
export type CarState = Mine | Remote;

declare module '../engine/feature.ts' {
  interface Services {
    cars: {
      /**
       * This frame's cars, copies that do not change later; one's own comes first. Keep them only while driving, and
       * drop them when the car is changed: a state does not say the model, and on foot one's parked car is in both.
       */
      states(): CarState[];
      /** Draws these instead of the live cars until called with nothing. The physics and the line go on as they were. */
      show(states?: CarState[]): void;
    };
  }
}

export const isMine = (s: CarState): s is Mine => 'me' in s;

export function createCars(others: () => readonly Remote[]) {
  let mine: Mine | undefined;
  let shown: { mine?: Mine; others: Remote[] } | undefined;
  return {
    service: {
      states: (): CarState[] => [...(mine ? [mine] : []), ...others().map((o) => ({ ...o }))],
      show(states?: CarState[]) {
        shown = states && { mine: states.find(isMine), others: states.filter((s): s is Remote => !isMine(s)) };
      },
    },
    /** The driving code tells where its car is (a new pose each frame); what comes back is what to draw. */
    mine(pose: Pose, flags: number): Mine {
      mine = { me: true, pose, flags };
      return shown?.mine ?? mine;
    },
    /** What is drawn in place of the live cars, if anything. */
    get shown() {
      return shown;
    },
  };
}
export type Cars = ReturnType<typeof createCars>;
