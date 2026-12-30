import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLens, LOOKS as KNOBS, share } from '../../src/light/lens.ts';
import { FLYING } from '../../src/scene/index.ts';

const LOOKS = { rays: 'a', depth: 'a', mirror: 'a', glow: 'a' } as const;
const air = { toSun: new THREE.Vector3(1, 0.1, 0).normalize(), warmth: new THREE.Color(1, 0.6, 0.3) };
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 3000);

/** What the lens draws, and into pictures of which size. */
function drawn(map: object | null, amounts: Partial<ReturnType<typeof createLens>['amounts']>, height = 400) {
  const shadow = { map: map && { depthTexture: map }, getMatrix: () => new THREE.Matrix4() };
  const lens = createLens({ shadow }, air, LOOKS);
  const city = new THREE.WebGLRenderTarget(800, height, { depthTexture: new THREE.DepthTexture(800, height) });
  Object.assign(lens.amounts, amounts);
  const sizes: string[] = [];
  const out = lens.through(city, (_, to) => sizes.push(`${to?.width}x${to?.height}`), camera);
  return { sizes, out, city };
}

test('an effect that is off is not drawn, and what is only a help is drawn at half the size', () => {
  const map = new THREE.DepthTexture(4, 4);
  assert.deepEqual(drawn(map, {}).sizes, ['800x400']);
  assert.deepEqual(drawn(map, { mirror: 1, glow: 1 }).sizes, ['800x400']);
  assert.deepEqual(drawn(map, { rays: 1 }).sizes, ['400x200', '800x400']);
  assert.deepEqual(drawn(map, { rays: 1, depth: 1 }).sizes, ['400x200', '400x200', '800x400']);
});

test('without a shadow of the sun there are no rays, and the city is never drawn into while it is read', () => {
  const { sizes, out, city } = drawn(null, { rays: 1 });
  assert.deepEqual(sizes, ['800x400']);
  assert.notEqual(out, city);
  assert.equal(drawn(null, {}, 300).out.height, 300);
});

test("the scene's light stands until the flight, is gone before its end, and never comes back", () => {
  for (const phase of ['still', 'living', 'asking', 'boarding'] as const) assert.equal(share(phase, 99), 1);
  const flight = Array.from({ length: 20 }, (_, i) => share('flying', (i / 19) * FLYING));
  assert.equal(flight[0], 1);
  assert.equal(flight.at(-1), 0);
  assert.deepEqual(
    flight,
    flight.toSorted((a, b) => b - a),
  );
  assert.equal(share('driving', 0), 0);
});

test('the damp street mirrors as much as its look says, and pools fully in each of them', () => {
  const films = (['a', 'b', 'c'] as const).map((mirror) => {
    const lens = createLens({ shadow: { map: null } }, air, { ...LOOKS, mirror });
    lens.amounts.mirror = 0.5;
    let last: THREE.ShaderMaterial | undefined;
    const city = new THREE.WebGLRenderTarget(8, 8, { depthTexture: new THREE.DepthTexture(8, 8) });
    lens.through(city, (material) => (last = material), camera);
    assert.equal(last?.uniforms.much.value.z, 0.5);
    assert.match(last?.fragmentShader ?? '', /mix\(film, 1\.0, pool\)/);
    return last?.uniforms.film.value;
  });
  assert.deepEqual(films, [KNOBS.mirror.a.film, KNOBS.mirror.b.film, KNOBS.mirror.c.film]);
  // a: a film over all of it; b: more water, less film between the pools; c: least of both.
  assert.ok(films[0] > films[1] && films[1] > films[2]);
  assert.ok(KNOBS.mirror.b.wet > KNOBS.mirror.a.wet && KNOBS.mirror.a.wet > KNOBS.mirror.c.wet);
});

test('a star stays one point: the sky takes no blur from the sky, only from what stands before it', () => {
  const lens = createLens({ shadow: { map: null } }, air, LOOKS);
  lens.amounts.depth = 0.5;
  const city = new THREE.WebGLRenderTarget(8, 8, { depthTexture: new THREE.DepthTexture(8, 8) });
  const seen: string[] = [];
  lens.through(city, (material) => seen.push(material.fragmentShader), camera);
  const [soft, all] = seen;
  assert.match(soft, /sky = step\(1\.0, d\)/);
  assert.match(soft, /own = k \* \(1\.0 - sky \* step\(1\.0, there\)\)/);
  assert.match(soft, /gl_FragColor = vec4\(sum, held\) \/ all/);
  // Where the disc holds only sky, alpha is 0 and the pixel is the city's own.
  assert.match(all, /blurred\.rgb \+ light \* \(1\.0 - blurred\.a\)/);
});
