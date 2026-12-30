// Stands every landmark of the registry at its real place. Buildings of the city data that a landmark replaces are
// listed in its registry entry (`place.replaces`); the world does not draw those.
import type { AssetEntry } from '@uz3d/core';
import type * as THREE from 'three';
import type { Ctx, Feature } from '../engine/feature.ts';
import type { Lamp } from '../engine/lamps.ts';
import { doorSigns, tiled } from './chorsu.ts';
import { createBell, createHands, type Dials, struck } from './clock.ts';
import { createFireworks } from './fireworks.ts';
import { createFountain } from './fountain.ts';
import { createGates } from './gates.ts';
import { startLamps } from './lamps.ts';
import { createLibrary } from './library.ts';
import { footLamps, nightLit, nightUniforms, PLANS } from './nightlights.ts';
import { placeLandmark } from './place.ts';
import { lit, type Place, wanted, within } from './places.ts';
import { startStreet } from './street.ts';
import { type Lit, shineAt, shining } from './windows.ts';

const entries = Object.values(
  import.meta.glob<AssetEntry>('../../../../assets/registry/lm-*.json', { eager: true, import: 'default' }),
);
const specs = Object.values(
  import.meta.glob<
    Record<
      string,
      Partial<Dials> & { ground: number; lit?: Lit; doors?: [number, number][]; radius?: number; sign?: string }
    >
  >('../../../../pipeline/assets/specs/landmarks.json', {
    eager: true,
    import: 'default',
  }),
)[0];

const places = Object.values(
  import.meta.glob<Place>('../../../../assets/places/*.json', { eager: true, import: 'default' }),
);
/** The inside of every place that has been loaded, hidden until the camera goes down to it. */
const halls: { place: Place; model: THREE.Object3D; gates?: ReturnType<typeof createGates> }[] = [];
/** Insides not asked for yet: nobody downloads a hall before coming near its door. */
const waiting: { place: Place; load: () => void }[] = [];

const clocks: {
  hands: ReturnType<typeof createHands>;
  at: { x: number; z: number };
  hour?: number;
  silent?: boolean;
}[] = [];
let ring: (loudness: number) => void;
/** The landmarks whose windows shine at night. */
const windows: { lit: Lit; shine: { value: number } }[] = [];
let lamps: ((dt: number) => void) | undefined;
let street: ((dt: number) => void) | undefined;
let fireworks: ((dt: number) => void) | undefined;
let fountain: ((dt: number) => void) | undefined;
/** The night lamps round each landmark, and whether they are lit: the switch may turn while one plays. */
const rings: [string, Lamp[]][] = [];
let ringsOn = true;

const still = matchMedia('(prefers-reduced-motion: reduce)');

