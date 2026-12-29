import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createDay, hourAt, lookAt, NOON, sunAt } from '../../src/engine/day.ts';
import { QUALITY } from '../../src/engine/stage.ts';

const minute = 60_000;

test('the clock runs through all hours without a jump and without standing still', () => {
  const seen = new Set<number>();
  for (let m = 0; m < 144; m += 0.25) {
    const [a, b] = [hourAt(m * minute), hourAt((m + 0.25) * minute)];
    const step = (b - a + 24) % 24;
    assert.ok(step > 0.03 && step < 0.2, `${m} min: ${a} to ${b}`);
    seen.add(Math.floor(a));
  }
  assert.equal(seen.size, 24);
  const light = Array.from({ length: 720 }, (_, i) => hourAt(i * 0.1 * minute)).filter((h) => h > 6 && h < 20).length;
  assert.ok(Math.abs(light / 720 - 0.75) < 0.01, 'three quarters of the time are day');
});

test('every evening at nine in Tashkent it is nine in the city, and dark for the whole of the longest show', () => {
  for (const day of [0, 1, 180, 20_000]) {
    const nine = Date.UTC(1970, 0, 1 + day, 16);
    assert.ok(Math.abs(hourAt(nine) - 21) < 1e-6, `day ${day}: ${hourAt(nine)}`);
    for (const m of [0, 4, 8]) assert.ok(sunAt(hourAt(nine + m * minute)).y < -0.14, `${m} min later`);
  }
});

test('the sun rises in the east, stands in the south and sets in the west', () => {
  const [east, noon, west, night] = [6.5, 12.5, 18.5, 0].map((h) => sunAt(h));
  assert.ok(east.x > 0.9 && Math.abs(east.y) < 0.15);
  assert.ok(noon.z > 0.4 && noon.y > 0.8 && Math.abs(noon.x) < 1e-9);
  assert.ok(west.x < -0.9);
  assert.ok(night.y < -0.5);
  for (let h = 0; h < 24; h += 0.5) assert.ok(Math.abs(sunAt(h).length() - 1) < 1e-9);
});

test('no hour changes the light with a jolt, and noon looks as the city always did', () => {
  const day = createDay(new THREE.Scene(), QUALITY.low);
  let [last, lit] = [Number.NaN, 0];
  for (let h = 0; h <= 24; h += 0.02) {
    day.set(h % 24);
    const all = day.sun.intensity * day.sun.color.g + day.sky.intensity * day.sky.color.g;
    assert.ok(Number.isNaN(last) || Math.abs(all - last) < 0.08, `at ${h.toFixed(2)}: ${last} to ${all}`);
    assert.ok(all > 0.2, 'never so dark that one cannot drive');
    assert.ok(day.toLight.y > 0.1 && Math.abs(day.toLight.length() - 1) < 1e-9);
    last = all;
    lit = Math.max(lit, all);
  }
  day.set(NOON);
  assert.ok(lit - (day.sun.intensity * day.sun.color.g + day.sky.intensity * day.sky.color.g) < 0.1);
  assert.equal(day.dark.value, 0);
  day.set(0);
  assert.equal(day.dark.value, 1);
});

test('between two lights the sky is mixed, beyond the ends it stays', () => {
  assert.deepEqual(lookAt(-1), lookAt(-0.2));
  assert.deepEqual(lookAt(1), lookAt(0.55));
  const [a, m, b] = [0.06, 0.18, 0.3].map((h) => lookAt(h).glow);
  assert.ok(Math.abs(m - (a + b) / 2) < 1e-9);
});

test('what mirrors the sky grows dark with it', () => {
  const day = createDay(new THREE.Scene(), QUALITY.low);
  const paint = { envMapIntensity: 1 };
  day.mirrors.add(paint);
  day.set(0);
  assert.ok(paint.envMapIntensity < 0.1);
  day.set(12);
  assert.equal(paint.envMapIntensity, 1);
});
