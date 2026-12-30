// The first scene's car while the hero gets in: the driver's door opens and shuts, and the others are told where it is,
// for the hero's hand to follow it. Seconds are those of the scene's `boarding`.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type {} from '../scene/index.ts';
import { isPlace } from '../scene/places.ts';
import { DOOR_OPEN, type Door, type Fleet } from './fleet.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** The driver's door of the player's car, in the world. */
    carDoor: {
      /** 0 shut, rad. */
      readonly angle: number;
      /** The line it turns about, at the handle's height. */
      hinge(out: THREE.Vector3): THREE.Vector3;
      /** Its handle, which goes with it. */
      handle(out: THREE.Vector3): THREE.Vector3;
    };
  }
}

const { smoothstep } = THREE.MathUtils;
/** How far the door stands open, 0 to 1, `t` seconds after the hero sets off: open from 0.2 to 0.9, shut from 1.7 to 2.1. */
export const doorOpen = (t: number) => smoothstep(t, 0.2, 0.9) - smoothstep(t, 1.7, 2.1);

/** Until the fine model is there the place is read off the car's size. */
const guess = ({ width, length }: { width: number; length: number }): Door => ({
  hinge: [width / 2 - 0.08, length * 0.2],
  handle: [width / 2, 0.95, -0.15],
});

export function carDoor(ctx: Ctx, fleet: Fleet) {
  // the car of the first scene has just been washed
  if (isPlace(ctx.params.get('scene'))) fleet.dust(0.1);
  let since: number | undefined,
    open = 0;
  const own = new THREE.Matrix4(),
    up = new THREE.Vector3(0, 1, 0);
  /** A point of the car's frame, in the world. */
  const place = (out: THREE.Vector3, point: (door: Door) => void) => {
    const kind = fleet.own(own);
    if (!kind) return out.set(0, 0, 0);
    point(fleet.door() ?? guess(fleet.info[kind]));
    return out.applyMatrix4(own);
  };
  ctx.on('scene:phase', ({ phase }) => {
    since = phase === 'boarding' ? 0 : undefined;
  });
  ctx.provide('carDoor', {
    get angle() {
      return open * DOOR_OPEN;
    },
    hinge: (out) => place(out, ({ hinge: [x, z], handle }) => out.set(x, handle[1], z)),
    handle: (out) =>
      place(out, ({ hinge: [x, z], handle }) =>
        out
          .set(handle[0] - x, handle[1], handle[2] - z)
          .applyAxisAngle(up, -open * DOOR_OPEN)
          .add({ x, y: 0, z } as THREE.Vector3),
      ),
  });
  return (dt: number) => {
    if (since !== undefined) since += dt;
    open = since === undefined ? 0 : doorOpen(since);
    fleet.swing(open);
  };
}
