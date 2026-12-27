// The shop against the real database and real sockets: who may order, what Click and Payme send, what a hostile
// sender sends, the books, and a process killed in the middle of taking the money.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createApp } from '../dist/app.js';
import { tiyin } from '../dist/click.js';
import { configuredShop } from '../dist/pay.js';

// the server as its own role, the test's own hands as the superuser
process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');
const secret = () => randomBytes(18).toString('hex');
const KEYS = {
  PAY_MODE: 'test',
  CLICK_SERVICE_ID: '1001',
  CLICK_MERCHANT_ID: '2002',
  CLICK_SECRET_KEY: secret(),
  CLICK_TEST_SERVICE: '1',
  PAYME_MERCHANT_ID: 'till-1',
  PAYME_KEY: secret(),
};
Object.assign(process.env, KEYS);

let app;
let url;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
const one = async (sql, values) => (await rows(sql, values))[0];

const listen = async () => {
  const made = await createApp();
  await made.listen(0, '127.0.0.1');
  return [made, (await made.getUrl()).replace('[::1]', '127.0.0.1')];
};

before(async () => {
  await db.connect();
  [app, url] = await listen();
  await db.query(
    `insert into core.currency (code, numeric_code, name) values ('UZS', 860, '{"uz":"Som"}') on conflict do nothing`,
  );
  for (const [code, kind, price] of [
    ['hat', 'game_item', 500_000],
    ['scooter', 'game_item', 2_500_050],
    ['flag', 'game_item', 100_000],
    ['kite', 'game_item', 100_000],
    ['box', 'loot_box', 100_000],
  ]) {
    const { id } = await one(`insert into pay.sku (code, name, kind) values ($1, '{"uz":"x"}', $2) returning id`, [
      code,
      kind,
    ]);
    await db.query(
      `insert into pay.price (sku_id, currency_id, amount, active)
       select $1, id, $2, tstzrange(now() - interval '1 day', null) from core.currency where code = 'UZS'`,
      [id, price],
    );
  }
});
after(async () => {
  await app.close();
  await db.end();
});

