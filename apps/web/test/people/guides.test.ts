import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PLACES } from '@uz3d/core/rules/explore';
import { translate } from '@uz3d/i18n';
import * as THREE from 'three';
import type { Crowd, Person } from '../../src/people/crowd.ts';
import { GUIDES, standing, startGuides } from '../../src/people/guides.ts';
import { type Place, solidsOf } from '../../src/people/places.ts';

const places: Place[] = ['chorsu-inside', 'metro-paxtakor'].map((code) =>
  JSON.parse(readFileSync(new URL(`../../../../assets/places/${code}.json`, import.meta.url), 'utf8')),
);

test('what a guide says about a gate is true from where they stand', () => {
  for (const guide of GUIDES) {
    const from = standing(guide, places)!;
    const gate = PLACES.find((p) => p.code === guide.gate)!;
    assert.equal(gate.kind, 'gate');
    // North is -z in the city.
    const bearing = (Math.atan2(gate.x - from.x, from.z - gate.z) * 180) / Math.PI;
    const wanted = { north: 0, 'south-east': 135, 'south-west': -135 }[guide.toward];
    // As the words have it: "about two kilometres", "about a kilometre", "less than a kilometre".
    const [least, most] = { seller: [1700, 2500], attendant: [700, 1300], gateman: [300, 1000] }[
      guide.role as 'seller'
    ];
    const metres = Math.hypot(gate.x - from.x, gate.z - from.z);
    assert.ok(metres >= least && metres <= most, `${guide.role}: ${Math.round(metres)} m`);
    assert.ok(Math.abs(bearing - wanted) <= 25, `${guide.role}: ${Math.round(bearing)} is not ${guide.toward}`);
    assert.match(
      translate('en', `talk.${guide.role}.gate` as 'talk.seller.gate'),
      new RegExp(`${guide.toward} of here`),
    );
  }
});

test('a guide indoors stands on the floor, clear of the walls and of the door', () => {
  for (const guide of GUIDES.filter((g) => g.inside)) {
    const { x, y, z } = standing(guide, places)!;
    const place = places.find((p) => p.code === guide.inside!.place)!;
    const solids = solidsOf(place, y!);
    assert.ok(Math.abs(solids.floor(x, z, y!) - y!) < 0.3, `${guide.role}: the floor`);
    assert.deepEqual(solids.push(x, z, 0.4), [x, z], `${guide.role}: in a wall`);
    const door = place.doors[0].inside;
    assert.ok(Math.hypot(x - door.x, z - door.z) > 2, `${guide.role}: in the doorway`);
  }
});

test('a guide is there when the camera is near, on the ground, and gone when it is far', () => {
  const people = new Set<Person>();
  const crowd = {
    add: (_: unknown, at: { position: THREE.Vector3; yaw: number }) => {
      const person = { position: at.position, yaw: at.yaw } as Person;
      people.add(person);
      return person;
    },
    remove: (p: Person) => people.delete(p),
  } as unknown as Crowd;
  const camera = { position: new THREE.Vector3(1e5, 0, 0) };
  let height = 0;
  const guides = startGuides(crowd, places, camera, () => height);
  guides.update();
  assert.equal(people.size, 0);
  const old = GUIDES.find((g) => g.street)!;
  camera.position.set(old.street!.x + 5, 2, old.street!.z);
  guides.update();
  assert.deepEqual(
    guides.speakers().map((s) => s.role),
    [old.role],
  );
  height = 1.5; // the tile has come
  guides.update();
  assert.equal(guides.speakers()[0].person.position.y, 1.5);
  assert.equal(people.size, 1, 'added once');
  camera.position.x += 500;
  guides.update();
  assert.equal(people.size, 0);
  assert.deepEqual(guides.speakers(), []);
});
