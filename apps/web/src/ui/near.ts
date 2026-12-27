// Who is around, to report or block: the players in sight, nearest first.
import { Flag } from '@uz3d/core';
import type { Remote } from '../net/index.ts';

const SIDES = ['ahead', 'right', 'behind', 'left'] as const;

export interface Neighbour {
  id: number;
  name: string;
  /** Guests have none, and cannot be reported or blocked. */
  code: string | undefined;
  metres: number;
  /** Names are not unique: where somebody is, and how, tells them apart. */
  side: (typeof SIDES)[number];
  onFoot: boolean;
  paint: number | undefined;
}

/** What the service sorts reports by (apps/api/src/moderation.ts), the urgent ones first. */
export const CATEGORIES = [
  'child_safety',
  'threat',
  'sexual',
  'hate',
  'privacy',
  'fraud',
  'cheating',
  'insult',
  'spam',
  'other',
] as const;

export const nearby = (others: readonly Remote[], x: number, z: number, yaw: number): Neighbour[] =>
  others
    .filter((o) => o.look.kind === 'player')
    .map((o) => {
      // as the arrow to a job turns: clockwise from straight ahead
      const quarter = Math.round((yaw - Math.atan2(o.x - x, o.z - z)) / (Math.PI / 2));
      return {
        id: o.id,
        name: o.look.name,
        code: o.look.code,
        metres: Math.round(Math.hypot(o.x - x, o.z - z)),
        side: SIDES[((quarter % 4) + 4) % 4],
        onFoot: (o.flags & Flag.OnFoot) !== 0,
        paint: o.look.paint,
      };
    })
    .sort((a, b) => a.metres - b.metres);
