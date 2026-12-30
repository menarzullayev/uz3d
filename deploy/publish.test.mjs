// What `staging.mjs assets` does with the upload on the server, run here on folders of our own.
//   node --test deploy/publish.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { check } from './cache.mjs';
import { roadsToSend, unmet } from './roads.mjs';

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
  const publish = (version, tile, car = 'car', br) => {
    write('incoming/city/manifest.json', JSON.stringify({ format: 1, version }));
    write(`incoming/city/${version}/logic/1_2.json`, tile);
    write('incoming/cars/a.glb', car);
    if (br) {
      write('incoming/cars/a.glb.br', br);
      const { atime, mtime } = fs.statSync(path.join(base, 'incoming/cars/a.glb'));
      fs.utimesSync(path.join(base, 'incoming/cars/a.glb.br'), atime, mtime);
    }
    const r = spawnSync(python, [script, base, path.join(base, 'incoming')], { encoding: 'utf8' });
    return { code: r.status, text: r.stdout + r.stderr };
  };
  const read = (file) => fs.readFileSync(path.join(base, 'aktivlar', file), 'utf8');
  const live = () => JSON.parse(read('city/manifest.json')).version;
  const folders = () => fs.readdirSync(path.join(base, 'aktivlar/city')).filter((f) => f.startsWith('tas-'));
  /** Sets a published city's folder that many hours back. */
  const age = (name, hours) => {
    const then = new Date(Date.now() - hours * 3_600_000);
    fs.utimesSync(path.join(base, 'aktivlar/city', name), then, then);
  };
  return { base, write, publish, read, live, folders, age };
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

test('a replaced city stays for a day, for the tabs still open on it; other files are replaced', (t) => {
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
  const three = s.live();
  assert.deepEqual(s.folders().sort(), [one, two, three].sort(), 'a tab open on the first still gets its tiles');
  // a day after it stopped being named, it goes
  s.age(one, 25);
  s.publish('tas-260103-1', 'three');
  assert.deepEqual(s.folders().sort(), [two, three].sort());
});

test('the day is counted from when a city stops being the named one, not from when it was built', (t) => {
  const s = site(t);
  s.publish('tas-260101-1', 'one');
  const one = s.live();
  // live for a month: the upload keeps the time the files were built at
  s.age(one, 30 * 24);
  s.publish('tas-260102-1', 'two');
  assert.ok(s.folders().includes(one));
});

test('a city whose manifest needs a list of tiles is not published without it', (t) => {
  const s = site(t);
  s.publish('tas-260101-1', 'one');
  const one = s.live();
  s.write('incoming/city/manifest.json', JSON.stringify({ format: 2, version: 'tas-260102-1' }));
  s.write('incoming/city/tas-260102-1/logic/1_2.json', 'two');
  const send = () => spawnSync(python, [script, s.base, path.join(s.base, 'incoming')], { encoding: 'utf8' });
  const without = send();
  assert.notEqual(without.status, 0, without.stdout);
  assert.match(without.stderr, /index\.bin/);
  assert.equal(s.live(), one);
  s.write('incoming/city/tas-260102-1/index.bin', 'i');
  const whole = send();
  assert.equal(whole.status, 0, whole.stderr);
  assert.equal(s.read(`city/${s.live()}/index.bin`), 'i');
});

