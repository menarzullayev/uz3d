import assert from 'node:assert/strict';
import test from 'node:test';
import { BAR, notes, STROKES, startMusic } from '../../src/people/music.ts';

test('the doira strikes at the same moments of every bar, and the pipes sound through it', () => {
  const all = notes(0, 3 * BAR);
  const of = (voice: string) => all.filter((n) => n.voice === voice).map((n) => n.at);
  const drum = all.filter((n) => n.voice === 'low' || n.voice === 'rim').map((n) => +(n.at % BAR).toFixed(3));
  assert.deepEqual(
    drum,
    [0, 1, 2].flatMap(() => STROKES),
  );
  assert.equal(of('karnay').length, 3);
  assert.equal(of('surnay').length, 12);
});

test('notes asked for window by window come once each', () => {
  const whole = notes(5, 9);
  const parts = [];
  for (let at = 5; at < 9 - 1e-9; at = Math.min(9, at + 0.31)) parts.push(...notes(at, Math.min(9, at + 0.31)));
  assert.deepEqual(parts, whole);
});

test('no listener and no audio until there is a wedding near; then a touch starts it', () => {
  const heard: (() => void)[] = [];
  let started = 0;
  let made = 0;
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  const node = () => ({
    gain: param(),
    frequency: param(),
    connect: (to: unknown) => to,
    start: () => void started++,
    stop() {},
  });
  class Fake {
    state = 'running';
    currentTime = 0;
    sampleRate = 8000;
    destination = {};
    constructor() {
      made++;
    }
    createGain = node;
    createBiquadFilter = node;
    createOscillator = node;
    createBufferSource = node;
    createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  }
  Object.assign(globalThis, {
    AudioContext: Fake,
    document: { hidden: false },
    addEventListener: (_: string, fn: () => void) => void heard.push(fn),
  });
  const music = startMusic();
  music.update(undefined, 5, 1);
  music.update(10, 500, 1);
  assert.deepEqual([heard.length, made], [0, 0]);
  music.update(10, 5, 1);
  assert.deepEqual([heard.length, made], [2, 0]);
  heard[0]();
  music.update(10, 5, 1);
  assert.equal(made, 1);
  assert.ok(started > 0);
});
