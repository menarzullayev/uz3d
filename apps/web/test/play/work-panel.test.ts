import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPLORE, PLACES } from '@uz3d/core/rules/explore';
import { atPhotoSpot } from '../../src/play/album.ts';

test('the camera is offered only where a picture can be taken', () => {
  const p = PLACES[0];
  const places = [{ code: p.code, x: 0, z: 0, found: true, photo: false }];
  assert.ok(atPhotoSpot(places, p.reach + EXPLORE.photoExtra, 0));
  assert.ok(!atPhotoSpot(places, p.reach + EXPLORE.photoExtra + 1, 0));
  assert.ok(!atPhotoSpot([], 0, 0));
  // the server photographs only a place that has been reached
  assert.ok(!atPhotoSpot([{ ...places[0], found: false }], 0, 0));
});
