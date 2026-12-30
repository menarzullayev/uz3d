import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, BAR, Bb, C, D, Eb, Fs, G, score, starter, startIntro } from '../../src/audio/intro.ts';

const [BOARDING, FLYING] = [2.2, 6];

/** An audio context that only counts what is made in it. */
function fake() {
  let made = 0;
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  const node = () => {
    made++;
    return {
      gain: param(),
      frequency: param(),
      detune: param(),
      Q: param(),
      connect: (to: unknown) => to,
      start() {},
      stop() {},
    };
  };
  const audio = {
    currentTime: 0,
    sampleRate: 8000,
    createGain: node,
    createOscillator: node,
    createBiquadFilter: node,
    createBufferSource: node,
    createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  };
  return { audio, made: () => made };
}

test('the door and the motor while getting in, the dutar as the camera lifts, then the doira and the pad', () => {
  const cues = score(BOARDING, FLYING);
  const first = (voice: string) => Math.min(...cues.filter((c) => c.voice === voice).map((c) => c.at));
  assert.ok(cues.filter((c) => c.at < BOARDING).every((c) => ['door', 'shut', 'starter'].includes(c.voice)));
  assert.ok(first('door') < first('shut') && first('shut') < first('starter'));
  assert.ok(first('starter') < first('dutar') && first('dutar') < first('dum') && first('dum') < first('pad'));
  assert.ok(
    cues.every((c) => c.at < BOARDING + FLYING + BAR),
    'nothing is owed after the landing but its last bar',
  );
});

test('the tune is in one mode, over its low string', () => {
  for (const c of score(BOARDING, FLYING))
    if (c.voice === 'dutar') assert.ok([D / 2, D, Eb, Fs, G, A, Bb, C].includes(c.hz!), `${c.hz} Hz`);
});

test('with the sound off nothing at all is made', () => {
  const { audio, made } = fake();
  assert.equal(startIntro(audio as unknown as BaseAudioContext, {} as AudioNode, 0, BOARDING, FLYING), undefined);
  assert.equal(made(), 0);
});

test('the radio plays on bar by bar while it is on, and makes nothing while it is off', () => {
  const { audio, made } = fake();
  const intro = startIntro(audio as unknown as BaseAudioContext, {} as AudioNode, 0.7, BOARDING, FLYING)!;
  const flown = made();
  intro.radio(true);
  assert.equal(made(), flown, 'the next bar is not due yet');
  audio.currentTime = BOARDING + FLYING + 1;
  intro.radio(false);
  assert.equal(made(), flown);
  intro.radio(true);
  assert.ok(made() > flown);
});

test('a turn of the key is heard by itself', () => {
  const { audio, made } = fake();
  const before = made();
  starter(audio as unknown as BaseAudioContext, {} as AudioNode);
  assert.ok(made() > before);
});
