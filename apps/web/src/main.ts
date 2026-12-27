import { inOrder } from '@uz3d/core';
import { hourAt, NOON } from './engine/day.ts';
import { createCtx, type Feature, startAll } from './engine/feature.ts';
import { createPace } from './engine/pace.ts';
import { chooseTier, createStage } from './engine/stage.ts';

const found = Object.entries(import.meta.glob<Feature | undefined>('./*/index.ts', { eager: true, import: 'default' }));
const features = inOrder(
  found.map(([file, feature]) => {
    if (!feature?.name) throw new Error(`${file} must default-export a Feature`);
    return feature;
  }),
);

const params = new URLSearchParams(location.search);
// `?world=prototype` is the small flat city the tests still use.
if (!params.has('world')) params.set('world', 'tiles');
const wait = document.getElementById('wait')!;
try {
  const stage = createStage(document.getElementById('view') as HTMLCanvasElement, chooseTier(params));
  const ctx = createCtx(stage, params);
  let ahead = 0;
  ctx.provide('now', () => Date.now() + ahead);
  // `?hour=21` stops the city's clock there; pictures that are compared are taken by the same light.
  const hour = params.get('hour') ?? (params.has('still') ? NOON : undefined);
  const { day } = stage;
  const tell = () => day.set(hour === undefined ? hourAt(ctx.use('now')()) : Number(hour));
  tell();
  const started = await startAll(features, ctx);
  ctx.find('link')?.on('pong', (m) => {
    if (m.server > 1e12) ahead = m.server - (m.at + Date.now()) / 2;
  });
  ctx.emit('ready', undefined);
  wait.hidden = true;
  // A computer that is slow for a moment should not blur the picture; phones may.
  const pace = stage.quality.tier === 'high' ? undefined : createPace();
  let last = 0;
  let told = 0;
  stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min((t - (last || t)) / 1000, 0.1);
    const sharpness = last ? pace?.frame(t - last) : undefined;
    if (sharpness) stage.sharpen(sharpness);
    last = t;
    // Two seconds move a shadow by a hand's breadth: often enough, and the edges stand still between.
    if (t - told > 2000) {
      told = t;
      tell();
    }
    stage.floor = ctx.find('player')?.position.y ?? stage.floor;
    for (const f of started.running) f.update?.(dt, ctx);
    stage.render();
  });
  if (import.meta.env.DEV || params.has('debug')) Object.assign(window, { uz3d: ctx });
} catch (e) {
  console.error(e);
  wait.textContent = wait.dataset.failed ?? ''; // the text belongs to the page, so that it can be translated
  throw e;
}
