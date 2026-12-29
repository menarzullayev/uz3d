import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { footLamps, nightLit, PLANS } from '../../src/landmarks/nightlights.ts';

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');

/** What paints a model: its maker, the tower maker when it borrows from it, and its own spec. */
function painted(code: string) {
  const spec = JSON.parse(read('pipeline/assets/specs/landmarks.json'))[code];
  const maker = read(`pipeline/assets/make/${spec.make ?? code.slice(3)}.mjs`);
  const borrowed = maker.includes('skyline.mjs') ? read('pipeline/assets/make/skyline.mjs') : '';
  const shared = maker.includes('oriental.mjs') ? read('pipeline/assets/oriental.mjs') : '';
  return `${maker}${borrowed}${shared}${JSON.stringify(spec)}`;
}

test('every colour that is to shine is one its maker paints, and a run of colour names its second colour', () => {
  for (const [code, variants] of Object.entries(PLANS)) {
    const source = painted(code);
    assert.deepEqual(Object.keys(variants), ['a', 'b', 'c'], code);
    for (const plan of Object.values(variants)) {
      for (const glow of plan.glow)
        for (const of of glow.of) assert.ok(source.includes(`'${of}'`) || source.includes(`"${of}"`), `${code}: ${of}`);
      if (plan.glow.some((g) => g.wave)) assert.ok(plan.wave, code);
    }
  }
});

test('only the painted parts are marked, and a shader that was there still runs', () => {
  const plan = PLANS['lm-tvtower'].a;
  const colours = [plan.glow[0].of[0], '#112233'].flatMap((c) => new THREE.Color(c).toArray());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colours), 3));
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  let ran = 0;
  material.onBeforeCompile = () => ran++;
  nightLit(new THREE.Mesh(geometry, material), plan);

  const night = geometry.getAttribute('night').array;
  assert.ok(night[0] > 1, 'bright enough to bloom');
  assert.deepEqual([...night.slice(4)], [0, 0, 0, 0]);

  const lib = THREE.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader as never, undefined as never);
  assert.equal(ran, 1);
  assert.ok(shader.vertexShader.includes('vNightAt ='), 'written into the vertex shader of three');
  assert.ok(shader.fragmentShader.includes('totalEmissiveRadiance += nightOn'), 'and into the fragment shader');
  assert.ok('nightOn' in shader.uniforms);
});

test('glass is marked for windows, and heights are taken from the model, not from the packed mesh', () => {
  const plan = PLANS['lm-nbu'].a;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(new THREE.Color('#45708a').toArray()), 3));
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 53;
  const model = new THREE.Group().add(mesh);
  model.position.set(10, 15, 20);
  nightLit(model, plan);

  assert.equal(geometry.getAttribute('night').getW(0), -1);
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '' };
  material.onBeforeCompile(shader as never, undefined as never);
  assert.equal(shader.uniforms.nightOrigin.value, model.position);
});

test('the lamps stand in a ring round the foot, on the ground there', () => {
  const plan = PLANS['lm-humo'].a;
  const lamps = footLamps(plan, { x: 100, z: -50 }, 7);
  assert.equal(lamps.length, plan.ring.count);
  for (const lamp of lamps) {
    assert.ok(Math.abs(Math.hypot(lamp.x - 100, lamp.z + 50) - plan.ring.radius) < 0.01);
    assert.equal(lamp.y - lamp.height, 7);
  }
});
