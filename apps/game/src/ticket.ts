// The pass from the API to the game server: the API signs it, the game server checks it without the database.
// Ed25519, so a game server only holds the public key and cannot make tickets.
import { createHash, createPrivateKey, createPublicKey, type KeyObject, sign, verify } from 'node:crypto';

export interface Ticket {
  /** iam.account id. */
  account: string;
  /** game.player id. */
  player: string;
  name: string;
  /** iam.account public code. */
  code?: string;
  /** Of a member: a code of this visit alone, for whoever is not told `code` and must still be able to report them. */
  veil?: string;
  /** Not logged in with any provider yet. */
  guest: boolean;
  age: 'teen' | 'adult';
  /** Has said when they were born. `age` alone is `teen` for whoever has not. */
  declared?: boolean;
  /** Unique per ticket: each one gets in once. */
  id: string;
  /** Unix seconds. */
  expires: number;
  /** Came by a friend's link: `nearMark` of the friend, to appear beside. */
  near?: string;
}
/** The holder can read a ticket, so it names the friend by a hash that is another one on every ticket. */
export const nearMark = (ticket: string, account: string) =>
  createHash('sha256').update(`${ticket}:${account}`).digest('base64url');
export const TICKET_SECONDS = 60;
/** A genuine ticket is under 900 characters; anything longer is not worth a signature check. */
const LONGEST = 1024;

function ed25519(key: KeyObject): KeyObject {
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('the ticket key must be Ed25519');
  return key;
}
/** Keys are base64 DER, one line each, so they fit in an environment variable. */
export const signingKey = (base64: string) =>
  ed25519(createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' }));
export const checkingKey = (base64: string) =>
  ed25519(createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' }));

export function signTicket(ticket: Ticket, key: KeyObject): string {
  const body = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), key).toString('base64url')}`;
}

/** Undefined for anything that is not a genuine, current ticket: the sender is untrusted. */
export function readTicket(text: string, key: KeyObject, now = Date.now() / 1000): Ticket | undefined {
  if (text.length > LONGEST) return undefined;
  const [body, signature, rest] = text.split('.');
  if (!signature || rest !== undefined) return undefined;
  if (!verify(null, Buffer.from(body), key, Buffer.from(signature, 'base64url'))) return undefined;
  const t = JSON.parse(Buffer.from(body, 'base64url').toString()) as Ticket; // signed by the API, so well formed
  return t.expires > now ? t : undefined;
}
