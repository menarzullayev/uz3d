// Payme's Merchant API (developer.help.paycom.uz): JSON-RPC over one address, Basic authorization with the key of
// the till, amounts in tiyin, always answered 200. Every method answers the same when asked again.
import { createHash, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Header, HttpCode, Post, Req, ServiceUnavailableException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { Db, type Tables } from './db.ts';
import {
  asPayment,
  cancel,
  expired,
  findPayment,
  Pay,
  type Payment,
  payments,
  record,
  refund,
  refusal,
  settle,
  TIMEOUT,
} from './pay.ts';

/** Payme shows the message to the payer, in their language. */
const ERRORS = {
  [-32504]: ['Ruxsat yöq', 'Недостаточно прав', 'Not allowed'],
  [-32600]: ['Sörov notöğri', 'Неверный запрос', 'Bad request'],
  [-32601]: ['Bunday usul yöq', 'Метод не найден', 'No such method'],
  [-32700]: ['Sörovni öqib bölmadi', 'Ошибка разбора запроса', 'The request could not be read'],
  [-32400]: ['Ichki xato', 'Внутренняя ошибка', 'Internal error'],
  [-31001]: ['Summa notöğri', 'Неверная сумма', 'Wrong amount'],
  [-31003]: ['Tranzaksiya topilmadi', 'Транзакция не найдена', 'No such transaction'],
  [-31008]: ['Bu amalni bajarib bölmaydi', 'Невозможно выполнить операцию', 'The operation cannot be done'],
  // -31050…-31099: what is wrong with the order
  [-31050]: ['Buyurtma topilmadi', 'Заказ не найден', 'No such order'],
  [-31051]: ['Buyurtma yopilgan', 'Заказ закрыт', 'The order is closed'],
  [-31052]: ['Buyurtma boşqa tölovda', 'Заказ оплачивается', 'The order is being paid'],
} as const;

class Refused {
  readonly code: keyof typeof ERRORS;
  constructor(code: keyof typeof ERRORS) {
    this.code = code;
  }
}

const ID = z.string().regex(/^[\w-]{1,64}$/);
const TIME = z.int().min(0).max(8_640_000_000_000_000);
/** Anything but one of our numbers is no number: it reaches neither a query nor the journal. */
const NUMBER = z
  .string()
  .max(64)
  .transform((s) => (/^[A-Z0-9]{1,32}$/.test(s) ? s : ''));
const ORDER = z.object({ amount: z.int(), account: z.object({ order_id: NUMBER }) });
const METHODS = {
  CheckPerformTransaction: ORDER,
  CreateTransaction: ORDER.extend({ id: ID, time: TIME }),
  PerformTransaction: z.object({ id: ID }),
  CancelTransaction: z.object({ id: ID, reason: z.int().min(0).max(100) }),
  CheckTransaction: z.object({ id: ID }),
  GetStatement: z.object({ from: TIME, to: TIME }),
};
type Method = keyof typeof METHODS;
type Params<M extends Method> = z.infer<(typeof METHODS)[M]>;
/** The calls that change something are kept. */
const KEPT: string[] = ['CreateTransaction', 'PerformTransaction', 'CancelTransaction'];

const RPC = z.object({ method: z.string().max(64), params: z.unknown(), id: z.union([z.int(), ID]).optional() });

const STATE: Record<string, number> = { pending: 1, succeeded: 2, cancelled: -1, refunded: -2 };
const created = (p: Payment) => p.expires_at!.getTime() - TIMEOUT;
const view = (p: Payment) => ({
  create_time: created(p),
  perform_time: p.paid_at?.getTime() ?? 0,
  cancel_time: p.cancelled_at?.getTime() ?? 0,
  transaction: p.id,
  state: STATE[p.state],
  reason: p.cancelled_at ? Number(p.failure_code) : null,
});

/** The login is not looked at: the key is the secret. */
function authorized(header: string | undefined, key: string): boolean {
  if (!header?.startsWith('Basic ')) return false;
  const given = Buffer.from(header.slice(6), 'base64').toString();
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given.slice(given.indexOf(':') + 1)), digest(key));
}

@Controller()
export class PaymeController {
  constructor(
    private readonly db: Db,
    private readonly pay: Pay,
  ) {}

