// Who may go in from the first scene's card, by the rule of the account window: adults only, the date kept once.
import type { Account, Me, Why } from '../net/account.ts';
import { years } from './my-data.ts';
import { ADULT_KEY, read, write, YOUNG_KEY } from './settings.ts';
import { noteYoung, youngToday } from './stopped.ts';

/** `ask`: nothing is known of who is here. */
export type Verdict = 'in' | 'teen' | 'ask' | Why;

/** How long a guest's session, made as the line opens, is waited for before the service counts as away. */
const PAUSE = 1500;

async function who(account: Account | undefined, pause = PAUSE): Promise<Me | undefined> {
  const me = await account?.me();
  if (me || !account) return me;
  await new Promise((done) => setTimeout(done, pause));
  return account.me();
}

function judge(me: Me): Verdict {
  noteYoung(me);
  if (me.age !== 'adult') return 'teen';
  write(ADULT_KEY, '1');
  return 'in';
}

/** What is known before anything is typed. */
export async function known(account: Account | undefined, pause?: number): Promise<Verdict> {
  if (youngToday(read(YOUNG_KEY), Date.now())) return 'teen';
  const me = await who(account, pause);
  return me?.declared ? judge(me) : 'ask';
}

/** `born` is YYYY-MM-DD, said back as an age and agreed to. */
export async function declare(account: Account | undefined, born: string, pause?: number): Promise<Verdict> {
  const me = await who(account, pause);
  if (me?.declared) return judge(me);
  if (!me) {
    // The service is away and nothing can be kept. A young one still does not go in; an adult plays as on any visit
    // without the service, and the server's own door asks once it is back.
    if (years(born) >= 18) return 'in';
    write(YOUNG_KEY, String(Date.now()));
    return 'teen';
  }
  const r = await account!.declareAge(born);
  if (r.ok) return judge(r.me);
  if (years(born) >= 18) return r.why;
  // the date was not kept, but a young one has said it: another try with another date is no way in
  write(YOUNG_KEY, String(Date.now()));
  return 'teen';
}
