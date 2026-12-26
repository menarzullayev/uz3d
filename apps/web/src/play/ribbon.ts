// A flat strip along a line on the road: WebGL draws plain lines one pixel wide, too thin to follow on a phone.
import * as THREE from 'three';

/** `line` is x, z, x, z, ... in metres. */
export function ribbon(line: number[], width: number, y: number): THREE.BufferGeometry {
  const points: number[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = line.slice(i, i + 4);
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const sx = ((bz - az) / length) * (width / 2);
    const sz = (-(bx - ax) / length) * (width / 2);
    // Two triangles facing up.
    points.push(ax + sx, y, az + sz, bx - sx, y, bz - sz, bx + sx, y, bz + sz);
    points.push(ax + sx, y, az + sz, ax - sx, y, az - sz, bx - sx, y, bz - sz);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}
