// The light of the first scene (src/scene): what a film camera would make of the evening, and the tiles that part before
// it. The light is there while the scene stands, fades while the camera flies to the car, and is gone, with its cost, once
// one drives.
import type { Feature } from '../engine/feature.ts';
import type { Look } from '../engine/fx.ts';
import { backlight } from '../landmarks/wind.ts';
import { isPlace, PLACES, type PlaceName } from '../scene/places.ts';
import { type Amounts, createLens, LOOKS, share } from './lens.ts';
import { type Curtain, createCurtain } from './tiles.ts';
import { createVeil } from './veil.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** The curtain of tiles, for who has to hide a late city. Opens by itself once the scene is alive. */
    tiles: Curtain;
  }
}

/** What each place is known by: without it the picture is not that place. */
const SIGHTS: Record<PlaceName, string[]> = {
  tower: ['lm-tvtower'],
  temur: ['lm-temur', 'lm-chimes', 'lm-forums', 'lm-hotel-uz'],
  chorsu: ['lm-chorsu'],
};
/** A file that does not come must not hold up the game, ms. */
const PATIENCE = 6000;
/** So many frames are drawn behind the wall before it opens: the first ones still build what they show. */
const SETTLE = 8;

let lens: ReturnType<typeof createLens> | undefined;
let veil: ReturnType<typeof createVeil> | undefined;
let frames = 0;
let since = 0;

const light: Feature = {
  name: 'light',
  after: ['scene'],
  async load(ctx) {
    if (!isPlace(ctx.params.get('scene'))) return;
    const fx = ctx.use('fx');
    const { tier } = ctx.stage.quality;
    const curtain = createCurtain(fx.look('tiles'), fx.calm, tier === 'high' ? 1.5 : 1);
    ctx.provide('tiles', curtain);
    // Nobody waits before an empty screen: where the page has nothing of its own to show, the wall stands from the start,
    // and the words of the loading screen lie on it.
    const wait = document.getElementById('wait');
    if (!fx.on('tiles') || !wait || wait.hidden || document.querySelector('dialog[open]')) return;
    wait.style.background = 'radial-gradient(closest-side, rgb(4 14 44 / 0.88) 35%, rgb(4 14 44 / 0))';
    void curtain.shut(true);
    // The loading screen may come back later, over the city: then it is its own again.
    ctx.on('ready', () => {
      wait.style.background = '';
    });
  },
  async start(ctx) {
    const { place } = ctx.use('scene');
    if (!place) return;
    const { stage } = ctx;
    const fx = ctx.use('fx');
    if (stage.quality.effects) {
      const looks = Object.fromEntries((['rays', 'depth', 'mirror', 'glow'] as const).map((k) => [k, fx.look(k)]));
      lens = createLens(stage.day.sun, stage.day.air, looks as Record<keyof Amounts, Look>);
      stage.lens = lens;
    } else {
      veil = createVeil(stage.day.air, fx.look('glow'));
      stage.scene.add(veil.group);
    }
    // Asked for only here: the landmarks themselves start after the first picture.
    const sight = import('../landmarks/index.ts')
      .then(({ early }) => early(ctx, SIGHTS[place]))
      .catch((e) => console.error('the sight of the scene comes later:', e));
    await Promise.race([sight, new Promise((late) => setTimeout(late, PATIENCE))]);
  },
  update(dt, ctx) {
    const { phase, place } = ctx.use('scene');
    if (!place) return;
    if (phase !== 'still' && ++frames === SETTLE) void ctx.use('tiles').open();
    if (!lens && !veil) return;
    const { stage } = ctx;
    const fx = ctx.use('fx');
    since = phase === 'flying' ? since + dt : 0;
    const much = share(phase, since);
    if (phase === 'driving') {
      stage.lens = undefined;
      lens?.dispose();
      veil?.dispose();
      lens = veil = undefined;
      backlight.leafSun.value.w = 0;
      return;
    }
    veil?.show(fx.on('glow') ? much : 0, stage.camera);
    if (!lens) return;
    const { air } = stage.day;
    const { sight, car } = PLACES[place];
    lens.at(sight.x, sight.z, ctx.find('ground')?.(car.x, car.z) ?? 0);
    if (!fx.calm) lens.seconds.value += dt;
    const { wet, clear } = LOOKS.mirror[fx.look('mirror')];
    lens.amounts.rays = fx.on('rays') ? much * LOOKS.rays[fx.look('rays')].strong : 0;
    backlight.leafSun.value.set(...air.toSun.toArray(), fx.on('rays') ? much : 0);
    backlight.leafWarm.value.copy(air.warmth);
    lens.amounts.depth = fx.on('depth') ? much : 0;
    lens.amounts.mirror = fx.on('mirror') ? much * clear : 0;
    lens.amounts.glow = fx.on('glow') ? much * LOOKS.glow[fx.look('glow')].film : 0;
    lens.glow = 1 + (LOOKS.glow[fx.look('glow')].shine - 1) * much * Number(fx.on('glow'));
    if (fx.on('mirror') && phase !== 'flying') stage.day.soak(wet);
  },
};
export default light;
