// What the first scene makes of the city's light on the strong tiers, between the city and the film: the sun's rays
// between the trees, the street that mirrors the evening, and what lies far a little soft, as a camera sees it.
import * as THREE from 'three';
import type { Look } from '../engine/fx.ts';
import { type Lens, WHOLE } from '../engine/picture.ts';
import { FLYING, type Phase } from '../scene/index.ts';

/** How much of the scene's light there is, `since` seconds into a phase: gone a little before the flight is over. */
export const share = (phase: Phase, since: number) =>
  phase === 'driving' ? 0 : phase === 'flying' ? 1 - THREE.MathUtils.smoothstep(since, 0, FLYING * 0.85) : 1;

/** How much sun there is for beams, by its height: once it is down, the shadows they are asked from are the moon's. */
export const up = (height: number) => THREE.MathUtils.smoothstep(height, -0.02, 0.07);

/** How much of each effect there is: 1 is all of it, the stronger looks go over it; 0 costs nothing but a test. */
export interface Amounts {
  rays: number;
  depth: number;
  mirror: number;
  glow: number;
}
/** What each look of an effect is, in the words of the shaders below. */
export const LOOKS = {
  // a: beams between the crowns, in thin haze; b: the whole street in golden dust; c: few beams, hard and long.
  rays: {
    a: { thick: 0.022, high: 40, spread: 0.7, fans: 0.75, strong: 1 },
    b: { thick: 0.05, high: 14, spread: 0.8, fans: 0.15, strong: 1.5 },
    c: { thick: 0.022, high: 70, spread: 0.85, fans: 1, strong: 1.9 },
  },
  // a: only what is far; b: as through a portrait lens, the fence at one's elbow soft too; c: only what is near.
  depth: { a: { far: 0.55, near: 0, wide: 3.5 }, b: { far: 1, near: 1, wide: 8 }, c: { far: 0, near: 1, wide: 5 } },
  // `wet` is how much water there is, and with it how wide the pools are; those mirror fully. `film` is how much of a mirror
  // the damp asphalt between them is, 0 to 1. a: just watered, all of it a film; b: pools after a shower; c: damp.
  mirror: { a: { wet: 0.33, film: 0.86 }, b: { wet: 0.9, film: 0.6 }, c: { wet: 0.25, film: 0.16 } },
  // How strongly what shines glows, and how far the colours go to those of film: a: an evening, b: a painting, c: as it is.
  glow: { a: { shine: 1.9, film: 1 }, b: { shine: 5, film: 2.4 }, c: { shine: 1.4, film: 0 } },
} satisfies { [K in keyof Amounts]: Record<Look, unknown> };

