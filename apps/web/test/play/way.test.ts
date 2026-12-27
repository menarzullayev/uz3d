import assert from 'node:assert/strict';
import { test } from 'node:test';
import { again, asked, strayed } from '../../src/play/way.ts';

const line = [0, 0, 100, 0, 100, 100];

test('the way is asked anew only off the line, or when what it leads to has moved far', () => {
  const at = (x: number, z: number, target = [100, 100]) => strayed(line, [100, 100], target, { x, z });
  assert.equal(at(50, 0), false);
  assert.equal(at(20, 59), false);
  assert.equal(at(20, 61), true);
  assert.equal(at(160, 50), false);
  assert.equal(at(50, 0, [100, 249]), false);
  assert.equal(at(50, 0, [100, 251]), true);
  assert.equal(strayed([], [0, 0], [0, 0], { x: 500, z: 500 }), false, 'no line, nothing to leave');
});

test('a way shown is asked for again with the press that leads to the same thing', () => {
  const led = { type: 'way', target: [0, 0], route: [] } as const;
  const ways = [{ code: 'gate' }, { friend: 0 }, { building: 'w1' }] as const;
  for (const what of ways) {
    const e = { ...led, ...what, target: [0, 0] as [number, number], route: [] };
    assert.deepEqual(again(e), { type: 'way', ...what });
    for (const other of ways)
      assert.equal(asked(again({ ...led, ...other, target: [0, 0], route: [] }), e), other === what);
  }
});
