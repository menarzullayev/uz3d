// What of `GET /me/sanctions` the player is shown (apps/api/README.md «Şikoyat, blok, jazo»).
export interface Sanction {
  id: string;
  kind: 'warning' | 'text_mute' | 'voice_mute' | 'trade_lock' | 'suspension' | 'permanent_ban';
  /** A moderator's own words, kept by language. */
  reason: { uz?: string } | null;
  from: string;
  until: string | null;
  revokedAt: string | null;
  appeal: 'pending' | 'upheld' | 'overturned' | null;
  /** The service's word: a permanent ban may be appealed a second time. */
  mayAppeal?: boolean;
}

/** A warning has no end: it is shown this long. */
const WARNED_MS = 30 * 86_400_000;

/** Those that still matter: in force, or appealed and waiting or just answered. */
export const current = (all: readonly Sanction[], now: number): Sanction[] =>
  all.filter((s) => {
    if (s.appeal === 'pending') return true;
    // an answer is worth reading for a while; after that, a sanction that stays is shown as long as it holds
    if (s.appeal && now - Date.parse(s.from) < WARNED_MS) return true;
    if (s.revokedAt) return false;
    if (s.kind === 'warning') return now - Date.parse(s.from) < WARNED_MS;
    return !s.until || Date.parse(s.until) > now;
  });

/** Is one in force that shuts the account: a warning, a mute or a lock does not. */
export const shut = (all: readonly Sanction[], now: number): boolean =>
  all.some(
    (s) =>
      (s.kind === 'suspension' || s.kind === 'permanent_ban') &&
      !s.revokedAt &&
      (!s.until || Date.parse(s.until) > now),
  );
