// Smoke, sparks, drops, petals: everything small that flies. One is written when it is born and never again; the graphics
// card works out where it is by now. All kinds together are two draw calls, and none while nothing flies.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { lampUniforms } from './lamps.ts';
import { airUniforms } from './shared.ts';

const LOOKS = ['smoke', 'spark', 'drop', 'glow', 'petal', 'paper'] as const;
export interface Puff {
  look: (typeof LOOKS)[number];
  /** Seconds, the shortest and the longest. */
  life: [number, number];
  /** Radius in metres when it is born and when it goes. */
  size: [number, number];
  colour: THREE.ColorRepresentation;
  /** What the colour turns into; stays when not said. */
  end?: THREE.ColorRepresentation;
  /** 0..1 at its strongest. */
  alpha: number;
  /** Gives light by itself, so many times what white paper gives in the sun; otherwise it is lit by the sky and the lamps. */
  shine?: number;
  /** 1/s: how soon the air takes it along. Smoke 2 to 4, a spark 0.3. */
  drag?: number;
  /** m/s² downwards; less than 0 rises. */
  weight?: number;
  /** Seconds of its way that it is drawn long: sparks and drops. */
  stretch?: number;
}
export interface Kind {
  /**
   * `count` of them from a place, m, at a speed, m/s, that differs by up to `spread` m/s to all sides. Weak devices draw a part
   * of `count`; less than 1 is a chance, so a wheel may ask for 0.3 in every frame.
   */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, spread?: number, count?: number): void;
}
export interface Particles {
  /** Told once by who needs it, at the start; what comes back is kept. */
  kind(puff: Puff): Kind;
}
declare module './feature.ts' {
  interface Services {
    particles: Particles;
  }
}

/** How many of the lit ones and of the shining ones may fly at once; then the oldest go. */
const MANY: Record<Tier, number> = { low: 500, mid: 1500, high: 5000 };
const KINDS = 48;

