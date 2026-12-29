// People who have come out to watch a show (packages/core/src/rules/shows.ts): heads back, phones up, hands clapping.
import type * as THREE from 'three';
import type { Crowd } from './crowd.ts';
import { type Festive, type Soul, startGathering } from './festive.ts';
import { holding, lookFor } from './looks.ts';

/**
 * Which show they have come for, where they stand (`at`) and what they look at (`sees`). Fireworks: art's launch sites
 * (landmarks/fireworks.ts), from Mustaqillik square between the pool and the avenue, and from the paving beside Tashkent
 * City's tower. The dancing fountain in the lake of Tashkent City's park: from the amphitheatre north of it.
 */
export const SPOTS = [
  { show: 'fireworks', at: { x: -843, z: -423 }, sees: { x: -884, z: -440 } },
  { show: 'fireworks', at: { x: -2488, z: -298 }, sees: { x: -2440, z: -230 } },
  { show: 'fountain', at: { x: -2602, z: -597 }, sees: { x: -2589, z: -533 } },
] as const;
/** How many of a crowd are drawn. */
export const WATCHERS = { low: 8, mid: 16, high: 24 };

/** A loose crowd facing what is `far` metres ahead of its middle. A child comes right after its grown-up. */
export function watchers(seed: number, winter: boolean, far: number): Soul[] {
  const out: Soul[] = [];
  for (let i = 0; out.length < WATCHERS.high; i++) {
    const [row, column] = [Math.floor(i / 5), i % 5];
    // The same for everybody who plays: drawn from the seed.
    const ahead = 2.5 - row * 1.7 + 0.4 * Math.sin(seed + i * 2.3);
    const side = (column - 2) * 1.8 + (row % 2 ? 0.7 : 0) + 0.3 * Math.sin(seed + i * 5.1);
    const action = (['lookup', 'film', 'lookup', 'clap'] as const)[i % 4];
    const look = lookFor(seed + i, undefined, winter, 'feast');
    const to: [number, number] = [far, 0];
    out.push({ look: action === 'film' ? holding(look, 'telefon') : look, ahead, side, to, action, offset: i * 0.37 });
    if (i % 7 === 1) {
      const child = lookFor(seed + 100 + i, i % 2 ? 'girl' : 'boy', winter);
      out.push({ look: child, ahead: ahead + 0.1, side: side + 0.55, to, action: 'lookup', offset: i * 0.61 });
    }
  }
  return out;
}

export function startWatchers(
  scene: THREE.Scene,
  crowd: Pick<Crowd, 'add' | 'remove' | 'clips' | 'seconds'>,
  camera: THREE.Camera,
  {
    tier,
    winter,
    show,
    floor,
    movers,
  }: Pick<Festive, 'tier' | 'winter' | 'floor' | 'movers'> & {
    show(kind: (typeof SPOTS)[number]['show']): ReturnType<Festive['show']>;
  },
) {
  const crowds = SPOTS.map(({ show: kind, at, sees }, n) => {
    const place = { ...at, yaw: Math.atan2(sees.x - at.x, sees.z - at.z) };
    const far = Math.hypot(sees.x - at.x, sees.z - at.z);
    const souls = watchers(301 + 50 * n, winter, far).slice(0, WATCHERS[tier]);
    return startGathering(scene, crowd, camera, { place, souls, show: () => show(kind), floor, movers });
  });

  return {
    /** How many are out, at all the places together. */
    count: () => crowds.reduce((sum, one) => sum + one.people.length, 0),
    crowds,
    update(dt: number) {
      for (const one of crowds) one.update(dt);
    },
  };
}
