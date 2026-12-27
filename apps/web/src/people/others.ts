// The other players who have got out of their cars. Their clothes follow from their number, like a passer-by's.
import { Flag, gestureOf } from '@uz3d/core';
import type { Ctx } from '../engine/feature.ts';
import type { Crowd, Person } from './crowd.ts';
import { lookFor } from './looks.ts';
import { GESTURES } from './motion.ts';

export function startOthers(
  ctx: Ctx,
  crowd: Crowd,
  winter: boolean,
  /** Whether children play near a place: nobody is seen gesturing there. */
  children?: (x: number, z: number) => boolean,
) {
  const shown = new Map<number, Person>();
  /** The gesture last heard of, so that a bow is made once while its number is still coming. */
  const heard = new Map<number, number>();
  return () => {
    const seen = new Set<number>();
    for (const r of ctx.find('link')?.others() ?? []) {
      if (r.look.kind !== 'player' || !(r.flags & Flag.OnFoot)) continue;
      seen.add(r.id);
      let p = shown.get(r.id);
      if (!p) shown.set(r.id, (p = crowd.add(lookFor(r.id, undefined, winter))));
      p.position.set(r.x, r.y, r.z);
      p.yaw = r.yaw;
      p.speed = Math.abs(r.speed);
      p.airborne = (r.flags & Flag.Air) !== 0;
      const gesture = children?.(r.x, r.z) ? 0 : gestureOf(r.flags);
      if (gesture !== (heard.get(r.id) ?? 0)) p.action = GESTURES[gesture];
      heard.set(r.id, gesture);
    }
    for (const [id, p] of shown)
      if (!seen.has(id)) {
        crowd.remove(p);
        shown.delete(id);
        heard.delete(id);
      }
  };
}
