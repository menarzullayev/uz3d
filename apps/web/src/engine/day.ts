// The time of day: one clock for the whole city, and the sun, moon, sky and haze that belong to an hour.
import * as THREE from 'three';
import type { Quality } from './stage.ts';

/** A day of the city lasts so many real minutes; three quarters of it are the hours from 6 to 20. */
const DAY = 72;
const LIGHT = 0.75;
const [DAWN, DUSK] = [6, 20];

/** The city's hour, 0 to 24, at a moment of the server's clock in Unix ms: the same for everybody. */
export function hourAt(ms: number) {
  const p = (ms / 60_000 / DAY) % 1;
  if (p < LIGHT) return DAWN + (p / LIGHT) * (DUSK - DAWN);
  return (DUSK + ((p - LIGHT) / (1 - LIGHT)) * (24 - DUSK + DAWN)) % 24;
}

const [LAT, TILT] = [41.3, 8].map(THREE.MathUtils.degToRad);
/** Unit vector to the sun over Tashkent on a day in April: x east, y up, z south. */
export function sunAt(hour: number, to = new THREE.Vector3()) {
  const a = ((hour - 12.5) / 12) * Math.PI;
  const south = Math.sin(LAT) * Math.cos(TILT) * Math.cos(a) - Math.cos(LAT) * Math.sin(TILT);
  return to.set(
    -Math.cos(TILT) * Math.sin(a),
    Math.sin(LAT) * Math.sin(TILT) + Math.cos(LAT) * Math.cos(TILT) * Math.cos(a),
    south,
  );
}

