// What the city sounds like where the car is. Numbers only; city-synth.ts makes the sound.
import { toWorld } from '@uz3d/core/geo';

/** Oloy and Chorsu, where OpenStreetMap has them. Chorsu is outside the first city: heard when the whole one loads. */
export const BAZAARS = [toWorld(69.28479, 41.31877), toWorld(69.2357, 41.3262)];
/** Metres: the crowd is at its loudest inside NEAR and gone beyond FAR. */
const NEAR = 80;
const FAR = 350;
/** m/s at which the motor and the wind cover the birds. */
const LOUD = 14;

export interface Mix {
  /** 0 to 1. */
  market: number;
  birds: number;
}

export function cityMix(
  at: { x: number; z: number },
  speed: number,
  bazaars: readonly { x: number; z: number }[] = BAZAARS,
): Mix {
  const away = Math.min(...bazaars.map((p) => Math.hypot(at.x - p.x, at.z - p.z)));
  const market = Math.min(1, Math.max(0, (FAR - away) / (FAR - NEAR)));
  return { market, birds: Math.max(0, 1 - Math.abs(speed) / LOUD) * (1 - market) };
}
