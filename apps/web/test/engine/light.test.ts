import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createDay } from '../../src/engine/day.ts';
import { installFilm } from '../../src/engine/grade.ts';
import { installLamps } from '../../src/engine/lamps.ts';
import { chooseTier, QUALITY } from '../../src/engine/stage.ts';

/** Three's shaders as they came, to change and look at. */
const fresh = () => {
  const ShaderLib = Object.fromEntries(
    Object.entries(THREE.ShaderLib).map(([name, s]) => [name, { ...s, uniforms: { ...s.uniforms } }]),
  ) as unknown as typeof THREE.ShaderLib;
  return { ShaderChunk: { ...THREE.ShaderChunk }, ShaderLib };
};

test('this three.js takes our film, and the haze comes before it in every material', () => {
  const three = fresh();
  installFilm(three);
  assert.match(three.ShaderChunk.tonemapping_pars_fragment, /return film\(color \* toneMappingExposure\)/);
  assert.doesNotMatch(
    three.ShaderChunk.tonemapping_pars_fragment,
    /CustomToneMapping\( vec3 color \) \{ return color; \}/,
  );
  for (const name of ['physical', 'lambert', 'basic', 'points'] as const) {
    const code = three.ShaderLib[name].fragmentShader;
    assert.ok(code.indexOf('<fog_fragment>') < code.indexOf('<tonemapping_fragment>'), name);
    assert.ok(code.indexOf('<fog_fragment>') > code.indexOf('<opaque_fragment>'), name);
  }
});

test('the haze is handed to the materials as light, also when they draw straight to the screen', () => {
  const scene = new THREE.Scene();
  createDay(scene, QUALITY.low).set(12);
  const { color } = scene.fog as THREE.Fog;
  const told = color.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  assert.deepEqual([told.r, told.g, told.b], [color.r, color.g, color.b]);
});

test('all materials read the same lamps: a copy of a shader keeps the maps themselves', () => {
  const three = fresh();
  installLamps(three);
  assert.match(three.ShaderChunk.lights_fragment_begin, /RE_Direct\(directLight, geometryPosition/);
  const { uniforms } = three.ShaderLib.physical;
  const copy = THREE.UniformsUtils.clone(uniforms);
  for (const name of ['lampLight', 'lampFrom', 'lampBox', 'lampMiddle']) {
    assert.ok(uniforms[name].value, name);
    assert.equal(copy[name].value, uniforms[name].value, name);
  }
  assert.equal(three.ShaderLib.lambert.uniforms.lampLight.value, uniforms.lampLight.value);
});

test('the weak tier looks once into one map for all the lamps', () => {
  const three = fresh();
  const before = three.ShaderChunk.lights_fragment_begin;
  installLamps(three, true);
  const added = three.ShaderChunk.lights_fragment_begin.slice(before.length);
  assert.equal(added.match(/texture2D/g)?.length, 1);
  assert.doesNotMatch(added, /RE_Direct|normalize/);
});

test('the tier is what is asked for, else what the machine can do', () => {
  const pointer = (coarse: boolean) => Object.assign(globalThis, { matchMedia: () => ({ matches: coarse }) });
  const choose = (query: string, card: string) => chooseTier(new URLSearchParams(query), () => card);
  pointer(false);
  assert.equal(choose('tier=ultra', ''), 'ultra');
  assert.equal(choose('tier=best', ''), 'high');
  for (const card of [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 2080 Ti)',
    'AMD Radeon RX 6700 XT',
    'Apple M2',
    'GeForce GTX 1660 Ti',
  ])
    assert.equal(choose('', card), 'ultra', card);
  for (const card of ['Intel(R) UHD Graphics 620', 'AMD Radeon(TM) Graphics', 'NVIDIA GeForce GTX 1050', ''])
    assert.equal(choose('', card), 'high', card);
  pointer(true);
  assert.notEqual(choose('', 'Apple GPU'), 'ultra', 'a phone is asked for its memory, not for its card');
  assert.equal(QUALITY.ultra.tier, 'high', 'it takes the models of high');
});
