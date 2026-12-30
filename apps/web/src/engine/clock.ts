// The clock and the weather everybody shares, and the light that goes by them.
import { weather } from '@uz3d/core';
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
  // The first scene has light of its own, and goes on to the city's hour as it ends.
  const lit = () => ctx.find('scene')?.hour(hourAt(now())) ?? hourAt(now());
  const tell = () => stage.day.set(hour ?? lit(), now());
  tell();
  // `?weather=rain:0.8,cloud:1` holds it for a picture, whatever the server says.
  const wanted = Object.fromEntries(
    (params.get('weather') ?? '')
      .split(',')
      .map((part) => part.split(':'))
      .map(([what, much]) => [what, Number(much)]),
  );
  const held = params.has('weather') ? weather.partial().strict().safeParse(wanted) : undefined;
  if (held?.success) stage.day.turn(held.data);
  return {
    /** Once the line to the server is there. A device with a wrong clock is corrected at the first answer. */
    listen() {
      ctx.find('link')?.on('pong', (m) => {
        if (m.server > 1e12) ahead = m.server - (m.at + Date.now()) / 2;
        tell();
      });
      if (!held?.success) ctx.find('link')?.on('weather', ({ over, ...w }) => stage.day.turn(w, over));
    },
    /** Before every frame; `t` is the time of the frame in ms. */
    frame(t: number) {
      stage.floor = ctx.find('player')?.position.y ?? stage.floor;
      // Two seconds move a shadow by a hand's breadth: often enough, and the edges stand still between.
      if (t - told < (ctx.find('scene')?.phase === 'flying' ? 50 : 2000)) return;
      told = t;
      tell();
    },
  };
}
