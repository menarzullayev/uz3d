import assert from 'node:assert/strict';
import test from 'node:test';
import { SOURCE, weather } from './weather.mjs';

const answerOf = (w) => {
  const said = {};
  const res = {
    writeHead: (code) => Object.assign(said, { code }) && res,
    end: (body) => Object.assign(said, { body }),
  };
  w.answer({}, res);
  return said;
};

test('the weather is passed on unchanged, and never when it is old', async () => {
  let clock = 0;
  let source = () => new Response('{"current":{"weather_code":61}}');
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    return source();
  };
  const w = weather({ now: () => clock, get });
  assert.equal(answerOf(w).code, 503, 'nothing fetched yet');
  await w.take();
  assert.deepEqual(answerOf(w), { code: 200, body: '{"current":{"weather_code":61}}' });
  clock = 9 * 60_000;
  await w.take();
  assert.equal(asked.length, 1, 'not every minute');
  // the source fails in every way it can: the copy it gave stays for half an hour, then nothing
  for (const bad of [() => new Response('no', { status: 500 }), () => new Response('<html>'), () => Promise.reject()]) {
    source = bad;
    clock += 60_000;
    await w.take();
    assert.equal(answerOf(w).code, 200);
  }
  assert.ok(asked.every((url) => url === SOURCE));
  clock = 30 * 60_000 + 1;
  assert.equal(answerOf(w).code, 503);
});
