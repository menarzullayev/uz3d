// Who is around, to report or block: the players in sight, nearest first.
import type { Remote } from '../net/index.ts';

export interface Neighbour {
  id: number;
  name: string;
  /** Guests have none, and cannot be reported or blocked. */
  code: string | undefined;
  metres: number;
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

export const nearby = (others: readonly Remote[], x: number, z: number): Neighbour[] =>
  others
    .filter((o) => o.look.kind === 'player')
    .map((o) => ({ id: o.id, name: o.look.name, code: o.look.code, metres: Math.round(Math.hypot(o.x - x, o.z - z)) }))
    .sort((a, b) => a.metres - b.metres);
