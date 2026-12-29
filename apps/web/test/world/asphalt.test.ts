import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { asphaltPicture, groundMaterial } from '../../src/world/asphalt.ts';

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
  const material = groundMaterial(new THREE.MeshStandardMaterial({ vertexColors: true }));
  assert.equal(material.defines?.PUDDLES, '');
  assert.equal(material.defines?.SNOW_PART, '0.7');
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
