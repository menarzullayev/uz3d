// The same manoeuvres for all three models, with hard limits.
import { type Input, type Level, ownPhysics, type Physics, rapierPhysics } from '../src/physics.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const level = (): Level => ({
  world: { outlines: [box(-30, 160, 30, 175)], trunks: [60, 20] },
  start: { x: 0, z: 0, yaw: 0 },
  ramp: { x: 200, z: 40, yaw: 0, w: 5, l: 9, h: 1.5 },
  props: [],
  traffic: new Float32Array(0),
  trafficCount: 0,
});
const go: Input = { gas: 1, brake: 0, steer: 0, hand: false },
  none = { ...go, gas: 0 },
  DT = 1 / 120,
  rows: Record<string, unknown>[] = [];
let bad = 0;
const make = {
  own: async (l: Level) => ownPhysics(l),
  rapier: (l: Level) => rapierPhysics(l, false),
  mixed: (l: Level) => rapierPhysics(l, true),
};
const run = (p: Physics, s: number, i: Input | ((t: number) => Input), each?: (t: number) => boolean | void) => {
  for (let t = 0; t < s; t += DT) {
    p.step(DT, typeof i === 'function' ? i(t) : i);
    if (each?.(t)) return t;
  }
  return s;
};
for (const [key, build] of Object.entries(make)) {
  const free = level();
  free.world.outlines = [];
  const p = await build(free),
    out: Record<string, unknown> = { fizika: p.name },
    check = (n: string, ok: boolean, v: unknown) => {
      out[n] = ok ? v : `YIQILDI ${v}`;
      if (!ok) bad++;
    };
  run(p, 1, none);
  const y = p.pose().p[1];
  check('tinch_y', Math.abs(y - 0.62) < 0.15 && Math.abs(p.pose().speed) < 0.1, +y.toFixed(2));
  const t100 = run(p, 30, go, () => p.pose().speed > 27.78);
  check('0-100_s', t100 > 6 && t100 < 17, +t100.toFixed(1));
  const z0 = p.pose().p[2];
  run(p, 12, { ...none, brake: 1 }, () => p.pose().speed < 0.3);
  const stop = p.pose().p[2] - z0;
  check('tormoz_m', stop > 28 && stop < 70, +stop.toFixed(0));
  check('toghri_yurish_m', Math.abs(p.pose().p[0]) < 1.5, +p.pose().p[0].toFixed(2));
  p.reset();
  run(p, 1, none);
  run(p, 3.2, go);
  const a0 = p.pose();
  run(p, 1.2, (t) => ({ gas: 0.35, brake: 0, steer: 1, hand: false }));
  const a1 = p.pose(),
    yaw = (q: number[]) => Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] ** 2 + q[1] ** 2)),
    turn = (yaw(a1.q) - yaw(a0.q)) * 57.3;
  check('burilish_grad', turn > 15 && turn < 110, +turn.toFixed(0));
  check('agdarilmadi', 1 - 2 * (a1.q[0] ** 2 + a1.q[2] ** 2) > 0.8, 'ha');
  p.reset();
  run(p, 1, none);
  run(p, 4, go);
  let slide = 0;
  run(p, 1.5, { gas: 0.6, brake: 0, steer: 1, hand: true }, () => {
    slide = Math.max(slide, p.pose().slip);
  });
  check('drift_sirpanish', slide > 0.15, +slide.toFixed(2));
  p.reset();
  run(p, 1, none);
  run(p, 5, { ...none, brake: 1 });
  check('orqaga_ms', p.pose().speed < -2, +p.pose().speed.toFixed(1));
  const w = await build(level());
  run(w, 1, none);
  let far = 0,
    top = 0;
  run(w, 16, go, () => {
    far = Math.max(far, w.pose().p[2]);
    top = Math.max(top, w.pose().speed);
  });
  check('devor_kmh', far < 160.5 && far > 150, `${Math.round(top * 3.6)} da to'xtadi, z=${far.toFixed(1)}`);
  const r = level();
  r.start = { x: 200, z: 0, yaw: 0 };
  r.world.outlines = [];
  const j = await build(r);
  run(j, 1, none);
  let high = 0;
  run(j, 7, go, () => {
    high = Math.max(high, j.pose().p[1]);
  });
  check('tramplin_m', high > 1.6 && high < 6, +high.toFixed(1));
  const long = level();
  long.world.outlines = [box(-900, 900, 900, 915)];
  long.world.trunks = [500, 600];
  const fw = await build(long);
  run(fw, 1, none);
  let wall = 0;
  run(fw, 60, go, () => {
    wall = Math.max(wall, fw.pose().p[2]);
  });
  check('uzoq_devor_m', wall > 890 && wall < 900.5, +wall.toFixed(1));
  const tree = level();
  tree.world.outlines = [];
  tree.world.trunks = [0, 700];
  const ft = await build(tree);
  run(ft, 1, none);
  let hit = 0;
  run(ft, 45, go, () => {
    if (Math.abs(ft.pose().p[0]) < 0.3) hit = Math.max(hit, ft.pose().p[2]);
  });
  check('uzoq_daraxt_m', hit > 690 && hit < 700, +hit.toFixed(1));
  const d1 = await build(level()),
    d2 = await build(level()),
    wild = (t: number): Input => ({
      gas: Math.sin(t) > -0.3 ? 1 : 0,
      brake: Math.sin(t) < -0.8 ? 1 : 0,
      steer: Math.sin(t * 1.7),
      hand: Math.sin(t * 0.9) > 0.95,
    });
  run(d1, 12, wild);
  run(d2, 12, wild);
  check('takror_bir_xil', JSON.stringify(d1.pose()) === JSON.stringify(d2.pose()), 'ha');
  const m0 = performance.now();
  run(p, 20, wild);
  out['qadam_mks'] = Math.round(((performance.now() - m0) / (20 / DT)) * 1000);
  rows.push(out);
}
for (const k of Object.keys(rows[0])) console.log(k.padEnd(17), rows.map((r) => String(r[k]).padEnd(28)).join(''));
console.log(bad ? `YIQILDI: ${bad}` : 'HAMMASI OTDI');
process.exit(bad ? 1 : 0);
