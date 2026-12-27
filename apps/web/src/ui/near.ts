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
  /** Whole minutes since last in sight; absent while still there. */
  ago?: number;
}

/** How somebody is shown: a guest has no name, only the code of their visit, so its start tells guests apart. */
export const called = (name: string, code: string | undefined, guest: string) =>
  name || (code ? `${guest} ·${code.slice(0, 4)}` : guest);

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

/**
 * Who a chat line is from, to name it and to report or block its sender: the message's own word when it has one
 * (`name`, `code`), else whoever of that number is in sight, else was in the last minutes.
 */
export function spoke(
  m: { from: number; name?: string; code?: string },
  inSight: readonly Neighbour[],
  recall: (id: number) => Neighbour | undefined,
): Neighbour | undefined {
  const seen = inSight.find((p) => p.id === m.from);
  const known = seen?.code ? seen : (recall(m.from) ?? seen);
  if (!m.code) return known;
  // never seen: the window says when they spoke, not where they are (`ago`)
  const unseen: Neighbour = {
    id: m.from,
    name: '',
    code: m.code,
    metres: 0,
    side: 'ahead',
    onFoot: false,
    paint: undefined,
  };
  return { ...unseen, ...(known?.code === m.code ? known : {}), name: m.name ?? '' };
}

/** Who hits somebody and drives off can still be reported this long, ms. */
export const REMEMBER = 5 * 60_000;

/**
 * Give it, often, everybody in sight. It answers with them, then with those who have a code and were in sight in the
 * last minutes, the latest first.
 */
export function memory() {
  const met = new Map<string, { player: Neighbour; at: number }>();
  const see = (seen: Neighbour[], now: number): Neighbour[] => {
    for (const [code, m] of met) if (now - m.at > REMEMBER) met.delete(code);
    // In a block with us one comes without name and code: by the number of their car they are still who they were,
    // or blocking first would be a way to escape a report.
    const inSight = seen.map((p) => {
      const was = !p.code && [...met.values()].find((m) => m.player.id === p.id)?.player;
      return was ? { ...p, code: was.code, name: was.name } : p;
    });
    const here = new Set(inSight.map((p) => p.code));
    for (const player of inSight) if (player.code) met.set(player.code, { player, at: now });
    const gone = [...met.values()]
      .filter((m) => !here.has(m.player.code))
      .sort((a, b) => b.at - a.at)
      .map((m) => ({ ...m.player, ago: Math.floor((now - m.at) / 60_000) }));
    return [...inSight, ...gone];
  };
  /** Who had this number, of those seen in the last minutes: the server counts up, so one comes round only after 65536. */
  see.find = (id: number) => [...met.values()].find((m) => m.player.id === id)?.player;
  /** A new line to the server may number the cars anew (a restart): the numbers are forgotten, the people are not. */
  see.renumbered = () => {
    for (const m of met.values()) m.player = { ...m.player, id: -1 };
  };
  return see;
}
