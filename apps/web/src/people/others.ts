// The other players who have got out of their cars. Their clothes follow from their number, like a passer-by's.
import { Flag } from '@uz3d/core';
import type { Ctx } from '../engine/feature.ts';
import type { Crowd, Person } from './crowd.ts';
import { lookFor } from './looks.ts';

export function startOthers(ctx: Ctx, crowd: Crowd, winter: boolean) {
  const shown = new Map<number, Person>();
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
    }
    for (const [id, p] of shown)
      if (!seen.has(id)) {
        crowd.remove(p);
        shown.delete(id);
      }
  };
}
