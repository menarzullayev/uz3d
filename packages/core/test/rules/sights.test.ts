// A sight not yet found beside the way is told of as the car comes up to it: the right side, twice a job at most, one place once a day.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLACES } from '../../src/rules/explore.ts';
import { type PlayEvent, playEvent } from '../../src/rules/messages.ts';
import { SIGHTS, sideOf, sightsAlong } from '../../src/rules/sights.ts';
import { streets, town } from './town.ts';

// The town's streets run every 100 m round the middle of the city, where a few sights are.
const sight = PLACES.find((p) => p.kind === 'sight' && Math.abs(p.x) < 700 && Math.abs(p.z) < 700)!;
const street = Math.round(sight.z / 100) * 100;
const along = (z: number) => [sight.x - 400, z, sight.x + 400, z];
const codes = (z: number, found: string[] = []) => sightsAlong(along(z), new Set(found), streets).map((s) => s.code);

test('a sight beside the way is one to tell of, until it is found or the way is far off', () => {
  assert.ok(codes(street).includes(sight.code));
  assert.ok(!codes(street, [sight.code]).includes(sight.code));
  assert.ok(!codes(sight.z + SIGHTS.near + 1).includes(sight.code));
  assert.ok(codes(street).length <= SIGHTS.most);
});

test('a short turn only: none where the road there and back is too long', () => {
  const far = { ...streets, way: () => ({ line: [sight.x, sight.z], metres: 10_000 }) };
  assert.deepEqual(sightsAlong(along(street), new Set(), far as typeof streets), []);
  // Near on the way there, a long loop on the way back.
  const oneway = {
    ...streets,
    way: (from: [number, number]) => ({ line: [sight.x, sight.z], metres: from[0] === sight.x ? 2000 : 10 }),
  };
  assert.ok(!sightsAlong(along(street), new Set(), oneway as typeof streets).some((s) => s.code === sight.code));
  const short = { ...streets, way: () => ({ line: [sight.x + sight.reach + 1, sight.z], metres: 10 }) };
  assert.ok(
    !sightsAlong(along(street), new Set(), short as typeof streets).some((s) => s.code === sight.code),
    'the road ends short of it',
  );
});

test('left and right are the driver’s own', () => {
  // Heading east (+x), +z is on the right hand; heading west it is on the left.
  const east = { x: 0, z: 0, yaw: Math.PI / 2 };
  assert.equal(sideOf(east, { x: 0, z: 10 }), 'right');
  assert.equal(sideOf(east, { x: 0, z: -10 }), 'left');
  assert.equal(sideOf({ ...east, yaw: -Math.PI / 2 }, { x: 0, z: 10 }), 'left');
});

test('in the game: said while carrying, of places not yet found, twice a job at most, one place once a day', () => {
  const t = town({ found: [], photos: [] });
  const job = () => t.sent.findLast((e) => e.type === 'job') as Extract<PlayEvent, { type: 'job' }>;
  const said: string[] = [];
  for (let i = 0; i < 6; i++) {
    t.wait(6);
    t.play.command(1, { type: 'job', kind: 'taxi', do: 'ask' }, t.at());
    t.play.command(1, { type: 'job', kind: 'taxi', do: 'accept' }, t.at());
    const from = t.sent.length;
    t.drive(job().target, 12);
    t.drive(job().target, 12);
    const since = t.sent.slice(from);
    const aboard = since.findIndex((e) => e.type === 'job' && e.state === 'picked_up');
    const sights = since.flatMap((e, at) => {
      if (e.type !== 'sight') return [];
      assert.ok(at > aboard, 'nothing is said before anyone is aboard');
      return [e];
    });
    assert.ok(sights.length <= SIGHTS.most, `${sights.length}`);
    for (const s of sights) {
      assert.equal(s.taxi, true);
      assert.ok(PLACES.some((p) => p.code === s.code && p.kind === 'sight'));
      playEvent.parse(s);
    }
    const found = t.sent.slice(0, from + aboard).flatMap((e) => (e.type === 'found' ? [e.code] : []));
    assert.ok(sights.every((s) => !found.includes(s.code)));
    said.push(...sights.map((s) => s.code));
  }
  assert.ok(said.length > 0, 'six rides round the middle of the city pass something');
  assert.equal(new Set(said).size, said.length, `one place once a day: ${said}`);
});
