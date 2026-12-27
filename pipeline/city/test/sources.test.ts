import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { download, freeze, type Source } from '../src/sources.ts';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-city-'));
const writes = (text: string) => async (to: string) => fs.writeFileSync(to, text);
const never = async () => assert.fail('the source was fetched again');

test('a frozen file is made once, kept while it matches and never silently replaced', async () => {
  const dir = temp();
  const source: Source = { name: 'a', date: '2026-01-01', url: 'https://example.org/a', file: 'a.bin' };
  assert.equal(await freeze(source, dir, writes('one')), 'made');
  assert.equal(source.bytes, 3);
  assert.equal(source.sha256, '7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed');
  assert.equal(await freeze(source, dir, never), 'kept');
  fs.writeFileSync(path.join(dir, 'a.bin'), 'two');
  await assert.rejects(freeze(source, dir, never), /differs/);
  assert.equal(fs.readFileSync(path.join(dir, 'a.bin'), 'utf8'), 'two');
});

test('other bytes than the recorded ones are refused', async () => {
  const dir = temp();
  const source: Source = { name: 'a', date: 'x', url: 'u', file: 'a.bin', sha256: '0'.repeat(64) };
  await assert.rejects(freeze(source, dir, writes('one')), /sources\.json/);
  assert.ok(!fs.existsSync(path.join(dir, 'a.bin')));
});

test('a file without a recorded hash is fetched again and recorded only if the bytes agree', async () => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, 'a.bin'), 'one');
  const same: Source = { name: 'a', date: 'x', url: 'u', file: 'a.bin' };
  assert.equal(await freeze(same, dir, writes('one')), 'made');
  assert.equal(same.bytes, 3);
  const other: Source = { name: 'a', date: 'x', url: 'u', file: 'a.bin' };
  await assert.rejects(freeze(other, dir, writes('two')), /exists with other bytes/);
  assert.equal(other.sha256, undefined);
  assert.equal(fs.readFileSync(path.join(dir, 'a.bin'), 'utf8'), 'one');
});

test('a download that fails or stops short is an error', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') res.end('hello');
    else if (req.url === '/short') {
      res.writeHead(200, { 'content-length': '10' });
      res.write('hi', () => res.socket?.destroy());
    } else res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const to = path.join(temp(), 'f');
  try {
    await download(`${url}/ok`, to);
    assert.equal(fs.readFileSync(to, 'utf8'), 'hello');
    await assert.rejects(download(`${url}/gone`, to), /404/);
    await assert.rejects(download(`${url}/short`, to));
  } finally {
    server.close();
  }
});