let library: ReturnType<typeof createLibrary> | undefined;
const standing = new Map<string, Promise<void>>();
/** Loads a landmark and stands it at its place, once: whoever asks again waits for the same one. */
function stand(ctx: Ctx, entry: AssetEntry): Promise<void> {
  const before = standing.get(entry.code);
  if (before) return before;
  const { scene, renderer, quality } = ctx.stage;
  library ??= createLibrary(renderer);
  const tiles = ctx.params.get('world') === 'tiles';
  const place = places.find((p) => p.models.hall === entry.code);
  const run = library
    .load(entry, quality.tier)
    .then((levels) => {
      // The prototype world is flat; the tiled one has terrain, and the spec knows its height here.
      const ground = tiles ? (specs?.[entry.code]?.ground ?? 0) : 0;
      const lod = placeLandmark(entry, levels, quality.tier, ground);
      if (entry.code === 'lm-chorsu') {
        tiled(lod, lod.position, ctx.stage.day.dark);
        const { doors, radius, sign } = specs?.[entry.code] ?? {};
        // After the dome's own look: the plates have theirs.
        // One more draw call, which the weak tier does not have.
        if (doors && radius && sign && quality.tier !== 'low')
          doorSigns(levels, doors, radius, sign, ctx.stage.day.dark, document.createElement('canvas'));
      }
      const { towers, clock, silent, lit: panes } = specs?.[entry.code] ?? {};
      if (panes) {
        const shine = { value: 0 };
        shining(lod, panes.colours, shine);
        windows.push({ lit: panes, shine });
      }
      // Written in whether the switch is on or not: off, it costs a test of one number.
      const plan = PLANS[entry.code]?.[ctx.use('fx').look('nightlights')];
      if (plan) {
        nightLit(lod, plan);
        const lamps = footLamps(plan, lod.position, ground);
        rings.push([entry.code, lamps]);
        ctx.stage.lamps?.set(entry.code, ringsOn ? lamps : []);
      }
      if (towers && clock) {
        const hands = createHands({ towers, clock });
        levels[0].add(hands.group); // further away they are smaller than a pixel
        clocks.push({ hands, at: lod.position, silent });
      }
      if (place) {
        lit(lod);
        lod.visible = false;
        const gates = place.gates && createGates(place.gates);
        if (gates) scene.add(gates.mesh);
        halls.push({ place, model: lod, gates });
      }
      scene.add(lod);
    })
    .catch((e) => console.error(`${entry.code}:`, e));
  standing.set(entry.code, run);
  return run;
}
/** The landmarks a picture cannot begin without: this feature itself starts only after the first one is drawn. */
export const early = (ctx: Ctx, codes: readonly string[]) =>
  Promise.all(entries.filter((e) => codes.includes(e.code)).map((e) => stand(ctx, e)));

const landmarks: Feature = {
  name: 'landmarks',
  late: true,
  start(ctx) {
    ring = createBell();
    // Not awaited: the game starts at once and each landmark appears when its files have arrived.
    // The prototype world is flat and has no underground: places are entered in the tiled one only.
    const tiles = ctx.params.get('world') === 'tiles';
    if (tiles) {
      lamps = startLamps(ctx);
      street = startStreet(ctx);
      fireworks = createFireworks(ctx);
      fountain = createFountain(ctx);
    }
    for (const entry of entries) {
      const place = places.find((p) => p.models.hall === entry.code);
      if (place && !tiles) continue;
      const load = () => stand(ctx, entry);
      if (place) waiting.push({ place, load });
      else load();
    }
  },
  update(dt, ctx) {
    lamps?.(dt);
    street?.(dt);
    fireworks?.(dt);
    fountain?.(dt);
    const { hour, dark } = ctx.stage.day;
    const on = ctx.use('fx').on('nightlights');
    nightUniforms.nightOn.value = on ? dark.value : 0;
    if (on !== ringsOn) {
      ringsOn = on;
      for (const [code, lamps] of rings) ctx.stage.lamps?.set(code, on ? lamps : []);
    }
    // Still for those who ask for less motion.
    if (!still.matches) nightUniforms.nightTime.value = performance.now() / 1000;
    for (const w of windows) w.shine.value = shineAt(w.lit, hour, dark.value);
    const eye = ctx.stage.camera.position;
    for (let i = waiting.length - 1; i >= 0; i--) if (wanted(waiting[i].place, eye)) waiting.splice(i, 1)[0].load();
    for (const { place, model, gates } of halls) {
      model.visible = within(place, eye);
      if (!gates) continue;
      gates.mesh.visible = model.visible;
      if (model.visible) gates.update(dt, eye);
    }
    for (const c of clocks) {
      const hour = c.hands.set(Date.now());
      if (!c.silent && c.hour !== undefined && hour !== c.hour && struck(Date.now())) {
        const near = 1 - Math.hypot(eye.x - c.at.x, eye.z - c.at.z) / 600;
        ring(near * (ctx.find('sound')?.volume ?? 1));
      }
      c.hour = hour;
    }
  },
};
export default landmarks;