type RGB = readonly [number, number, number];
interface Look {
  /** Sky over the roofs, which is the haze too; straight above; light from the sky and from the ground. */
  horizon: RGB;
  zenith: RGB;
  above: RGB;
  below: RGB;
  glow: number;
}
/** By the height of the sun (y of its vector); between two of them everything is mixed. */
const LOOKS: [number, Look][] = [
  [
    -0.2,
    {
      horizon: [0.03, 0.045, 0.1],
      zenith: [0.004, 0.008, 0.03],
      above: [0.4, 0.5, 0.9],
      below: [0.3, 0.27, 0.26],
      glow: 0.75,
    },
  ],
  [
    -0.05,
    {
      horizon: [0.3, 0.2, 0.26],
      zenith: [0.03, 0.05, 0.16],
      above: [0.55, 0.52, 0.8],
      below: [0.32, 0.27, 0.26],
      glow: 0.95,
    },
  ],
  [
    0.06,
    {
      horizon: [0.92, 0.55, 0.34],
      zenith: [0.16, 0.25, 0.5],
      above: [0.8, 0.7, 0.75],
      below: [0.38, 0.32, 0.27],
      glow: 1.35,
    },
  ],
  [
    0.3,
    {
      horizon: [0.76, 0.78, 0.78],
      zenith: [0.2, 0.4, 0.74],
      above: [0.77, 0.83, 0.95],
      below: [0.36, 0.32, 0.27],
      glow: 1.6,
    },
  ],
  [
    0.55,
    {
      horizon: [0.66, 0.78, 0.88],
      zenith: [0.2, 0.42, 0.78],
      above: [0.75, 0.85, 1],
      below: [0.35, 0.32, 0.27],
      glow: 1.6,
    },
  ],
];
const mix = (a: RGB, b: RGB, k: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
export function lookAt(height: number): Look {
  const above = LOOKS.findIndex(([y]) => height <= y);
  const i = above < 0 ? LOOKS.length - 1 : Math.max(above, 1);
  const [[y0, a], [y1, b]] = [LOOKS[i - 1], LOOKS[i]];
  const k = THREE.MathUtils.clamp((height - y0) / (y1 - y0), 0, 1);
  return {
    horizon: mix(a.horizon, b.horizon, k),
    zenith: mix(a.zenith, b.zenith, k),
    above: mix(a.above, b.above, k),
    below: mix(a.below, b.below, k),
    glow: a.glow + (b.glow - a.glow) * k,
  };
}

/** Lower than this the shadows would be endless, so sun and moon light from here and fade instead. */
const LOWEST = 0.16;
/** The hour of everything that has no clock: the garage, the measurements, the reflections in the paint. */
export const NOON = 10.5;

export type Day = ReturnType<typeof createDay>;
export function createDay(scene: THREE.Scene, quality: Quality) {
  const fog = new THREE.Fog(0, quality.far * 0.35, quality.far);
  scene.fog = fog;
  const sky = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  const toSun = new THREE.Vector3();
  const toMoon = new THREE.Vector3();
  const uniforms = {
    toSun: { value: toSun },
    toMoon: { value: toMoon },
    horizon: { value: new THREE.Color() },
    zenith: { value: new THREE.Color() },
    warmth: { value: new THREE.Color() },
    dark: { value: 0 },
    drift: { value: 0 },
  };
  // One triangle over the whole picture, at the greatest depth and drawn last: only what the city leaves free costs.
  const dome = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    ),
    new THREE.ShaderMaterial({
      uniforms,
      defines: quality.tier === 'low' ? {} : { CLOUDS: '' },
      depthWrite: false,
      toneMapped: false,
      vertexShader: `varying vec3 vRay;
        void main() {
          vec4 seen = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
          vRay = (inverse(viewMatrix) * vec4(seen.xyz / seen.w, 0.0)).xyz;
          gl_Position = vec4(position.xy, 1.0, 1.0);
        }`,
      fragmentShader: `varying vec3 vRay;
        uniform vec3 toSun, toMoon, horizon, zenith, warmth;
        uniform float dark, drift;
        float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(vec3(i, 0.0)), hash(vec3(i + vec2(1.0, 0.0), 0.0)), f.x),
            mix(hash(vec3(i + vec2(0.0, 1.0), 0.0)), hash(vec3(i + 1.0, 0.0)), f.x), f.y);
        }
        void main() {
          vec3 ray = normalize(vRay);
          float up = max(ray.y, 0.0);
          vec3 colour = mix(horizon, zenith, 1.0 - exp(-3.2 * up));
          float near = max(dot(ray, toSun), 0.0);
          float wide = near * near * near;
          colour += warmth * 0.22 * wide * wide * (1.0 - up);
          // Whatever only a part of the sky or of the day needs stands behind a condition: a cheap phone feels it.
          if (near > 0.95) colour += warmth * (0.5 * (1.0 - up) * pow(near, 90.0) + 9.0 * smoothstep(0.99985, 0.9999, near));
          if (dark > 0.0) {
            // Stars: one cell of the sky in some hundred holds one, each with a brightness of its own.
            vec3 grid = ray * 150.0;
            float star = hash(floor(grid));
            colour += dark * smoothstep(0.02, 0.3, up) * step(0.992, star) * (star - 0.992) * 110.0
              * (1.0 - smoothstep(0.0, 0.4, length(fract(grid) - 0.5)));
            // The moon, a little larger than life, has its seas.
            float disc = smoothstep(0.99980, 0.99988, dot(ray, toMoon));
            if (disc > 0.0) colour = mix(colour, vec3(0.85, 0.87, 0.8) * (0.72 + 0.28 * noise(ray.xy * 420.0)), disc * dark);
          }
          #ifdef CLOUDS
            vec2 at = ray.xz / (up + 0.18) * 1.6 + drift;
            float cloud = noise(at) * 0.5 + noise(at * 2.1) * 0.25 + noise(at * 4.3) * 0.125 + noise(at * 8.7) * 0.0625;
            cloud = smoothstep(0.47, 0.8, cloud) * smoothstep(0.0, 0.16, up);
            colour = mix(colour, mix(horizon * 1.12 + warmth * 0.12 * pow(near, 3.0), zenith * 2.0, dark), cloud * 0.75);
          #endif
          gl_FragColor = vec4(colour, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = 1000;
  scene.add(sky, sun, sun.target, dome);

  const day = {
    /** The city's hour, 0 to 24. */
    hour: NOON,
    /** 0 by day, 1 at night. The same object for ever, so that a shader may hold it as its uniform. */
    dark: uniforms.dark as { value: number },
    sky,
    sun,
    /** Where the light comes from, unit vector: the sun, or the moon at night. Never lower than about nine degrees. */
    toLight: new THREE.Vector3(),
    /** Materials with a picture of the day's sky in them (`envMap`): they grow dark with it. */
    mirrors: new Set<{ envMapIntensity: number }>(),
    /** `ms` is the moment itself: the clouds go on over midnight. */
    set(hour: number, ms = 0) {
      day.hour = hour;
      sunAt(hour, toSun);
      sunAt((hour + 12) % 24, toMoon);
      const { horizon, zenith, above, below, glow } = lookAt(toSun.y);
      const { smoothstep } = THREE.MathUtils;
      const dark = 1 - smoothstep(toSun.y, -0.14, 0.1);
      uniforms.dark.value = dark;
      uniforms.horizon.value.setRGB(...horizon);
      uniforms.zenith.value.setRGB(...zenith);
      uniforms.drift.value = (ms / 60_000 / 11) % 4096;
      fog.color.setRGB(...horizon);
      sky.color.setRGB(...above);
      sky.groundColor.setRGB(...below);
      sky.intensity = glow;
      const isSun = toSun.y > -0.03;
      day.toLight.copy(isSun ? toSun : toMoon);
      day.toLight.y = Math.max(day.toLight.y, LOWEST);
      day.toLight.normalize();
      const low = smoothstep(toSun.y, 0, 0.45);
      const warmth = uniforms.warmth.value.setRGB(...mix([1, 0.42, 0.16], [1, 0.95, 0.85], low));
      if (isSun) {
        sun.color.copy(warmth);
        sun.intensity = 3.2 * smoothstep(toSun.y, -0.03, 0.3);
      } else {
        sun.color.setRGB(0.6, 0.72, 1);
        sun.intensity = 0.5 * smoothstep(-toSun.y, 0.03, 0.25);
      }
      warmth.multiplyScalar(smoothstep(toSun.y, -0.2, 0.02));
      for (const m of day.mirrors) m.envMapIntensity = 1 - 0.93 * dark;
    },
  };
  day.set(NOON);
  return day;
}
