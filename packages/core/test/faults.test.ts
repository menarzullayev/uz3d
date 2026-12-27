import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scrub } from '../src/faults.ts';

test('what could name a person or open a door is taken out', () => {
  assert.equal(scrub('see https://a.example/x?ticket=abc#y now', 99), 'see https://a.example/x now');
  assert.equal(scrub('mail ali.v@example.com', 99), 'mail <email>');
  assert.equal(
    scrub('Unexpected token, "salom dostim" is not valid JSON', 99),
    'Unexpected token, "..." is not valid JSON',
  );
  // a tester's own sentence: the name in quotes is what it is about, the rest is still taken out
  assert.equal(
    scrub('"Xarita" is dead, ali.v@example.com 998901234567', 99, true),
    '"Xarita" is dead, <email> <number>',
  );
  assert.equal(scrub('call +998 90 123 45 67 or 998901234567', 99), 'call <number> or <number>');
  assert.equal(scrub('key Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA', 99), 'key <token>');
  assert.equal(scrub('a\u001b[31m\u202eb\nc', 99), 'a[31mb\nc');
  assert.equal(scrub('x'.repeat(50), 10), 'xxxxxxxxxx');
});

test('what a stack is read by stays', () => {
  for (const frame of [
    'at f (https://a.example/code/index-Ab12Cd34.js:1:1234567)',
    'run@https://a.example/code/sanction-list-Ab12Cd34.js:12:3456789',
    'createCinematicCameraController is not a function',
    'at 0.123456789 of 1.5',
  ])
    assert.equal(scrub(frame, 200), frame);
});