const VERTEX = `attribute vec4 from, way; attribute vec2 which;
uniform float now; uniform vec4 falling, shape[${KINDS}], colour[${KINDS}], ending[${KINDS}]; uniform vec3 sky, warmth;
uniform sampler2D lampLight; uniform vec4 lampBox, lampMiddle;
varying vec2 vAt; varying vec4 vTint; varying vec3 vLook;
void main() {
  int k = int(which.x);
  float dice = which.y, t = now - from.w, part = t / way.w;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (part >= 1.0) return;
  vec4 form = shape[k];
  // It gives way to the air until it goes with the wind, and falls no faster than the air lets it.
  vec3 end = vec3(falling.z * 5.0, -form.w / form.z, falling.w * 5.0);
  float left = exp(-form.z * t);
  vec3 at = from.xyz + end * t + (way.xyz - end) * (1.0 - left) / form.z;
  vec3 seen = (viewMatrix * vec4(at, 1.0)).xyz;
  float far = length(seen), size = mix(form.x, form.y, part * (2.0 - part)) * (0.7 + 0.6 * dice);
  // Never thinner than a pixel: it grows fainter instead.
  float wide = max(size, far * 0.0011), look = floor(ending[k].w), stretch = fract(ending[k].w) * 2.0;
  float angle = dice * 6.2831853 + (dice - 0.5) * t * 1.6;
  vec3 up = vec3(-sin(angle), cos(angle), 0.0), side = vec3(cos(angle), sin(angle), 0.0);
  float tall = wide;
  if (stretch > 0.0) {
    vec3 going = (viewMatrix * vec4(end + (way.xyz - end) * left, 0.0)).xyz;
    float fast = max(length(going), 0.001);
    up = going / fast;
    side = normalize(cross(up, seen / far));
    tall += fast * stretch * 0.5;
  } else if (look > 3.5) {
    // Leaves and paper turn over as they come down.
    side *= cos(t * (3.0 + 4.0 * dice) + angle);
    up *= 0.6 + 0.4 * sin(t * (2.0 + 3.0 * dice));
  }
  vec3 off = side * position.x * wide + up * position.y * tall;
  seen += off;
  // How high over the place it was born at: a cloud thins out towards the ground instead of being cut by it.
  vAt = position.xy; vLook = vec3(look, dice, at.y - from.y + (vec4(off, 0.0) * viewMatrix).y);
  vec3 tint = mix(colour[k].rgb, ending[k].rgb, part);
  float much = colour[k].a * (size / wide) * (1.0 - smoothstep(0.45, 1.0, part));
  #ifndef SHINE
    vec3 light = sky * 1.1 + warmth * 0.4;
    light += texture2D(lampLight, (at.xz - lampMiddle.xz) / lampBox.x + 0.5).rgb * lampBox.w * 0.5
      * (1.0 - smoothstep(5.0, 12.0, at.y - lampMiddle.y));
    tint *= light;
    // A cloud is not there at once, and one does not look out of its inside.
    if (look < 0.5) much *= smoothstep(0.0, 0.1, part) * smoothstep(size * 0.5 + 0.3, size + 1.2, far);
  #endif
  vTint = vec4(tint, much);
  gl_Position = projectionMatrix * vec4(seen, 1.0);
}`;
const FRAGMENT = `varying vec2 vAt; varying vec4 vTint; varying vec3 vLook; uniform sampler2D clouds;
void main() {
  float r = length(vAt), soft;
  if (vLook.x < 0.5) soft = texture2D(clouds, (vAt * 0.5 + 0.5 + floor(vec2(fract(vLook.y * 7.0), fract(vLook.y * 3.0)) * 2.0)) * 0.5).r * smoothstep(-0.05, 0.45, vLook.z);
  else if (vLook.x < 2.5) soft = (1.0 - vAt.x * vAt.x) * (1.0 - vAt.y * vAt.y);
  else if (vLook.x < 3.5) soft = exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r));
  else if (vLook.x < 4.5) soft = 1.0 - smoothstep(0.86, 1.0, length(vec2(vAt.x * (1.5 - 0.5 * vAt.y), vAt.y)));
  else soft = step(abs(vAt.x), 0.6);
  gl_FragColor = vec4(vTint.rgb, vTint.a * soft);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Four clouds in one small picture, made here: nothing to load. */
function clouds() {
  const side = 128;
  const half = side / 2;
  const dice = (x: number, y: number) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - i, y - j].map((f) => f * f * (3 - 2 * f));
    const row = (n: number) => dice(i, n) + (dice(i + 1, n) - dice(i, n)) * u;
    return row(j) + (row(j + 1) - row(j)) * v;
  };
  const data = new Uint8Array(side * side);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const r = Math.hypot((x % half) - half / 2 + 0.5, (y % half) - half / 2 + 0.5) / (half / 2);
      const own = Math.floor(x / half) * 31 + Math.floor(y / half) * 57;
      const heap = [6, 12, 24].reduce(
        (sum, f, n) => sum + noise((x / half) * f + own, (y / half) * f + own) / 2 ** (n + 1),
        0,
      );
      data[y * side + x] = 255 * THREE.MathUtils.smoothstep(heap * 1.15 + 0.25 - r, 0, 0.62) * (r < 1 ? 1 : 0);
    }
  const map = new THREE.DataTexture(data, side, side, THREE.RedFormat);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** `light` is what the lit ones stand in: the colour of the sky and of the sun; `much` how much of all is drawn. */
export function createParticles(
  scene: THREE.Object3D,
  tier: Tier,
  light: { sky: THREE.Color; warmth: THREE.Color },
  much: () => number,
) {
  const now = { value: 0 };
  const rows = () => ({ value: Array.from({ length: KINDS }, () => new THREE.Vector4()) });
  const [shape, colour, ending] = [rows(), rows(), rows()];
  const map = { value: null as THREE.Texture | null };
  const count = MANY[tier];
  let kinds = 0;

  function sheet(shining: boolean) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.PlaneGeometry(2, 2).getAttribute('position'));
    geometry.setIndex([0, 2, 1, 2, 3, 1]);
    const [from, way, which] = [4, 4, 2].map((size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
      return a.setUsage(THREE.DynamicDrawUsage);
    });
    geometry.setAttribute('from', from).setAttribute('way', way).setAttribute('which', which);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          ...lampUniforms,
          falling: airUniforms.falling,
          now,
          shape,
          colour,
          ending,
          clouds: map,
          sky: { value: light.sky },
          warmth: { value: light.warmth },
        },
        defines: shining ? { SHINE: '' } : {},
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        blending: shining ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    mesh.name = shining ? 'sparks' : 'smoke';
    mesh.frustumCulled = false;
    mesh.renderOrder = shining ? 1003 : 1002; // after the sky and the rain
    mesh.visible = false;
    scene.add(mesh);
    let next = 0;
    let until = 0;
    return {
      born(kind: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
        from.setXYZW(next, x, y, z, now.value);
        way.setXYZW(next, vx, vy, vz, life);
        which.setXY(next, kind, Math.random());
        for (const a of [from, way, which]) {
          a.addUpdateRange(next * a.itemSize, a.itemSize);
          a.needsUpdate = true;
        }
        geometry.instanceCount = Math.max(geometry.instanceCount, next + 1);
        next = (next + 1) % count;
        until = Math.max(until, now.value + life);
        mesh.visible = true;
      },
      rest() {
        if (!mesh.visible || now.value < until) return;
        mesh.visible = false;
        geometry.instanceCount = next = 0;
      },
    };
  }
  const [lit, shining] = [sheet(false), sheet(true)];
  const around = () => Math.random() * 2 - 1;

  return {
    kind(p: Puff): Kind {
      if (kinds === KINDS) throw new Error(`more than ${KINDS} kinds of particles`);
      const k = kinds++;
      const [a, b] = [new THREE.Color(p.colour), new THREE.Color(p.end ?? p.colour)].map((c) =>
        c.multiplyScalar(p.shine ?? 1),
      );
      shape.value[k].set(...p.size, Math.max(p.drag ?? 0, 0.05), p.weight ?? 0);
      colour.value[k].set(a.r, a.g, a.b, p.alpha);
      ending.value[k].set(b.r, b.g, b.b, LOOKS.indexOf(p.look) + Math.min(p.stretch ?? 0, 1.9) / 2);
      if (p.look === 'smoke') map.value ??= clouds();
      const mine = p.shine ? shining : lit;
      const [short, long] = p.life;
      return {
        emit(x, y, z, vx, vy, vz, spread = 0, n = 1) {
          for (let i = Math.floor(n * much() + Math.random()); i > 0; i--)
            mine.born(
              k,
              short + (long - short) * Math.random(),
              x,
              y,
              z,
              vx + around() * spread,
              vy + around() * spread,
              vz + around() * spread,
            );
        },
      };
    },
    /** Before every frame. */
    step(dt: number) {
      now.value += dt;
      lit.rest();
      shining.rest();
    },
  };
}