let n = 0;
const from = () => ({ 'x-forwarded-for': `198.51.100.${++n % 250}` });
async function send(base, route, { token, body, type, headers, method } = {}) {
  const r = await fetch(base + route, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      ...from(),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': type ?? 'application/json' }),
      ...headers,
    },
    body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const api = (route, options) => send(url, route, options);

/** A signed-in adult, unless said otherwise. */
async function player({ state = 'active', born = '1990-05-05' } = {}) {
  const { body } = await api('/auth/guest', { method: 'POST' });
  const { id } = await one('select id from iam.account where public_code = $1', [body.account.code]);
  await db.query('update iam.account set state = $2, birth_date = $3 where id = $1', [id, state, born]);
  return { token: body.token, code: body.account.code, id };
}
const order = (p, item, provider) => api('/shop/orders', { token: p.token, body: { item, provider } });

const md5 = (s) => createHash('md5').update(s).digest('hex');
let trans = 7000;
/** What Click sends, signed with our secret unless the test changes something after signing. */
function click(order, { action = '0', prepare, amount = '5000.00', error = '0', id = ++trans, ...after } = {}) {
  const b = {
    click_trans_id: String(id),
    service_id: KEYS.CLICK_SERVICE_ID,
    click_paydoc_id: '1',
    merchant_trans_id: order,
    ...(prepare !== undefined && { merchant_prepare_id: String(prepare) }),
    amount,
    action,
    error,
    error_note: 'Success',
    sign_time: '2026-12-27 10:00:00',
  };
  b.sign_string = md5(
    b.click_trans_id +
      b.service_id +
      KEYS.CLICK_SECRET_KEY +
      b.merchant_trans_id +
      (action === '1' ? b.merchant_prepare_id : '') +
      b.amount +
      b.action +
      b.sign_time,
  );
  return new URLSearchParams({ ...b, ...after }).toString();
}
const toClick = (body, base = url) =>
  send(base, '/pay/click', { body, type: 'application/x-www-form-urlencoded' }).then((r) => r.body);

const basic = (key) => `Basic ${Buffer.from(`Paycom:${key}`).toString('base64')}`;
const payme = async (method, params, { key = KEYS.PAYME_KEY, raw } = {}) => {
  const r = await api('/pay/payme', {
    body: raw ?? { method, params, id: 1 },
    type: 'text/json; charset=UTF-8',
    headers: key === null ? {} : { authorization: basic(key) },
  });
  assert.equal(r.status, raw === undefined ? 200 : r.status);
  return r.body;
};

const paymentOf = (number) =>
  one(
    `select p.*, o.state as order_state from pay.payment p join pay.purchase o on o.id = p.purchase_id
     where o.number = $1`,
    [number],
  );
const owned = async (account) =>
  (await rows('select feature_code from pay.entitlement where account_id = $1 and revoked_at is null', [account])).map(
    (r) => r.feature_code,
  );
const books = async (number) =>
  (
    await rows(
      `select a.code, sum(e.delta_amount)::int as sum, count(*)::int as n from pay.ledger_entry e
       join pay.ledger_account a on a.id = e.account_id
       join pay.payment p on p.id = e.payment_id join pay.purchase o on o.id = p.purchase_id
       where o.number = $1 group by a.code order by a.code`,
      [number],
    )
  ).map((r) => [r.code, r.sum, r.n]);
const spent = async (account) =>
  Number(
    (
      await one(
        `select coalesce(sum(spent), 0) as s from pay.spending_counter where account_id = $1 and period = 'day'`,
        [account],
      )
    ).s,
  );

test('the switch: closed unless asked for, real money closed, a provider without keys off', () => {
  const said = [];
  const say = (line) => said.push(line);
  assert.equal(configuredShop({}, say), undefined);
  assert.equal(configuredShop({ ...KEYS, PAY_MODE: 'live' }, say), undefined);
  assert.equal(configuredShop({ ...KEYS, PAY_MODE: 'yes' }, say), undefined);
  assert.match(said[1], /real money is closed/);
  const half = configuredShop({ PAY_MODE: 'test', PAYME_MERCHANT_ID: 'x', PAYME_KEY: 'y', CLICK_SERVICE_ID: '1' }, say);
  assert.deepEqual([!!half.payme, !!half.click], [true, false]);
  assert.match(said.at(-1), /Click is off/);
  // with no word that the keys are of a test service, Click stays off: it has no test host
  assert.equal(configuredShop({ ...KEYS, CLICK_TEST_SERVICE: '' }, say).click, undefined);
  assert.ok(!said.join().includes(KEYS.PAYME_KEY));
  assert.deepEqual(['1000', '1000.5', '1000.00', '0.01', '25000.50', '1.005', '-1', '1e3', ''].map(tiyin), [
    100000,
    100050,
    100000,
    1,
    2500050,
    Number.NaN,
    Number.NaN,
    Number.NaN,
    Number.NaN,
  ]);
});

test('with payments off nothing is sold and nothing is taken', async () => {
  delete process.env.PAY_MODE;
  const [closed, base] = await listen();
  process.env.PAY_MODE = 'test';
  try {
    const p = await player();
    assert.deepEqual((await send(base, '/shop')).body, { providers: [], test: false, items: [] });
    const r = await send(base, '/shop/orders', { token: p.token, body: { item: 'hat', provider: 'payme' } });
    assert.equal(r.status, 503);
    assert.equal((await send(base, '/pay/click', { body: {} })).status, 503);
    assert.equal((await send(base, '/pay/payme', { body: {} })).status, 503);
  } finally {
    await closed.close();
  }
});

test('who may order what', async () => {
  const shop = (await api('/shop')).body;
  assert.deepEqual([shop.test, shop.providers], [true, ['click', 'payme']]);
  assert.deepEqual(
    shop.items.map((i) => [i.code, i.amount]),
    [
      ['flag', 100_000],
      ['hat', 500_000],
      ['kite', 100_000],
      ['scooter', 2_500_050],
    ],
  );
  assert.equal((await api('/shop/orders', { body: { item: 'hat', provider: 'payme' } })).status, 401);
  for (const [who, why] of [
    [{ state: 'guest' }, /sign in first/],
    [{ born: null }, /date of birth/],
    [{ born: `${new Date().getUTCFullYear() - 15}-01-01` }, /only adults/],
  ]) {
    const r = await order(await player(who), 'hat', 'payme');
    assert.equal(r.status, 403);
    assert.match(r.body.message, why);
  }
  const banned = await player();
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'permanent_ban', '{"uz":"x"}', tstzrange(now(), null))`,
    [banned.id],
  );
  assert.equal((await order(banned, 'hat', 'payme')).status, 403);

  const p = await player();
  assert.equal((await order(p, 'box', 'payme')).status, 404, 'no boxes of chance for money');
  assert.equal((await order(p, 'nothing', 'payme')).status, 404);
  assert.equal((await order(p, 'hat', 'uzum')).status, 400);
  assert.equal(
    (await api('/shop/orders', { token: p.token, body: { item: 'hat', provider: 'payme', amount: 1 } })).status,
    400,
  );

  const first = (await order(p, 'hat', 'payme')).body;
  assert.match(first.order, /^U[A-Z2-9]{11}$/);
  const link = new URL(first.checkout);
  assert.equal(link.host, 'test.paycom.uz');
  assert.equal(
    Buffer.from(link.pathname.slice(1), 'base64').toString(),
    `m=till-1;ac.order_id=${first.order};a=500000`,
  );
  // asking again is the same order; the other provider replaces it, and in test mode there is no page of Click
  assert.equal((await order(p, 'hat', 'payme')).body.order, first.order);
  const second = (await order(p, 'hat', 'click')).body;
  assert.notEqual(second.order, first.order);
  assert.equal(second.checkout, null);
  assert.equal((await paymentOf(first.order)).state, 'cancelled');
  assert.equal(await spent(p.id), 500_000, 'only the order that stands is counted');
  // many at once make one
  const many = await Promise.all(Array.from({ length: 6 }, () => order(p, 'flag', 'payme')));
  assert.equal(new Set(many.map((r) => r.body.order)).size, 1);
});

test('a spending limit is kept, and an order that ended is not counted', async () => {
  const p = await player();
  await db.query(
    `insert into pay.spending_limit (account_id, scope, period, amount, set_by, active_from)
     values ($1, 'all', 'day', 150000, 'self', now() - interval '1 day')`,
    [p.id],
  );
  assert.equal((await order(p, 'hat', 'payme')).status, 403);
  const flag = (await order(p, 'flag', 'payme')).body;
  const r = await order(p, 'kite', 'payme');
  assert.equal(r.status, 403);
  assert.match(r.body.message, /spending limit/);
  // the first is not paid in time: the next order ends it and gets through
  await db.query(
    `update pay.payment set expires_at = now() - interval '1 minute' where purchase_id = (select id from pay.purchase where number = $1)`,
    [flag.order],
  );
  assert.equal((await order(p, 'kite', 'payme')).status, 201);
  assert.equal((await paymentOf(flag.order)).state, 'cancelled');
  assert.equal(await spent(p.id), 100_000);
});

test('Click: only a signed call is heard, and the money is counted once', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'hat', 'click')).body;

  assert.equal((await toClick(click(number, { sign_string: '0'.repeat(32) }))).error, -1);
  assert.equal((await toClick(click(number, { after: 1, amount: '1.00', sign_string: md5('x') }))).error, -1);
  assert.equal((await toClick(click(number, { service_id: '9' }))).error, -1, 'signed for another service');
  assert.equal((await rows('select id from pay.payment_event')).length, 0, 'unsigned calls leave nothing');
  assert.equal((await toClick(click('UNOTHERE2222'))).error, -5);
  assert.equal((await toClick(click("U' or 1=1 --"))).error, -5);
  assert.equal((await toClick(click(number, { amount: '5000.01' }))).error, -2);
  assert.equal((await toClick(click(number, { amount: 'five' }))).error, -2);
  assert.equal((await toClick(click(number, { action: '7' }))).error, -3);
  assert.equal((await toClick(click(number, { action: '1', prepare: 5 }))).error, -6);
  assert.equal((await toClick('garbage=1')).error, -8);
  assert.equal((await toClick(`${click(number)}&amount=1`)).error, -8, 'a value given twice');
  assert.equal((await toClick(click(number, { sign_time: '\u0000' }))).error, -8);
  assert.equal((await toClick(click(number, { sign_string: 'é'.repeat(32) }))).error, -8);
  assert.equal((await paymentOf(number)).state, 'created');

  const prepared = await toClick(click(number, { id: 9001 }));
  assert.equal(prepared.error, 0);
  assert.ok(prepared.merchant_prepare_id > 0);
  assert.equal((await toClick(click(number, { id: 9001 }))).merchant_prepare_id, prepared.merchant_prepare_id);
  assert.equal((await order(p, 'hat', 'payme')).status, 409, 'one payment under way');

  const done = { action: '1', prepare: prepared.merchant_prepare_id, id: 9001 };
  const together = await Promise.all(Array.from({ length: 8 }, () => toClick(click(number, done))));
  assert.deepEqual(together.map((r) => r.error).sort(), [-4, -4, -4, -4, -4, -4, -4, 0].sort());
  assert.deepEqual(await owned(p.id), ['hat']);
  assert.deepEqual(await books(number), [
    ['click_receivable', 500_000, 1],
    ['revenue', -500_000, 1],
  ]);
  const paid = await paymentOf(number);
  assert.deepEqual([paid.state, paid.order_state, paid.external_id], ['succeeded', 'fulfilled', '9001']);
  assert.equal((await one('select state from pay.fiscal_receipt where payment_id = $1', [paid.id])).state, 'pending');
  assert.equal((await order(p, 'hat', 'payme')).status, 409, 'had already');
  assert.equal(await spent(p.id), 500_000);
  const mine = (await api('/me/orders', { token: p.token })).body;
  assert.deepEqual(
    mine.map((o) => [o.order, o.item, o.amount, o.state, o.receipt]),
    [[number, 'hat', 500_000, 'fulfilled', 'pending']],
  );
  const exported = (await api('/me/export', { token: p.token })).body;
  assert.equal(exported.orders[0].order, number);
  assert.equal((await api('/me/orders', { token: (await player()).token })).body.length, 0);
});

test('Click: only the latest try completes, so that nobody pays twice', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'hat', 'click')).body;
  const first = await toClick(click(number, { id: 8001 }));
  const second = await toClick(click(number, { id: 8002 }));
  const complete = (id, extra) =>
    toClick(click(number, { id, action: '1', prepare: first.merchant_prepare_id, ...extra }));
  assert.equal(second.merchant_prepare_id, first.merchant_prepare_id);
  assert.equal((await complete(8001, { error: '-1' })).error, -6, 'an old try cannot end the order');
  assert.equal((await complete(8001)).error, -6);
  assert.equal((await complete(8003)).error, -6, 'never prepared');
  assert.equal((await complete(8002)).error, 0);
  assert.equal((await complete(8002)).error, -4);
  assert.equal((await complete(8001)).error, -6, 'its money goes back, it is not told the order was paid by it');
  assert.equal((await books(number)).length, 2);
  // every different answer is kept: the refusal does not hide the payment
  const kept = await rows(`select external_event_id from pay.payment_event where external_event_id like '8002:%'`);
  assert.deepEqual(kept.map((r) => r.external_event_id).sort(), ['8002:0:0', '8002:1:-4', '8002:1:0']);
  assert.equal((await paymentOf(number)).is_test, true);
});

test('many order at once: one transaction holds one connection', async () => {
  const many = await Promise.all(Array.from({ length: 15 }, () => player()));
  const answers = await Promise.all(many.map((p) => order(p, 'hat', 'payme')));
  assert.deepEqual([...new Set(answers.map((r) => r.status))], [201]);
  const one = await Promise.all(Array.from({ length: 20 }, () => order(many[0], 'flag', 'payme')));
  assert.deepEqual([...new Set(one.map((r) => r.status))].sort(), [201, 429]);
});

test('Click: a payment Click gave up is ended', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'scooter', 'click')).body;
  const { merchant_prepare_id } = await toClick(click(number, { amount: '25000.50', id: 9100 }));
  const failed = { action: '1', prepare: merchant_prepare_id, amount: '25000.50', id: 9100, error: '-5017' };
  assert.equal((await toClick(click(number, failed))).error, -9);
  assert.equal((await toClick(click(number, { ...failed, error: '0' }))).error, -9);
  assert.equal((await paymentOf(number)).order_state, 'cancelled');
  assert.deepEqual(await owned(p.id), []);
  assert.equal(await spent(p.id), 0);
});

test('Payme: the key, the order, the money, and giving it back', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'hat', 'payme')).body;
  const account = { order_id: number };
  const check = { amount: 500_000, account };

  for (const key of [null, 'wrong', `${KEYS.PAYME_KEY}x`])
    assert.deepEqual((await payme('CheckPerformTransaction', check, { key })).error, {
      code: -32504,
      message: { uz: 'Ruxsat yöq', ru: 'Недостаточно прав', en: 'Not allowed' },
    });
  assert.equal((await payme('Nothing', {})).error.code, -32601);
  assert.equal((await payme('toString', {})).error.code, -32601);
  assert.equal((await payme('CreateTransaction', { id: 'a\u0000b', time: 1, ...check })).error.code, -32600);
  assert.equal((await payme('CheckTransaction', {})).error.code, -32600);
  assert.equal((await payme('GetStatement', { from: -1, to: 1e300 })).error.code, -32600);
  assert.equal((await payme(undefined, undefined, { raw: '[1]' })).error.code, -32600);
  const broken = await api('/pay/payme', {
    body: '{',
    type: 'text/json',
    headers: { authorization: basic(KEYS.PAYME_KEY) },
  });
  assert.deepEqual([broken.status, broken.body.error.code, broken.body.id], [200, -32700, null]);
  assert.equal((await payme('Nothing', {})).error.data, 'Nothing');
  const odd = { id: 'x', time: Date.now(), amount: 1, account: { order_id: 'a\u0000' } };
  assert.equal((await payme('CreateTransaction', odd)).error.code, -31050);
  const unknown = await payme('CheckPerformTransaction', { amount: 1, account: { order_id: 'UNOTHERE2222' } });
  assert.deepEqual([unknown.error.code, unknown.error.data], [-31050, 'order_id']);
  assert.equal((await payme('CheckPerformTransaction', { amount: 1, account })).error.code, -31001);
  assert.deepEqual((await payme('CheckPerformTransaction', check)).result, { allow: true });

  const id = randomUUID().replaceAll('-', '').slice(0, 24);
  const stale = { id: 'stale-1', time: Date.now() - 43_200_000, ...check };
  assert.equal((await payme('CreateTransaction', stale)).error.code, -31008, 'twelve hours from Payme’s own time');
  const time = Date.now();
  // sent twice at once, it is one transaction
  const [made, twin] = (await Promise.all([0, 1].map(() => payme('CreateTransaction', { id, time, ...check })))).map(
    (r) => r.result,
  );
  assert.deepEqual(twin, made);
  assert.equal(made.state, 1);
  assert.deepEqual((await payme('CreateTransaction', { id, time, ...check })).result, made);
  assert.equal((await payme('CreateTransaction', { id: 'another', time, ...check })).error.code, -31052);
  assert.equal((await payme('CheckPerformTransaction', check)).error.code, -31052);
  assert.equal((await payme('PerformTransaction', { id: 'another' })).error.code, -31003);

  const performed = await Promise.all(Array.from({ length: 6 }, () => payme('PerformTransaction', { id })));
  assert.equal(new Set(performed.map((r) => JSON.stringify(r.result))).size, 1);
  const { result } = performed[0];
  assert.deepEqual([result.state, result.transaction], [2, made.transaction]);
  assert.deepEqual(await owned(p.id), ['hat']);
  assert.deepEqual(await books(number), [
    ['payme_receivable', 500_000, 1],
    ['revenue', -500_000, 1],
  ]);
  const seen = (await payme('CheckTransaction', { id })).result;
  assert.deepEqual(seen, {
    create_time: made.create_time,
    perform_time: result.perform_time,
    cancel_time: 0,
    transaction: made.transaction,
    state: 2,
    reason: null,
  });
  const list = (await payme('GetStatement', { from: time - 1, to: time + 1 })).result.transactions;
  assert.deepEqual(list, [{ id, time, amount: 500_000, account, ...seen }]);
  assert.equal((await payme('GetStatement', { from: time, to: time })).result.transactions.length, 1);
  assert.equal((await payme('GetStatement', { from: time + 1, to: time + 2 })).result.transactions.length, 0);

  const back = (await payme('CancelTransaction', { id, reason: 5 })).result;
  assert.deepEqual([back.state, back.transaction], [-2, made.transaction]);
  assert.deepEqual((await payme('CancelTransaction', { id, reason: 5 })).result, back);
  assert.equal((await payme('PerformTransaction', { id })).error.code, -31008);
  assert.equal((await payme('CheckTransaction', { id })).result.reason, 5);
  assert.deepEqual(await owned(p.id), []);
  assert.deepEqual(await books(number), [
    ['payme_receivable', 0, 2],
    ['revenue', 0, 2],
  ]);
  assert.equal(await spent(p.id), 0);
  assert.equal((await order(p, 'hat', 'payme')).status, 201, 'it can be bought again');
});

test('Payme: a transaction that is cancelled or too old is not performed', async () => {
  const p = await player();
  const make = async (item, id, amount) => {
    const { order: number } = (await order(p, item, 'payme')).body;
    await payme('CreateTransaction', { id, time: Date.now(), amount, account: { order_id: number } });
    return number;
  };
  const first = await make('flag', 'cancelled-1', 100_000);
  const off = (await payme('CancelTransaction', { id: 'cancelled-1', reason: 3 })).result;
  assert.equal(off.state, -1);
  assert.equal((await payme('PerformTransaction', { id: 'cancelled-1' })).error.code, -31008);
  assert.equal((await paymentOf(first)).order_state, 'cancelled');

  const second = await make('kite', 'late-1', 100_000);
  await db.query(`update pay.payment set expires_at = now() - interval '1 second' where external_id = 'late-1'`);
  assert.equal((await payme('PerformTransaction', { id: 'late-1' })).error.code, -31008);
  const late = (await payme('CheckTransaction', { id: 'late-1' })).result;
  assert.deepEqual([late.state, late.reason], [-1, 4], 'the time-out was written though the call was refused');
  assert.equal((await paymentOf(second)).order_state, 'cancelled');
  assert.equal(await spent(p.id), 0);
  assert.deepEqual(await owned(p.id), []);
});

test('an account closed after ordering is not charged', async () => {
  const p = await player();
  const forClick = (await order(p, 'hat', 'click')).body.order;
  const forPayme = (await order(p, 'flag', 'payme')).body.order;
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active)
     values ($1, 'permanent_ban', '{"uz":"x"}', tstzrange(now(), null))`,
    [p.id],
  );
  assert.equal((await toClick(click(forClick))).error, -5);
  const wanted = { amount: 100_000, account: { order_id: forPayme } };
  assert.equal((await payme('CheckPerformTransaction', wanted)).error.code, -31050);
  const made = await payme('CreateTransaction', { id: 'banned-1', time: Date.now(), ...wanted });
  assert.equal(made.error.code, -31050);
  assert.equal((await paymentOf(forPayme)).state, 'created');
});

