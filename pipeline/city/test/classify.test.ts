import assert from 'node:assert/strict';
import test from 'node:test';
import { heightFor, kindOf, roofFor } from '../src/classify.ts';

test('the tag decides the kind, size and floors decide where it says nothing', () => {
  assert.equal(kindOf({ building: 'school' }, 2000, undefined), 'school');
  assert.equal(kindOf({ building: 'yes', amenity: 'place_of_worship' }, 500, undefined), 'worship');
  assert.equal(kindOf({ building: 'yes' }, 90, undefined), 'house');
  assert.equal(kindOf({ building: 'yes' }, 12, undefined), 'garage');
  assert.equal(kindOf({ building: 'yes' }, 2000, undefined), 'other');
  assert.equal(kindOf({ building: 'apartments' }, 800, 4), 'khrushchevka');
  assert.equal(kindOf({ building: 'apartments' }, 800, 9), 'panel');
  assert.equal(kindOf({ building: 'yes' }, 600, 16), 'tower');
  assert.equal(kindOf({ building: 'yes', tourism: 'museum' }, 900, 5), 'office');
  assert.equal(kindOf({ building: 'yes', amenity: 'clinic' }, 900, 5), 'hospital');
  assert.equal(kindOf({ building: 'apartments', amenity: 'pharmacy' }, 900, 9), 'panel');
  // A tag that is also a property of every object is not a known kind.
  assert.equal(kindOf({ building: 'constructor' }, 90, undefined), 'house');
});

test('height comes from the best thing known and says which', () => {
  assert.deepEqual(heightFor({ height: '27,5', 'building:levels': '9' }, 'panel', 4), {
    levels: 9,
    height: 27.5,
    source: 'height',
  });
  assert.deepEqual(heightFor({ 'building:levels': '5' }, 'khrushchevka', 9), {
    levels: 5,
    height: 15,
    source: 'levels',
  });
  assert.deepEqual(heightFor({}, 'house', 2), { levels: 2, height: 6.4, source: 'near' });
  assert.deepEqual(heightFor({ height: 'abc', 'building:levels': '0' }, 'house', undefined), {
    levels: 1,
    height: 3.2,
    source: 'default',
  });
});

test('tagged roofs win, boxy private houses get pitched roofs', () => {
  assert.equal(roofFor({ 'roof:shape': 'mansard' }, 'office', true), 'hipped');
  assert.equal(roofFor({}, 'house', true), 'gabled');
  assert.equal(roofFor({}, 'house', false), 'flat');
  assert.equal(roofFor({}, 'panel', true), 'flat');
});
