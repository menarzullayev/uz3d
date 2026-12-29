import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discover, EXPLORE, JOB, PLACES, type PlayEvent, playEvent, warmth } from '../../src/rules/index.ts';
import { town } from './town.ts';

const place = (code: string) => PLACES.find((p) => p.code === code)!;
const gates = PLACES.filter((p) => p.kind === 'gate').map((p) => p.code);
const sights = PLACES.filter((p) => p.kind === 'sight');

/** A town where nothing is known yet and the car starts far from everything. */
function fresh(found: string[] = []) {
  const t = town({ found, photos: [] });
  Object.assign(t.car, { x: 9000, z: 9000 });
  t.step();
  /** Puts the car somewhere, lets the time to drive there pass and returns what was said. */
  const go = (x: number, z: number, yaw = 0) => {
    const from = t.sent.length;
    const seconds = Math.ceil(Math.hypot(x - t.car.x, z - t.car.z) / JOB.impossible) + 1;
    Object.assign(t.car, { x, z, yaw, speed: 0 });
    t.wait(seconds);
    return t.sent.slice(from);
  };
  const photo = () => {
    const from = t.sent.length;
    t.play.command(1, { type: 'photo' }, t.at());
    return t.sent.slice(from);
  };
  const paid = () => t.stored.flatMap((c) => c.rows);
  return { ...t, go, photo, paid };
}
const of = <T extends PlayEvent['type']>(events: PlayEvent[], type: T) =>
  events.filter((e) => e.type === type) as Extract<PlayEvent, { type: T }>[];

test('places have their own codes, and there are twelve gates', () => {
  assert.equal(new Set(PLACES.map((p) => p.code)).size, PLACES.length);
  assert.equal(gates.length, 12);
  assert.ok(PLACES.every((p) => p.reach > 0 && Number.isFinite(p.x) && Number.isFinite(p.z)));
});

test('a metro station pays less than a sight and joins the album only once found', () => {
  const t = fresh();
  const p = place('metro-chilonzor');
  const events = t.go(p.x, p.z);
  assert.deepEqual(
    of(events, 'found').map((e) => e.code),
    ['metro-chilonzor'],
  );
  assert.equal(of(events, 'money')[0].delta, EXPLORE.metro.money);
  assert.ok(EXPLORE.metro.money < EXPLORE.sight.money);
  const shown = of(events, 'album')[0].places.map((q) => q.code);
  assert.ok(shown.includes('metro-chilonzor') && !shown.includes('metro-sergeli'));
  assert.deepEqual(of(t.photo(), 'photo'), [], 'a station is not photographed');
  assert.ok(
    of(events, 'goal').every((e) => e.step === 'find'),
    'nor does it ask for a picture',
  );
  assert.equal(PLACES.filter((q) => q.kind === 'metro').length, 50);
});

test('reaching a place opens it once and pays once', () => {
  const t = fresh();
  const p = place('courage-monument');
  assert.deepEqual(of(t.go(p.x + p.reach + 1, p.z), 'found'), []);
  const events = t.go(p.x + p.reach - 1, p.z);
  for (const e of events) playEvent.parse(e);
  assert.deepEqual(
    of(events, 'found').map((e) => e.code),
    ['courage-monument'],
  );
  assert.equal(of(events, 'money')[0].delta, EXPLORE.sight.money);
  assert.equal(of(events, 'xp')[0].gained, EXPLORE.sight.xp);
  assert.equal(of(events, 'album')[0].places.find((q) => q.code === p.code)!.found, true);
  assert.equal(t.stored[0].found, 'courage-monument');

  const stored = t.stored.length;
  t.go(9000, 9000);
  assert.deepEqual(of(t.go(p.x, p.z), 'found'), []);
  assert.equal(t.stored.length, stored);
});

test('a place jumped to counts only after the time it takes to drive there', () => {
  const t = fresh();
  const p = place('courage-monument');
  t.go(p.x + 1000, p.z);
  Object.assign(t.car, { x: p.x, z: p.z });
  t.step();
  t.wait(10);
  assert.deepEqual(t.paid(), []);
  t.wait(15);
  assert.equal(t.paid()[0].delta, EXPLORE.sight.money);
});

test('hopping faster than a car drives finds nothing', () => {
  const t = fresh();
  const p = place('courage-monument');
  Object.assign(t.car, { x: p.x - 600, z: p.z });
  t.wait(400);
  for (let x = p.x - 600; x < p.x + 600; x += 12) {
    t.car.x = x;
    t.step();
  }
  assert.deepEqual(t.paid(), []);
});

