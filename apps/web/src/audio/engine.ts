// What the motor does at a given speed. The sound itself is made in synth.ts; here are only numbers, so they can be
// tested without a sound card.

export type Motor = 'petrol' | 'diesel' | 'electric' | 'v12';

/** Everything not named here burns petrol or gas. Kinds are those of assets/registry (without car- and bus-). */
const MOTORS: Record<string, Motor> = {
  songplus: 'electric',
  chazor: 'electric', // a plug-in hybrid: in town it moves on its battery
  citiport: 'diesel',
  man: 'diesel',
  yutong: 'diesel',
  isuzu: 'diesel',
  transit: 'diesel',
  solenne: 'v12',
};
export const motorOf = (kind: string): Motor => MOTORS[kind] ?? 'petrol';

/** Highest speed of each gear in m/s; turns per minute standing, after shifting up and before shifting up. */
const BOXES = {
  petrol: { tops: [9, 16, 24, 33, 60], idle: 850, low: 2400, high: 5800 },
  diesel: { tops: [5, 10, 16, 23, 40], idle: 650, low: 1200, high: 2400 },
  v12: { tops: [18, 29, 40, 50, 62], idle: 950, low: 4200, high: 8500 },
};
/** An electric motor turns with the wheels: one gear. */
const ELECTRIC_PER_METRE = 320;

export function revs(speed: number, motor: Motor): { rpm: number; gear: number } {
  const v = Math.abs(speed);
  if (motor === 'electric') return { rpm: v * ELECTRIC_PER_METRE, gear: 1 };
  const { tops, idle, low, high } = BOXES[motor];
  let i = tops.findIndex((top) => v < top);
  if (i < 0) i = tops.length - 1;
  const from = i ? tops[i - 1] : 0;
  const bottom = i ? low : idle;
  return { rpm: bottom + Math.min(1, (v - from) / (tops[i] - from)) * (high - bottom), gear: i + 1 };
}

/** How far up its turns the motor is, 0 to 1; an electric one runs up with the wheels, to 45 m/s. */
export function revShare(speed: number, motor: Motor): number {
  const top = motor === 'electric' ? 45 * ELECTRIC_PER_METRE : BOXES[motor].high;
  return Math.min(1, revs(speed, motor).rpm / top);
}

/** A four stroke motor fires once in two turns with each cylinder: four of them, or twelve. */
export const firing = (rpm: number, motor?: Motor) => (rpm / 60) * (motor === 'v12' ? 6 : 2);

/** How hard something was hit, 0 to 1, from the speed lost between two frames. Braking is at most about 11 m/s². */
export function bang(before: number, now: number, dt: number): number {
  const lost = Math.abs(before) - Math.abs(now);
  if (dt <= 0 || lost / dt < 25 || lost < 1.5) return 0;
  return Math.min(1, lost / 15);
}
