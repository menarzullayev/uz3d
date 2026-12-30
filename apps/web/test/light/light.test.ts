import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import * as THREE from 'three';
import { sunAt } from '../../src/engine/day.ts';
import { createCtx } from '../../src/engine/feature.ts';
import { createFx } from '../../src/engine/fx.ts';
import { backlight } from '../../src/landmarks/wind.ts';
import light from '../../src/light/index.ts';
import { type createLens, LOOKS } from '../../src/light/lens.ts';
import { createScene } from '../../src/scene/index.ts';
import { isPlace, SUNSET } from '../../src/scene/places.ts';

const window = new Window();
Object.assign(globalThis, { document: window.document });
beforeEach(() => {
  window.document.body.innerHTML = '';
});

async function city(address: string, strong: boolean) {
  const params = new URLSearchParams(address);
  const soaked: number[] = []; // how wet the street was made, each time
  const stage = {
    quality: { tier: strong ? 'high' : 'low', effects: strong ? {} : undefined },
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    lens: undefined as ReturnType<typeof createLens> | undefined,
    day: {
      sun: { shadow: { map: null } },
      air: { toSun: sunAt(SUNSET), warmth: new THREE.Color() },
      soak: (wet: number) => soaked.push(wet),
    },
  };
  const ctx = createCtx(stage as never, params);
  ctx.provide('fx', createFx(params, strong ? 'high' : 'low', Date.now));
  const asked = params.get('scene');
  const scene = createScene(isPlace(asked) ? asked : undefined, () => {});
  ctx.provide('scene', Object.assign(scene, { arrive: () => false }));
  await light.load?.(ctx);
  const { error } = console;
  console.error = () => {}; // the landmarks are not there without a browser: the game goes on
  await light.start(ctx);
  console.error = error;
  return { ctx, stage, scene, soaked, step: (dt = 0.1) => light.update?.(dt, ctx) };
}

test('a visit without a scene is as it was: no lens, no veil, no curtain, no wet street', async () => {
  for (const strong of [true, false]) {
    const { ctx, stage, soaked, step } = await city('', strong);
    for (let i = 0; i < 20; i++) step();
    assert.equal(stage.lens, undefined);
    assert.equal(stage.scene.children.length, 0);
    assert.equal(ctx.find('tiles'), undefined);
    assert.equal(soaked.length, 0);
    assert.equal(backlight.leafSun.value.w, 0);
  }
});

test('on a strong tier each switch turns off its own effect, and once one drives all of it is gone', async () => {
  const { ctx, stage, scene, soaked, step } = await city('scene=tower&fx=-rays', true);
  scene.go('living');
  step();
  assert.ok(stage.lens);
  const { lens } = stage;
  assert.equal(lens.amounts.rays, 0);
  assert.equal(backlight.leafSun.value.w, 0);
  assert.deepEqual(lens.amounts, { rays: 0, depth: 1, mirror: 1, glow: LOOKS.glow.a.film });
  assert.equal(lens.glow, LOOKS.glow.a.shine);
  assert.deepEqual(soaked, [LOOKS.mirror.a.wet]);
  for (const name of ['depth', 'mirror', 'glow'] as const) ctx.use('fx').set(name, false);
  step();
  assert.deepEqual(lens.amounts, { rays: 0, depth: 0, mirror: 0, glow: 0 });
  assert.equal(lens.glow, 1);
  assert.equal(soaked.length, 1);
  scene.go('driving');
  step();
  assert.equal(stage.lens, undefined);
});

test('each look brings its own water, beams and glow', async () => {
  for (const look of ['a', 'b', 'c'] as const) {
    const { stage, scene, soaked, step } = await city(`scene=tower&fx=mirror:${look},rays:${look},glow:${look}`, true);
    scene.go('living');
    step();
    assert.deepEqual(soaked, [LOOKS.mirror[look].wet]);
    const { rays, glow, mirror } = stage.lens!.amounts;
    assert.deepEqual([rays, glow, mirror], [LOOKS.rays[look].strong, LOOKS.glow[look].film, 1]);
    assert.equal(stage.lens?.glow, LOOKS.glow[look].shine);
    scene.go('driving');
    step();
  }
});

test('on a weak tier there are two sheets of colour and nothing else, and they go too', async () => {
  const { ctx, stage, scene, soaked, step } = await city('scene=tower', false);
  scene.go('living');
  step();
  assert.equal(stage.lens, undefined);
  const [veil] = stage.scene.children;
  assert.equal(veil.children.length, 2);
  assert.ok(veil.visible);
  assert.equal(soaked.length, 0);
  ctx.use('fx').set('glow', false);
  step();
  assert.equal(veil.visible, false);
  scene.go('driving');
  step();
  assert.equal(stage.scene.children.length, 0);
});

test('the beams are full at the hour of the scene and gone when the sun is', async () => {
  const { stage, scene, step } = await city('scene=tower', true);
  scene.go('living');
  step();
  assert.equal(stage.lens?.amounts.rays, LOOKS.rays.a.strong);
  assert.equal(backlight.leafSun.value.w, 1);
  sunAt(22, stage.day.air.toSun);
  step();
  assert.equal(stage.lens?.amounts.rays, 0);
  assert.equal(backlight.leafSun.value.w, 0);
  assert.equal(stage.lens?.amounts.mirror, 1, 'the street mirrors at night too');
  scene.go('driving');
  step();
});

test('the curtain is there to be shut, also once one drives, but nobody sees it before', async () => {
  const { ctx, scene, step } = await city('scene=tower', false);
  for (const phase of ['living', 'asking', 'boarding', 'flying', 'driving'] as const) {
    scene.go(phase);
    for (let i = 0; i < 20; i++) step();
    assert.equal(ctx.use('tiles').there, false, phase);
    assert.equal(window.document.querySelectorAll('canvas').length, 0, phase);
  }
  assert.equal((await city('scene=tower&fx=-tiles', false)).ctx.find('tiles'), undefined);
});
