// What lies over the game while driving: the small map and the thumb pad. The speed itself is written by the driving
// code into #kmh; jobs and money are drawn by the play team.
import { type Lang, translate } from '@uz3d/i18n';
import type { Ctx } from '../engine/feature.ts';
import { startMap } from './minimap.ts';
import { openOnce } from './open.ts';
import { bindStick } from './stick.ts';
import { createWaypoint } from './waypoint.ts';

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
export function startHud(ctx: Ctx, lang: Lang): (dt: number) => void {
  // the buttons wrap into two rows on a narrow phone: what hangs below them starts where they end (hud.css)
  const top = byId('top');
  new ResizeObserver(() =>
    document.documentElement.style.setProperty('--uz-under-top', `${top.getBoundingClientRect().bottom + 8}px`),
  ).observe(top);

  const pad = byId('stick');
  const ring = byId('ring');
  bindStick(pad, ring, byId('knob'));
  // The smoke test presses the middle of [data-key="w"]. It names the ring, which lets the finger through to the pad:
  // on the pad itself the walking code would take every touch for "forward" and the pad could not turn or step back.
  // Named only now, so that the driving code, which gives every such element its own handlers, has already looked.
  ctx.on('ready', () => {
    ring.dataset.key = 'w';
  });
  // out of the car: no speed plate, and the pad says it walks
  let walking = false;
  const show = () => {
    const now = ctx.find('player')?.onFoot === true;
    if (now === walking) return;
    walking = now;
    byId('info').hidden = walking;
    pad.setAttribute('aria-label', translate(lang, walking ? 'hud.stick.walk' : 'hud.stick'));
  };
  const world = ctx.find('world');
  if (!world) return () => {};
  const map = startMap(byId('map') as HTMLCanvasElement, world.streets);
  ctx.provide('minimap', { show: map.show });

  const waypoint = createWaypoint(world.streets, map.mark);
  // the places the player has been to, as the game server tells: only there can one be taken for a fare
  let found: ReadonlySet<string> = new Set();
  // Listened to from the moment the server places the player, which comes before the album. This starts before the line
  // does (`net` waits for the cars), so the greeting cannot go by unheard.
  let listening = false;
  ctx.on('net:place', () => {
    if (listening) return;
    listening = true;
    ctx.find('link')?.on('play', ({ events }) => {
      for (const e of events)
        if (e.type === 'album') found = new Set(e.places.filter((p) => p.found).map((p) => p.code));
    });
  });
  const open = () => {
    const player = ctx.find('player');
    if (!player) return;
    const car = { x: player.position.x, z: player.position.z, yaw: player.yaw };
    const link = ctx.find('link');
    const travel =
      link?.state === 'in' && !player.onFoot
        ? { found, go: (code: string) => link.send({ type: 'play', cmd: { type: 'travel', code } }) }
        : undefined;
    void openOnce(
      () => import('./map.tsx'),
      (m) => m.openMap({ lang, city: map.city, car, waypoint, travel }),
    );
  };
  const button = byId('map-open');
  button.onclick = () => {
    button.blur(); // as the other buttons: otherwise the space bar presses it again instead of braking
    open();
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !document.querySelector('dialog[open]')) {
      e.preventDefault(); // or the letter lands in the search field
      open();
    }
  });
  // a weak phone draws the small map half as often
  const every = ctx.stage.quality.tier === 'low' ? EVERY * 2 : EVERY;
  let waited = every;
  return (dt) => {
    show();
    waited += dt;
    const player = ctx.find('player');
    if (waited < every || !player) return;
    waypoint.move(waited, player.position.x, player.position.z);
    waited = 0;
    map.draw(player.position.x, player.position.z, player.yaw);
  };
}
