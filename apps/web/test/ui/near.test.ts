import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag } from '@uz3d/core';
import { isKey } from '@uz3d/i18n';
import { CATEGORIES, memory, type Neighbour, nearby, REMEMBER, spoke } from '../../src/ui/near.ts';

const seen = (id: number, x: number, kind: string, code?: string, z = 0, flags = 0) =>
  ({ id, x, z, flags, look: { name: `n${id}`, kind, code } }) as unknown as Parameters<typeof nearby>[0][number];

test('only players are listed, nearest first, guests without a code', () => {
  const list = nearby(
    [
      seen(1, 40, 'player', 'AB'),
      seen(2, 5, 'walker'),
      seen(3, 3, 'player', undefined, 0, Flag.OnFoot),
      seen(4, 1, 'parked', 'CD'),
    ],
    0,
    0,
    0,
  );
  assert.deepEqual(
    list.map((p) => [p.id, p.code, p.metres, p.onFoot]),
    [
      [3, undefined, 3, true],
      [1, 'AB', 40, false],
    ],
  );
});

test('the side is told from where the player looks', () => {
  const at = (x: number, z: number, yaw: number) => nearby([seen(1, x, 'player', 'AB', z)], 0, 0, yaw)[0].side;
  // yaw 0 looks along +z, and the arrow to a job turns by yaw minus the bearing
  assert.deepEqual([at(0, 9, 0), at(-9, 0, 0), at(0, -9, 0), at(9, 0, 0)], ['ahead', 'right', 'behind', 'left']);
  assert.equal(at(9, 0, Math.PI / 2), 'ahead');
});

test('every report category has its words', () => {
  for (const c of CATEGORIES) assert.ok(isKey(`near.category.${c}`), c);
});

test('one who drove off stays listed for five minutes, and is listed once when back', () => {
  const one = (id: number, code?: string) => ({ id, code, name: `n${id}`, metres: 5 }) as Neighbour;
  const met = memory();
  met([one(1, 'AB'), one(2)], 0);
  // the guest is gone for good: there is nothing to report them by
  assert.deepEqual(
    met([], 90_000).map((p) => [p.code, p.ago]),
    [['AB', 1]],
  );
  assert.deepEqual(
    met([one(7, 'AB')], 100_000).map((p) => [p.id, p.ago]),
    [[7, undefined]],
  );
  assert.equal(met([], 100_000 + REMEMBER).length, 1);
  assert.deepEqual(met([], 100_001 + REMEMBER), []);
});

test('one who blocks while in sight can still be reported: the code last seen stays with them', () => {
  const seen = { id: 3, code: 'AB', name: 'Ali', metres: 5 } as Neighbour;
  // what the server sends of somebody in a block with us: no name and no code
  const hidden = { id: 3, code: undefined, name: '', metres: 6 } as Neighbour;
  const met = memory();
  met([seen], 0);
  assert.deepEqual(
    met([hidden], 1000).map((p) => [p.code, p.name, p.metres, p.ago]),
    [['AB', 'Ali', 6, undefined]],
  );
  assert.deepEqual(
    met([], 2000).map((p) => p.code),
    ['AB'],
  );
  // long after, the number may be somebody else's: nothing is carried over
  assert.equal(met([hidden], 1001 + REMEMBER)[0].code, undefined);
});

test('on a new line the car numbers start anew: nobody takes the code of another', () => {
  const met = memory();
  met([{ id: 3, code: 'AB', name: 'Ali', metres: 5 } as Neighbour], 0);
  met.renumbered();
  const list = met([{ id: 3, code: undefined, name: '', metres: 6 } as Neighbour], 1000);
  // the newcomer under that number has no code; the one met before can still be reported
  assert.deepEqual(
    list.map((p) => p.code),
    [undefined, 'AB'],
  );
});

test('a chat line has a sender whose card opens: in sight, seen lately, or as the message itself says', () => {
  const met = memory();
  const ali = { id: 3, code: 'AB', name: 'Ali', metres: 5 } as Neighbour;
  met([ali], 0);
  met([], 1000);
  // drove off before the line was read
  assert.equal(spoke({ from: 3 }, [], met.find)?.code, 'AB');
  // somebody never seen, as the server names them
  const far = spoke({ from: 9, code: 'CD', name: 'Vali' }, [], met.find);
  assert.deepEqual([far?.code, far?.name, far?.id], ['CD', 'Vali', 9]);
  // the message's own word comes before what was seen under that number
  assert.equal(spoke({ from: 3, code: 'EF', name: 'Soli' }, [ali], met.find)?.code, 'EF');
  // in a block with us one is in sight without a code: who they were before still counts
  assert.equal(spoke({ from: 3 }, [{ ...ali, code: undefined, name: '' }], met.find)?.code, 'AB');
  assert.equal(spoke({ from: 9 }, [], met.find), undefined);
});
