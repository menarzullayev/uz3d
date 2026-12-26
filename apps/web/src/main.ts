import { createCtx, type Feature } from './engine/feature.ts';
import { chooseTier, createStage } from './engine/stage.ts';
import { vehicles } from './vehicles/index.ts';
import { world } from './world/index.ts';

/** Start order matters: a feature may use only what an earlier one provides. */
const features: Feature[] = [world, vehicles];

const params = new URLSearchParams(location.search);
const wait = document.getElementById('wait')!;
try {
  const stage = createStage(document.getElementById('view') as HTMLCanvasElement, chooseTier(params));
  const ctx = createCtx(stage, params);
  for (const f of features) await f.start(ctx);
  ctx.emit('ready', undefined);
  wait.hidden = true;
  let last = 0;
  stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min((t - (last || t)) / 1000, 0.1);
    last = t;
    for (const f of features) f.update?.(dt, ctx);
    stage.render();
  });
  if (import.meta.env.DEV || params.has('debug')) Object.assign(window, { uz3d: ctx });
} catch (e) {
  console.error(e);
  wait.textContent = 'Yuklab bo‘lmadi. Internetni tekshirib, sahifani yangilang.';
  throw e;
}
