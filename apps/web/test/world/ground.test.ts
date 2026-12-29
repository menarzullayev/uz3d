import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { groundMaterial } from '../../src/world/asphalt.ts';
import { groundDetail, linear } from '../../src/world/ground.ts';

test('the ground goes into the ground material after the road material', () => {
  const material = groundMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), 'low');
  groundDetail(material);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader, undefined as never);
  const { fragmentShader: f, vertexShader: v, uniforms } = shader;
  assert.match(v, /vPlace = \(modelMatrix/);
  // The head needs the vertex colour above it.
  assert.ok(f.indexOf('#include <color_pars_fragment>') < f.indexOf('vec3 weave'));
  assert.ok(f.indexOf('#include <color_fragment>') < f.indexOf('paintedAs(EARTH)'));
  assert.ok('soilReady' in uniforms && 'soilDice' in uniforms);
});

test('it knows the colours pipeline/city paints the ground with', () => {
  const source = ['mesh.ts', 'drape.ts']
    .map((f) => readFileSync(new URL(`../../../../pipeline/city/src/${f}`, import.meta.url), 'utf8'))
    .join();
  for (const hex of ['8f8a74', '6f8a4a', '4f6b38', 'b0ab9e', 'a59c8f'])
    assert.ok(source.includes(`rgb('${hex}')`), hex);
  assert.deepEqual(linear('ffffff'), [1, 1, 1]);
});
