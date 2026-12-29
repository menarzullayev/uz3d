import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { type ChatParts, createChat } from '../../src/ui/chat.ts';
import { called } from '../../src/ui/near.ts';

const setup = () => {
  const page = new Window();
  page.document.body.innerHTML =
    '<div id="box"><button type="button" hidden></button><div id="log"></div><form hidden><input maxlength="200"><span></span><button></button></form><div id="note"></div></div>';
  const q = (s: string) => page.document.querySelector(s) as unknown as never;
  const parts: ChatParts = {
    box: q('#box'),
    button: q('button'),
    log: q('#log'),
    form: q('form'),
    input: q('input'),
    note: q('#note'),
    count: q('span'),
  };
  const sent: string[] = [];
  let line = true;
  const chat = createChat(
    parts,
    (text) => line && sent.push(text) > 0,
    () => 'no line',
  );
  chat.available(true);
  const key = (target: unknown, code: string, type = 'keydown') => {
    const e = new page.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true });
    (target as { dispatchEvent(e: unknown): void }).dispatchEvent(e);
    return e;
  };
  const submit = () => parts.form.dispatchEvent(new page.Event('submit', { cancelable: true }) as unknown as Event);
  const say = (text: string) => {
    key(page.document.body, 'Enter');
    parts.input.value = text;
    submit();
  };
  const lines = () => [...parts.log.children].map((p) => p.textContent);
  const old = () => parts.log.querySelectorAll('p[data-old]').length;
  return { page, parts, chat, sent, key, submit, say, lines, old, cut: () => (line = false) };
};

test('what is heard is shown as text; six in the street, ten minutes in the window', (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { parts, chat, lines, old } = setup();
  chat.hear('Ali', '<img src=x onerror=alert(1)>');
  assert.equal(parts.log.querySelector('img'), null);
  assert.equal(lines()[0], 'Ali: <img src=x onerror=alert(1)>');
  for (let i = 0; i < 8; i++) chat.hear('Ali', String(i));
  assert.equal(lines().length, 9);
  assert.equal(old(), 3);
  t.mock.timers.tick(12_000);
  assert.equal(old(), 9);
  t.mock.timers.tick(10 * 60_000);
  assert.equal(lines().length, 0);
});

test('Enter opens the line and sending closes it', () => {
  const { page, parts, sent, key, submit } = setup();
  assert.ok(key(page.document.body, 'Enter').defaultPrevented);
  assert.equal(parts.form.hidden, false);
  assert.equal(page.document.activeElement, parts.input as unknown);
  parts.input.value = '  salom  ';
  submit();
  assert.deepEqual(sent, ['salom']);
  assert.equal(parts.form.hidden, true);
  assert.equal(parts.input.value, '');
});

test('Escape closes and keeps the words; an empty line sends nothing', () => {
  const { page, parts, sent, key, submit } = setup();
  key(page.document.body, 'Enter');
  parts.input.value = 'yarim';
  key(parts.input, 'Escape', 'keyup');
  assert.equal(parts.form.hidden, true);
  assert.equal(parts.input.value, 'yarim');
  key(page.document.body, 'Enter');
  parts.input.value = '   ';
  submit();
  assert.deepEqual(sent, []);
});

test('Escape on Send closes the chat, and its keys reach neither the car nor the menu', () => {
  const { page, parts, key } = setup();
  const heard: string[] = [];
  page.addEventListener('keydown', (e) => heard.push((e as unknown as KeyboardEvent).code));
  key(page.document.body, 'Enter');
  heard.length = 0;
  const send = parts.form.querySelector('button');
  key(send, 'KeyW');
  assert.ok(key(send, 'Escape').defaultPrevented);
  assert.equal(parts.form.hidden, true);
  assert.deepEqual(heard, []);
});

