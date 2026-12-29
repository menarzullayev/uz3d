import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModes } from '../../src/play/modes.ts';

const menu = () => {
  const said: string[] = [];
  const now = { ready: true, busy: false };
  const modes = createModes({
    ready: () => now.ready,
    busy: () => now.busy,
    ask: (kind) => void said.push(kind),
    tracks: () => void said.push('tracks'),
  });
  return { modes, now, said };
};

test('every mode is open, and each does what the panel would', () => {
  const { modes, said } = menu();
  assert.deepEqual(
    modes.list().map((m) => [m.id, m.open]),
    [
      ['free', true],
      ['taxi', true],
      ['delivery', true],
      ['race', true],
    ],
  );
  for (const id of ['free', 'taxi', 'delivery', 'race'] as const) modes.start(id);
  assert.deepEqual(said, ['taxi', 'delivery', 'tracks']);
});

test('a choice made before the line is up waits for it, and only the last one counts', () => {
  const { modes, now, said } = menu();
  now.ready = false;
  modes.start('taxi');
  modes.start('delivery');
  modes.tick();
  assert.deepEqual(said, []);
  now.ready = true;
  modes.tick();
  modes.tick();
  assert.deepEqual(said, ['delivery']);
});

test('no work is asked for over a running job', () => {
  const { modes, now, said } = menu();
  now.busy = true;
  modes.start('taxi');
  now.busy = false;
  modes.tick();
  assert.deepEqual(said, []);
});
