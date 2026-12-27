import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packIndex } from '@uz3d/core';

const about = { created: '2026-12-27T00:00:00.000Z', sources: [] };
const { grid, layers, bytes } = packIndex({ terrain: { '0/0_0': 512, '0/1_0': 512 } });
const list = { format: 2, version: 'tas-2', ...about, grid, layers };
/** A fresh copy of the module, which holds what it has read. */
let copies = 0;
const fresh = (): Promise<typeof import('../../src/engine/city.ts')> => import(`../../src/engine/city.ts?${++copies}`);

test('the list of tiles is fetched once for everybody, and again only after a failure', async (t) => {
  const { readCity } = await fresh();
  let asked = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('index.bin')) return new Response(bytes);
    asked++;
    return asked === 1 ? new Response('', { status: 503 }) : Response.json(list);
  });
  const lost = await Promise.allSettled([readCity(), readCity()]);
  assert.deepEqual(
    lost.map((r) => r.status),
    ['rejected', 'rejected'],
  );
  const [a, b] = await Promise.all([readCity(), readCity()]);
  assert.equal(a, b);
  assert.equal(await readCity(), a);
  assert.equal(asked, 2);
  assert.ok(a.has('terrain', { level: 0, ix: 1, iz: 0 }) && !a.has('terrain', { level: 0, ix: 2, iz: 0 }));
});

test('an index that broke off is asked for again past the cache, and refused if it stays short', async (t) => {
  const asked: (string | undefined)[] = [];
  let whole = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('index.bin')) return Response.json(list);
    assert.equal(url, 'assets/city/tas-2/index.bin');
    asked.push(init?.cache);
    return new Response(asked.length === 1 || !whole ? bytes.subarray(1) : bytes);
  });
  assert.ok((await (await fresh()).readCity()).logic({ level: 0, ix: 0, iz: 0 }));
  assert.deepEqual(asked, ['default', 'reload']);
  whole = false;
  await assert.rejects((await fresh()).readCity(), /bytes/);
});

test('a city of format 1 needs no index', async (t) => {
  const old = { format: 1, version: 'tas-1', ...about, layers: {}, logic: ['0/0_0'] };
  t.mock.method(globalThis, 'fetch', async () => Response.json(old));
  assert.ok((await (await fresh()).readCity()).logic({ level: 0, ix: 0, iz: 0 }));
});
