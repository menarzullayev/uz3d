// The services every effect is written on, for each page that draws the city: the game, the measuring page and the people's.
import { createDirector } from './director.ts';
import type { Ctx } from './feature.ts';
import { createFx } from './fx.ts';
import { createParticles } from './particles.ts';

/** Before the features start. `frame` goes after all of them have had their part of a frame and before it is drawn. */
export function startEffects(ctx: Ctx) {
  const { tier } = ctx.stage.quality;
  const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const fx = createFx(ctx.params, tier, ctx.find('now') ?? Date.now, calm);
  const particles = createParticles(ctx.stage.scene, tier, ctx.stage.day.air, () => fx.much);
  const director = createDirector(ctx.stage.camera, document.body);
  ctx.provide('fx', fx);
  ctx.provide('particles', particles);
  ctx.provide('director', director);
  return {
    slower: fx.slower,
    frame(dt: number) {
      director.frame(dt);
      particles.step(dt);
    },
  };
}
