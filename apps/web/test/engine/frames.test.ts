import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ctx, createCtx, createFrames, type Feature } from '../../src/engine/feature.ts';
import type { Stage } from '../../src/engine/stage.ts';

const ctx = {} as Ctx;

test('a feature that fails in a frame is told once, does not stop the others, and is left out after sixty in a row', () => {
  const told: string[] = [];
  const frame = createFrames((what: string) => void told.push(what));
  let [drawn, tries, broken] = [0, 0, true];
  const features: Feature[] = [
    {
      name: 'bad',
      start() {},
      update() {
        tries++;
        if (broken) throw new Error('no car');
      },
    },
    { name: 'good', start() {}, update: () => void drawn++ },
    { name: 'still', start() {} },
  ];
  for (let i = 0; i < 59; i++) frame(features, 0.016, ctx);
  assert.deepEqual([drawn, tries, told], [59, 59, ['bad failed in a frame:']]);
  // one good frame, and the count begins anew
  broken = false;
  frame(features, 0.016, ctx);
  broken = true;
  for (let i = 0; i < 100; i++) frame(features, 0.016, ctx);
  assert.deepEqual([drawn, tries], [160, 120]);
  assert.deepEqual(told.slice(1), ['bad has failed 60 frames in a row and is left out:']);
});

test('a listener that fails leaves the others and whoever speaks alone', (t) => {
  const error = t.mock.method(console, 'error', () => {});
  const heard: string[] = [];
  const game = createCtx({} as Stage, new URLSearchParams());
  game.on('ready', () => {
    throw new Error('one team');
  });
  game.on('ready', () => void heard.push('the other'));
  game.emit('ready', undefined);
  assert.deepEqual(heard, ['the other']);
  assert.equal(error.mock.callCount(), 1);
});