  @Post('pay/payme')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async call(@Body() body: unknown, @Req() req: FastifyRequest) {
    const keys = this.pay.shop?.payme;
    if (!keys) throw new ServiceUnavailableException('Payme is off');
    const rpc = RPC.safeParse(body);
    const id = rpc.success ? (rpc.data.id ?? null) : null;
    const no = (code: keyof typeof ERRORS, about?: string) => {
      const [uz, ru, en] = ERRORS[code];
      // for an order, Payme asks which field was wrong
      return {
        id,
        error: { code, message: { uz, ru, en }, data: code <= -31050 && code >= -31099 ? 'order_id' : about },
      };
    };
    if (!authorized(req.headers.authorization, keys.key)) return no(-32504);
    if (body === undefined) return no(-32700);
    if (!rpc.success) return no(-32600);
    const method = rpc.data.method as Method;
    if (!Object.hasOwn(METHODS, method)) return no(-32601, method);
    const params = METHODS[method].safeParse(rpc.data.params);
    if (!params.success) return no(-32600);
    try {
      const result = await this.db.q.transaction().execute(async (q) => {
        // a refusal is returned, not thrown, where something (a time-out) was written before it
        const out = await this[method](q, params.data as never);
        if (KEPT.includes(method)) {
          const about = params.data as { id: string };
          const p = await findPayment(q, 'payme', { external: about.id });
          await record(q, 'payme', {
            id: `${about.id}:${method}:${out instanceof Refused ? out.code : 0}`,
            method,
            payment: p?.id ?? null,
            payload: params.data,
            response: out instanceof Refused ? { error: out.code } : out,
          });
        }
        return out;
      });
      return result instanceof Refused ? no(result.code) : { id, result };
    } catch (e) {
      console.error(`payme ${method}:`, (e as Error).message);
      return no(-32400);
    }
  }

  /** The order a transaction may be made for. */
  private async order(q: Kysely<Tables>, { account, amount }: Params<'CheckPerformTransaction'>) {
    const number = account.order_id;
    const p = await findPayment(q, 'payme', { number });
    if (!p) return new Refused(-31050);
    if (p.state === 'pending') return new Refused(-31052);
    if (p.state !== 'created' || expired(p)) return new Refused(-31051);
    if (amount !== p.amount) return new Refused(-31001);
    // the account may have been closed or sanctioned since it ordered
    return (await refusal(q, p.account)) ? new Refused(-31050) : p;
  }

  async CheckPerformTransaction(q: Kysely<Tables>, params: Params<'CheckPerformTransaction'>) {
    const p = await this.order(q, params);
    return p instanceof Refused ? p : { allow: true };
  }

  async CreateTransaction(q: Kysely<Tables>, params: Params<'CreateTransaction'>) {
    // two calls about one order take turns, so that the second sees what the first made
    await findPayment(q, 'payme', { number: params.account.order_id });
    let p = await findPayment(q, 'payme', { external: params.id });
    if (p) {
      if (p.state !== 'pending') return new Refused(-31008);
      if (expired(p)) {
        await cancel(q, p, '4');
        return new Refused(-31008);
      }
    } else {
      const order = await this.order(q, params);
      if (order instanceof Refused) return order;
      // twelve hours from when Payme made it, not from when it reached us
      const born = Math.min(params.time, Date.now());
      if (born + TIMEOUT <= Date.now()) return new Refused(-31008);
      p = { ...order, expires_at: new Date(born + TIMEOUT) };
      await q
        .updateTable('pay.payment')
        .set({
          state: 'pending',
          external_id: params.id,
          provider_time: new Date(params.time),
          expires_at: p.expires_at,
        })
        .where('id', '=', p.id)
        .execute();
    }
    return { create_time: created(p), transaction: p.id, state: 1 };
  }

  async PerformTransaction(q: Kysely<Tables>, { id }: Params<'PerformTransaction'>) {
    const p = await findPayment(q, 'payme', { external: id });
    if (!p) return new Refused(-31003);
    if (p.state === 'succeeded') return { transaction: p.id, perform_time: p.paid_at!.getTime(), state: 2 };
    if (p.state !== 'pending') return new Refused(-31008);
    if (expired(p)) {
      await cancel(q, p, '4');
      return new Refused(-31008);
    }
    const at = await settle(q, p);
    return { transaction: p.id, perform_time: at.getTime(), state: 2 };
  }

  async CancelTransaction(q: Kysely<Tables>, { id, reason }: Params<'CancelTransaction'>) {
    const p = await findPayment(q, 'payme', { external: id });
    if (!p) return new Refused(-31003);
    const done = (at: Date, state: number) => ({ transaction: p.id, cancel_time: at.getTime(), state });
    if (p.state === 'pending') return done(await cancel(q, p, String(reason)), -1);
    // money given back from Payme's side: the item goes with it
    if (p.state === 'succeeded') {
      const why = reason === 5 ? 'customer' : 'error';
      return done(await refund(q, p, { reason: why, code: String(reason), reference: id, by: null }), -2);
    }
    return done(p.cancelled_at!, STATE[p.state]!);
  }

  async CheckTransaction(q: Kysely<Tables>, { id }: Params<'CheckTransaction'>) {
    const p = await findPayment(q, 'payme', { external: id });
    return p ? view(p) : new Refused(-31003);
  }

  async GetStatement(q: Kysely<Tables>, { from, to }: Params<'GetStatement'>) {
    const rows = await payments(q)
      .where('v.code', '=', 'payme')
      .where(sql<boolean>`p.provider_time between ${new Date(from)} and ${new Date(to)}`)
      .orderBy('p.provider_time')
      .limit(10_000)
      .execute();
    return {
      transactions: rows.map(asPayment).map((p) => ({
        id: p.external_id,
        time: p.provider_time!.getTime(),
        amount: p.amount,
        account: { order_id: p.number },
        ...view(p),
      })),
    };
  }
}