const PLACE = `uniform sampler2D depth; uniform mat4 back, world;
vec3 placeAt(vec2 uv, float d) { vec4 p = back * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
vec3 place(vec2 uv) { return placeAt(uv, textureLod(depth, uv, 0.0).r); }
float dice(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Metres of air in front of the eye that are looked through for the rays. */
const REACH = 150;
/** How much of the sun reaches the haze along each ray of the eye: the city's own shadow map, asked in the air. */
const RAYS = `varying vec2 vUv;
uniform highp sampler2DShadow shade; uniform mat4 sunNear, sunFar; uniform float split, seconds, fans, thick, high, spread, floorAt; uniform vec3 toSun;
${PLACE}
float lit(vec3 at, float z) {
  vec4 p = (z < split ? sunNear : sunFar) * vec4(at, 1.0);
  return p.z > 1.0 ? 1.0 : texture(shade, vec3(p.xy, p.z - 0.0005));
}
float line(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float wave(float x) { float i = floor(x), f = x - i; return mix(line(i), line(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  vec3 at = place(vUv), way = normalize(at), ray = (world * vec4(way, 0.0)).xyz, eye = world[3].xyz;
  float far = min(length(at), ${REACH}.0), sum = 0.0, all = 0.0, before = 0.0;
  float turn = dice(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    float part = (float(i) + turn) / float(STEPS), t = far * part * sqrt(part);
    vec3 here = eye + ray * t;
    float air = exp(-max(here.y - floorAt, 0.0) / high - t * thick) * (t - before);
    sum += lit(here, -way.z * t) * air; all += air;
    before = t;
  }
  float to = max(dot(ray, toSun), 0.0);
  // Everything one looks at along a line through the sun lies in one plane with it: beams are a fan round the sun.
  vec3 side = normalize(cross(toSun, vec3(0.0, 1.0, 0.0)) + vec3(1e-6, 0.0, 0.0)), top = cross(side, toSun);
  float turnOf = atan(dot(ray, top), dot(ray, side));
  float fan = wave(turnOf * 7.0 + seconds * 0.03) * 0.6 + wave(turnOf * 19.0 - seconds * 0.05) * 0.4;
  gl_FragColor = vec4(all * thick * (spread + (1.0 - spread) * to * to) * mix(1.0, smoothstep(0.2, 0.85, fan) * 1.9, fans),
    sum / max(all, 1e-4), 0.0, 1.0);
}`;

/** How far out of focus a point is, 0 to 1. What the place is known by stays sharp, however far. */
const FOCUS = `uniform vec3 focus, sight; // focus: far, near, and how wide the blur is
float blurAt(vec3 at) {
  float far = length(at);
  vec3 stands = (world * vec4(at, 1.0)).xyz;
  float known = 1.0 - smoothstep(60.0, 90.0, distance(stands.xz, sight.xy));
  return max(focus.x * smoothstep(40.0, 420.0, far) * (1.0 - known), focus.y * (1.0 - smoothstep(2.0, 5.5, far)));
}`;
/**
 * The picture through an open lens, at half its size: a disc of looks, each as wide as its own blur. The sky itself stays
 * sharp, or every star becomes a flower of the disc's own looks: there it holds only what stands before the sky and runs
 * out over it, and in alpha how much of the disc that is.
 */
const SOFT = `varying vec2 vUv;
uniform sampler2D map; uniform vec2 one;
${PLACE}
${FOCUS}
void main() {
  float d = textureLod(depth, vUv, 0.0).r, sky = step(1.0, d), mine = blurAt(placeAt(vUv, d)), all = 1.0, held = 1.0 - sky;
  vec3 sum = min(textureLod(map, vUv, 0.0).rgb, vec3(12.0)) * held;
  if (mine > 0.02 || focus.y > 0.0)
    for (int i = 0; i < 18; i++) {
      float r = sqrt((float(i) + 0.5) / 18.0), a = float(i) * 2.3999632;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r * focus.z * one;
      float there = textureLod(depth, uv, 0.0).r;
      // A sharp thing does not run out over the soft one behind it.
      float k = smoothstep(r - 0.35, r, blurAt(placeAt(uv, there))), own = k * (1.0 - sky * step(1.0, there));
      sum += min(textureLod(map, uv, 0.0).rgb, vec3(12.0)) * own; held += own; all += k;
    }
  gl_FragColor = vec4(sum, held) / all;
}`;

const ALL = `varying vec2 vUv;
uniform sampler2D map, soft, rays; uniform vec2 one, clear; uniform float film; uniform vec4 much; uniform vec3 warmth; uniform mat4 forth;
${PLACE}
${FOCUS}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i), dice(i + vec2(1.0, 0.0)), f.x), mix(dice(i + vec2(0.0, 1.0)), dice(i + 1.0), f.x), f.y);
}
// What a ray from the street meets on the screen; without a hit it is what lies at its far end, the sky or the skyline.
vec3 mirrored(vec3 from, vec3 way, float rough) {
  vec2 uv = vUv; float t = 0.3, before = 0.0; bool hit = false;
  for (int i = 0; i < 34; i++) {
    vec3 at = from + way * t;
    vec4 p = forth * vec4(at, 1.0);
    uv = p.xy / p.w * 0.5 + 0.5;
    if (uv.y > 1.0 || abs(uv.x - 0.5) > 0.5) break;
    float behind = place(uv).z - at.z;
    if (behind > 0.0 && behind < 0.4 + 0.45 * t) { hit = true; break; }
    before = t; t *= 1.24;
  }
  if (hit) for (int i = 0; i < 4; i++) {
    float mid = 0.5 * (before + t);
    vec3 at = from + way * mid;
    vec4 p = forth * vec4(at, 1.0);
    vec2 half2 = p.xy / p.w * 0.5 + 0.5;
    if (place(half2).z > at.z) { t = mid; uv = half2; } else before = mid;
  }
  // On what is only damp the picture runs down.
  vec3 sum = vec3(0.0); float turn = dice(gl_FragCoord.xy) - 0.5;
  for (int i = 0; i < 8; i++) {
    float far = (float(i) + 0.5 + turn) / 8.0 - 0.5;
    vec2 off = vec2(0.12 * turn * far, far) * (0.004 + 0.05 * rough);
    sum += min(textureLod(map, clamp(uv + off, 0.002, 0.998), 0.0).rgb, vec3(12.0));
  }
  return sum / 8.0;
}
void main() {
  vec4 seen = textureLod(map, vUv, 0.0);
  float d = textureLod(depth, vUv, 0.0).r;
  vec3 light = seen.rgb, at = placeAt(vUv, d);
  // What is only damp says up to 0.35 of itself (engine/shared.ts), standing water more.
  float water = 1.0 - clamp(seen.a, 0.0, 1.0), pool = smoothstep(0.355, 0.42, water);
  float wet = mix(film, 1.0, pool) * smoothstep(0.0, 0.05, water) * much.z;
  // The ground's one material covers the kerb and the path too. They are paler than asphalt, and dry sooner.
  wet *= 1.0 - smoothstep(0.16, 0.3, dot(light, vec3(0.2126, 0.7152, 0.0722)) - 0.012 * length(at));
  if (wet > 0.01 && d < 1.0) {
    vec3 way = normalize(at), stands = (world * vec4(at, 1.0)).xyz;
    // Water is never quite flat: the picture in it stands in streaks.
    vec2 wave = vec2(noise(stands.xz * 7.0), noise(stands.zx * 7.0 + 9.0)) - 0.5;
    // The street rises and falls: a level mirror would show it itself. The nearer of two neighbours is on the same ground.
    vec2 off = one * vec2(2.0, 1.0);
    vec3 r = place(vUv + vec2(off.x, 0.0)) - at, l = at - place(vUv - vec2(off.x, 0.0));
    vec3 u = place(vUv + vec2(0.0, off.y)) - at, b = at - place(vUv - vec2(0.0, off.y));
    vec3 level = (vec4(0.0, 1.0, 0.0, 0.0) * world).xyz;
    vec3 across = cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b);
    float size = length(across);
    vec3 up = size > 1e-9 ? across / size : level;
    up = mix(level, up, smoothstep(0.985, 0.995, dot(up, level)));
    up = normalize(up + (vec4(wave.x * 0.007, 0.0, wave.y * 0.007, 0.0) * world).xyz);
    vec3 to = reflect(way, up);
    float edge = pow(1.0 - max(dot(-way, up), 0.0), 5.0);
    // Standing water is dark but for what it mirrors; the city has put a blurred sky into it.
    light *= 1.0 - 0.75 * pool * much.z;
    light = mix(light, mirrored(at + up * 0.0015 * length(at), to, 1.0 - pool), wet * (0.04 + 0.96 * edge));
  }
  if (much.y > 0.0) {
    vec4 blurred = texture2D(soft, vUv);
    light = mix(light, blurred.rgb + light * (1.0 - blurred.a), smoothstep(0.0, 0.35, blurAt(at)));
  }
  if (much.x > 0.0) {
    vec2 haze = vec2(0.0);
    for (int i = 0; i < 16; i++) haze += texture2D(rays, vUv + (vec2(i & 3, i >> 2) - 1.5) * one).rg / 16.0;
    // The eye sees beams by the dark between them: the difference is drawn stronger than it is.
    light += warmth * haze.r * smoothstep(clear.x, clear.y, haze.g) * much.x * (d < 1.0 ? 1.0 : 0.45);
  }
  if (much.w > 0.0) {
    // The colours of an evening on film: a little more between dark and bright, and between one colour and another.
    float grey = dot(light, vec3(0.2126, 0.7152, 0.0722));
    vec3 deep = mix(vec3(grey), light, 1.18) * pow(max(grey, 1e-4) / 0.42, 0.16);
    light = mix(light, max(deep, 0.0), much.w);
  }
  gl_FragColor = vec4(light, 1.0);
}`;

/** The sun with its two shadow maps, as three's SunLight has them. */
interface Sun {
  shadow: {
    map: { depthTexture: THREE.Texture | null } | null;
    getMatrix?(i: number): THREE.Matrix4;
    _cascadeData?: THREE.Vector4[];
  };
}

export function createLens(
  sun: unknown,
  air: { toSun: THREE.Vector3; warmth: THREE.Color },
  looks: Record<keyof Amounts, Look>,
  steps = 28,
) {
  const small = (format: THREE.PixelFormat) =>
    new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format, depthBuffer: false });
  const [rays, soft, out] = [small(THREE.RGFormat), small(THREE.RGBAFormat), small(THREE.RGBAFormat)];
  const own = {
    depth: { value: null as THREE.Texture | null },
    back: { value: new THREE.Matrix4() },
    world: { value: new THREE.Matrix4() },
    map: { value: null as THREE.Texture | null },
    one: { value: new THREE.Vector2() },
    focus: { value: new THREE.Vector3() },
    sight: { value: new THREE.Vector3() },
  };
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines = {}) =>
    new THREE.ShaderMaterial({
      ...{ vertexShader: WHOLE, fragmentShader, defines, uniforms: { ...own, ...uniforms } },
      ...{ blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false },
    });
  const { thick, high, spread, fans } = LOOKS.rays[looks.rays];
  const through = pass(
    RAYS,
    {
      ...{
        shade: { value: null },
        split: { value: 0 },
        floorAt: { value: 0 },
        seconds: { value: 0 },
        fans: { value: fans },
      },
      ...{ sunNear: { value: new THREE.Matrix4() }, sunFar: { value: new THREE.Matrix4() } },
      ...{ thick: { value: thick }, high: { value: high }, spread: { value: spread }, toSun: { value: air.toSun } },
    },
    { STEPS: steps },
  );
  const blur = pass(SOFT, {});
  const much = new THREE.Vector4();
  const all = pass(ALL, {
    ...{ soft: { value: soft.texture }, rays: { value: rays.texture }, much: { value: much } },
    ...{ warmth: { value: air.warmth }, forth: { value: new THREE.Matrix4() } },
    clear: { value: new THREE.Vector2(0.75, 1) },
    film: { value: LOOKS.mirror[looks.mirror].film },
  });
  const { shadow } = sun as Sun;
  const size = new THREE.Vector2();
  const lens = {
    glow: 1,
    /** Moves the beams, slowly. */
    seconds: through.uniforms.seconds as { value: number },
    amounts: { rays: 0, depth: 0, mirror: 0, glow: 0 } as Amounts,
    /** The place's own sight, x and z, and the height of its ground. */
    at(x: number, z: number, y: number) {
      own.sight.value.set(x, z, 0);
      through.uniforms.floorAt.value = y;
    },
    through(city, draw, camera) {
      const { amounts: a } = lens;
      const { width, height } = city;
      if (size.x !== width || size.y !== height) {
        size.set(width, height);
        out.setSize(width, height);
        for (const t of [rays, soft]) t.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
        own.one.value.set(1 / width, 1 / height).multiplyScalar(2);
      }
      own.depth.value = city.depthTexture;
      own.map.value = city.texture;
      own.back.value.copy(camera.projectionMatrixInverse);
      own.world.value.copy(camera.matrixWorld);
      all.uniforms.forth.value.copy(camera.projectionMatrix);
      const map = shadow.map?.depthTexture;
      const { far, near, wide } = LOOKS.depth[looks.depth];
      own.focus.value.set(far * a.depth, near * a.depth, wide);
      much.set(map && shadow.getMatrix ? a.rays : 0, a.depth, a.mirror, a.glow);
      if (much.x > 0) {
        const u = through.uniforms;
        u.shade.value = map;
        u.sunNear.value.copy(shadow.getMatrix!(0));
        u.sunFar.value.copy(shadow.getMatrix!(1));
        u.split.value = shadow._cascadeData?.[0].y ?? 60;
        draw(through, rays);
      }
      if (a.depth > 0) draw(blur, soft);
      draw(all, out);
      return out;
    },
    dispose() {
      for (const t of [rays, soft, out, through, blur, all]) t.dispose();
    },
  } satisfies Lens & Record<string, unknown>;
  return lens;
}
