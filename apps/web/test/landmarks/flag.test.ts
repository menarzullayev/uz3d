import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderLib } from 'three';
import { wave } from '../../src/landmarks/flag.ts';
import { wind } from '../../src/landmarks/wind.ts';

test("the wind finds its places in three's shader, works in metres, and leaves the model's own material alone", () => {
  const own = new MeshStandardMaterial();
  const mesh = new Mesh(new PlaneGeometry(), own);
  new Group().add(mesh).scale.setScalar(4);
  wave(mesh);
  const shader = {
    uniforms: {} as Record<string, { value: { elements: number[] } }>,
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  };
  mesh.material.onBeforeCompile(shader as never, null as never);
  assert.match(shader.vertexShader, /flagAt\.z \+= flagWave/);
  assert.match(shader.vertexShader, /objectNormal = normalize\(vec3\(-slope, 0\.0, 1\.0\) \* mat3\(flagLocal\)\)/);
  assert.doesNotMatch(shader.vertexShader, /sign\(/, 'the sign of a face that looks up is 0: no normal at all');
  assert.equal(shader.uniforms.flagTime, wind.time);
  assert.equal(shader.uniforms.flagLocal.value.elements[0], 4);
  assert.equal(shader.uniforms.flagBack.value.elements[0], 0.25);
  assert.notEqual(mesh.material, own);
  assert.notEqual(mesh.material.customProgramCacheKey(), own.customProgramCacheKey());
});
