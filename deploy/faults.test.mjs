import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closing, format, formatPage, reportsQuery } from './faults.mjs';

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

test('reports are shown a page at a time, by number, with how many are open in all', () => {
  const report = { id: '01a2b945-a35a-7057-a95c-4f29d137672a', level: 1, seen: '12-28 10:00', text: 'it breaks' };
  const said = formatPage({ total: 120, list: [report] }, 2, () => 'x.jpg');
  assert.match(said, /^1\. BLOCKS {2}12-28 10:00 {2}it breaks$/m);
  assert.match(said, /^ {3}number 4f29d137672a; build /m);
  assert.match(said, /^120 open; page 2 of 3$/m);
  assert.equal(formatPage({ total: 0, list: [] }, 1), 'no report is open');
  assert.match(reportsQuery(2), /limit 50 offset 50/);
});

test('closing a report takes its number and a reason, and neither becomes a command', () => {
  assert.match(closing('4f29d137672a', 'fixed in 1a2b'), /'closed: fixed in 1a2b'/);
  assert.match(closing('4f29d137672a', "a' ; drop table x\n\\! sh"), /'closed: a'' ; drop table x\\! sh'/);
  for (const number of ["4f29d137672a'", '1', undefined]) assert.throws(() => closing(number, 'why'), /by its number/);
  assert.throws(() => closing('4f29d137672a', '  '), /say why/);
});