test('one upload at a time: a second one is turned away before it touches the first', (t) => {
  if (spawnSync('flock', ['--version']).status !== 0) return t.skip('no flock here; CI and the server have it');
  const s = site(t);
  // the upload as `staging.mjs assets` sends it
  s.write('from/city/manifest.json', JSON.stringify({ format: 1, version: 'tas-260101-1' }));
  s.write('from/city/tas-260101-1/logic/1_2.json', 'one');
  const args = ['-C', path.join(s.base, 'from'), 'city', '-C', import.meta.dirname, 'publish.py'];
  const upload = spawnSync('tar', ['-cf', '-', ...args], { maxBuffer: 1 << 20 }).stdout;
  const receive = fs.readFileSync(path.join(import.meta.dirname, 'receive.sh'), 'utf8');
  assert.doesNotMatch(receive, /'/, 'staging.mjs sends it inside single quotes');
  const run = (...front) =>
    spawnSync(front[0], [...front.slice(1), 'sh', '-c', receive, 'receive', s.base, `${s.base}/incoming-2`], {
      input: upload,
      encoding: 'utf8',
    });
  s.write('incoming-1/half', 'of the upload that is running');
  const second = run('flock', path.join(s.base, 'assets.lock'));
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /another upload is running/);
  assert.equal(fs.existsSync(path.join(s.base, 'incoming-1/half')), true);
  const alone = run('env');
  assert.equal(alone.status, 0, alone.stderr);
  assert.match(s.live(), /^tas-260101-1-[0-9a-f]{8}$/);
  assert.equal(fs.existsSync(path.join(s.base, 'incoming-1')), false, 'what a failed run left is cleared');
  assert.equal(fs.existsSync(path.join(s.base, 'aktivlar/publish.py')), false);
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
  let packed = true;
  let br = true;
  const server = http.createServer((req, res) => {
    if (/nothing\.js/.test(req.url)) return res.writeHead(404).end();
    const kept = [`/assets/city/${version}/`, '/code/', ...(widened ? ['/assets/city/prototype/'] : [])];
    const year = 'public, max-age=31536000, immutable';
    res.writeHead(200, {
      'Cache-Control': kept.some((k) => req.url.startsWith(k)) ? year : 'no-cache',
      ...(packed && req.url.endsWith('.glb') && { 'Content-Encoding': req.headers['accept-encoding'] }),
      ...(br &&
        req.url.startsWith('/code/') &&
        req.headers['accept-encoding'] === 'br' && { 'Content-Encoding': 'br' }),
    });
    res.end(req.url === '/' ? '<script src="./code/index-a.js"></script>' : JSON.stringify({ version }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await check(url), []);
  widened = true;
  assert.match((await check(url)).join(), /prototype\/scene\.json/);
  widened = false;
  packed = false;
  assert.match((await check(url)).join(), /fleet-\d+\.glb: answered 200, not packed/);
  packed = true;
  br = false;
  assert.match((await check(url)).join(), /code\/index-a\.js: not packed with brotli/);
});

test('a model is published with a packed one beside it, and an old packed one never stays', (t) => {
  const s = site(t);
  const bytes = (file) => fs.readFileSync(path.join(s.base, 'aktivlar', file));
  const unpacked = () => zlib.gunzipSync(bytes('cars/a.glb.gz')).toString();
  s.publish('tas-260101-1', 'one', 'first car');
  assert.equal(unpacked(), 'first car');
  // a .br comes with the upload (staging.mjs); one of an older model never stays
  s.publish('tas-260101-2', 'two', 'second car', 'second car, brotli');
  assert.equal(unpacked(), 'second car');
  assert.equal(bytes('cars/a.glb.br').toString(), 'second car, brotli');
  // what was there before packing began, or was changed by hand, is packed by `--pack`
  s.write('aktivlar/cars/a.glb', 'third car');
  s.write('aktivlar/cars/old.glb', 'old car');
  s.write('aktivlar/cars/old.glb.br', 'a car of long ago');
  fs.utimesSync(path.join(s.base, 'aktivlar/cars/old.glb.br'), 0, 0);
  const pack = () => spawnSync(python, [script, '--pack', path.join(s.base, 'aktivlar')], { encoding: 'utf8' });
  assert.equal(pack().status, 0, pack().stderr);
  assert.equal(unpacked(), 'third car');
  assert.equal(zlib.gunzipSync(bytes('cars/old.glb.gz')).toString(), 'old car');
  assert.ok(!fs.existsSync(path.join(s.base, 'aktivlar/cars/old.glb.br')), 'the .br of another model is gone');
  // and nothing is packed twice
  const then = fs.statSync(path.join(s.base, 'aktivlar/cars/a.glb.gz'));
  pack();
  assert.equal(fs.statSync(path.join(s.base, 'aktivlar/cars/a.glb.gz')).ino, then.ino);
  s.publish('tas-260101-3', 'three', 'fourth car');
  assert.ok(!fs.existsSync(path.join(s.base, 'aktivlar/cars/a.glb.br')));
});

test('the road graph goes when either file is not the same over there, both together, and is published', (t) => {
  const s = site(t);
  s.write('here/build/city/roads.json', 'graph');
  s.write('here/build/city/roads.bin', 'compact');
  const root = path.join(s.base, 'here');
  const sum = (text) => createHash('sha256').update(text).digest('hex');
  const there = (json, bin) => `${sum(json)}  build/city/roads.json\n${sum(bin)}  build/city/roads.bin\n`;
  const both = ['build/city/roads.json', 'build/city/roads.bin'];
  assert.deepEqual(roadsToSend(root, there('graph', 'compact')), []);
  assert.deepEqual(roadsToSend(root, there('graph', 'older')), both);
  assert.deepEqual(roadsToSend(root, there('older', 'compact')), both);
  assert.deepEqual(roadsToSend(root, ''), both, 'a new server has neither');
  assert.deepEqual(roadsToSend(path.join(s.base, 'nowhere'), ''), []);
  s.write('incoming/build/city/roads.json', 'graph');
  const sent = s.publish('tas-260101-1', 'one');
  assert.equal(sent.code, 0, sent.text);
  assert.equal(s.read('build/city/roads.json'), 'graph');
});

test('a server on the whole city has said so, has the real buses and checks heights', () => {
  const good = 'city: whole\nroads: /aktivlar/build/city/roads.json\nbus lines: 56 from /aktivlar/city/transit.json\n';
  assert.deepEqual(unmet(good), []);
  assert.match(unmet(good.replace('whole', 'prototype')).join(), /whole city/);
  for (const none of ['city: whole\n', good.replace('56', '0')]) assert.match(unmet(none).join(), /bus lines/);
  for (const said of ['claimed heights are not checked: no ground', 'heights: the city is not readable, x'])
    assert.match(unmet(`${good}${said}\n`).join(), /heights/);
});
