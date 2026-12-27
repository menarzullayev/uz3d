// Click's SHOP API (docs.click.uz/en/shop-api): a form with `action` 0 (Prepare: may this order be paid?) and 1
// (Complete: the money is taken), signed with MD5 over the values and our secret. Always answered 200.
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { Body, Controller, HttpCode, Post, ServiceUnavailableException } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { Db, type Tables } from './db.ts';
import { cancel, expired, findPayment, Pay, type Payment, record, refusal, type Shop, settle } from './pay.ts';

const NOTES = {
  0: 'Success',
  [-1]: 'SIGN CHECK FAILED!',
  [-2]: 'Incorrect parameter amount',
  [-3]: 'Action not found',
  [-4]: 'Already paid',
  [-5]: 'User does not exist',
  [-6]: 'Transaction does not exist',
  [-7]: 'Failed to update user',
  [-8]: 'Error in request from click',
  [-9]: 'Transaction cancelled',
} as const;
type Error_ = keyof typeof NOTES;

const FORM = z.object({
  // past 15 digits a number would not be echoed back exactly
  click_trans_id: z.string().regex(/^\d{1,15}$/),
  service_id: z.string().regex(/^\d{1,18}$/),
  click_paydoc_id: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
  merchant_trans_id: z.string().max(64),
  merchant_prepare_id: z
    .string()
    .regex(/^\d{1,10}$/)
    .optional(),
  amount: z.string().max(24),
  action: z.string().max(2),
  error: z.string().regex(/^-?\d{1,9}$/),
  sign_time: z.string().regex(/^[\d :-]{1,32}$/),
  sign_string: z.string().regex(/^[\da-fA-F]{32}$/),
});
type Form = z.infer<typeof FORM>;

/** Soums as Click writes them ("1000", "1000.5", "1000.00") in tiyin; anything else is no amount. */
export function tiyin(som: string): number {
  const m = /^(\d{1,12})(?:\.(\d{1,2})0*)?$/.exec(som);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : Number.NaN;
}

export function sign(b: Omit<Form, 'sign_string' | 'error'>, secret: string): string {
  const prepared = b.action === '1' ? (b.merchant_prepare_id ?? '') : '';
  return createHash('md5')
    .update(b.click_trans_id + b.service_id + secret + b.merchant_trans_id + prepared + b.amount + b.action)
    .update(b.sign_time)
    .digest('hex');
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

@Controller()
export class ClickController {
  constructor(
    private readonly db: Db,
    private readonly pay: Pay,
  ) {}

  @Post('pay/click')
  @HttpCode(200)
  async call(@Body() body: unknown) {
    const keys: Shop['click'] = this.pay.shop?.click;
    if (!keys) throw new ServiceUnavailableException('Click is off');
    const form = FORM.safeParse(body);
    if (!form.success) return answer(-8);
    const b = form.data;
    if (!same(sign(b, keys.secret), b.sign_string.toLowerCase())) return answer(-1);
    if (b.service_id !== keys.service) return answer(-8);
    const echo = { click_trans_id: Number(b.click_trans_id), merchant_trans_id: b.merchant_trans_id };
    if (b.action !== '0' && b.action !== '1') return { ...echo, ...answer(-3) };
    // our numbers are letters and digits; anything else is not worth a question to the database
    if (!/^[A-Z0-9]{1,32}$/.test(b.merchant_trans_id)) return { ...echo, ...answer(-5) };
    const taken = async (q: Kysely<Tables>) => {
      const p = await findPayment(q, 'click', { number: b.merchant_trans_id });
      const reply = p ? { ...echo, ...(await this.step(q, b, p)) } : { ...echo, ...answer(-5) };
      const { sign_string: _, ...payload } = b;
      await record(q, 'click', {
        id: `${b.click_trans_id}:${b.action}:${reply.error}`,
        method: b.action === '0' ? 'Prepare' : 'Complete',
        payment: p?.id ?? null,
        payload,
        response: reply,
      });
      return reply;
    };
    return this.db.q
      .transaction()
      .execute(taken)
      .catch((e: Error) => {
        console.error('click:', e.message);
        return { ...echo, ...answer(-7) };
      });
  }

  private async step(q: Kysely<Tables>, b: Form, p: Payment) {
    const completing = b.action === '1';
    // only the transaction of the latest Prepare completes: any other is refused, and Click gives its money back
    if (completing && (b.merchant_prepare_id !== String(p.prepare_no) || b.click_trans_id !== p.external_id))
      return answer(-6);
    if (tiyin(b.amount) !== p.amount) return answer(-2);
    if (p.state === 'succeeded') return answer(-4);
    if (p.state !== 'created' && p.state !== 'pending') return answer(-9);
    if (Number(b.error) < 0 || expired(p)) {
      await cancel(q, p, expired(p) ? '4' : `click ${b.error}`);
      return answer(-9);
    }
    if (completing) {
      await settle(q, p);
      return { ...answer(0), merchant_confirm_id: p.prepare_no };
    }
    // the account may have been closed or sanctioned since it ordered
    if (await refusal(q, p.account)) return answer(-5);
    const prepare_no = p.prepare_no ?? randomInt(1, 2 ** 31 - 1);
    await q
      .updateTable('pay.payment')
      .set({ state: 'pending', external_id: b.click_trans_id, prepare_no })
      .where('id', '=', p.id)
      .execute();
    return { ...answer(0), merchant_prepare_id: prepare_no };
  }
}

const answer = (error: Error_) => ({ error, error_note: NOTES[error] });
