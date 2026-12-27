// Puts people where a list of instance matrices says (position and turn), and works out how fast they go.
import type { Person } from './crowd.ts';

export function followWalkers(matrices: Float32Array, cast: Person[]) {
  let first = true;
  return (dt: number) => {
    for (const [i, p] of cast.entries()) {
      const o = i * 16;
      const x = matrices[o + 12];
      const z = matrices[o + 14];
      const moved = Math.hypot(x - p.position.x, z - p.position.z);
      // A jump of metres is a walker starting its street again, not a sprint.
      if (!first && dt > 0 && moved < 1) p.speed += (moved / dt - p.speed) * Math.min(1, dt * 8);
      p.position.set(x, matrices[o + 13], z);
      p.yaw = Math.atan2(-matrices[o + 2], matrices[o]);
    }
    first = false;
  };
}
