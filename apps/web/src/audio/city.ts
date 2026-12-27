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
  crickets: number;
  /** The hum of the city far away. */
  traffic: number;
}

/** `dark` is the city's: 0 by day, 1 at night. `inside` is the code of the place one is in. */
export function cityMix(
  at: { x: number; z: number },
  speed: number,
  dark = 0,
  inside?: string,
  bazaars: readonly { x: number; z: number }[] = BAZAARS,
): Mix {
  // indoors the street is a murmur behind the walls; the covered bazaar keeps its voices
  if (inside) return { market: inside === 'chorsu-inside' ? 1 - dark : 0, birds: 0, crickets: 0, traffic: 0.1 };
  const away = Math.min(...bazaars.map((p) => Math.hypot(at.x - p.x, at.z - p.z)));
  // the bazaars close for the night
  const market = Math.min(1, Math.max(0, (FAR - away) / (FAR - NEAR))) * (1 - dark);
  // what a fast car or a crowd covers
  const small = Math.max(0, 1 - Math.abs(speed) / LOUD) * (1 - market);
  return { market, birds: small * (1 - dark), crickets: small * dark, traffic: 1 - 0.6 * dark };
}
