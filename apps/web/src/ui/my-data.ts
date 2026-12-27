// The player's own data: what to say when the account service did not do it, and the export as a file.
import type { Key } from '@uz3d/i18n';
import type { Account } from '../net/account.ts';

export type Reply = Awaited<ReturnType<Account['request']>>;

export function why(reply: Reply): Key {
  if (reply === 'switched') return 'account.why.switched';
  if (reply === 'unreached') return 'account.why.failed';
  // only a session made in the last minutes may take the data out or remove the account
  if (reply.status === 403) return 'account.data.stale';
  if (reply.status === 429) return 'account.export.many';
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
