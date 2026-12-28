// Chorsu's tiles and night light find their places in three's shader, and the square keeps the ways to the doors open.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, Vector3 } from 'three';
import { SQUARE, tiled } from '../../src/landmarks/chorsu.ts';

test('the pattern and the night light are in the material', () => {
  const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const dark = { value: 1 };
  tiled(new Group().add(mesh), new Vector3(1, 2, 3), dark);
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader, fragmentShader };
  (mesh.material as MeshStandardMaterial).onBeforeCompile(shader as never, null as never);
  assert.match(shader.vertexShader, /vDome = \(modelMatrix/);
  assert.match(shader.fragmentShader, /float tile = step/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= evening \* domeDark;/);
  assert.equal(shader.uniforms.domeDark, dark);
});

test('the square stands outside the plinth and leaves the doors free', () => {
  assert.ok(SQUARE.length > 30);
  for (const spot of SQUARE) {
    const [dx, dz] = [spot.x + 3733, spot.z + 1720];
    const far = Math.hypot(dx, dz);
    assert.ok(far > 46 && far < 62, `${spot.code} at ${far}`);
    // A door faces south and north: nothing within 6 m of the line out of either.
    assert.ok(Math.abs(dx) > 6, `${spot.code} before a door at ${dx}, ${dz}`);
  }
});
