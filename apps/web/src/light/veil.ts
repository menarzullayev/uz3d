// The evening on the weak tiers, which draw straight to the screen and have no finished picture to work on: two sheets of
// colour before the city, two draw calls. All is worked out at the corners of a coarse net, so a pixel costs next to
// nothing. The one stands at a distance in the city, and what is nearer hides it: haze that knows how far things are.
import * as THREE from 'three';

/** Metres from the eye at which the haze stands. */
const AWAY = 48;
const HEAD = `uniform mat4 seen; uniform vec3 toSun, warmth; uniform float much, away;
varying vec4 vLight;
vec3 rayAt(vec2 at) { return normalize(mat3(seen) * vec3(at.x / projectionMatrix[0][0], at.y / projectionMatrix[1][1], -1.0)); }`;
const HAZE = `${HEAD}
void main() {
  vec3 ray = rayAt(position.xy);
  float to = max(dot(ray, toSun), 0.0);
  // Thick over the ground and towards the sun.
  float haze = exp(-abs(ray.y - 0.015) * 6.5) * (0.34 + 0.34 * to) + 0.26 * to * to * to;
  vLight = vec4(warmth * mix(vec3(1.0), vec3(1.0, 1.75, 2.6), 0.55) * haze * much, 1.0);
  gl_Position = vec4(position.xy, (projectionMatrix[2][2] * -away + projectionMatrix[3][2]) / away, 1.0);
}`;
const FRONT = `${HEAD}
void main() {
  vec3 ray = rayAt(position.xy);
  float rim = dot(position.xy, position.xy), up = smoothstep(0.02, 0.75, ray.y), down = smoothstep(-0.02, -0.35, ray.y);
  // The sky goes over from gold to blue, the street to the warm dark of its shade.
  vec3 tint = mix(mix(vec3(1.0), vec3(0.76, 0.84, 1.0), up), vec3(1.0, 0.9, 0.86), down) * (1.0 - 0.09 * rim);
  vLight = vec4(mix(vec3(1.0), tint, min(much, 1.0)), 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FRAGMENT = 'varying vec4 vLight; void main() { gl_FragColor = vLight; }';

export function createVeil(air: { toSun: THREE.Vector3; warmth: THREE.Color }, look: 'a' | 'b' | 'c') {
  const strong = { a: 1, b: 1.5, c: 0.6 }[look];
  const uniforms = {
    seen: { value: new THREE.Matrix4() },
    toSun: { value: air.toSun },
    warmth: { value: air.warmth },
    much: { value: 0 },
    away: { value: AWAY },
  };
  const net = new THREE.PlaneGeometry(2, 2, 10, 18);
  const sheet = (vertexShader: string, far: boolean) => {
    const material = new THREE.ShaderMaterial({
      ...{ uniforms, vertexShader, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: far },
      ...{ blending: THREE.CustomBlending, toneMapped: false },
      // The haze is light over light, as two pictures thrown on one wall, and never burns out; the front one is a filter.
      ...(far
        ? { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor }
        : { blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor }),
    });
    const mesh = new THREE.Mesh(net, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = far ? 1002 : 1003; // after the sky and what falls from it
    return mesh;
  };
  const group = new THREE.Group().add(sheet(HAZE, true), sheet(FRONT, false));
  group.name = 'veil';
  return {
    group,
    /** Before every frame: 0 to 1 of it. */
    show(much: number, camera: THREE.Camera) {
      group.visible = much > 0;
      uniforms.much.value = much * strong;
      uniforms.seen.value.copy(camera.matrixWorld);
    },
    dispose() {
      group.removeFromParent();
      net.dispose();
      for (const mesh of group.children) ((mesh as THREE.Mesh).material as THREE.Material).dispose();
    },
  };
}
