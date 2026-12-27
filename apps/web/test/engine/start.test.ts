import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder } from '@uz3d/core';
import { type Ctx, type Feature, startAll } from '../../src/engine/feature.ts';

const ctx = {} as Ctx;
/** A feature that writes down what happens to it; `ms` is how long it starts. */
function make(log: string[], name: string, ms: number, more: Partial<Feature> = {}): Feature {
  return {
    name,
    async start() {
      log.push(`${name}+`);
      await new Promise((done) => setTimeout(done, ms));
      log.push(`${name}-`);
    },
    ...more,
  };
}

test('what does not depend on each other starts side by side, the rest in order', async () => {
  const log: string[] = [];
  const { running } = await startAll(
    inOrder([
      make(log, 'c', 1, { after: ['a', 'b'] }),
      make(log, 'a', 30),
      make(log, 'b', 5),
      make(log, 'd', 1, { after: ['b'] }),
    ]),
    ctx,
  );
  assert.deepEqual(log.slice(0, 2).sort(), ['a+', 'b+']);
  assert.ok(log.indexOf('d+') < log.indexOf('a-'), 'd does not wait for a');
  assert.ok(log.indexOf('c+') > log.indexOf('a-'));
  assert.deepEqual(
    running.map((f) => f.name),
    ['a', 'b', 'c', 'd'],
    'updates keep the order',
  );
});

test('files are fetched at once, but nobody starts before what it needs', async () => {
  const log: string[] = [];
  const load = (name: string, ms: number) => async () => {
    log.push(`${name} load`);
    await new Promise((done) => setTimeout(done, ms));
    log.push(`${name} loaded`);
  };
  await startAll(
    [make(log, 'a', 5, { load: load('a', 1) }), make(log, 'b', 1, { after: ['a'], load: load('b', 20) })],
    ctx,
  );
  assert.deepEqual(log, ['a load', 'b load', 'a loaded', 'a+', 'a-', 'b loaded', 'b+', 'b-']);
});

test('the first picture does not wait for the late ones, and a broken one does not stop the game', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const log: string[] = [];
  const started = await startAll(
    [
      make(log, 'city', 1),
      make(log, 'people', 20, { late: true, after: ['city'] }),
      make(log, 'broken', 1, { late: true, load: () => Promise.reject(new Error('404')) }),
    ],
    ctx,
  );
  assert.deepEqual(
    started.running.map((f) => f.name),
    ['city'],
  );
  await new Promise((done) => setTimeout(done, 40));
  assert.deepEqual(
    started.running.map((f) => f.name),
    ['city', 'people'],
  );
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /broken/);
});

test('a needed one that fails is an error, and so is waiting for a late one', async () => {
  const broken = make([], 'cars', 1, { load: () => Promise.reject(new Error('no cars')) });
  await assert.rejects(startAll([broken, make([], 'net', 1, { after: ['cars'] })], ctx), /no cars/);
  await assert.rejects(
    startAll([make([], 'people', 1, { late: true }), make([], 'x', 1, { after: ['people'] })], ctx),
    /"x" waits for the late "people"/,
  );
});
