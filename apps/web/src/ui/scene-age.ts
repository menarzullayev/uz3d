// Who may go in from the first scene's card, by the rule of the account window: adults only, the date kept once.
import type { Account, Me, Why } from '../net/account.ts';
import { years } from './my-data.ts';
import { ADULT_KEY, read, write, YOUNG_KEY } from './settings.ts';
import { noteYoung, youngToday } from './stopped.ts';

/** `ask`: nothing is known of who is here. */
export type Verdict = 'in' | 'teen' | 'ask' | Why;

function judge(me: Me): Verdict {
  noteYoung(me);
  if (me.age !== 'adult') return 'teen';
  write(ADULT_KEY, '1');
  return 'in';
}

/** What is known before anything is typed. */
export async function known(account: Account | undefined): Promise<Verdict> {
  if (youngToday(read(YOUNG_KEY), Date.now())) return 'teen';
  const me = await account?.me();
  return me?.declared ? judge(me) : 'ask';
}

/** `born` is YYYY-MM-DD, said back as an age and agreed to. */
export async function declare(account: Account | undefined, born: string): Promise<Verdict> {
  const me = await account?.me();
  if (me?.declared) return judge(me);
  // nobody here yet, not even a guest, before the game line opens: the date makes one (net/account.ts)
  const r = await account?.declareAge(born);
  if (r?.ok) return judge(r.me);
  // given already, in another tab or by a call whose answer was lost: what is kept decides
  if (r?.why === 'age-given') {
    const kept = await account?.me();
    if (kept?.declared) return judge(kept);
  }
  // With the service away nothing can be kept: a grown one plays as on any visit without it, and the server's own door
  // asks once it is back.
  if (years(born) >= 18) return r && (me || r.why !== 'failed') ? r.why : 'in';
  // the date was not kept, but a young one has said it: another try with another date is no way in
  write(YOUNG_KEY, String(Date.now()));
  return 'teen';
}