test('Click is told in its own words when the database fails, and nothing is half done', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'hat', 'click')).body;
  await db.query('alter table pay.payment_event add constraint broken check (false) not valid');
  try {
    assert.equal((await toClick(click(number))).error, -7);
  } finally {
    await db.query('alter table pay.payment_event drop constraint broken');
  }
  assert.equal((await paymentOf(number)).state, 'created');
});

test('only a cashier with a second factor writes a refund down', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'flag', 'click')).body;
  const { merchant_prepare_id } = await toClick(click(number, { amount: '1000', id: 9200 }));
  await toClick(click(number, { amount: '1000', id: 9200, action: '1', prepare: merchant_prepare_id }));
  const staff = await player();
  const give = (who, extra = {}) =>
    api('/staff/refunds', { token: who.token, body: { order: number, reason: 'minor', reference: 'R-1', ...extra } });

  assert.equal((await give(p)).status, 403);
  await db.query(
    `insert into iam.account_role (account_id, role_id) select $1, id from iam.role where code = 'cashier'`,
    [staff.id],
  );
  assert.equal((await give(staff)).status, 403, 'without the second factor');
  await db.query('update iam.session set mfa_at = now() where account_id = $1', [staff.id]);
  assert.equal((await give(staff, { reason: 'whim' })).status, 400);
  assert.equal((await give(staff, { order: 'UNOTHERE2222' })).status, 404);
  const both = await Promise.all([give(staff), give(staff)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [204, 409]);
  assert.deepEqual(await owned(p.id), []);
  assert.deepEqual(await books(number), [
    ['click_receivable', 0, 2],
    ['revenue', 0, 2],
  ]);
  const paid = await paymentOf(number);
  assert.deepEqual([paid.state, paid.order_state], ['refunded', 'refunded']);
  const kept = await one('select approved_by, external_id, amount from pay.refund where payment_id = $1', [paid.id]);
  assert.deepEqual([kept.approved_by, kept.external_id, Number(kept.amount)], [staff.id, 'R-1', 100_000]);
  assert.equal((await rows(`select 1 from iam.audit where action = 'pay.refund'`)).length, 1);

  const { order: other } = (await order(p, 'kite', 'payme')).body;
  assert.equal((await give(staff, { order: other })).status, 409, 'Payme tells us itself');
});

