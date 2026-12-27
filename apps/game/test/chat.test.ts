// What may be said in the street, how often, and what is kept of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChat, fit } from '../src/chat.ts';

test('what gives a person away is not heard', () => {
  for (const [said, heard] of [
    ['yozing: ali.v@example.org', 'yozing: •••'],
    ['https://example.org/x?y=1 ga kir', '••• ga kir'],
    ['www.sayt.uz va t.me/ali_07', '••• va •••'],
    ['kanal: telegram.me/abc', 'kanal: •••'],
    ['men @ali_2012 man', 'men ••• man'],
    ['men ＠ali man', 'men ••• man'],
    ['tel +998 (90) 123-45-67', 'tel +•••'],
    ['9 0 1 2 3 4 5', '•••'],
    ['９０１２３４５', '•••'],
    ['90\u200b12\u00ad34\u202e5', '•••'],
    ['@\ufe0fali va t.m\ufe0fe/ali', '••• va •••'],
    ['tg://resolve?domain=ali', '•••'],
    ['youtu.be/x va linktr.ee/ali', '••• va •••'],
    // and what gives nothing away is left as it was said
    ['uyim 45-12, soat 18:30', 'uyim 45-12, soat 18:30'],
    ['Keldik.Biz boramiz.Yur', 'Keldik.Biz boramiz.Yur'],
    ['oʻzbek gʻisht ❤️ 123456', 'oʻzbek gʻisht ❤️ 123456'],
  ])
    assert.equal(fit(said!), heard, said);
});

test('turned, unseen and empty signs are taken out, and a line has an end', () => {
  assert.equal(fit('  salom \n\t dunyo  '), 'salom dunyo');
  assert.equal(fit('a\u202eb\u200bc\u2066d\ufeffe\u{e0041}'), 'abcde');
  for (const nothing of ['   ', '\ufe0f', '\u200b\u200b', '\u3164 \u2800', '\u202e']) assert.equal(fit(nothing), '');
  assert.equal([...fit('😀'.repeat(300))].length, 200);
  // one sign that is six letters written out does not make the work six times longer
  assert.equal([...fit('\u3316'.repeat(300))].length, 200);
});

test('one line in two seconds and five in half a minute; what is kept is gone in ten minutes', () => {
  let t = 0;
  const chat = createChat(() => t);
  const say = (at: number, text: string, to = 'b') => {
    t = at;
    const heard = chat.say('a', text);
    heard?.add(to);
    return !!heard;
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
  for (let i = 0; i < 30; i++) say(2_000_000 + i * 30_000, `n${i}`);
  assert.equal(chat.heard('a', 'b').length, 20);
});
