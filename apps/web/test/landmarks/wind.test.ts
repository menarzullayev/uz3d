// The viewer and the game patch three's shaders by name: an upgrade that renames a part must not pass silently.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib } from 'three';
import { backlight, sway, wind } from '../../src/landmarks/wind.ts';

const compile = (material: Mesh['material'], lib: { vertexShader: string; fragmentShader: string }) => {
  const shader = { uniforms: {} as Record<string, { value: unknown }>, ...lib };
  [material].flat()[0]?.onBeforeCompile(shader as never, null as never);
  return shader;
};

test('wind and two-sided light find their places in three, and shadows move with the plant', () => {
  const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  mesh.position.y = 3;
  mesh.scale.setScalar(2);
  sway(new Group().add(mesh), 5);

  const seen = compile(mesh.material, ShaderLib.standard);
  assert.match(seen.vertexShader, /float windUp/);
  assert.match(seen.fragmentShader, /normal \*= faceDirection;/);
  assert.match(seen.fragmentShader, /diffuseColor\.rgb = mix\(/);
  // The weak tier draws plants with the simpler light: the colours are quietened there too.
  assert.match(compile(mesh.material, ShaderLib.lambert).fragmentShader, /diffuseColor\.rgb = mix\(/);
  assert.equal(seen.uniforms.windTime, wind.time);
  assert.deepEqual(
    ['windScale', 'windLift', 'windHeight'].map((name) => seen.uniforms[name]?.value),
    [2, 3, 5],
  );

  const shadow = compile(mesh.customDepthMaterial as never, ShaderLib.depth);
  assert.match(shadow.vertexShader, /float windUp/);
  assert.equal(shadow.uniforms.windHeight?.value, 5);
});

test('a low sun behind the crowns is only there for whoever may have light through leaves', () => {
  const plant = (through: boolean) => {
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    sway(new Group().add(mesh), 5, through);
    return compile(mesh.material, ShaderLib.lambert);
  };
  const lit = plant(true);
  assert.match(lit.vertexShader, /vLeafOut = /);
  assert.match(lit.fragmentShader, /leafSun\.w > 0\.0[^;]*\{\s*vec3 card/);
  assert.match(lit.fragmentShader, /leafWarm \* leafSun\.w/);
  assert.equal(lit.uniforms.leafSun, backlight.leafSun);
  assert.equal(backlight.leafSun.value.w, 0, 'off until a scene asks for it');
  const plain = plant(false);
  assert.doesNotMatch(plain.vertexShader + plain.fragmentShader, /leaf/i);
});
