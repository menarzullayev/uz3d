// The weather everybody shares: how the sky, the haze and the ground follow what the server says, and what falls.
import type { Weather } from '@uz3d/core';
import * as THREE from 'three';
import { airUniforms } from './shared.ts';
import type { Quality } from './stage.ts';

export const FAIR: Weather = { cloud: 0.35, rain: 0, snow: 0, fog: 0, dust: 0, wind: 0.2 };
const KEYS = Object.keys(FAIR) as (keyof Weather)[];

/** Seconds in which rain wets the ground, the ground dries, snow comes to lie and melts. */
const [SOAK, DRY, COVER, MELT] = [45, 240, 180, 300];

/** The weather as it is now, on its way to what it will be. `ground` is how wet and how white it is. */
export function createWeather() {
  const now: Weather = { ...FAIR };
  const from: Weather = { ...FAIR };
  const to: Weather = { ...FAIR };
  const ground = { wet: 0, snow: 0 };
  let [left, whole] = [0, 0];
  return {
    now,
    ground,
    /** `seconds` until it is so; 0 at once, the ground too: whoever comes finds the city as it stands. */
    change(next: Partial<Weather>, seconds = 0) {
      Object.assign(from, now);
      for (const k of KEYS) to[k] = THREE.MathUtils.clamp(next[k] ?? FAIR[k], 0, 1);
      left = whole = seconds;
      if (seconds > 0) return;
      Object.assign(now, to);
      ground.wet = now.snow > 0 ? now.snow * 0.3 : Math.min(1, now.rain * 1.6);
      ground.snow = now.snow > 0 ? Math.min(1, 0.4 + now.snow) : 0;
    },
    /** Returns whether anything of the sky has changed. */
    step(dt: number) {
      const moving = left > 0;
      if (moving) {
        left = Math.max(0, left - dt);
        const k = THREE.MathUtils.smoothstep(1 - left / whole, 0, 1);
        for (const key of KEYS) now[key] = from[key] + (to[key] - from[key]) * k;
      }
      const wet = Math.min(1, now.rain * 1.6 + now.snow * 0.3);
      ground.wet += THREE.MathUtils.clamp(wet - ground.wet, -dt / DRY, (dt / SOAK) * Math.max(now.rain, now.snow));
      const white = now.snow > 0.05 ? Math.min(1, 0.4 + now.snow) : 0;
      ground.snow += THREE.MathUtils.clamp(white - ground.snow, -dt / MELT, (dt / COVER) * now.snow);
      return moving;
    },
  };
}

/** Side of the box around the eye in which it falls, metres. */
const BOX = 34;
const MANY = { low: 1200, mid: 4000, high: 11000 } as const;
const VERTEX = (lamps: boolean) => `attribute vec3 seed;
uniform vec4 air, falling; uniform vec3 sky; uniform float snowing;
${lamps ? 'uniform sampler2D lampLight; uniform vec4 lampBox, lampMiddle;' : ''}
varying vec2 vAt; varying vec4 vTint;
void main() {
  float t = air.w;
  // What falls is the same rain for whoever looks: it does not go with the camera.
  vec3 fall = mix(vec3(falling.z * 5.0, -9.5 - seed.y * 2.0, falling.w * 5.0), vec3(falling.z * 2.2, -1.1 - seed.y * 0.5, falling.w * 2.2), snowing);
  vec3 at = seed * ${BOX}.0 + fall * t;
  at.xz += snowing * vec2(sin(t * 0.9 + seed.x * 40.0), cos(t * 0.7 + seed.z * 40.0)) * 0.35;
  at = mod(at - cameraPosition, ${BOX}.0) - ${BOX}.0 * 0.5 + cameraPosition;
  vec3 seen = (viewMatrix * vec4(at, 1.0)).xyz;
  float far = length(seen);
  vec3 way = mix(normalize((viewMatrix * vec4(fall, 0.0)).xyz), vec3(0.0, 1.0, 0.0), snowing);
  vec3 side = normalize(cross(way, seen / far));
  // Never thinner than a pixel: it grows fainter instead.
  float thin = mix(0.006, 0.013 + 0.012 * seed.x, snowing), wide = max(thin, far * 0.0011);
  seen += side * position.x * wide + mix(way, normalize(cross(side, seen / far)), snowing) * position.y * mix(0.3, wide, snowing);
  vAt = position.xy;
  vec3 light = sky * mix(1.35, 1.25, snowing);
  ${
    lamps
      ? `vec2 uv = (at.xz - lampMiddle.xz) / lampBox.x + 0.5;
  light += texture2D(lampLight, uv).rgb * lampBox.w * mix(0.5, 0.35, snowing) * (1.0 - smoothstep(5.0, 12.0, at.y - lampMiddle.y));`
      : ''
  }
  float much = mix(falling.x, falling.y, snowing);
  // Not in the eye, nor in the cabin around it.
  float here = step(seed.z * 0.999 + 0.001 * seed.x, much) * smoothstep(1.6, 2.6, far) * (1.0 - smoothstep(12.0, 17.0, far));
  vTint = vec4(light, here * mix(0.62, 1.0, snowing) * sqrt(thin / wide));
  gl_Position = vTint.a > 0.002 ? projectionMatrix * vec4(seen, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAGMENT = `varying vec2 vAt; varying vec4 vTint; uniform float snowing;
void main() {
  float soft = mix((1.0 - abs(vAt.x)) * (1.0 - vAt.y * vAt.y), 1.0 - smoothstep(0.3, 1.0, length(vAt)), snowing);
  gl_FragColor = vec4(vTint.rgb, vTint.a * soft);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Drops and flakes around the eye: one draw call each, only while they fall. `sky` is the light they stand in. */
export function createFall(tier: Quality['tier'], lamps: Record<string, THREE.IUniform>, sky: THREE.Color) {
  const count = MANY[tier];
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.PlaneGeometry(2, 2).getAttribute('position'));
  geometry.setIndex([0, 2, 1, 2, 3, 1]);
  let dice = 7;
  const seeds = new Float32Array(count * 3).map(() => (dice = (dice * 48271) % 2147483647) / 2147483647);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
  geometry.instanceCount = count;
  const kind = (snowing: number) => {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { ...airUniforms, ...lamps, sky: { value: sky }, snowing: { value: snowing } },
        vertexShader: VERTEX(tier !== 'low'),
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    mesh.name = snowing ? 'snowfall' : 'rainfall';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1001; // after the sky
    mesh.visible = false;
    return mesh;
  };
  const [rain, snow] = [kind(0), kind(1)];
  return {
    group: new THREE.Group().add(rain, snow),
    show(now: Weather) {
      rain.visible = now.rain > 0.01;
      snow.visible = now.snow > 0.01;
    },
  };
}
