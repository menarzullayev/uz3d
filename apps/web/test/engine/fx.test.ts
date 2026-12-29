import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFx, FX } from '../../src/engine/fx.ts';

const open = (search = '', tier: 'low' | 'high' = 'high', calm = false, now = () => 0) =>
  createFx(new URLSearchParams(search), tier, now, calm);

test('everything is on until the address or the player says otherwise, and the address wins', () => {
  const fx = open();
  assert.ok(FX.every((name) => fx.on(name) && fx.look(name) === 'a'));
  fx.set('smoke', false);
  assert.equal(fx.on('smoke'), false);
  const asked = open('fx=-dust,smoke,opening:b,nonsense,-opening:z');
  asked.set('smoke', false);
  assert.deepEqual([asked.on('dust'), asked.on('smoke'), asked.look('opening')], [false, true, 'b']);
  const one = open('fx=none,dust');
  assert.deepEqual(
    FX.filter((name) => one.on(name)),
    ['dust'],
  );
});

test('whoever asked for less motion has no blur and no shaking until they choose it', () => {
  const fx = open('', 'high', true);
  assert.deepEqual([fx.on('blur'), fx.on('shake'), fx.on('smoke')], [false, false, true]);
  fx.set('shake', true);
  assert.equal(fx.on('shake'), true);
});

test('a weak device draws less, and one that does not keep up less still, but never nothing', () => {
  assert.equal(open().much, 1);
  const low = open('', 'low');
  const before = low.much;
  assert.ok(before < 0.5);
  low.slower(0.6);
  assert.ok(low.much < before && low.much > 0);
  low.slower(1);
  assert.equal(low.much, before);
});

test('a show comes at its hour, and at once when the address asks for it', () => {
  const nine = Date.UTC(2027, 4, 12, 16, 1);
  assert.equal(open('', 'high', false, () => nine).show('fireworks')?.at, 60);
  assert.equal(open('fx=-fireworks', 'high', false, () => nine).show('fireworks'), undefined);
  let now = Date.UTC(2027, 4, 12);
  const fx = open('show=fireworks', 'high', false, () => now);
  assert.equal(fx.show('fireworks')?.at, 0);
  now += 250_000;
  assert.equal(fx.show('fireworks')?.at, 10, 'again when it is over');
  assert.equal(fx.show('fountain'), undefined);
});
