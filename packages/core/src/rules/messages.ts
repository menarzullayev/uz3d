/**
 * What the play rules say to the client and hear from it. The protocol carries them as one slow message type,
 * so a new job or shop only changes this file.
 */
import { z } from 'zod';
import { REASONS } from './ledger.ts';

const whole = z.number().int();
const job = z.enum(['taxi', 'delivery']);

export const playCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('me') }),
  z.object({ type: z.literal('job'), kind: job, do: z.enum(['ask', 'accept', 'cancel']) }),
]);
export type PlayCommand = z.infer<typeof playCommand>;

export const playEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('me'), balance: whole, xp: whole, level: whole }),
  z.object({ type: z.literal('money'), delta: whole, balance: whole, reason: z.enum(REASONS) }),
  z.object({ type: z.literal('xp'), gained: whole, total: whole }),
  z.object({ type: z.literal('level'), level: whole }),
  z.object({
    type: z.literal('job'),
    kind: job,
    state: z.enum(['offered', 'accepted', 'picked_up', 'done', 'failed', 'cancelled']),
    /** Where to go now: x, z. */
    target: z.tuple([z.number(), z.number()]),
    /** The way there by road from where the car was, x, z, x, z, ... */
    route: z.array(z.number()),
    fare: whole,
    secondsLeft: whole,
    /** Parcels only: fragile ones pay more and break sooner. `condition` is percent. */
    fragile: z.boolean().optional(),
    condition: whole.optional(),
    earned: whole.optional(),
    rating: whole.optional(),
    tip: whole.optional(),
    why: z.enum(['expired', 'too-late', 'too-fast', 'broken']).optional(),
  }),
  z.object({ type: z.literal('refused'), code: z.string().max(40) }),
]);
export type PlayEvent = z.infer<typeof playEvent>;
