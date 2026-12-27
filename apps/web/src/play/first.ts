/** A newcomer learns one thing at a time: what of the panel is shown until their first pay. */

/** Metres driven before the first passenger is offered: enough to have found the pedals and the wheel. */
export const DRIVE_FIRST = 60;

/** `step` is the server's next step for a newcomer, `moved` how far the car has got since it was first said. */
export function stageOf(step: string | undefined, live: boolean, moved: number): 'drive' | 'first' | 'all' {
  if (step !== 'job') return 'all'; // somebody who has been paid, or has played before
  return !live && moved < DRIVE_FIRST ? 'drive' : 'first';
}
