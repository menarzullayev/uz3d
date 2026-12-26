// What lies over the game while driving: the small map and the thumb pad. The speed itself is written by the driving
// code into #kmh; jobs and money are drawn by the play team.
import type { Ctx } from '../engine/feature.ts';
import { startMap } from './minimap.ts';
import { bindStick } from './stick.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** The small map: a place to go to and the way there (x, z, x, z, ... in metres). `show()` alone clears both. */
    minimap: { show(target?: readonly [number, number], route?: readonly number[]): void };
  }
}

/** Seconds between two drawings of the map: 20 a second are smooth enough and spare a cheap phone. */
const EVERY = 0.05;

const byId = (id: string) => document.getElementById(id)!;

/** Returns what to call before every frame. */
export function startHud(ctx: Ctx): (dt: number) => void {
  const pad = byId('stick');
  bindStick(pad, byId('ring'), byId('knob'));
  // The smoke test presses [data-key="w"]. Named only now, so that the driving code, which gives every such element
  // its own handlers for any finger, has already looked and does not fight the pad.
  ctx.on('ready', () => {
    pad.dataset.key = 'w';
  });
  const world = ctx.find('world');
  if (!world) return () => {};
  const map = startMap(byId('map') as HTMLCanvasElement, world.streets);
  ctx.provide('minimap', { show: map.show });
  let waited = EVERY;
  return (dt) => {
    waited += dt;
    const player = ctx.find('player');
    if (waited < EVERY || !player) return;
    waited = 0;
    map.draw(player.position.x, player.position.z, player.yaw);
  };
}
