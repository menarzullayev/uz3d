// A phone draws plants with the cheap material: what makes a leaf card a leaf, and the wind, must survive the swap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BoxGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderLib,
  Texture,
} from 'three';
import { cheapen } from '../../src/landmarks/library.ts';
import { sway } from '../../src/landmarks/wind.ts';

test('the cheap material keeps the leaf picture, its cut-off, both sides and the wind', () => {
  const [map, normalMap] = [new Texture(), new Texture()];
  const leaf = new MeshStandardMaterial({
    map,
    side: DoubleSide,
    alphaTest: 0.5,
    color: 0x808080,
    vertexColors: true,
    normalMap,
  });
  const mesh = new Mesh(new BoxGeometry(), leaf);
  const model = new Group().add(mesh);
  cheapen(model);
  sway(model, 5);

  const material = mesh.material as unknown as MeshLambertMaterial;
  assert.ok(material instanceof MeshLambertMaterial);
  assert.equal(material.vertexColors, true);
  assert.equal(material.normalMap, normalMap, 'the bark keeps its relief');
  assert.deepEqual(
    [material.map, material.side, material.alphaTest, material.color.getHex()],
    [map, DoubleSide, 0.5, 0x808080],
  );
  const shader = { ...ShaderLib.lambert, uniforms: {} };
  material.onBeforeCompile(shader as never, null as never);
  assert.match(shader.vertexShader, /float windUp/);
  assert.match(shader.fragmentShader, /normal \*= faceDirection;/);
  assert.match(shader.fragmentShader, /tbn\[2\] \*= faceDirection/, 'relief on a back face is laid the same way');
  assert.doesNotMatch(shader.fragmentShader, /float through/, 'a phone is spared the sun through its leaves');

  sway(model, 5, true);
  const lit = { ...ShaderLib.lambert, uniforms: {} };
  material.onBeforeCompile(lit as never, null as never);
  assert.match(lit.fragmentShader, /float through/);
});
