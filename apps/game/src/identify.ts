// Who a `hello` token belongs to: a ticket signed by the API, good for one entry.
import type { KeyObject } from 'node:crypto';
import type { Identity } from './feature.ts';
import { nearMark, readTicket, TICKET_SECONDS } from './ticket.ts';

export function ticketIdentify(key: KeyObject, clock = () => Date.now() / 1000) {
  /** `used` is empty after a restart, so nothing signed before the start gets in. */
  const started = Math.floor(clock());
  const used = new Map<string, number>();
  let sweep = 0;
  return async (token: string | undefined): Promise<Identity | undefined> => {
    const now = clock();
    const t = token ? readTicket(token, key, now) : undefined;
    if (!t || t.expires - TICKET_SECONDS < started || used.has(t.id)) return undefined;
    if (now >= sweep) {
      sweep = now + 10;
      for (const [id, expires] of used) if (expires <= now) used.delete(id);
    }
    used.set(t.id, t.expires);
    // a guest too: without a code nobody could report or block one
    const code = { ...(t.code && { code: t.code }), ...(t.veil && { veil: t.veil }) };
    const who = {
      account: t.account,
      guest: t.guest,
      name: t.guest ? '' : t.name,
      ...code,
      adult: t.age === 'adult',
      issued: t.expires - TICKET_SECONDS,
      ...(t.near && { near: (account: string) => nearMark(t.id, account) === t.near }),
    };
    return t.declared ? who : { ...who, undeclared: true };
  };
}
