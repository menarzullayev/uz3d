// A missing or broken people file must not stop the city.
import assert from 'node:assert/strict';
import test from 'node:test';
import people from '../../src/people/index.ts';

test('without its file the city starts without people and names the file', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const provided: string[] = [];
  const ctx = {
    stage: { scene: { add() {} }, quality: { tier: 'low' }, surface: () => undefined, camera: {} },
    params: new URLSearchParams(),
    provide: (name: string) => void provided.push(name),
    find: () => undefined,
  };
  await people.start(ctx as never);
  people.update?.(1 / 60, ctx as never);
  assert.deepEqual(provided, []);
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /people-2\.glb/);
});
