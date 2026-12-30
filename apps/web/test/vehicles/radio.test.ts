import assert from 'node:assert/strict';
import test from 'node:test';
import { carRadio } from '../../src/vehicles/radio.ts';

test('the radio starts off, comes on when the first scene ends, and `.` turns it off, not on foot', () => {
  const keys: ((e: unknown) => void)[] = [];
  Object.assign(globalThis, {
    addEventListener: (kind: string, f: (e: unknown) => void) => kind === 'keydown' && keys.push(f),
    Element: class {},
  });
  const heard: ((x: { phase: string }) => void)[] = [],
    told: boolean[] = [],
    player = { onFoot: false };
  let radio!: { on: boolean; toggle(): void };
  carRadio({
    on: (_: string, f: (x: { phase: string }) => void) => heard.push(f),
    emit: (_: string, on: boolean) => told.push(on),
    find: () => player,
    provide: (_: string, service: typeof radio) => (radio = service),
  } as never);
  const press = () => keys[0]({ code: 'Period', target: null });
  assert.equal(radio.on, false);
  heard[0]({ phase: 'flying' });
  assert.equal(radio.on, false);
  heard[0]({ phase: 'driving' });
  assert.equal(radio.on, true);
  press();
  assert.equal(radio.on, false);
  player.onFoot = true;
  press();
  assert.equal(radio.on, false);
  assert.deepEqual(told, [true, false]);
});
