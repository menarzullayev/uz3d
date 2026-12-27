// The night's run: what counts as failed, what as skipped, and the page it writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { page, run, sizes } from './nightly.mjs';

const node = (code) => ['node', '-e', code];

test('every step runs, also after a failed one, and the page names each with its last words', () => {
  const results = run([
    { name: 'good', command: node('console.log("all 3 passed")') },
    { name: 'bad', command: node('console.log("tick 80 ms"); process.exit(1)') },
    { name: 'no phone', skip: 'no phone is connected' },
    { name: 'after', command: node('console.log("still ran")') },
  ]);
  assert.deepEqual(
    results.map((r) => r.result),
    ['PASSED', 'FAILED', 'SKIPPED', 'PASSED'],
  );
  const text = page(results, { commit: 'abc1234', date: '2026-12-27' });
  assert.match(text, /^# Night of 2026-12-27, abc1234: FAILED, 1 skipped$/m);
  assert.match(text, /\| bad \| FAILED \|/);
  assert.match(text, /tick 80 ms/);
  assert.match(text, /no phone is connected/);
});

test('a night without failures says so, and a skipped step is not hidden by it', () => {
  const text = page(
    run([
      { name: 'good', command: node('') },
      { name: 'phone', skip: 'none' },
    ]),
    {
      commit: 'a',
      date: 'd',
    },
  );
  assert.match(text, /: PASSED, 1 skipped$/m);
});

test('the built scripts and what a phone downloaded are held against the budget', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-night-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // bytes that do not shrink, so the packed size is about the written one
  fs.writeFileSync(path.join(dir, 'a.js'), Buffer.from(Array.from({ length: 4000 }, () => Math.random() * 256)));
  const history = [
    { query: 'views', downloadMB: 50 },
    { query: 'views', downloadMB: 29 },
    { query: '', downloadMB: 12 },
  ];
  const fine = sizes(dir, history, { scriptKB: 10, downloadMB: { views: 45, '': 15 } });
  assert.deepEqual(fine.over, []);
  const tight = sizes(dir, history, { scriptKB: 1, downloadMB: { views: 20, '': 15, 'drive60&tier=low': 9 } });
  assert.equal(tight.over.length, 2, tight.text);
  // the newest run of a kind counts; a kind never measured is said, not passed over in silence
  assert.match(tight.text, /views: 29 MB of 20/);
  assert.match(tight.text, /drive60&tier=low: never measured/);
});
