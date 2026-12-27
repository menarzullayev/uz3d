// What `staging.mjs assets` does with the upload on the server, run here on folders of our own.
//   node --test deploy/publish.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { check } from './cache.mjs';

const script = path.join(import.meta.dirname, 'publish.py');
const python = process.platform === 'win32' ? 'python' : 'python3';

function site(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-publish-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
    fs.writeFileSync(path.join(base, file), content);
  };
  /** Uploads a city as the pipeline left it, then publishes it. */
  const publish = (version, tile, car = 'car') => {
    write('incoming/city/manifest.json', JSON.stringify({ format: 1, version }));
    write(`incoming/city/${version}/logic/1_2.json`, tile);
    write('incoming/cars/a.glb', car);
    const r = spawnSync(python, [script, base, path.join(base, 'incoming')], { encoding: 'utf8' });
    return { code: r.status, text: r.stdout + r.stderr };
  };
  const read = (file) => fs.readFileSync(path.join(base, 'aktivlar', file), 'utf8');
  const live = () => JSON.parse(read('city/manifest.json')).version;
  const folders = () => fs.readdirSync(path.join(base, 'aktivlar/city')).filter((f) => f.startsWith('tas-'));
  return { base, write, publish, read, live, folders };
}

test('the city is published under a name made of its content: the same name never means other files', (t) => {
  const s = site(t);
  const first = s.publish('tas-260101-1', 'one');
  assert.equal(first.code, 0, first.text);
  const one = s.live();
  assert.match(one, /^tas-260101-1-[0-9a-f]{8}$/);
  assert.equal(s.read(`city/${one}/logic/1_2.json`), 'one');
  // built again the same day: the pipeline gives the same name to other content
  s.publish('tas-260101-1', 'two');
  assert.notEqual(s.live(), one);
  assert.equal(s.read(`city/${s.live()}/logic/1_2.json`), 'two');
  assert.equal(s.read(`city/${one}/logic/1_2.json`), 'one', 'players in the game still read the one before');
  assert.equal(fs.existsSync(path.join(s.base, 'incoming')), false);
});

test('only the city in use and the one before it are kept; other files are replaced', (t) => {
  const s = site(t);
  s.publish('tas-260101-1', 'one', 'old car');
  const one = s.live();
  // what a removal cut off half way leaves behind must never be taken for that city again
  s.write('aktivlar/city/dead-tas-250101-1-00000000/logic/1_2.json', 'half');
  s.publish('tas-260102-1', 'two', 'new car');
  assert.equal(fs.existsSync(path.join(s.base, 'aktivlar/city/dead-tas-250101-1-00000000')), false);
  const two = s.live();
  assert.equal(s.read('cars/a.glb'), 'new car');
  s.publish('tas-260103-1', 'three');
  assert.deepEqual(s.folders().sort(), [two, s.live()].sort(), one);
  // the same city sent again changes nothing, and the one before it stays
  s.publish('tas-260103-1', 'three');
  assert.deepEqual(s.folders().sort(), [two, s.live()].sort());
});

test('an upload that did not arrive whole leaves the site as it was', (t) => {
  const s = site(t);
  s.publish('tas-260101-1', 'one');
  const one = s.live();
  s.write('incoming/city/manifest.json', JSON.stringify({ version: 'tas-260102-1' }));
  const r = spawnSync(python, [script, s.base, path.join(s.base, 'incoming')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0, r.stdout);
  assert.equal(s.live(), one);
  assert.deepEqual(s.folders(), [one]);
});

test('the cache check names a rule that is broken', async (t) => {
  const version = 'tas-260101-1-0123abcd';
  let widened = false;
  const server = http.createServer((req, res) => {
    if (/nothing\.js/.test(req.url)) return res.writeHead(404).end();
    const kept = [`/assets/city/${version}/`, '/code/', ...(widened ? ['/assets/city/prototype/'] : [])];
    const year = 'public, max-age=31536000, immutable';
    res.writeHead(200, { 'Cache-Control': kept.some((k) => req.url.startsWith(k)) ? year : 'no-cache' });
    res.end(req.url === '/' ? '<script src="./code/index-a.js"></script>' : JSON.stringify({ version }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await check(url), []);
  widened = true;
  assert.match((await check(url)).join(), /prototype\/scene\.json/);
});
