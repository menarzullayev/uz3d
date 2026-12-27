import assert from 'node:assert/strict';
import { test } from 'node:test';
import { format } from './faults.mjs';

const fault = (stack) => ({
  message: 'Error: boom\u001b[31m',
  occurrences: 7,
  first_release: 'a1',
  last_release: 'b2',
  seen: '12-28 10:00',
  device: 'phone Android Chrome 141',
  context: { tier: 'low', city: 'tas-1', steps: ['boot', 'ready'] },
  stack,
});
// the first character of the built script is the name `boom` in the first line of src/a.ts
const map = JSON.stringify({ version: 3, sources: ['../../src/a.ts'], names: ['boom'], mappings: 'AAAAA' });

test('a fault is read with its place in the source, and nothing of it acts on the terminal', () => {
  const asked = [];
  const said = format([fault('Error: boom\n    at x (https://a.example/code/index-Ab12Cd34.js:1:1)')], (file) => {
    asked.push(file);
    return map;
  });
  assert.match(said, /^1\. 7 x {2}Error: boom\[31m$/m);
  assert.match(said, /build a1\.\.b2; phone Android Chrome 141, low, tas-1/);
  assert.match(said, /steps: boot > ready/);
  assert.match(said, /index-Ab12Cd34\.js:1:1 = src\/a\.ts:1 \(boom\)/);
  assert.deepEqual(asked, ['index-Ab12Cd34.js']);
});

test('a place nobody has a map for stays, and a made-up file name is never asked for', () => {
  const asked = [];
  const said = format(
    [fault('at x (code/old.js:1:1)\nat y (code/a;rm -rf.js:1:1)\nat z (code/../secrets.js:1:1)')],
    (file) => void asked.push(file),
  );
  assert.match(said, /at x \(code\/old\.js:1:1\)$/m);
  assert.deepEqual(asked, ['old.js']);
});
