import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shakes } from '../../src/ui/settings.ts';
import { createShowNote, EARLY, soon } from '../../src/ui/show-note.ts';

// 21:00 in Tashkent (UTC+5) on an ordinary day
const NINE = Date.UTC(2027, 4, 10, 16, 0);

test('the fireworks are told once, in the last five minutes before them', () => {
  assert.equal(soon(NINE - EARLY - 1000), undefined);
  const told = soon(NINE - EARLY);
  assert.deepEqual(told, { at: NINE, minutes: 5 });
  assert.equal(soon(NINE - 60_000, told!.at), undefined);
  assert.equal(soon(NINE - 59_000)?.minutes, 1);
  assert.equal(soon(NINE + 1000), undefined);
});

test('the line is said, stays a while and goes; nothing is said where it would not be seen', () => {
  const box = { textContent: '' } as HTMLElement;
  const frame = createShowNote(box, (m) => `${m} min`);
  const now = () => NINE - 3 * 60_000;
  frame(1, now, false);
  assert.equal(box.textContent, '');
  frame(1, now, true);
  assert.equal(box.textContent, '3 min');
  for (let i = 0; i < 16; i++) frame(1, now, true);
  assert.equal(box.textContent, '');
});

test("the shake switch shows the player's word, and the device's wish before there is one", () => {
  assert.deepEqual(
    [shakes(null, false), shakes(null, true), shakes('1', true), shakes('0', false)],
    [true, false, true, false],
  );
});
