// The shop: what a player can order, what happens when the money arrives, and giving it back. Game items only
// (DECISIONS 0001.A3); boxes of chance are not sold at all until a lawyer has said how (0001.A10). Click and Payme
// speak to `click.ts` and `payme.ts`; every change of money is one transaction here, so a killed process leaves
// either all of it or none.
import { randomInt, randomUUID } from 'node:crypto';
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  NotFoundException,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { activeSanction, Current, may, type Session, SessionGuard, today } from './auth.ts';
import { Db, type Tables } from './db.ts';
import { Limit } from './limit.ts';

/** Real money stays closed until there is a contract with Click or Payme (0003.A17): that pull request changes this. */
const CONTRACT: boolean = false;
/** Payme ends a transaction after 12 hours; an unpaid order lives as long. */
export const TIMEOUT = 12 * 3_600_000;
const DIGITS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export type Code = 'click' | 'payme';

export interface Shop {
  mode: 'test' | 'live';
  click?: { service: string; merchant: string; secret: string };
  payme?: { merchant: string; key: string };
}

/** What the environment allows. Without a key the provider is off, and says so. */
export function configuredShop(env = process.env, say: (line: string) => void = console.warn): Shop | undefined {
  const mode = env.PAY_MODE || 'off';
  if (mode !== 'test' && !(mode === 'live' && CONTRACT)) {
    say(
      mode === 'off'
        ? 'PAY_MODE is off: payments are closed'
        : `PAY_MODE=${mode}: real money is closed, payments are off`,
    );
    return undefined;
  }
  const shop: Shop = { mode: mode as Shop['mode'] };
  const { CLICK_SERVICE_ID: service, CLICK_MERCHANT_ID: merchant, CLICK_SECRET_KEY: secret } = env;
  if (!(service && merchant && secret))
    say('CLICK_SERVICE_ID, CLICK_MERCHANT_ID or CLICK_SECRET_KEY is not set: Click is off');
  // Click has no test host: keys of a service that takes money would take it in test mode just the same
  else if (mode === 'test' && env.CLICK_TEST_SERVICE !== '1')
    say('CLICK_TEST_SERVICE is not 1, so these may be keys that take money: Click is off');
  else shop.click = { service, merchant, secret };
  if (env.PAYME_MERCHANT_ID && env.PAYME_KEY) shop.payme = { merchant: env.PAYME_MERCHANT_ID, key: env.PAYME_KEY };
  else say('PAYME_MERCHANT_ID or PAYME_KEY is not set: Payme is off');
  return shop;
}

/**
 * Where the player pays. Payme has a test host. Click has none, and its page takes real money from whoever holds
 * real keys, so in test mode no link to it is made: Click's test program is given the order number.
 */
export function checkout(shop: Shop, provider: Code, order: string, amount: number): string | null {
  if (provider === 'payme') {
    const host = shop.mode === 'live' ? 'https://checkout.paycom.uz' : 'https://test.paycom.uz';
    const params = `m=${shop.payme!.merchant};ac.order_id=${order};a=${amount}`;
    return `${host}/${Buffer.from(params).toString('base64')}`;
  }
  if (shop.mode !== 'live') return null;
  const { service, merchant } = shop.click!;
  const query = new URLSearchParams({
    service_id: service,
    merchant_id: merchant,
    amount: (amount / 100).toFixed(2),
    transaction_param: order,
  });
  return `https://my.click.uz/services/pay?${query}`;
}

/** A payment with its order, the row locked: two calls about one payment take turns. */
export interface Payment {
  id: string;
  state: string;
  amount: number;
  external_id: string | null;
  prepare_no: number | null;
  expires_at: Date | null;
  paid_at: Date | null;
  cancelled_at: Date | null;
  provider_time: Date | null;
  failure_code: string | null;
  provider: Code;
  purchase: string;
  account: string;
  number: string;
}

