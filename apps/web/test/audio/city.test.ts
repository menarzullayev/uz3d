import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES } from '@uz3d/core/rules/explore';
import { cityMix } from '../../src/audio/city.ts';

const chorsu = PLACES.find((p) => p.code === 'chorsu-bazaar')!;
const from = (metres: number) => ({ x: chorsu.x + metres, z: chorsu.z });

test('the crowd is heard around Chorsu bazaar and fades with distance', () => {
  assert.equal(cityMix(from(0), 0).market, 1);
  assert.equal(cityMix(from(1000), 0).market, 0);
  const near = cityMix(from(150), 0).market;
  const far = cityMix(from(300), 0).market;
  assert.ok(near > far && far > 0, `${near} ${far}`);
});

test('birds sing by a slow car away from the crowd', () => {
  assert.equal(cityMix(from(1000), 0).birds, 1);
  assert.equal(cityMix(from(1000), 20).birds, 0);
  assert.equal(cityMix(from(0), 0).birds, 0);
});
