// What the players nearby get of a guest instead of the account's code: the account and the day, sealed, a new one on
// every visit. Nobody can follow the person by it, and only this service can tell whom a report means.
import { createCipheriv, createDecipheriv, hkdfSync, type KeyObject, randomBytes } from 'node:crypto';
import { sql } from 'kysely';

/** A code in an old screenshot stops working. */
const DAYS = 30;
/** 12 bytes of nonce, 18 sealed, 16 of the tag, in base64url. A public code is at most 16 long. */
export const SEALED = /^[A-Za-z0-9_-]{62}$/;
const today = () => Math.floor(Date.now() / 86_400_000);

export function guestCodes(ticketKey: KeyObject) {
  const secret = ticketKey.export({ format: 'der', type: 'pkcs8' });
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'guest-code', 32));
  return {
    seal(account: string, day = today()): string {
      const plain = Buffer.alloc(18);
      plain.write(account.replaceAll('-', ''), 'hex');
      plain.writeUInt16BE(day, 16);
      const nonce = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, nonce);
      return Buffer.concat([nonce, c.update(plain), c.final(), c.getAuthTag()]).toString('base64url');
    },
    /** The account, or nothing for a code that is not ours, was changed or is too old. */
    open(code: string): string | undefined {
      if (!SEALED.test(code)) return;
      const b = Buffer.from(code, 'base64url');
      const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
      d.setAuthTag(b.subarray(30));
      try {
        const plain = Buffer.concat([d.update(b.subarray(12, 30)), d.final()]);
        if (today() - plain.readUInt16BE(16) > DAYS) return;
        return plain.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
      } catch {
        return;
      }
    },
  };
}
export type GuestCodes = ReturnType<typeof guestCodes>;

/** Whether `account` had no sign-in yet at `when` (column names): what was said of a guest stays said of a guest. */
export const wasGuest = (account: string, when: string) =>
  sql<boolean>`not exists (select from iam.identity gi
    where gi.account_id = ${sql.ref(account)} and gi.created_at <= ${sql.ref(when)})`;
