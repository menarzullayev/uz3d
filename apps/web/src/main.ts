import { inOrder } from '@uz3d/core';
import { createArrival } from './engine/arrival.ts';
import { createClock } from './engine/clock.ts';
import { createDirector } from './engine/director.ts';
import { createCtx, createFrames, type Feature, startAll } from './engine/feature.ts';
import { createFx } from './engine/fx.ts';
import { createPace } from './engine/pace.ts';
import { createParticles } from './engine/particles.ts';
import { chooseTier, createStage } from './engine/stage.ts';
import { pictureFrom, watchFaults } from './faults.ts';

const found = Object.entries(import.meta.glob<Feature | undefined>('./*/index.ts', { eager: true, import: 'default' }));
const features = inOrder(
  found.map(([file, feature]) => {
    if (!feature?.name) throw new Error(`${file} must default-export a Feature`);
    return feature;
  }),
);

// first, so that a game that does not start is told too
const faults = watchFaults();
const params = new URLSearchParams(location.search);
// `?world=prototype` is the small flat city the tests still use.
if (!params.has('world')) params.set('world', 'tiles');
const wait = document.getElementById('wait')!;
try {
  const stage = createStage(document.getElementById('view') as HTMLCanvasElement, chooseTier(params));
  const ctx = createCtx(stage, params);
  const clock = createClock(ctx);
  const arrival = createArrival(ctx, wait);
  const { tier } = stage.quality;
  const fx = createFx(params, tier, ctx.use('now'), matchMedia('(prefers-reduced-motion: reduce)').matches);
  const particles = createParticles(stage.scene, tier, stage.day.air, () => fx.much);
  const director = createDirector(stage.camera, document.body);
  ctx.provide('fx', fx);
  ctx.provide('particles', particles);
  ctx.provide('director', director);
  const started = await startAll(features, ctx);
  await arrival.first();
  clock.listen();
  ctx.emit('ready', undefined);
  wait.hidden = true;
  // Their files are more than half of all: asked for sooner, they kept the ground under the car waiting.
  started.late();
  faults.step('ready');
  pictureFrom(() => {
    stage.render();
    return stage.canvas;
  });
  const loaded = performance.now();
  // Also on a computer: its card is judged by its name alone (stage.ts), and a weak one gets a smaller picture.
  // Pictures that are compared (`?still`) all have the same pixels.
  const pace = params.has('still') ? undefined : createPace();
  const frame = createFrames();
  let last = 0;
  stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min((t - (last || t)) / 1000, 0.1);
    const sharpness = last ? pace?.frame(t - last) : undefined;
    if (sharpness) {
      stage.sharpen(sharpness);
      fx.slower(sharpness);
    }
    faults.frame(t - (last || t), loaded);
    last = t;
    clock.frame(t);
    frame(started.running, dt, ctx);
    director.frame(dt);
    particles.step(dt);
    stage.render();
  });
  if (import.meta.env.DEV || params.has('debug')) Object.assign(window, { uz3d: ctx });
} catch (e) {
  console.error(e);
  wait.textContent = wait.dataset.failed ?? ''; // the text belongs to the page, so that it can be translated
  throw e;
}