export const payments = (q: Kysely<Tables>) =>
  q
    .selectFrom('pay.payment as p')
    .innerJoin('pay.purchase as o', 'o.id', 'p.purchase_id')
    .innerJoin('pay.provider as v', 'v.id', 'p.provider_id')
    .select([
      'p.id',
      'p.state',
      'p.amount',
      'p.external_id',
      'p.prepare_no',
      'p.expires_at',
      'p.paid_at',
      'p.cancelled_at',
      'p.provider_time',
      'p.failure_code',
      'v.code as provider',
      'o.id as purchase',
      'o.account_id as account',
      'o.number',
    ]);

export const asPayment = (row: unknown): Payment => {
  const p = row as Payment & { amount: string | number };
  return { ...p, amount: Number(p.amount) };
};

export async function findPayment(
  q: Kysely<Tables>,
  provider: Code,
  by: { number: string } | { external: string },
): Promise<Payment | undefined> {
  const of = payments(q).where('v.code', '=', provider);
  const one = 'number' in by ? of.where('o.number', '=', by.number) : of.where('p.external_id', '=', by.external);
  const row = await one.forUpdate('p').executeTakeFirst();
  return row && asPayment(row);
}

export const expired = (p: Payment) => !!p.expires_at && p.expires_at.getTime() <= Date.now();

/** Why this account may not be sold to, if it may not: asked when ordering and again before money is taken. */
export async function refusal(q: Kysely<Tables>, account: string): Promise<string | undefined> {
  const a = await q
    .selectFrom('iam.account')
    .select(['state', 'age_mode', sql<number | null>`extract(year from age(${today}, birth_date))::int`.as('years')])
    .where('id', '=', account)
    .executeTakeFirstOrThrow();
  if (a.state === 'guest') return 'sign in first';
  if (a.state !== 'active' || (await activeSanction(q, account))) return 'not for this account';
  // a parent's approval of a child's purchase is not built, so until it is a child cannot buy
  if (a.age_mode === 'adult' || (a.years !== null && a.years >= 18)) return undefined;
  return a.years === null ? 'give your date of birth first' : 'only adults can buy';
}

/** What was reserved against the spending limits (the database checks them) is given back. */
const release = (q: Kysely<Tables>, p: Payment) =>
  sql`update pay.spending_counter c set spent = greatest(c.spent - ${p.amount}, 0)
    from pay.purchase o where o.id = ${p.purchase} and c.account_id = o.account_id and c.scope = 'all'
      and c.period_start = date_trunc(c.period, o.created_at)::date`.execute(q);

/** An unpaid payment and its order end. */
export async function cancel(q: Kysely<Tables>, p: Payment, reason: string): Promise<Date> {
  const at = new Date();
  await q
    .updateTable('pay.payment')
    .set({ state: 'cancelled', cancelled_at: at, failure_code: reason })
    .where('id', '=', p.id)
    .execute();
  await q.updateTable('pay.purchase').set({ state: 'cancelled' }).where('id', '=', p.purchase).execute();
  await release(q, p);
  return at;
}

/** Two sides of the books, which the database requires to sum to nothing. */
async function book(q: Kysely<Tables>, p: Payment, amount: number, refund: string | null): Promise<void> {
  const accounts = await q
    .selectFrom('pay.ledger_account')
    .select(['id', 'code'])
    .where('code', 'in', [`${p.provider}_receivable`, 'revenue'])
    .execute();
  const operation_id = randomUUID();
  await q
    .insertInto('pay.ledger_entry')
    .values(
      accounts.map((a) => ({
        operation_id,
        account_id: a.id,
        delta_amount: a.code === 'revenue' ? -amount : amount,
        payment_id: p.id,
        refund_id: refund,
      })),
    )
    .execute();
}

/** A receipt that waits for a fiscal terminal: none is connected yet. */
const receipt = (q: Kysely<Tables>, p: Payment, kind: 'sale' | 'refund') =>
  q
    .insertInto('pay.fiscal_receipt')
    .values({ payment_id: p.id, kind, total: p.amount, vat_total: 0, state: 'pending' })
    .execute();