test('without a line there is no chat, and words that did not go stay in the field', () => {
  const { page, parts, chat, key, say, lines, cut } = setup();
  cut();
  say('salom');
  assert.equal(parts.input.value, 'salom');
  assert.equal(parts.note.textContent, 'no line');
  assert.deepEqual(lines(), []);
  chat.available(false);
  assert.equal(parts.button.hidden, true);
  assert.equal(parts.form.hidden, true);
  key(page.document.body, 'Enter');
  assert.equal(parts.form.hidden, true);
});

test('what the server will not take comes back, with the reason outside the list and a way on', () => {
  const { parts, chat, say, lines } = setup();
  let asked = 0;
  say('salom');
  chat.refuse('age first', { label: 'say it', act: () => asked++ });
  assert.equal(parts.form.hidden, false);
  assert.equal(parts.input.value, 'salom');
  assert.ok(parts.note.textContent.startsWith('age first'));
  assert.deepEqual(lines(), []);
  parts.note.querySelector('button')!.click();
  assert.equal(asked, 1);

  // what came back to us was taken: a later refusal, of a friend request say, brings nothing back
  say('again');
  chat.hear('You', 'again', { mine: true });
  chat.refuse('age first');
  assert.equal(parts.input.value, '');
  assert.equal(parts.form.hidden, true);
  assert.equal(parts.note.textContent, 'age first');

  // nor does a line that was on its way when the connection was lost
  say('lost on the way');
  chat.hush();
  assert.equal(parts.note.textContent, '');
  chat.refuse('age first');
  assert.equal(parts.input.value, '');
});

test("a line that can be reported is a button, out of the Tab key's way once it is out of sight", (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, parts, chat, key } = setup();
  let pressed = 0;
  chat.hear('Ali', 'salom', { act: () => pressed++, title: 'report' });
  chat.hear('Vali', 'no code');
  assert.equal(parts.log.querySelectorAll('button').length, 1);
  const line = parts.log.querySelector('button')!;
  line.click();
  assert.equal(pressed, 1);
  assert.equal(line.tabIndex, 0);
  t.mock.timers.tick(12_000);
  assert.equal(line.tabIndex, -1);
  key(page.document.body, 'Enter');
  assert.equal(line.tabIndex, 0);
});

test('a refusal brings back its own line, also when an earlier one is answered meanwhile', () => {
  const { parts, chat, say } = setup();
  say('first');
  say('second');
  chat.hear('You', 'first', { mine: true });
  chat.refuse('too fast');
  assert.equal(parts.input.value, 'second');
});

test('the field counts its signs only when the end is near', () => {
  const { page, parts, key } = setup();
  key(page.document.body, 'Enter');
  const type = (text: string) => {
    parts.input.value = text;
    parts.input.dispatchEvent(new page.Event('input') as unknown as Event);
    return parts.count.textContent;
  };
  assert.equal(type('a'.repeat(159)), '');
  assert.equal(type('a'.repeat(160)), '160/200');
  assert.equal(type(''), '');
});

test('a guest without a name is told apart by the code of the visit', () => {
  assert.equal(called('', 'Qx7_abcdef', 'Mehmon'), 'Mehmon ·Qx7_');
  assert.equal(called('Ali', 'Qx7_abcdef', 'Mehmon'), 'Ali');
  assert.equal(called('', undefined, 'Mehmon'), 'Mehmon');
});

test('the button to answer comes onto the screen once somebody else has spoken', () => {
  const { chat, parts } = setup();
  chat.hear('Siz', 'salom', { mine: true });
  assert.equal(parts.button.hasAttribute('data-new'), false);
  chat.hear('Mehmon', 'va alaykum');
  assert.equal(parts.button.hasAttribute('data-new'), true);
});

test('Enter on a fold of a card is its own, not a line to write', () => {
  const { page, parts, key } = setup();
  const summary = page.document.body.appendChild(page.document.createElement('summary'));
  assert.equal(key(summary as never, 'Enter').defaultPrevented, false);
  assert.equal(parts.form.hidden, true);
});
