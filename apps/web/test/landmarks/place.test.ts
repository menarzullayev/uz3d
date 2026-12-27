import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assetEntry } from '@uz3d/core';
import * as THREE from 'three';
import { createHands, struck, tashkent } from '../../src/landmarks/clock.ts';
import { placeLandmark, reaches } from '../../src/landmarks/place.ts';

const root = new URL('../../../../', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const specs = read('pipeline/assets/specs/landmarks.json');
const entries = readdirSync(new URL('assets/registry/', root))
  .filter((f) => f.startsWith('lm-'))
  .map((f) => assetEntry.parse(read(`assets/registry/${f}`)));

test('every landmark is registered and stands where its spec says', () => {
  assert.deepEqual(entries.map((e) => e.code).sort(), Object.keys(specs).sort());
  for (const entry of entries) {
    const levels = [0, 1, 2].map(() => new THREE.Group());
    const lod = placeLandmark(entry, levels, 'high');
    const [x, z] = specs[entry.code].at;
    assert.ok(Math.hypot(lod.position.x - x, lod.position.z - z) < 0.5, entry.code);
    assert.equal(lod.levels.length, 3);
    assert.equal(
      placeLandmark(entry, [new THREE.Group()], 'low', specs[entry.code].ground).position.y,
      specs[entry.code].ground,
    );
    assert.deepEqual(entry.place!.replaces, specs[entry.code].replaces);
  }
});

test('levels swap further away for bigger models and sooner on phones', () => {
  const [, near, far] = reaches([10, 10, 10], 'high');
  assert.ok(0 < near && near < far);
  assert.ok(reaches([90, 40, 60], 'high')[1] > near);
  assert.ok(reaches([10, 10, 10], 'low')[1] < near);
});

test('the chimes show Tashkent time', () => {
  const t = tashkent(Date.UTC(2026, 11, 27, 10, 30));
  assert.equal(t.hour, 15);
  assert.ok(Math.abs(t.hourHand - (3.5 / 12) * Math.PI * 2) < 1e-9);
  assert.ok(Math.abs(t.minuteHand - Math.PI) < 1e-9);
  const hands = createHands({ towers: specs['lm-chimes'].towers, clock: specs['lm-chimes'].clock });
  assert.equal(hands.group.children.length, 8); // two towers, four dials each
  assert.equal(hands.set(Date.UTC(2026, 11, 27, 10, 30)), 15);
  assert.ok(struck(Date.UTC(2026, 11, 27, 11, 0, 1)));
  assert.ok(!struck(Date.UTC(2026, 11, 27, 11, 30))); // back from a long sleep
});
