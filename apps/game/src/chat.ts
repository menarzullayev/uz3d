/**
 * What is said in the streets: made fit to be heard, paced, and kept in memory for ten minutes so that a report can carry
 * what the reporter heard. Nothing of it is stored otherwise.
 */
const KEPT_MS = 10 * 60_000;
const LONGEST = 200;

// e-mail, links, @names, and seven or more digits however they are spaced. The code is public, so this stops the
// careless, not somebody who spells a number out or sends it in two lines.
const PRIVATE = [
  /[^\s@]+@[^\s@]+\.\p{L}{2,}/gu,
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+/giu,
  // any name with a path, whatever it ends in
  /(?<![\p{L}\p{N}])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}\/\S*/gu,
  // no `.biz` or `.top`: they are words here, and a full stop with no space after it is common
  /(?<![\p{L}\p{N}])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|uz|ru|su|kz|me|io|gg|ly|tv|info|xyz|app|dev|online|site|shop|link|page|club|pro)(?![\p{L}\p{N}])(?:\/\S*)?/giu,
  /@[\p{L}\p{N}_.]+/gu,
  /\p{Nd}(?:[^\p{L}\p{N}]*\p{Nd}){6,}/gu,
];

/** As others may hear it; empty when nothing is left. */
export function fit(text: string): string {
  // cut before it is written out and again after: some signs grow many times, and the patterns below are slow on long text
  const cut = (t: string) => [...t].slice(0, LONGEST).join('');
  let s = cut(cut(text).normalize('NFKC'))
    // signs that turn the direction or are not seen at all; the one that keeps an emoji in colour stays, after one only
    .replace(
      /(?<!\p{Extended_Pictographic})\u{FE0F}|(?!\u{FE0F})[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cs}\p{Co}\p{Cn}\u{2800}]/gu,
      '',
    )
    .replace(/[\s\p{Cc}]+/gu, ' ');
  for (const p of PRIVATE) s = s.replace(p, '•••');
  return cut(s.trim()).trim();
}

interface Line {
  /** Of the clock given, which never goes back. */
  at: number;
  when: string;
  text: string;
  /** Accounts that were sent it. */
  heard: Set<string>;
}

export function createChat(clock: () => number = () => performance.now()) {
  /** By the speaker's account, oldest first. */
  const lines = new Map<string, Line[]>();
  const kept = (account: string) => (lines.get(account) ?? []).filter((l) => clock() - l.at < KEPT_MS);
  return {
    /**
     * Nothing: too soon. Otherwise the place of a line is taken, before anything is spent on it: the caller fills in what
     * is said and who is sent it.
     */
    say(account: string): Pick<Line, 'text' | 'heard'> | undefined {
      const mine = kept(account);
      const at = clock();
      // one line in two seconds, five in half a minute
      if (at - (mine.at(-1)?.at ?? -Infinity) < 2000 || at - (mine.at(-5)?.at ?? -Infinity) < 30_000) return;
      const line = { at, when: new Date().toISOString(), text: '', heard: new Set<string>() };
      mine.push(line);
      lines.set(account, mine);
      return line;
    },
    /**
     * All of `speaker`'s lines that `listener` was sent, of those still kept: at most a hundred by the pace above. Fewer
     * would let harmless lines push a threat out.
     */
    heard(speaker: string, listener: string): { at: string; text: string }[] {
      return kept(speaker)
        .filter((l) => l.heard.has(listener))
        .map((l) => ({ at: l.when, text: l.text }));
    },
    /** Forgets what is older than it is kept. */
    sweep() {
      for (const account of lines.keys()) {
        const left = kept(account);
        if (left.length) lines.set(account, left);
        else lines.delete(account);
      }
    },
  };
}
export type Chat = ReturnType<typeof createChat>;

declare module './feature.ts' {
  interface GameServices {
    chat: Chat;
  }
}
