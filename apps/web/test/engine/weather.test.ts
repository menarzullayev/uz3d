import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createDay } from '../../src/engine/day.ts';
import { airUniforms, installAir } from '../../src/engine/shared.ts';
import { QUALITY } from '../../src/engine/stage.ts';
import { createWeather, FAIR } from '../../src/engine/weather.ts';

test('whoever comes in the rain finds the streets wet, and it goes over to the next weather slowly', () => {
  const w = createWeather();
  assert.deepEqual(w.now, FAIR);
  w.change({ rain: 1, cloud: 1 });
  assert.equal(w.now.rain, 1);
  assert.equal(w.ground.wet, 1);
  w.change({}, 60);
  w.step(30);
  assert.ok(Math.abs(w.now.rain - 0.5) < 1e-9, 'half way at half the time');
  w.step(31);
  assert.deepEqual(w.now, FAIR);
  assert.ok(w.ground.wet > 0.6, 'the rain is over, the ground is still wet');
  for (let i = 0; i < 300; i++) w.step(1);
  assert.equal(w.ground.wet, 0);
  assert.equal(w.step(1), false, 'nothing changes any more');
});

test('snow comes to lie and melts, and what is out of range is cut', () => {
  const w = createWeather();
  w.change({ snow: 7, wind: -1 }, 1);
  w.step(2);
  assert.equal(w.now.snow, 1);
  assert.equal(w.now.wind, 0);
  assert.ok(w.ground.snow < 0.1, 'not white at once');
  for (let i = 0; i < 200; i++) w.step(1);
  assert.equal(w.ground.snow, 1);
  w.change({}, 1);
  for (let i = 0; i < 320; i++) w.step(1);
  assert.equal(w.ground.snow, 0);
});

test('an overcast noon has hardly any sun, fog and dust come near, and a fair day is as it was', () => {
  const day = createDay(new THREE.Scene(), QUALITY.high);
  const fog = day.sun.parent!.parent ? undefined : ((day.sun.parent as THREE.Scene).fog as THREE.Fog);
  day.set(12);
  const [sun, far] = [day.sun.intensity, fog!.far];
  day.turn({ cloud: 1 });
  assert.ok(day.sun.intensity < sun * 0.15);
  day.turn({ fog: 1 });
  assert.ok(fog!.far < 200);
  day.turn({ dust: 0.8 });
  assert.ok(fog!.far < 800 && fog!.color.r > fog!.color.b * 1.4, 'brown and near');
  day.turn({});
  assert.deepEqual([day.sun.intensity, fog!.far], [sun, far]);
  day.turn({ rain: 0.5 });
  day.step(0.1, 5);
  assert.equal(airUniforms.falling.value.x, 0.5);
  assert.ok(airUniforms.air.value.y > 0.7);
});

test('every material of this three.js grows wet and white, with gloss and without', () => {
  const three = {
    ShaderChunk: { ...THREE.ShaderChunk },
    ShaderLib: Object.fromEntries(
      Object.entries(THREE.ShaderLib).map(([name, s]) => [name, { ...s, uniforms: { ...s.uniforms } }]),
    ) as unknown as typeof THREE.ShaderLib,
  };
  installAir(three);
  assert.match(three.ShaderChunk.lights_physical_fragment, /roughnessFactor = mix[\s\S]*PhysicalMaterial material;/);
  assert.match(three.ShaderChunk.lights_lambert_fragment, /diffuseColor\.rgb[\s\S]*LambertMaterial material;/);
  assert.doesNotMatch(three.ShaderChunk.lights_lambert_fragment, /roughnessFactor|metalnessFactor/);
  assert.equal(three.ShaderLib.lambert.uniforms.air.value, airUniforms.air.value);
});
