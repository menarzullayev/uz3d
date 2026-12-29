// The same 60 second flight on every device. ?n=240 frames, each timed until the graphics card has finished.

import { inOrder } from '@uz3d/core';
import * as THREE from 'three';
import { startEffects } from './engine/effects.ts';
import { createCtx, type Feature, startAll } from './engine/feature.ts';
import { chooseTier, createStage } from './engine/stage.ts';

/** Everything that draws the city; a folder that does not exist yet is simply not there. */
const drawn = inOrder(
  Object.values(
    import.meta.glob<Feature>('./{world,vehicles,people,landmarks}/index.ts', { eager: true, import: 'default' }),
  ),
);

type P = [number, number, number];
const PATH: [number, P, P][] = [
  [0, [-620, 2.2, 30], [-400, 3, 20]],
  [12, [-90, 2.4, 60], [60, 8, 0]],
  [20, [120, 5, 140], [0, 6, 0]],
  [30, [420, 60, 420], [0, 5, -60]],
  [40, [700, 260, 900], [-100, 0, -200]],
  [50, [-300, 90, 500], [-80, 10, -100]],
  [60, [-160, 3, 120], [40, 6, -30]],
];
const eye = new THREE.Vector3();
const aim = new THREE.Vector3();
const to = new THREE.Vector3();
function fly(camera: THREE.Camera, t: number) {
  const i = Math.max(
    0,
    Math.min(
      PATH.length - 2,
      PATH.findLastIndex((k) => k[0] <= t),
    ),
  );
  const [t0, e0, l0] = PATH[i];
  const [t1, e1, l1] = PATH[i + 1];
  const k = THREE.MathUtils.smoothstep(t, t0, t1);
  camera.position.copy(eye.set(...e0).lerp(to.set(...e1), k));
  camera.lookAt(aim.set(...l0).lerp(to.set(...l1), k));
}

const params = new URLSearchParams(location.search);
params.set('still', '');
const out = document.getElementById('out')!;
const begun = performance.now();
const stage = createStage(document.getElementById('view') as HTMLCanvasElement, chooseTier(params));
const ctx = createCtx(stage, params);
const effects = startEffects(ctx);
// Everything counts here, so nothing is late.
await startAll(
  drawn.map((f) => ({ ...f, late: false })),
  ctx,
);
const frame = (t: number, dt: number) => {
  fly(stage.camera, t);
  for (const f of drawn) f.update?.(dt, ctx);
  effects.frame(dt);
  stage.render();
  stage.finish();
};
frame(0, 0);
const loaded = performance.now() - begun;
ctx.emit('ready', undefined); // some things, such as the trees, come only now
const n = Number(params.get('n') ?? 240);
// Twice slowly along the whole path, so that shaders and buffers are ready and what is fetched on the way has come. With a
// small n, as in the browser test, only a few places.
for (let k = 0; k < 2; k++)
  for (let t = 0; t <= 60; t += 240 / n) {
    frame(t, 0.25);
    await new Promise((next) => setTimeout(next, 30));
  }
const ms: number[] = [];
let calls = 0;
let triangles = 0;
for (let i = 0; i < n; i++) {
  const a = performance.now();
  frame((i / n) * 60, 60 / n);
  ms.push(performance.now() - a);
  const c = stage.counters();
  calls = Math.max(calls, c.calls);
  triangles = Math.max(triangles, c.triangles);
  if (i % 20 === 0) await new Promise((r) => setTimeout(r));
}
ms.sort((a, b) => a - b);
const mean = ms.reduce((a, b) => a + b, 0) / n;
const result = {
  tier: stage.quality.tier,
  frames: n,
  fps: +(1000 / mean).toFixed(1),
  ms: +mean.toFixed(2),
  p95ms: +ms[Math.floor(n * 0.95)].toFixed(2),
  calls,
  triangles,
  loadSeconds: +(loaded / 1000).toFixed(1),
  downloadMB: +(
    performance.getEntriesByType('resource').reduce((a, r) => a + (r as PerformanceResourceTiming).encodedBodySize, 0) /
    1e6
  ).toFixed(1),
  screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
};
Object.assign(window, { result });
out.textContent = JSON.stringify(result);
document.title = 'done';
