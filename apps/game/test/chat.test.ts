// What may be said in the street, how often, and what is kept of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChat, fit } from '../src/chat.ts';

test('what is said is heard as it was said: numbers, links and names too', () => {
  for (const said of [
    'yozing: ali.v@example.org',
    'https://example.org/x?y=1 ga kir',
    'men @ali_2012 man',
    'tel +998 (90) 123-45-67',
    'oʻzbek gʻisht ❤️ 123456',
  ])
    assert.equal(fit(said), said);
});

test('turned, unseen and empty signs are taken out, and a line has an end', () => {
  assert.equal(fit('  salom \n\t dunyo  '), 'salom dunyo');
  assert.equal(fit('a\u202eb\u200bc\u2066d\ufeffe\u{e0041}'), 'abcde');
  for (const nothing of ['   ', '\ufe0f', '\u200b\u200b', '\u3164 \u2800', '\u202e']) assert.equal(fit(nothing), '');
  assert.equal([...fit('😀'.repeat(300))].length, 200);
});

test('what a line can cost has a bound, however much its signs grow', () => {
  // counted, not timed: the longest text that is written out, and the longest that is searched
  const { normalize, replace } = String.prototype;
  let written = 0;
  let searched = 0;
  Object.assign(String.prototype, {
    normalize(this: string, form: string) {
      written = Math.max(written, [...this].length);
      return normalize.call(this, form);
    },
    replace(this: string, what: RegExp, by: string) {
      searched = Math.max(searched, [...this].length);
      return replace.call(this, what, by as never);
    },
  });
  try {
    // one sign that is six letters written out
    fit('\u3316'.repeat(300));
  } finally {
    Object.assign(String.prototype, { normalize, replace });
  }
  assert.deepEqual([written, searched], [200, 200]);
});

test('one line in two seconds and five in half a minute; what is kept is gone in ten minutes', () => {
  let t = 0;
  const chat = createChat(() => t);
  const say = (at: number, text: string, to = 'b') => {
    t = at;
    const line = chat.say('a');
    if (line) {
      line.text = text;
      line.heard.add(to);
    }
    return !!line;
  };
  assert.deepEqual(
    [say(0, '1'), say(1999, 'no'), say(2000, '2'), say(4000, '3'), say(6000, '4', 'c')],
    [true, false, true, true, true],
  );
  assert.deepEqual(
    [say(8000, '5'), say(10_000, 'no'), say(29_999, 'no'), say(30_000, '6')],
    [true, false, false, true],
  );
  const texts = () => chat.heard('a', 'b').map((l) => l.text);
  assert.deepEqual(texts(), ['1', '2', '3', '5', '6']);
  assert.deepEqual([chat.heard('a', 'c').map((l) => l.text), chat.heard('b', 'a')], [['4'], []]);
  t = 600_000 + 7000;
  assert.deepEqual(texts(), ['5', '6']);
  t += 600_000;
  chat.sweep();
  assert.deepEqual(texts(), []);
  // as fast as is allowed for ten minutes: all of it is handed over, nothing pushes the first line out
  for (let i = 0; i < 100; i++) assert.ok(say(2_000_000 + Math.floor(i / 5) * 30_000 + (i % 5) * 2000, `n${i}`));
  assert.deepEqual([texts().length, texts()[0]], [100, 'n0']);
});
