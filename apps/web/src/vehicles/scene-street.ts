// The street of the first scene, when one is asked for: its lanes keep clear of the parked car and of the camera in
// front of which it stands, and its traffic hands over to the server's when that comes near.
import { Flag } from '@uz3d/core';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { frame, openingOf, PLACES } from '../scene/places.ts';
import type { Fleet } from './fleet.ts';
import { createStreet } from './street.ts';

/** How many cars drive by, on weak devices fewer. */
const MANY = { low: 10, mid: 18, high: 26 };
/** A car keeps this far from the parked one (its open door and the hero) and from the camera, m: beside the camera it
 * may sweep by close, or the square the camera stands in would have no traffic at all. */
const CAR = 3.4,
  EYE = 1.8;

export function sceneStreet(ctx: Ctx, fleet: Fleet) {
  const asked = openingOf(ctx.params);
  if (!asked) return;
  const { car } = PLACES[asked],
    // the camera steps back and aside in a tall picture
    eyes = [0.46, 1.78].map((aspect) => frame(PLACES[asked], 0, aspect).eye);
  const clear = (x: number, z: number) =>
    Math.hypot(x - car.x, z - car.z) > CAR && eyes.every((e) => Math.hypot(x - e.x, z - e.z) > EYE);
  const street = createStreet(
    car,
    clear,
    fleet.kinds.filter((k) => fleet.info[k].width < 2.1).map((kind) => ({ kind, share: fleet.info[kind].share })),
    MANY[ctx.stage.quality.tier],
  );
  let over = false;
  const look = new THREE.Vector3(),
    own = new THREE.Matrix4();
  return {
    tile: street.tile,
    cars: street.cars,
    step(dt: number) {
      const link = ctx.find('link'),
        player = ctx.find('player'),
        { camera } = ctx.stage,
        theirs = link?.state === 'in' ? link.others() : [];
      // The server's traffic has come near, or the player has driven off: no more set off.
      over ||=
        theirs.some((r) => r.look.kind === 'traffic' && Math.hypot(r.x - car.x, r.z - car.z) < 150) ||
        (!!player && Math.hypot(player.position.x - car.x, player.position.z - car.z) > 400);
      camera.getWorldDirection(look);
      const seen = (x: number, z: number) => {
        const [dx, dz] = [x - camera.position.x, z - camera.position.z],
          far = Math.hypot(dx, dz);
        return far < 150 && dx * look.x + dz * look.z > far * 0.4;
      };
      street.step(
        dt,
        ctx.use('now')() / 1000,
        // the player's car, also when left standing
        fleet.own(own) ? { x: own.elements[12], z: own.elements[14] } : undefined,
        over,
        seen,
        theirs.filter((r) => r.look.kind !== 'walker' && !(r.flags & Flag.OnFoot)),
        ctx.find('scene')?.phase === 'still',
      );
    },
  };
}
