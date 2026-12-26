/**
 * What the play rules say to the client and hear from it. The protocol carries them as one slow message type,
 * so a new job or shop only changes this file.
 */
import { z } from 'zod';
import { REASONS } from './ledger.ts';

const whole = z.number().int();

export const playCommand = z.discriminatedUnion('type', [z.object({ type: z.literal('me') })]);
export type PlayCommand = z.infer<typeof playCommand>;

export const playEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('me'), balance: whole, xp: whole, level: whole }),
  z.object({ type: z.literal('money'), delta: whole, balance: whole, reason: z.enum(REASONS) }),
  z.object({ type: z.literal('xp'), gained: whole, total: whole }),
  z.object({ type: z.literal('level'), level: whole }),
]);
export type PlayEvent = z.infer<typeof playEvent>;
