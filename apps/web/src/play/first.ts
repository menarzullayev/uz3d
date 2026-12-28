/** A newcomer learns one thing at a time: what of the panel is shown until their first pay. */

/** Metres driven before the first passenger is offered: enough to have found the pedals and the wheel. */
export const DRIVE_FIRST = 60;

/**
 * `step` is the server's next step for a newcomer, `moved` how far the car has got since it was first said. `began`:
 * the first call to work was seen on this visit, so the place and the picture that follow it are still a tour.
 */
export function stageOf(
  step: string | undefined,
  live: boolean,
  moved: number,
  began = false,
): 'drive' | 'first' | 'tour' | 'all' {
  // Somebody who has been paid, or has played before.
  if (step !== 'job') return began && (step === 'find' || step === 'photo') ? 'tour' : 'all';
  return !live && moved < DRIVE_FIRST ? 'drive' : 'first';
}

/** A finger has no keys: "(T)" is left out of what is said. */
export const withoutKeys = (said: string) => said.replace(/ \([A-Z]\)/g, '');

/** These steps say in their sentence which key to press, so a finger has its own words for them. */
export const TOUCH_STEPS: readonly (string | undefined)[] = ['drive', 'photo'];

/**
 * Until the first pay the card asks one thing. A warning that cost nothing does not go under it: it comes with a later
 * offence, when the job is under way.
 */
export const holdsBack = (free: boolean, stage: string | undefined, job: string | undefined) =>
  free && stage !== 'all' && job !== 'accepted' && job !== 'picked_up';

/**
 * The first ride says one thing, for what the car is doing now; nothing while the job's own sentence is right. `stood`:
 * seconds without moving, after which something is in the way.
 */
export function coach(metres: number, speed: number, stood = 0): 'gas' | 'stop' | 'stuck' | undefined {
  if (stood >= 15 && metres > 12) return 'stuck';
  // Above 10 km/h the mark is passed too fast to count.
  if (metres <= 40) return Math.abs(speed) >= 2.8 ? 'stop' : undefined;
  return Math.abs(speed) < 1 ? 'gas' : undefined;
}
