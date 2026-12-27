// The clock everybody shares, and the light that goes by it.
import { hourAt, NOON } from './day.ts';
import type { Ctx } from './feature.ts';

export function createClock(ctx: Ctx) {
  const { params, stage } = ctx;
  let ahead = 0;
  let told = 0;
  const now = () => Date.now() + ahead;
  ctx.provide('now', now);
  // `?hour=21` stops the city's clock there; pictures that are compared are taken by the same light.
  const asked = Number.parseFloat(params.get('hour') ?? '');
  const hour = asked >= 0 && asked <= 24 ? asked % 24 : params.has('still') ? NOON : undefined;
  const tell = () => stage.day.set(hour ?? hourAt(now()), now());
  tell();
  return {
    /** Once the line to the server is there. A device with a wrong clock is corrected at the first answer. */
    listen() {
      ctx.find('link')?.on('pong', (m) => {
        if (m.server > 1e12) ahead = m.server - (m.at + Date.now()) / 2;
        tell();
      });
    },
    /** Before every frame; `t` is the time of the frame in ms. */
    frame(t: number) {
      stage.floor = ctx.find('player')?.position.y ?? stage.floor;
      // Two seconds move a shadow by a hand's breadth: often enough, and the edges stand still between.
      if (t - told < 2000) return;
      told = t;
      tell();
    },
  };
}
