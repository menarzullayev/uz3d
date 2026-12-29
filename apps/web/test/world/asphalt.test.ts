import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { asphaltPicture, groundMaterial, roadStrip } from '../../src/world/asphalt.ts';

test('the picture of the asphalt is the same everywhere: cracks and leaves few, stones and blotches middle grey', () => {
  const picture = asphaltPicture(128);
  assert.deepEqual(asphaltPicture(128), picture);
  const mean = (channel: number) => picture.filter((_, i) => i % 4 === channel).reduce((a, b) => a + b, 0) / 128 ** 2;
  assert.ok(mean(0) > 2 && mean(0) < 45, `cracks ${mean(0)}`);
  assert.ok(Math.abs(mean(1) - 128) < 12, `stones ${mean(1)}`);
  assert.ok(Math.abs(mean(2) - 128) < 30, `blotches ${mean(2)}`);
  assert.ok(mean(3) > 0.5 && mean(3) < 40, `leaves ${mean(3)}`);
});

test('the asphalt goes into the standard material and keeps to the colours pipeline/city paints it with', () => {
  const material = groundMaterial(new THREE.MeshStandardMaterial({ vertexColors: true }), 'high');
  assert.equal(material.defines?.PUDDLES, '');
  assert.equal(material.defines?.SNOW_PART, '0.52');
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader as never, undefined as never);
  assert.ok('roadMap' in shader.uniforms);
  const f = shader.fragmentShader;
  // The tracks are polished after the colour has said where they run.
  assert.ok(f.indexOf('bool tarred') > 0 && f.indexOf('bool tarred') < f.indexOf('roughnessFactor -='));
  const source = ['mesh.ts', 'drape.ts']
    .map((name) => readFileSync(new URL(`../../../../pipeline/city/src/${name}`, import.meta.url), 'utf8'))
    .join();
  for (const hex of ['3a3b3d', '5c5d60']) assert.ok(source.includes(`rgb('${hex}')`), hex);
});

test('a stretch of road for the weaker tiers: the colour on the whole, darker where the wheels run', () => {
  const strip = roadStrip();
  assert.deepEqual(roadStrip(), strip);
  const column = (lane: number) => {
    let sum = 0;
    for (let y = 0; y < 512; y++) sum += strip[(y * 256 + Math.round(lane * 64)) * 4];
    return sum / 512;
  };
  assert.ok(column(0.26) < column(0.05) - 15, `${column(0.26)} against ${column(0.05)}`);
  const ground = strip.filter((_, i) => i % 4 === 1);
  assert.ok(Math.abs(ground.reduce((a, b) => a + b, 0) / ground.length - 128) < 8);
});

test('the weak tier looks at one picture, mid at two, high draws everything', () => {
  for (const [tier, level, pictures] of [
    ['low', 0, ['roadStrip']],
    ['mid', 1, ['roadMap', 'roadStrip']],
    ['high', 2, ['roadMap']],
  ] as const) {
    const material = groundMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), tier);
    assert.equal(material.defines?.ROAD_TIER, level);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: THREE.ShaderLib.lambert.vertexShader,
      fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    };
    material.onBeforeCompile(shader as never, undefined as never);
    assert.deepEqual(Object.keys(shader.uniforms).sort(), pictures);
  }
});
