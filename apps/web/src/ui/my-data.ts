// The player's own data: what to say when the account service did not do it, and the export as a file.
import type { Key } from '@uz3d/i18n';
import type { Account } from '../net/account.ts';

export type Reply = Awaited<ReturnType<Account['request']>>;

export function why(reply: Reply): Key {
  if (reply === 'switched') return 'account.why.switched';
  if (reply === 'unreached') return 'account.why.failed';
  // only a session made in the last minutes may take the data out or remove the account
  if (reply.status === 403) return 'account.data.stale';
  if (reply.status === 401) return 'account.data.ended';
  // the service also limits how often one network may ask anything
  if (reply.status === 429)
    return (reply.data as { message?: string } | undefined)?.message === 'too many exports'
      ? 'account.export.many'
      : 'account.too-fast';
  return 'account.why.failed';
}

export function saveFile(data: unknown): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'toshkent-3d.json';
  link.click();
  // not at once: some browsers read the file after the click has returned
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The date of birth as the service takes it; undefined for a half-filled one, or a day that has not been. */
export function bornOn(day: string, month: string, year: string, today = new Date()): string | undefined {
  const [d, m, y] = [Number(day), Number(month), Number(year)];
  const at = new Date(y, m - 1, d);
  // a date rolls over into the next month: 31 February would be taken for 3 March
  if (!d || !m || y < 1900 || at > today || at.getMonth() !== m - 1 || at.getDate() !== d) return;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Whole years since a YYYY-MM-DD date of birth. */
export function years(born: string, today = new Date()): number {
  const [y, m, d] = born.split('-').map(Number);
  const had = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  return today.getFullYear() - y - (had ? 0 : 1);
}
