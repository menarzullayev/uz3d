import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { type ChatParts, createChat } from '../../src/ui/chat.ts';

const setup = (online = true) => {
  const page = new Window();
  page.document.body.innerHTML =
    '<div id="box"><button type="button" hidden></button><div></div><form hidden><input><button></button></form></div>';
  const q = (s: string) => page.document.querySelector(s) as unknown as never;
  const parts: ChatParts = {
    box: q('#box'),
    button: q('button'),
    log: q('div div'),
    form: q('form'),
    input: q('input'),
  };
  const sent: string[] = [];
  let line = online;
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
  const lines = () => [...parts.log.children].map((li) => li.textContent);
  return { page, parts, chat, sent, key, submit, lines, cut: () => (line = false) };
};

test('what is heard is shown as text with the name, and only the last lines stay', () => {
  const { parts, chat, lines } = setup();
  chat.hear('Ali', '<img src=x onerror=alert(1)>');
  assert.equal(parts.log.querySelector('img'), null);
  assert.equal(lines()[0], 'Ali: <img src=x onerror=alert(1)>');
  for (let i = 0; i < 8; i++) chat.note(String(i));
  assert.deepEqual(lines(), ['2', '3', '4', '5', '6', '7']);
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
  const { page, parts, chat, key, submit, lines, cut } = setup();
  key(page.document.body, 'Enter');
  cut();
  parts.input.value = 'salom';
  submit();
  assert.equal(parts.input.value, 'salom');
  assert.deepEqual(lines(), ['no line']);
  chat.available(false);
  assert.equal(parts.button.hidden, true);
  assert.equal(parts.form.hidden, true);
  key(page.document.body, 'Enter');
  assert.equal(parts.form.hidden, true);
});
