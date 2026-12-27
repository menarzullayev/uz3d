// What the city sounds like where the car is. Numbers only; city-synth.ts makes the sound.
import { PLACES, type Place } from '@uz3d/core/rules/explore';

const BAZAARS = PLACES.filter((p) => p.code === 'chorsu-bazaar');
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

export function cityMix(at: { x: number; z: number }, speed: number, bazaars: readonly Place[] = BAZAARS): Mix {
  const away = Math.min(...bazaars.map((p) => Math.hypot(at.x - p.x, at.z - p.z)));
  const market = Math.min(1, Math.max(0, (FAR - away) / (FAR - NEAR)));
  return { market, birds: Math.max(0, 1 - Math.abs(speed) / LOUD) * (1 - market) };
}
