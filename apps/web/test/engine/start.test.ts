import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder } from '@uz3d/core';
import { type Ctx, type Feature, startAll } from '../../src/engine/feature.ts';

const ctx = {} as Ctx;
/** Only against waiting for ever when `startAll` is broken. */
const HANG = { timeout: 10_000 };
/** Steps that end when the test says so: nothing here goes by the clock, which a busy computer stretches. */
function stage() {
  const log: string[] = [];
  const ends = new Map<string, () => void>();
  const step = (what: string) => () => {
    log.push(what);
    return new Promise<void>((done) => ends.set(what, done));
  };
  const feature = (name: string, more: Partial<Feature> = {}): Feature => ({ name, start: step(name), ...more });
  /** Everything that can go on has gone on. */
  const settle = () => new Promise((next) => setImmediate(next));
  const end = async (what: string) => {
    await settle();
    const done = ends.get(what);
    assert.ok(done, `${what} has not begun: ${log}`);
    done();
    await settle();
  };
  return { log, step, feature, end, settle };
}
const names = (list: Feature[]) => list.map((f) => f.name);

test('what does not depend on each other starts side by side, the rest in order', HANG, async () => {
  const { log, feature, end } = stage();
  const all = startAll(
    inOrder([feature('c', { after: ['a', 'b'] }), feature('a'), feature('b'), feature('d', { after: ['b'] })]),
    ctx,
  );
  await end('b');
  assert.deepEqual(log, ['a', 'b', 'd'], 'd does not wait for a, c does');
  await end('a');
  assert.deepEqual(log, ['a', 'b', 'd', 'c']);
  await end('c');
  await end('d');
  assert.deepEqual(names((await all).running), ['a', 'b', 'c', 'd'], 'updates keep the order');
});

test('files are fetched at once, but nobody starts before what it needs', HANG, async () => {
  const { log, step, feature, end, settle } = stage();
  const all = startAll(
    [feature('a', { load: step('load a') }), feature('b', { after: ['a'], load: step('load b') })],
    ctx,
  );
  await settle();
  assert.deepEqual(log, ['load a', 'load b'], 'nobody starts before its own files are there');
  await end('load a');
  await end('a');
  assert.deepEqual(log, ['load a', 'load b', 'a'], 'b waits for its own files too');
  await end('load b');
  await end('b');
  assert.deepEqual(names((await all).running), ['a', 'b']);
});

test('the first picture does not wait for the late ones, and a broken one does not stop the game', HANG, async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const { feature, end } = stage();
  const all = startAll(
    [
      feature('city'),
      feature('people', { late: true, after: ['city'] }),
      feature('broken', { late: true, load: () => Promise.reject(new Error('404')) }),
    ],
    ctx,
  );
  await end('city');
  const started = await all;
  assert.deepEqual(names(started.running), ['city']);
  started.late();
  await end('people');
  assert.deepEqual(names(started.running), ['city', 'people']);
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /broken/);
});

test('the files of the late ones do not share the line with what one needs to drive', HANG, async () => {
  const { log, step, feature, end, settle } = stage();
  const all = startAll([feature('people', { late: true, load: step('load people') }), feature('city')], ctx);
  await settle();
  assert.deepEqual(log, ['city']);
  await end('city');
  const started = await all;
  await settle();
  assert.deepEqual(log, ['city'], 'nor with the ground under the car, which comes after the start');
  started.late();
  await settle();
  assert.deepEqual(log, ['city', 'load people']);
  await end('load people');
  await end('people');
});

test('a needed one that fails is an error, and so is waiting for a late one', HANG, async () => {
  const broken = stage().feature('cars', { load: () => Promise.reject(new Error('no cars')) });
  await assert.rejects(startAll([broken, stage().feature('net', { after: ['cars'] })], ctx), /no cars/);
  await assert.rejects(
    startAll([stage().feature('people', { late: true }), stage().feature('x', { after: ['people'] })], ctx),
    /"x" waits for the late "people"/,
  );
});
