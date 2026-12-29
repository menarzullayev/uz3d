import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { front } from './first-drive.mjs';

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const got = (url, accept = 'gzip') =>
  new Promise((done, fail) =>
    http
      .get(url, { headers: { 'accept-encoding': accept } }, async (res) => {
        const chunks = [];
        for await (const c of res) chunks.push(c);
        done({ encoding: res.headers['content-encoding'], bytes: Buffer.concat(chunks).length });
      })
      .on('error', fail),
  );

test('the stand-in packs what the web server packs, and is as slow as it says', async (t) => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': req.url.endsWith('.js') ? 'text/javascript' : 'image/webp' });
    res.end('a'.repeat(100_000));
  });
  const log = [];
  // 100 kB at 500 bytes a millisecond is a fifth of a second
  const server = front(`http://127.0.0.1:${await listen(upstream)}`, { bytesPerMs: 500, latency: 50 }, log);
  const base = `http://127.0.0.1:${await listen(server)}`;
  t.after(() => [upstream, server].map((s) => s.close()));
  const script = await got(`${base}/a.js`);
  assert.equal(script.encoding, 'gzip');
  assert.ok(script.bytes < 1000);
  const before = performance.now();
  assert.deepEqual(await got(`${base}/b.webp`), { encoding: undefined, bytes: 100_000 });
  assert.ok(performance.now() - before >= 200);
  assert.deepEqual(
    log.map((f) => f.bytes),
    [script.bytes, 100_000],
  );
  // a built script lies packed with brotli beside itself: who can read that gets it
  assert.equal((await got(`${base}/code/a.js`, 'br, gzip')).encoding, 'br');
  assert.equal((await got(`${base}/code/a.js`, 'gzip')).encoding, 'gzip');
});

test('a held file is answered only once it is let go, the others at once', async (t) => {
  const upstream = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'image/webp' }).end('a'));
  let release;
  const held = { pattern: /people[/]/, released: new Promise((done) => (release = done)) };
  const log = [];
  const server = front(`http://127.0.0.1:${await listen(upstream)}`, undefined, log, held);
  const base = `http://127.0.0.1:${await listen(server)}`;
  t.after(() => [upstream, server].forEach((s) => void s.close().closeAllConnections()));
  const late = got(`${base}/people/p.webp`);
  await got(`${base}/b.webp`);
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(
    log.map((f) => f.path),
    ['/b.webp'],
  );
  release();
  await late;
  assert.deepEqual(
    log.map((f) => f.path),
    ['/b.webp', '/people/p.webp'],
  );
});
