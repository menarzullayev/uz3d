import assert from 'node:assert/strict';
import test from 'node:test';
import { revShare } from '../../src/audio/engine.ts';
import { gearText, SKY_ICONS, skyOf } from '../../src/ui/dash.ts';
import { roadAt } from '../../src/ui/street.ts';

test('the gear: standing, backing, by the speed, and one for an electric car', () => {
  assert.equal(gearText(0.2, 'petrol'), 'N');
  assert.equal(gearText(-3, 'petrol'), 'R');
  assert.equal(gearText(5, 'petrol'), '1');
  assert.equal(gearText(20, 'petrol'), '3');
  assert.equal(gearText(20, 'electric'), 'D');
});

test('the sky is named by what falls, then the haze, then the cloud, then day or night', () => {
  const fair = { cloud: 0.35, rain: 0, snow: 0, fog: 0, dust: 0 };
  assert.equal(skyOf(fair, 0), 'clear');
  assert.equal(skyOf(fair, 1), 'night');
  assert.equal(skyOf({ ...fair, cloud: 0.9 }, 0), 'cloud');
  assert.equal(skyOf({ ...fair, cloud: 0.9, rain: 0.5 }, 0), 'rain');
  assert.equal(skyOf({ ...fair, rain: 0.5, snow: 0.5 }, 0), 'snow');
  assert.equal(skyOf({ ...fair, fog: 0.6 }, 0), 'fog');
  assert.equal(skyOf({ ...fair, dust: 0.6 }, 0), 'dust');
  assert.equal(Object.keys(SKY_ICONS).length, 7);
});

test('the limit is that of the road driven along, not of the one crossed', () => {
  const streets = [
    { width: 12, speed: 70, p: [-100, 0, 100, 0] },
    { width: 12, speed: 40, p: [0, -100, 0, 100] },
  ];
  assert.equal(roadAt(streets, 0, 1, 0)?.speed, 40);
  assert.equal(roadAt(streets, 1, 0, Math.PI / 2)?.speed, 70);
});

test('the turns rise in a gear, fall at the next one and never pass the red line', () => {
  assert.ok(revShare(0, 'petrol') < 0.2);
  assert.ok(revShare(8.9, 'petrol') > revShare(9.1, 'petrol'));
  assert.equal(revShare(100, 'petrol'), 1);
  assert.equal(revShare(100, 'electric'), 1);
  assert.ok(revShare(10, 'electric') < 0.3);
});
