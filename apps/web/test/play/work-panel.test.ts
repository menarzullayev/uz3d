import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPLORE, PLACES } from '@uz3d/core/rules/explore';
import { atPhotoSpot } from '../../src/play/album.ts';

test('the camera is offered only where a picture can be taken, and says when to turn to it', () => {
  const p = PLACES[0];
  const places = [{ code: p.code, x: 0, z: 0, found: true, photo: false }];
  const far = p.reach + EXPLORE.photoExtra;
  // The place is towards -x; forward is (sin yaw, cos yaw).
  assert.equal(atPhotoSpot(places, far, 0, -Math.PI / 2), 'shoot');
  assert.equal(atPhotoSpot(places, far, 0, Math.PI / 2), 'turn');
  assert.equal(atPhotoSpot(places, EXPLORE.close, 0, Math.PI / 2), 'shoot', 'close by, any way one looks');
  assert.equal(atPhotoSpot(places, far + 1, 0, -Math.PI / 2), undefined);
  assert.equal(atPhotoSpot([], 0, 0, 0), undefined);
  // the server photographs only a place that has been reached
  assert.equal(atPhotoSpot([{ ...places[0], found: false }], 0, 0, 0), undefined);
});
