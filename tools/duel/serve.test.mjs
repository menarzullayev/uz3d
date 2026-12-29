// The blind page gives nothing away before the last choice, refuses what is not a choice, and keeps the choices.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { serve } from './serve.mjs';

test('names come out only after the last choice, and a restart keeps the choices', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-blind-'));
  const pairs = [
    { section: 'City', theme: 'S03', ours: 'a', rival: 'secret-1.jpg' },
    { section: 'Screen', theme: 'S04', ours: 'b', rival: 'secret-2.jpg' },
  ];
  const open = async () => {
    const server = serve(dir, pairs);
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const close = () => {
      server.closeAllConnections();
      server.close();
    };
    // a failed assert must end the run, not leave it waiting for the server
    t.after(close);
    const base = `http://127.0.0.1:${server.address().port}/`;
    const get = async (url, body) => {
      const res = await fetch(base + url, body === undefined ? {} : { method: 'POST', body });
      return { status: res.status, text: await res.text() };
    };
    return { get, close };
  };

  let page = await open();
  for (const bad of ['', 'null', '{"i":"length","side":"a"}', '{"i":5,"side":"a"}', '{"i":0,"side":"c"}'])
    assert.equal((await page.get('pick', bad)).status, 400, bad);
  assert.equal((await page.get('choices.json')).status, 404);

  const first = await page.get('pick', '{"i":0,"side":"a"}');
  assert.deepEqual(JSON.parse(first.text), { picks: ['a', null] });
  // the sections' headings are on the page from the start
  assert.match((await page.get('')).text, /\["City","Screen"\]/);
  for (const url of ['', 'state']) assert.doesNotMatch((await page.get(url)).text, /secret|"ours":"[ab]"/);
  // nor does the file of choices say it before the end
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'choices.json'), 'utf8'), /secret|ours/);
  page.close();

  page = await open();
  assert.deepEqual(JSON.parse((await page.get('state')).text), { picks: ['a', null] });
  const last = JSON.parse((await page.get('pick', '{"i":1,"side":"a"}')).text);
  assert.deepEqual(last.result, [
    { theme: 'S03', ours: 'a', chose: 'ours' },
    { theme: 'S04', ours: 'b', chose: 'theirs' },
  ]);
  // after the names are out the choice stands
  assert.deepEqual(JSON.parse((await page.get('pick', '{"i":1,"side":"b"}')).text).picks, ['a', 'a']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'choices.json'), 'utf8'));
  assert.deepEqual(
    saved.answers.map((a) => a.picked),
    ['ours', 'theirs'],
  );
  page.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
