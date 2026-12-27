import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readManifest } from '../../src/engine/city.ts';

test('the long list of tiles is fetched once for everybody, and again only after a failure', async (t) => {
  const list = { format: 1, version: 'tas-1', created: '2026-12-27T00:00:00.000Z', sources: [], layers: {}, logic: [] };
  let asked = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    asked++;
    return asked === 1 ? new Response('', { status: 503 }) : Response.json(list);
  });
  const lost = await Promise.allSettled([readManifest(), readManifest()]);
  assert.deepEqual(
    lost.map((r) => r.status),
    ['rejected', 'rejected'],
  );
  const [a, b] = await Promise.all([readManifest(), readManifest()]);
  assert.equal(a, b);
  assert.equal(await readManifest(), a);
  assert.equal(asked, 2);
});
