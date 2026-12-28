// A mistake in views.json would be found only after minutes of drawing, and by every team.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const spec = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'views.json'), 'utf8'));
const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

test('twelve views, each with what its camera needs', () => {
  assert.equal(spec.views.length, 12);
  assert.equal(new Set(spec.views.map((v) => v.id)).size, 12);
  for (const v of spec.views) {
    assert.match(v.id, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(['drive', 'cab', 'walk', 'free'].includes(v.mode), v.id);
    assert.ok(numbers([v.car.x, v.car.z, v.car.yaw], 3), v.id);
    assert.equal(numbers(v.eye, 3) && numbers(v.aim, 3), v.mode === 'free', v.id);
  }
  assert.ok(numbers(spec.size, 2));
  for (const hour of Object.values(spec.hours)) assert.ok(Number.isFinite(hour) && hour >= 0 && hour < 24);
});
