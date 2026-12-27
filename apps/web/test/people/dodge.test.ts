import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giveWay, type Mover, movers } from '../../src/people/dodge.ts';

const DT = 1 / 30;
/** A sedan that heads east (+x). */
const car = (x: number, z: number, speed: number): Mover => ({
  x,
  y: 0,
  z,
  yaw: Math.PI / 2,
  halfWidth: 0.9,
  halfLength: 2.3,
  speed,
});
const inside = (p: { x: number; z: number }, m: Mover) =>
  Math.abs(p.x - m.x) < m.halfLength && Math.abs(p.z - m.z) < m.halfWidth;

/** Runs a walker who by the clock is at `path(t)` while the car drives by. */
function run(path: (t: number) => { x: number; z: number }, drive: (t: number) => Mover, seconds: number) {
  let at = path(0);
  let hit = 0;
  let fastest = 0;
  const seen: { x: number; z: number }[] = [];
  for (let t = DT; t <= seconds; t += DT) {
    const m = drive(t);
    const [x, z] = giveWay(at, path(t), [m], DT);
    fastest = Math.max(fastest, Math.hypot(x - at.x, z - at.z) / DT);
    at = { x, z };
    if (inside(at, m)) hit++;
    seen.push(at);
  }
  return { at, hit, fastest, seen };
}

test('a walker on the road gets out of the way of a fast car, and comes back', () => {
  // Crossing at x = 0 from the north, at a walking pace; a car comes from the west at 54 km/h.
  const path = (t: number) => ({ x: 0, z: -3 + 1.2 * t });
  const { at, hit, seen } = run(path, (t) => car(-30 + 15 * t, 0, 15), 8);
  assert.equal(hit, 0);
  assert.ok(Math.hypot(at.x - path(8).x, at.z - path(8).z) < 0.1, `back on the path, ${at.x} ${at.z}`);
  // Waited short of the car's way instead of crossing in front of it.
  assert.ok(seen[Math.round(1.8 / DT)].z < -0.9, `z ${seen[Math.round(1.8 / DT)].z}`);
});

test('a walker whom a car reaches in the middle of the road steps sideways, never through it', () => {
  const path = () => ({ x: 0, z: 0.2 });
  const { hit, at } = run(path, (t) => car(-12 + 8 * t, 0, 8), 5);
  assert.equal(hit, 0);
  assert.ok(Math.abs(at.z - 0.2) < 0.1, `back where one stood, ${at.z}`);
});

test('a parked car on the path is walked round', () => {
  const path = (t: number) => ({ x: -8 + 1.3 * t, z: 0.3 });
  const { at, hit, seen, fastest } = run(path, () => car(0, 0, 0), 12);
  assert.equal(hit, 0);
  assert.ok(Math.max(...seen.map((p) => p.z)) > 1.1, 'beside the car');
  assert.ok(Math.abs(at.x - path(12).x) < 0.1 && Math.abs(at.z - 0.3) < 0.1, `past it, ${at.x} ${at.z}`);
  // Stepping round is brisk, not a jump.
  assert.ok(fastest < 30, `${fastest}`);
});

test('a car standing across the path is walked round, not leaned on', () => {
  // Heading east, across the path of one who walks north: the straight way goes through its sides.
  const path = (t: number) => ({ x: 0.5, z: 6 - 1.3 * t });
  const { at, hit, seen, fastest } = run(path, () => car(0, 0, 0), 14);
  assert.equal(hit, 0);
  assert.ok(Math.max(...seen.map((p) => p.x)) > 2.3, 'round the nearer end');
  assert.ok(Math.hypot(at.x - 0.5, at.z - path(14).z) < 0.1, `on the path again, ${at.x} ${at.z}`);
  assert.ok(fastest < 4, `walked, not jumped: ${fastest}`);
});

test('nobody near: exactly where the clock says', () => {
  assert.deepEqual(giveWay({ x: 0, z: 0 }, { x: 0.04, z: 0 }, [], DT), [0.04, 0]);
  assert.deepEqual(giveWay({ x: 0, z: 0 }, { x: 0.04, z: 0 }, [car(50, 0, 10)], DT), [0.04, 0]);
});

test('connected, nobody steps around the painted cars that are not there', () => {
  const matrices = new Float32Array(16);
  matrices[12] = 1;
  const solidCars = { live: false },
    services: Record<string, unknown> = {
      solidCars,
      world: { cars: { matrices, count: 1 } },
      fleet: { info: {}, size: new Float32Array([0.9, 1.5, 2.2]) },
    };
  const ctx = { stage: { camera: { position: { x: 0, z: 0 } } }, find: (name: string) => services[name] };
  const around = movers(ctx as never, () => undefined);
  assert.equal(around(DT).length, 1);
  solidCars.live = true;
  assert.equal(around(DT).length, 0);
});
