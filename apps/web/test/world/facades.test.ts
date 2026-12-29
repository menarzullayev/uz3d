import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { atlas, SIZE } from '../../src/world/atlas.ts';
import { facadeMaterial } from '../../src/world/facades.ts';

test('the plain layer carries stones and blotches for the walls, the same everywhere', () => {
  const plain = atlas().subarray(0, SIZE * SIZE * 4);
  for (const channel of [2, 3]) {
    const values = plain.filter((_, i) => i % 4 === channel);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    assert.ok(Math.abs(mean - 128) < 35, `channel ${channel}: ${mean}`);
    assert.ok(new Set(values).size > 50);
  }
  assert.deepEqual(atlas().subarray(0, 64), plain.subarray(0, 64));
});

test('the walls go into both materials, and lit windows follow the night', () => {
  for (const [material, lib] of [
    [new THREE.MeshStandardMaterial({ vertexColors: true }), THREE.ShaderLib.standard],
    [new THREE.MeshLambertMaterial({ vertexColors: true }), THREE.ShaderLib.lambert],
  ] as const) {
    const night = { value: 0 };
    facadeMaterial(material, night);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: lib.vertexShader,
      fragmentShader: lib.fragmentShader,
    };
    material.onBeforeCompile(shader as never, undefined as never);
    assert.equal(shader.uniforms.night, night);
    const f = shader.fragmentShader;
    assert.match(f, /const float HOUSE = 1\.0;/);
    assert.ok(f.indexOf('diffuseColor.rgb = colour;') < f.indexOf('totalEmissiveRadiance += night * glow;'));
  }
});
