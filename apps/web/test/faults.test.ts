import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alsoTell, createReporter, deviceOf } from '../src/faults.ts';

const facts = () => ({ release: 'r1', city: 'tas-1', tier: 'low', device: 'phone Android Chrome 141' });
function rig() {
  const sent: [string, Record<string, unknown>][] = [];
  return { sent, reporter: createReporter((path, body) => sent.push([path, body as Record<string, unknown>]), facts) };
}
const failing = (message: string, at = 1) => {
  const e = new Error(message);
  e.stack = `Error: ${message}\n    at f (https://a.example/code/index-Ab12Cd34.js:1:${at})`;
  return e;
};

test('each fault once, and no more than five from one tab', () => {
  const { sent, reporter } = rig();
  reporter.fault(failing('one'));
  reporter.fault(failing('one'));
  assert.equal(sent.length, 1);
  for (let n = 2; n <= 9; n++) reporter.fault(failing(`fault ${n}`));
  assert.equal(sent.length, 5);
});

test('a report carries the facts and the last ten steps, and nothing that names a person', () => {
  const { sent, reporter } = rig();
  for (let n = 1; n <= 12; n++) reporter.step(`step-${n}`);
  const e = failing('no user ali@example.com');
  e.stack += '\n    at g (x.js:1:2)'.repeat(20);
  reporter.fault(e);
  const [path, body] = sent[0];
  assert.equal(path, 'faults');
  assert.equal(body.message, 'Error: no user <email>');
  assert.equal(String(body.stack).split('\n').length, 10);
  assert.deepEqual((body.steps as string[])[0], 'step-3');
  assert.equal((body.steps as string[]).length, 10);
  assert.equal(body.release, 'r1');
  assert.equal(body.city, 'tas-1');
});

test("what a browser's extension breaks is not told; what is not an Error is", () => {
  const { sent, reporter } = rig();
  const e = failing('theirs');
  e.stack = 'Error: theirs\n    at f (chrome-extension://abc/x.js:1:2)';
  reporter.fault(e);
  assert.equal(sent.length, 0);
  reporter.fault('a plain word', 'at https://a.example/code/index.js:1:2');
  assert.equal(sent.length, 1);
});

test('console.error still writes, and an error in it is told; a reporter that fails does not break the caller', () => {
  const { sent, reporter } = rig();
  const written: unknown[][] = [];
  const write = alsoTell((...what) => written.push(what), reporter);
  write('nothing wrong');
  write('the sound did not start:', failing('no audio'));
  assert.equal(written.length, 2);
  assert.equal(sent.length, 1);
  const broken = createReporter(() => {
    throw new Error('no network');
  }, facts);
  assert.doesNotThrow(() => alsoTell(() => {}, broken)(failing('x')));
  assert.doesNotThrow(() => reporter.fault(Object.create(null)));
});

test('frames are told once, after two minutes on screen: the middle one and the slow ones', () => {
  const { sent, reporter } = rig();
  reporter.frame(0, 900);
  reporter.frame(60_000, 900); // a tab that was hidden
  for (let shown = 0, n = 0; shown < 130_000; n++) {
    const ms = n % 10 === 9 ? 100 : 20;
    reporter.frame(ms, 900);
    shown += ms;
  }
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], [
    'faults/frames',
    { fps50: 50, fps5: 10, loadMs: 900, release: 'r1', tier: 'low', device: 'phone Android Chrome 141' },
  ]);
});

test('the device is told as a kind, not as itself', () => {
  const android =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
  const edge =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';
  assert.equal(deviceOf(android, true, 360), 'phone Android Chrome 141');
  assert.equal(deviceOf(iphone, true, 390), 'phone iPhone Safari 18');
  assert.equal(deviceOf(edge, false, 1080), 'computer Windows Edge 141');
  assert.equal(deviceOf('something else', true, 800), 'tablet other');
});
