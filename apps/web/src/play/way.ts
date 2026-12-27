/** When a way shown is to be asked for anew, and which answer is the one asked for. */
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';

/** Farther than this from the drawn line, or a friend farther than that from where it leads, metres. */
const OFF = 60;
const MOVED = 150;

export function strayed(
  route: readonly number[],
  ledTo: readonly number[],
  target: readonly number[],
  car: { x: number; z: number },
) {
  if (Math.hypot(target[0] - ledTo[0], target[1] - ledTo[1]) > MOVED) return true;
  if (route.length < 4) return false; // no line to leave
  for (let i = 0; i + 3 < route.length; i += 2) {
    const [x, z, nx, nz] = route.slice(i, i + 4);
    const [dx, dz] = [nx - x, nz - z];
    const t = Math.max(0, Math.min(1, ((car.x - x) * dx + (car.z - z) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x + dx * t - car.x, z + dz * t - car.z) <= OFF) return false;
  }
  return true;
}

export function asked(cmd: Extract<PlayCommand, { type: 'way' }>, e: Extract<PlayEvent, { type: 'way' }>) {
  if ('code' in cmd) return e.code === cmd.code;
  return 'friend' in cmd ? e.friend === cmd.friend : e.building === cmd.building;
}

/** The press that asks for a way already shown. */
export function again(e: Extract<PlayEvent, { type: 'way' }>): Extract<PlayCommand, { type: 'way' }> {
  if (e.friend !== undefined) return { type: 'way', friend: e.friend };
  return e.building !== undefined ? { type: 'way', building: e.building } : { type: 'way', code: e.code! };
}
