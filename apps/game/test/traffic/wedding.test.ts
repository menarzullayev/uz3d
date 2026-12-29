import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fleet } from '../../src/traffic/index.ts';
import { type Edge, Roads } from '../../src/traffic/roads.ts';
import { Traffic, WIDTH } from '../../src/traffic/traffic.ts';
import { CARS, GATE } from '../../src/traffic/wedding.ts';

/** A one-way street heading north past the gate, which is on its right, in pieces. */
function street(): Edge[] {
  const z = [GATE.z + 380, GATE.z + 240, GATE.z + 110, GATE.z - 120, GATE.z - 320];
  return z.slice(1).map((to, i) => ({
    id: `s${i}`,
    a: `n${i}`,
    b: `n${i + 1}`,
    line: [GATE.x - 22, z[i], GATE.x - 22, (z[i] + to) / 2, GATE.x - 22, to],
    lanes: [2, 0],
    width: 7,
    speed: 60,
    kind: 'primary',
  }));
}

test('the motorcade drives up to the gate when the wedding begins, stands there honking, and leaves', () => {
  // 10:05 in Tashkent, when a wedding show begins
  const begins = Date.UTC(2026, 11, 29, 5, 5) / 1000;
  const t = new Traffic({
    roads: new Roads(street()),
    models: fleet().filter((m) => !m.bus),
    count: 8,
    focus: () => [[GATE.x + 90, GATE.z]],
  });
  const honked = new Set<number>();
  let time = begins;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) {
      time += 0.1;
      t.step(0.1, time);
      const cars = t.snapshot();
      for (let k = 0; k < cars.length; k += WIDTH) if (cars[k + 13] === 2) honked.add(cars[k]);
    }
  };

  run(100);
  const line = t.cars.filter((c) => c.convoy).sort((a, b) => a.convoy!.n - b.convoy!.n);
  assert.equal(line.length, CARS);
  const at = line.map((c) => t.pose(c));
  for (const [n, c] of line.entries()) {
    assert.ok(c.speed < 0.3, `car ${n} still rolls at ${c.speed}`);
    assert.ok(Math.abs(at[n].z - GATE.z) < 35, `car ${n} stands ${at[n].z - GATE.z} m from the gate`);
    // the kerb lane, on the gate's side
    assert.ok(at[n].x > GATE.x - 22 && at[n].x < GATE.x, `car ${n} at x ${at[n].x}`);
    // heading north: the leader is farthest along
    if (n) assert.ok(at[n].z > at[n - 1].z + 4, `car ${n} is not behind car ${n - 1}`);
  }
  assert.equal(honked.size, CARS);

  // twenty seconds after they drive away
  run(220);
  assert.equal(t.cars.filter((c) => c.convoy).length, 0);
  for (const [n, c] of line.entries()) assert.ok(t.pose(c).z < at[n].z - 10, `car ${n} has not left the gate`);
});

test('the gate is where the guests are drawn', () => {
  const festive = fs.readFileSync(path.join(import.meta.dirname, '../../../web/src/people/festive.ts'), 'utf8');
  const [, x, z] = /TOYXONA = \{ x: (-?[\d.]+), z: (-?[\d.]+)/.exec(festive)!;
  assert.deepEqual(GATE, { x: Number(x), z: Number(z) });
});