/** The money is here: the item is the player's. Call it with the payment locked and unpaid. */
export async function settle(q: Kysely<Tables>, p: Payment): Promise<Date> {
  const at = new Date();
  await q.updateTable('pay.payment').set({ state: 'succeeded', paid_at: at }).where('id', '=', p.id).execute();
  await q.updateTable('pay.purchase').set({ state: 'fulfilled' }).where('id', '=', p.purchase).execute();
  await sql`insert into pay.entitlement (account_id, feature_code, origin, order_item_id, active)
    select ${p.account}, s.code, 'purchase', i.id, tstzrange(now(), null)
    from pay.order_item i join pay.sku s on s.id = i.sku_id where i.purchase_id = ${p.purchase}`.execute(q);
  await book(q, p, p.amount, null);
  await receipt(q, p, 'sale');
  return at;
}

/** A paid payment is given back in full: the item is taken away and the books say so. */
export async function refund(
  q: Kysely<Tables>,
  p: Payment,
  r: { reason: string; code: string; reference: string | null; by: string | null },
): Promise<Date> {
  const at = new Date();
  const { id } = await q
    .insertInto('pay.refund')
    .values({
      payment_id: p.id,
      amount: p.amount,
      reason: r.reason,
      state: 'done',
      external_id: r.reference,
      approved_by: r.by,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await q
    .updateTable('pay.payment')
    .set({ state: 'refunded', cancelled_at: at, failure_code: r.code })
    .where('id', '=', p.id)
    .execute();
  await q.updateTable('pay.purchase').set({ state: 'refunded' }).where('id', '=', p.purchase).execute();
  await sql`update pay.entitlement e set revoked_at = now() from pay.order_item i
    where e.order_item_id = i.id and i.purchase_id = ${p.purchase} and e.revoked_at is null`.execute(q);
  await book(q, p, -p.amount, id);
  await receipt(q, p, 'refund');
  await release(q, p);
  return at;
}

/** Every call of a provider that was proven to be theirs, once, with what was answered. */
export const record = (
  q: Kysely<Tables>,
  provider: Code,
  event: { id: string; method: string; payment: string | null; payload: object; response: object },
) =>
  sql`insert into pay.payment_event (payment_id, provider_id, external_event_id, method, payload, signature_ok, response)
    select ${event.payment}, v.id, ${event.id}, ${event.method}, ${JSON.stringify(event.payload)}, true,
      ${JSON.stringify(event.response)}
    from pay.provider v where v.code = ${provider} on conflict (provider_id, external_event_id) do nothing`.execute(q);

/** A player's own orders, newest first. */
export const ordersOf = (q: Kysely<Tables>, account: string) =>
  q
    .selectFrom('pay.purchase as o')
    .innerJoin('pay.order_item as i', 'i.purchase_id', 'o.id')
    .innerJoin('pay.sku as s', 's.id', 'i.sku_id')
    .leftJoin('pay.payment as p', 'p.purchase_id', 'o.id')
    .leftJoin('pay.fiscal_receipt as f', (j) => j.onRef('f.payment_id', '=', 'p.id').on('f.kind', '=', 'sale'))
    .select([
      'o.number as order',
      's.code as item',
      'o.total as amount',
      'o.state',
      'o.created_at as at',
      'f.state as receipt',
      'f.qr_url as receiptUrl',
    ])
    .where('o.account_id', '=', account)
    .orderBy('o.created_at', 'desc')
    .limit(1000)
    .execute();

@Injectable()
export class Pay {
  readonly shop = configuredShop();
  private rows?: Promise<{ currency: string; providers: Record<Code, string> }>;
  /** Against one account filling the database with orders. */
  private readonly orders = new Limit(20, 600_000);
  constructor(private readonly db: Db) {}

  /** The rows that payments point to, written once, when first needed. */
  private catalog() {
    this.rows ??= this.db.q
      .transaction()
      .execute(async (q) => {
        await sql`insert into core.currency (code, numeric_code, name) values ('UZS', 860, '{"uz":"Söm"}')
          on conflict do nothing`.execute(q);
        await sql`insert into pay.provider (code, name, amount_unit, capabilities) values
          ('click', '{"uz":"Click"}', 'som', '{card}'), ('payme', '{"uz":"Payme"}', 'tiyin', '{card}')
          on conflict do nothing`.execute(q);
        await sql`insert into pay.ledger_account (code, name, kind, currency_id)
          select v.code, json_build_object('uz', v.name), v.kind, c.id from core.currency c, (values
            ('revenue', 'Tuşum', 'income'), ('click_receivable', 'Click qarzi', 'asset'),
            ('payme_receivable', 'Payme qarzi', 'asset')) v(code, name, kind)
          where c.code = 'UZS' on conflict do nothing`.execute(q);
        const { id: currency } = await q
          .selectFrom('core.currency')
          .select('id')
          .where('code', '=', 'UZS')
          .executeTakeFirstOrThrow();
        const all = await q.selectFrom('pay.provider').select(['id', 'code']).execute();
        const providers = Object.fromEntries(all.map((v) => [v.code, v.id])) as Record<Code, string>;
        return { currency, providers };
      })
      .catch((e) => {
        this.rows = undefined;
        throw e;
      });
    return this.rows;
  }

  private sellable(q: Kysely<Tables> = this.db.q) {
    return q
      .selectFrom('pay.sku as s')
      .innerJoin('pay.price as p', 'p.sku_id', 's.id')
      .innerJoin('core.currency as c', 'c.id', 'p.currency_id')
      .leftJoin('biz.mxik_code as m', 'm.id', 's.mxik_code_id')
      .distinctOn('s.code')
      .select(['s.id', 's.code', 's.name', 'p.amount', 'm.code as mxik'])
      .where('s.is_active', '=', true)
      .where('s.kind', '=', 'game_item')
      .where('c.code', '=', 'UZS')
      .where('p.region_code', 'is', null)
      .where(sql<boolean>`p.active @> now()`)
      .orderBy('s.code')
      .orderBy(sql`lower(p.active)`, 'desc');
  }

  private providers(): Code[] {
    return (['click', 'payme'] as const).filter((c) => this.shop?.[c]);
  }

  async list() {
    const providers = this.providers();
    const items = providers.length ? await this.sellable().execute() : [];
    return {
      providers,
      test: this.shop?.mode === 'test',
      items: items.map((i) => ({ code: i.code, name: i.name, amount: Number(i.amount) })),
    };
  }

  async order(s: Session, code: string, provider: Code) {
    const shop = this.shop;
    if (!shop?.[provider]) throw new ServiceUnavailableException('payments are closed');
    if (!this.orders.take(s.account)) throw new HttpException('too many orders', 429);
    const ids = await this.catalog();
    const view = (number: string, amount: number, expires: Date) => ({
      order: number,
      provider,
      amount,
      currency: 'UZS',
      checkout: checkout(shop, provider, number, amount),
      expiresAt: expires,
    });
    return this.db.q.transaction().execute(async (q) => {
      // the lock the spending limit takes as well: one account orders one thing at a time
      await sql`select pg_advisory_xact_lock(hashtextextended(${s.account}::text, 0))`.execute(q);
      const why = await refusal(q, s.account);
      if (why) throw new ForbiddenException(why);
      const item = await this.sellable(q).where('s.code', '=', code).executeTakeFirst();
      if (!item) throw new NotFoundException('not for sale');
      const amount = Number(item.amount);
      const unpaid = await payments(q)
        .innerJoin('pay.order_item as i', 'i.purchase_id', 'o.id')
        .where('o.account_id', '=', s.account)
        .where('p.state', 'in', ['created', 'pending'])
        .forUpdate('p')
        .select('i.sku_id as sku')
        .execute();
      // asked after the lock above: a payment that was being taken is counted
      const owned = await q
        .selectFrom('pay.entitlement')
        .select('id')
        .where('account_id', '=', s.account)
        .where('feature_code', '=', item.code)
        .where('revoked_at', 'is', null)
        .where(sql<boolean>`active @> now()`)
        .executeTakeFirst();
      if (owned) throw new ConflictException('you have it already');
      for (const row of unpaid) {
        const p = asPayment(row);
        if (expired(p)) await cancel(q, p, '4');
        else if (row.sku === item.id) {
          // never two payments under way for one thing
          if (p.state === 'pending') throw new ConflictException('a payment for it is under way');
          if (p.provider === provider && p.amount === amount) return view(p.number, amount, p.expires_at!);
          await cancel(q, p, 'replaced');
        }
      }
      const number = `U${Array.from({ length: 11 }, () => DIGITS[randomInt(DIGITS.length)]).join('')}`;
      const { id: purchase } = await q
        .insertInto('pay.purchase')
        .values({ account_id: s.account, number, currency_id: ids.currency, subtotal: amount, total: amount })
        .returning('id')
        .executeTakeFirstOrThrow();
      await q
        .insertInto('pay.order_item')
        .values({
          purchase_id: purchase,
          sku_id: item.id,
          title: JSON.stringify(item.name),
          quantity: 1,
          unit_price: amount,
          mxik_code: item.mxik,
        })
        .execute();
      try {
        // the database refuses this when a spending limit would be passed
        await q.updateTable('pay.purchase').set({ state: 'awaiting_payment' }).where('id', '=', purchase).execute();
      } catch (e) {
        if ((e as { code?: string }).code === '23514') throw new ForbiddenException('spending limit reached');
        throw e;
      }
      await sql`insert into pay.spending_counter (account_id, scope, period, period_start, spent)
        select ${s.account}, 'all', v.period, date_trunc(v.period, now())::date, ${amount}
        from (values ('day'), ('month')) v(period)
        on conflict (account_id, scope, period, period_start)
        do update set spent = pay.spending_counter.spent + excluded.spent`.execute(q);
      const expires = new Date(Date.now() + TIMEOUT);
      await q
        .insertInto('pay.payment')
        .values({
          purchase_id: purchase,
          provider_id: ids.providers[provider],
          amount,
          idempotency_key: number,
          is_test: shop.mode === 'test',
          expires_at: expires,
        })
        .execute();
      return view(number, amount, expires);
    });
  }

  mine(s: Session) {
    return ordersOf(this.db.q, s.account).then((rows) => rows.map((r) => ({ ...r, amount: Number(r.amount) })));
  }

  /**
   * Click tells nothing of money it gave back, so a cashier writes it down here after doing it in Click's cabinet.
   * Payme calls us itself (`CancelTransaction`), so for it this is refused.
   */
  staffRefund(s: Session, body: z.infer<typeof REFUND>, ip: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      await may(q, s, 'pay.refund');
      const row = await payments(q).where('o.number', '=', body.order).forUpdate('p').executeTakeFirst();
      if (!row) throw new NotFoundException('no such order');
      const p = asPayment(row);
      if (p.provider === 'payme') throw new ConflictException('give it back in the Payme cabinet, Payme tells us');
      if (p.state !== 'succeeded') throw new ConflictException('there is nothing to give back');
      await refund(q, p, { reason: body.reason, code: body.reason, reference: body.reference, by: s.account });
      await q
        .insertInto('iam.audit')
        .values({
          actor_id: s.account,
          action: 'pay.refund',
          subject_kind: 'purchase',
          subject_id: p.purchase,
          after: JSON.stringify(body),
          ip,
        })
        .execute();
    });
  }
}

const ORDER = z.strictObject({ item: z.string().min(1).max(64), provider: z.enum(['click', 'payme']) });
const REFUND = z.strictObject({
  order: z.string().regex(/^[A-Z0-9]{1,32}$/),
  reason: z.enum(['customer', 'duplicate', 'fraud', 'minor', 'error']),
  /** What the provider's cabinet calls this return of money. */
  reference: z.string().regex(/^[\w-]{1,64}$/),
});

@Controller()
export class PayController {
  constructor(private readonly pay: Pay) {}

  @Get('shop')
  shop() {
    return this.pay.list();
  }

  @Post('shop/orders')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  order(@Current() s: Session, @Body({ schema: ORDER }) body: z.infer<typeof ORDER>) {
    return this.pay.order(s, body.item, body.provider);
  }

  @Get('me/orders')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  mine(@Current() s: Session) {
    return this.pay.mine(s);
  }

  @Post('staff/refunds')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  refund(@Current() s: Session, @Body({ schema: REFUND }) body: z.infer<typeof REFUND>, @Req() req: FastifyRequest) {
    return this.pay.staffRefund(s, body, req.ip);
  }
}
