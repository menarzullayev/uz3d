// People who know something about where they stand: a stallholder under the Chorsu dome, an attendant in the metro,
// an old man at a gate. Each tells where one of the hidden gates of the old city stood (talk.ts has the words).
import * as THREE from 'three';
import type { Crowd, Person } from './crowd.ts';
import { type Kind, lookFor } from './looks.ts';
import type { Place } from './places.ts';
import type { Role, Speaker } from './talk.ts';

export interface Guide {
  role: Role;
  kind: Kind;
  /** The gate of the hint (a place of core's explore) and where the words put it from here: a test holds both. */
  gate: string;
  toward: 'north' | 'south-east' | 'south-west';
  /** In a place one enters: metres ahead of and to the right of who comes in at its first door. */
  inside?: { place: string; ahead: number; right: number };
  /** Else in the street: city metres. */
  street?: { x: number; z: number; yaw: number };
}

export const GUIDES: readonly Guide[] = [
  {
    role: 'seller',
    kind: 'woman',
    gate: 'gate-samarkand',
    toward: 'south-west',
    inside: { place: 'chorsu-inside', ahead: 4, right: 3 },
  },
  {
    role: 'attendant',
    kind: 'man',
    gate: 'gate-koymas',
    toward: 'south-east',
    inside: { place: 'metro-paxtakor', ahead: 4, right: -1.5 },
  },
  {
    role: 'gateman',
    kind: 'elder-man',
    gate: 'gate-karasaroy',
    toward: 'north',
    // Beside the yard gate of a house by Hazrati Imam, his back to the wall.
    street: { x: -3247.9, z: -3033.9, yaw: 1.87 },
  },
];

/** Metres from the camera within which a guide is there. */
const NEAR = 60;

/** Where a guide stands and looks; `y` only inside a place, in the street the ground gives it. */
export function standing({ inside, street }: Guide, places: readonly Place[]) {
  if (street) return { ...street, y: undefined };
  const door = places.find((p) => p.code === inside!.place)?.doors[0].inside;
  if (!door) return;
  const { ahead, right } = inside!;
  const [sin, cos] = [Math.sin(door.yaw), Math.cos(door.yaw)];
  return {
    x: door.x + ahead * sin - right * cos,
    y: door.y,
    z: door.z + ahead * cos + right * sin,
    yaw: door.yaw + Math.PI, // facing who comes in
  };
}

export function startGuides(
  crowd: Crowd,
  places: readonly Place[],
  camera: { position: THREE.Vector3 },
  floor: (x: number, z: number) => number,
  winter = false,
) {
  const there = new Map<Guide, Person>();
  const at = new THREE.Vector3();
  return {
    update() {
      for (const [i, guide] of GUIDES.entries()) {
        const spot = standing(guide, places);
        if (!spot) continue;
        // Asked every frame: the tile with the ground may still be on its way.
        at.set(spot.x, spot.y ?? floor(spot.x, spot.z), spot.z);
        let person = there.get(guide);
        if (camera.position.distanceTo(at) > NEAR) {
          if (person) crowd.remove(person);
          there.delete(guide);
          continue;
        }
        if (!person) {
          person = crowd.add(lookFor(i + 1, guide.kind, winter), { position: at.clone(), yaw: spot.yaw });
          there.set(guide, person);
        }
        person.position.y = at.y;
      }
    },
    speakers: (): Speaker[] => [...there].map(([{ role }, person]) => ({ role, person })),
  };
}
