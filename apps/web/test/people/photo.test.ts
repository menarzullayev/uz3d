import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pose } from '../../src/people/photo.ts';
import { TALKS } from '../../src/people/talk.ts';

const me = { x: 0, z: 0 };
const camera = { x: 0, z: 4 };
const anywhere = () => true;

test('both face the camera, side by side, the other staying on their side', () => {
  for (const x of [1.5, -1.5]) {
    const posed = pose(me, { x, z: 0.3 }, camera, anywhere)!;
    assert.equal(posed.yaw, 0); // towards +z, where the camera is
    assert.equal(posed.beside.x, Math.sign(x) * 0.75);
    assert.ok(Math.abs(posed.beside.z) < 1e-9);
    assert.equal(posed.eye.x, posed.middle.x);
    assert.ok(posed.eye.z - posed.middle.z <= 2.8);
  }
});

test('the other side where there is no room, and no picture where there is none at all', () => {
  assert.ok(pose(me, { x: 1.5, z: 0 }, camera, (x) => x < 0.5)!.beside.x < 0);
  assert.equal(
    pose(me, { x: 1.5, z: 0 }, camera, () => false),
    undefined,
  );
});

test('with a wall behind the camera goes to another side, never behind the wall', () => {
  const posed = pose(me, { x: 1.5, z: 0 }, camera, (_, z) => z < 0.5)!;
  assert.ok(posed.eye.z < -2);
  assert.equal(Math.abs(posed.yaw), Math.PI);
});

test('anybody spoken to can be asked for a picture', () => {
  for (const [role, lines] of Object.entries(TALKS))
    assert.ok(
      lines[0].answers.some(([, to]) => to === 'photo'),
      role,
    );
});