/** The API as its own process, so that it can be killed. */
function process_() {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, '../dist/main.js')], {
    env: { ...process.env, API_PORT: '0', API_HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ready = new Promise((ok, fail) => {
    child.stdout.on('data', (d) => {
      const at = /api on (\S+)/.exec(String(d));
      if (at) ok(at[1]);
    });
    child.once('exit', (code) => fail(new Error(`api ended with ${code}`)));
  });
  return { child, ready };
}
const until = async (what, sql) => {
  for (let i = 0; i < 200; i++) {
    if ((await rows(sql)).length) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert.fail(`never ${what}`);
};

test('a process killed while taking the money leaves nothing half done', async () => {
  const p = await player();
  const { order: number } = (await order(p, 'hat', 'click')).body;
  const { merchant_prepare_id } = await toClick(click(number, { id: 9300 }));
  const complete = click(number, { id: 9300, action: '1', prepare: merchant_prepare_id });

  const first = process_();
  const base = await first.ready;
  const lock = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await lock.connect();
  try {
    // the books cannot be written: the call stops half way, payment and order already changed, nothing committed
    await lock.query('begin; lock table pay.ledger_entry in exclusive mode');
    const call = toClick(complete, base).catch(() => 'cut');
    await until(
      'waiting for the books',
      `select 1 from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%ledger_entry%'`,
    );
    const gone = new Promise((ok) => first.child.once('exit', ok));
    first.child.kill('SIGKILL');
    await gone;
    assert.equal(await call, 'cut');
  } finally {
    await lock.query('rollback');
    await lock.end();
    first.child.kill('SIGKILL');
  }
  await until(
    'rolled back',
    `select 1 where not exists (select 1 from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and state like 'idle in transaction%'
         or wait_event_type = 'Lock')`,
  );
  const half = await paymentOf(number);
  assert.deepEqual([half.state, half.order_state], ['pending', 'awaiting_payment']);
  assert.deepEqual([await owned(p.id), await books(number)], [[], []]);

  const second = process_();
  try {
    assert.equal((await toClick(complete, await second.ready)).error, 0);
  } finally {
    second.child.kill('SIGKILL');
  }
  assert.deepEqual(await owned(p.id), ['hat']);
  assert.deepEqual(await books(number), [
    ['click_receivable', 500_000, 1],
    ['revenue', -500_000, 1],
  ]);
});
