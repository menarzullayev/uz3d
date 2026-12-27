import assert from 'node:assert/strict';
import test from 'node:test';
import { BAZAARS, cityMix } from '../../src/audio/city.ts';

const [oloy] = BAZAARS;
const from = (metres: number) => ({ x: oloy.x + metres, z: oloy.z });

test('Oloy bazaar is inside the first city, so it can be heard', () => {
  // the prototype city is 2 km to each side of the centre
  assert.ok(Math.max(Math.abs(oloy.x), Math.abs(oloy.z)) < 2000, `${oloy.x} ${oloy.z}`);
});

test('the crowd is heard around a bazaar and fades with distance', () => {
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

test('at night crickets take over from the birds, the bazaar closes and the city hums less', () => {
  const day = cityMix(from(1000), 0, 0);
  const night = cityMix(from(1000), 0, 1);
  assert.deepEqual([day.birds, day.crickets, day.traffic], [1, 0, 1]);
  assert.deepEqual([night.birds, night.crickets, night.traffic], [0, 1, 0.4]);
  assert.equal(cityMix(from(0), 0, 1).market, 0);
  assert.equal(cityMix(from(1000), 20, 1).crickets, 0);
});

test('inside a place the street is only a murmur, and the covered bazaar keeps its voices', () => {
  const metro = cityMix(from(0), 0, 0, 'metro-kosmonavtlar');
  assert.deepEqual(metro, { market: 0, birds: 0, crickets: 0, traffic: 0.1 });
  assert.equal(cityMix(from(1000), 0, 0, 'chorsu-inside').market, 1);
  assert.equal(cityMix(from(1000), 0, 1, 'chorsu-inside').market, 0);
});
