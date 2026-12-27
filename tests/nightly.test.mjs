// The night's run: what counts as failed, what as skipped, and the page it writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { downloads, page, run, scripts } from './nightly.mjs';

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

test('a check that cannot even look is a failure, and the rest still runs', () => {
  const results = run([
    {
      name: 'sizes',
      check: () => {
        throw new Error('ENOENT: dist');
      },
    },
    { name: 'two', commands: [node('process.exit(1)'), node('console.log("second ran")')] },
  ]);
  assert.deepEqual(
    results.map((r) => r.result),
    ['FAILED', 'FAILED'],
  );
  assert.match(results[0].said, /ENOENT/);
  assert.match(results[1].said, /second ran/);
});

test('the built scripts are held against the budget', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-night-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // bytes that do not shrink, so the packed size is about the written one
  fs.writeFileSync(path.join(dir, 'a.js'), Buffer.from(Array.from({ length: 4000 }, () => Math.random() * 256)));
  assert.equal(scripts(dir, 10).ok, true);
  const tight = scripts(dir, 1);
  assert.equal(tight.ok, false);
  assert.match(tight.said, /4 KB of 1/);
  fs.renameSync(path.join(dir, 'a.js'), path.join(dir, 'a.wasm'));
  assert.equal(scripts(dir, 1).ok, false, 'a binary is downloaded as well');
});

test('what the phone downloaded is judged on tonight’s measurements only', () => {
  const since = Date.parse('2026-12-27T00:00:00Z');
  const history = [
    { date: '2026-12-20T10:00:00.000Z', query: '', downloadMB: 1 },
    { date: '2026-12-27T01:00:00.000Z', query: 'views', downloadMB: 50 },
    { date: '2026-12-27T02:00:00.000Z', query: 'views', downloadMB: 29 },
  ];
  assert.equal(downloads(history, { views: 45 }, since).ok, true);
  assert.equal(downloads(history, { views: 20 }, since).ok, false);
  const old = downloads(history, { views: 45, '': 15 }, since);
  assert.equal(old.ok, false);
  assert.match(old.said, /flight: not measured tonight/);
});

test('a step can have its own environment, on top of this one', () => {
  const command = [
    process.execPath,
    '-e',
    'process.exit(process.env.UZ3D_STEP === "city" && process.env.PATH ? 0 : 1)',
  ];
  const [bare, given] = run([
    { name: 'bare', command },
    { name: 'given', command, env: { UZ3D_STEP: 'city' } },
  ]);
  assert.deepEqual([bare.result, given.result], ['FAILED', 'PASSED']);
});