test('a place not yet photographed comes before a nearer one that already is', () => {
  const [a, b] = [place('romanov-palace'), place('art-gallery')];
  const t = fresh([a.code, b.code]);
  // Between the two, nearer to the palace, looking towards the gallery.
  const x = a.x + (b.x - a.x) * 0.3;
  const z = a.z + (b.z - a.z) * 0.3;
  t.go(x, z, Math.atan2(b.x - a.x, b.z - a.z));
  Object.assign(t.car, { yaw: Math.atan2(a.x - x, a.z - z) });
  assert.equal(of(t.photo(), 'photo')[0].code, a.code);
  t.go(a.x - (b.x - a.x) * 0.1, a.z - (b.z - a.z) * 0.1, Math.atan2(b.x - a.x, b.z - a.z));
  assert.equal(of(t.photo(), 'photo')[0].code, b.code);
});

test('a place brought back from the database is not paid again', () => {
  const t = fresh(['courage-monument']);
  const p = place('courage-monument');
  assert.deepEqual(of(t.go(p.x, p.z), 'money'), []);
  assert.deepEqual(t.stored, []);
});

test('the twelfth gate brings the prize for the whole set, once', () => {
  const last = place('gate-beshagach');
  const t = fresh(gates.filter((c) => c !== last.code));
  t.go(last.x, last.z);
  t.go(9000, 9000);
  t.go(last.x, last.z);
  const set = t.paid().filter((r) => r.key.startsWith('set:p:gates'));
  assert.deepEqual(
    set.map((r) => r.delta),
    [EXPLORE.allGates.money],
  );
  // Every soum in the wallet has its row: the gate, the set and the level prizes.
  assert.equal(
    t.me().balance,
    t.paid().reduce((sum, r) => sum + r.delta, 0),
  );
  assert.ok(t.me().balance >= EXPLORE.gate.money + EXPLORE.allGates.money);
});

test('a hidden gate is felt before it is seen', () => {
  const t = fresh();
  const p = place('gate-samarkand');
  const levels = [400, 200, 190, 90, 81, 200, 400].map((d) => of(t.go(p.x + d, p.z), 'warm').map((e) => e.level));
  assert.deepEqual(levels, [[], [1], [], [2], [], [1], [0]]);
  // Once found it is no longer felt.
  assert.equal(of(t.go(p.x, p.z), 'found').length, 1);
  assert.deepEqual(of(t.go(p.x + 90, p.z), 'warm'), []);
});

test('the camera takes a found place that is in front, and pays for the first picture only', () => {
  const t = fresh();
  const p = place('courage-monument');
  const behind = p.z - 120;
  t.go(p.x, behind);
  assert.deepEqual(t.photo(), [{ type: 'refused', code: 'nothing-to-shoot' }], 'not found yet');
  t.go(p.x, p.z);
  t.go(p.x, behind, Math.PI);
  assert.equal(of(t.photo(), 'refused').length, 1, 'facing away');
  t.go(p.x, p.z - p.reach - EXPLORE.photoExtra - 1);
  assert.equal(of(t.photo(), 'refused').length, 1, 'too far');
  t.go(p.x, behind);

  const xp = t.me().xp;
  const first = t.photo();
  for (const e of first) playEvent.parse(e);
  assert.deepEqual(of(first, 'photo'), [{ type: 'photo', code: p.code, first: true }]);
  assert.equal(t.me().xp, xp + EXPLORE.photoXp);
  assert.equal(t.stored.at(-1)!.photo, p.code);

  const stored = t.stored.length;
  assert.deepEqual(t.photo(), [{ type: 'photo', code: p.code, first: false }]);
  assert.equal(t.me().xp, xp + EXPLORE.photoXp);
  assert.equal(t.stored.length, stored);

  t.go(p.x, p.z - 10, Math.PI);
  assert.equal(of(t.photo(), 'photo').length, 1, 'right beside it any direction shows it');
});

test('the album lists every sight, and a gate only after it is found', () => {
  const t = fresh();
  const album = () => {
    t.me();
    return of(t.sent, 'album').at(-1)!;
  };
  assert.equal(album().places.length, sights.length);
  assert.deepEqual([album().gates, album().gatesTotal], [0, 12]);
  const gate = place('gate-kukcha');
  t.go(gate.x, gate.z);
  assert.equal(album().places.length, sights.length + 1);
  assert.equal(album().gates, 1);
});

test('a place is reached and a gate felt from every side, to the last metre', () => {
  const round = (p: { x: number; z: number }, r: number) =>
    Array.from({ length: 16 }, (_, i) => ({
      x: p.x + Math.sin((i * Math.PI) / 8) * r,
      z: p.z + Math.cos((i * Math.PI) / 8) * r,
    }));
  for (const p of PLACES) {
    for (const at of round(p, p.reach - 0.001))
      assert.ok(discover({ found: new Set(), photos: new Set() }, at).includes(p), p.code);
    if (p.kind === 'gate')
      for (const at of round(p, EXPLORE.warm[0] - 0.001))
        assert.ok(warmth({ found: new Set(), photos: new Set() }, at) >= 1, p.code);
  }
});
