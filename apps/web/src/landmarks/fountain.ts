// The dancing fountain on Tashkent City's lake (W1). Every quarter of an hour of the day, by the clock everybody
// shares, three minutes of water that moves with a doira and a tune of its own, lit from below after dusk. The jets are
// ribbons bent in the shader, all of them one draw call with their shine on the lake; the city's particles add only the
// drops that leave their tops and the mist at their feet. It rests while the fireworks are in the sky.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Look } from '../engine/fx.ts';
import type { Kind } from '../engine/particles.ts';

export const SITE = { x: -2589, y: -1.52, z: -533 };
/** The lake's face slopes a little here (measured): its height at a point counted from the middle. */
const surface = (x: number, z: number) => SITE.y + 0.0035 * x + 0.0135 * z;
/** Seconds of one beat of the tune (96 to the minute), and how many beats one figure of the water lasts. */
export const BEAT = 0.625;
const FIGURE = 32;
const G = 9.81;
/** Pieces one ribbon is bent from. */
const PIECES = 22;

interface Nozzle {
  ring: 'centre' | 'inner' | 'outer';
  /** From the middle, m. */
  x: number;
  z: number;
  /** Half the jet's width where it leaves the water, m. */
  wide: number;
}

const circle = (ring: Nozzle['ring'], count: number, radius: number, wide: number): Nozzle[] =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return { ring, x: Math.sin(a) * radius, z: Math.cos(a) * radius, wide };
  });

/** The great column in the middle is a bundle of five; twelve round it and twenty-four round those. */
export const NOZZLES: Nozzle[] = [
  { ring: 'centre', x: 0, z: 0, wide: 0.8 },
  ...circle('centre', 4, 0.8, 0.45),
  ...circle('inner', 12, 9, 0.26),
  ...circle('outer', 24, 19, 0.2),
];

/** A nozzle's part in a figure: up, away from the middle and round the ring, m/s. */
type Pose = [up: number, out: number, along: number];

/** The dance: 0 a wave round the ring, 1 a braid of crossing arches, 2 a flower that opens, 3 a splash that runs round. */
function pose(n: Nozzle, i: number, part: number, beat: number): Pose {
  const round = Math.atan2(n.x, n.z);
  // Neighbours lean the two ways, so their arches cross.
  const swing = i % 2 ? 1 : -1;
  if (part === 0) {
    const up = {
      centre: 30 + 1.5 * Math.sin((beat * Math.PI) / 8),
      inner: 11,
      outer: 12 + 5 * Math.sin((beat * Math.PI) / 4 - round * 2),
    }[n.ring];
    return [up, n.ring === 'outer' ? -1.5 : 0, 0];
  }
  if (part === 1) {
    const up = { centre: 31, inner: 8, outer: 13 + 2 * Math.sin((beat * Math.PI) / 2) }[n.ring];
    return n.ring === 'outer' ? [up, -1, swing * 4.5] : [up, 0, 0];
  }
  if (part === 2) {
    const open = 0.5 - 0.5 * Math.cos((beat * Math.PI) / 4);
    const out = { centre: 0, inner: 1 + 3 * open, outer: -(1 + 3 * open) }[n.ring];
    return [{ centre: 30, inner: 16, outer: 9 }[n.ring], out, 0];
  }
  const near = (way: number) => Math.max(0, Math.cos(round - (way * beat * Math.PI) / 4)) ** 6;
  return [{ centre: 31, inner: 7 + 13 * near(1), outer: 7 + 12 * near(-1) }[n.ring], 0, 0];
}

/** Everything high at the end. */
function last(n: Nozzle, i: number): Pose {
  if (n.ring === 'centre') return [33.5, 0, 0];
  return n.ring === 'inner' ? [22, 1.5, 0] : [15.5, 0, i % 2 ? 4 : -4];
}

const mix = (a: Pose, b: Pose, t: number): Pose => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** What each nozzle throws at a second of the show, m/s along x, upwards and along z. The same for everybody. */
export function throws(at: number, lasts: number, calm = false): [number, number, number][] {
  const beat = at / BEAT;
  const part = calm ? 0 : Math.floor(beat / FIGURE) % 4;
  // Water has weight: a figure turns into the next over three beats, and into the end over two seconds.
  const join = calm || beat < FIGURE ? 1 : Math.min(1, (beat % FIGURE) / 3);
  const end = calm ? 0 : Math.max(0, Math.min(1, (18 - (lasts - at)) / 2));
  // The first jets come up slowly and the last sink.
  const grow = Math.max(0, Math.min(1, at / 6, (lasts - at) / 4));
  return NOZZLES.map((n, i) => {
    const turn = calm ? beat / 4 : beat;
    let now = pose(n, i, part, turn);
    if (join < 1) now = mix(pose(n, i, (part + 3) % 4, turn), now, join);
    if (end) now = mix(now, last(n, i), end);
    let [up, out, along] = now;
    // The bundle of the column spreads a little.
    if (n.ring === 'centre') out = i ? 0.35 : 0;
    const radius = Math.hypot(n.x, n.z) || 1;
    const [ox, oz] = [n.x / radius, n.z / radius];
    return [(ox * out + oz * along) * grow, up * grow, (oz * out - ox * along) * grow];
  });
}

/**
 * How much of its flight a jet's ribbon shows: an upright jet only the way up, a leaning one the way down too. By the
 * lean and not the speed, so that nothing pops as the water rises and sinks.
 */
const span = (vx: number, vy: number, vz: number) =>
  0.49 + 0.51 * Math.max(0, Math.min(1, (Math.hypot(vx, vz) / (vy || 1) - 0.02) / 0.04));

// The column, then the two rings. a: gold and turquoise; b: blue and white; c: a golden heart in the cool.
export const COLOURS: Record<Look, [centre: string, inner: string, outer: string]> = {
  a: ['#fff1d2', '#19c3c9', '#ffbe45'],
  b: ['#f2f7ff', '#1f7cff', '#19c3c9'],
  c: ['#ffbe45', '#f2f7ff', '#2f66ff'],
};

const VERTEX = `attribute vec4 from, way; attribute vec3 tint;
varying vec2 vAt; varying vec3 vTint; varying vec3 vJet;
void main() {
  float u = position.x, s = position.y, shine = position.z;
  float high = way.y * way.y / 19.62;
  vec3 at, side;
  float wide;
  if (shine < 0.5) {
    float t = s * way.w * way.y / 4.905;
    at = from.xyz + way.xyz * t;
    at.y -= 4.905 * t * t;
    vec3 eye = cameraPosition - at;
    side = normalize(cross(way.xyz - vec3(0.0, 9.81 * t, 0.0), eye) + 1e-5);
    // It opens as it climbs, and is never thinner than a pixel or so.
    wide = max(from.w * (1.0 + 2.6 * s * s), length(eye) * 0.0012);
  } else {
    // Its shine lies on the lake, drawn out towards whoever looks.
    vec2 to = normalize(cameraPosition.xz - from.xz + 1e-4);
    at = from.xyz;
    at.xz += to * s * min(high, 30.0);
    at.y += 0.45 + 0.0135 * s * min(high, 30.0) * to.y;
    side = vec3(-to.y, 0.0, to.x);
    wide = from.w * 3.0 * (1.0 + s);
  }
  // A shut nozzle draws nothing.
  at += side * u * wide * step(1.0, way.y);
  vAt = vec2(u, s);
  vTint = tint;
  vJet = vec3(fract(from.x * 0.731 + from.z * 0.357), high, shine);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const FRAGMENT = `uniform float time, night, power;
varying vec2 vAt; varying vec3 vTint; varying vec3 vJet;
// The lattice repeats every 64 cells: a weak GPU loses the sine of a great number.
float dice(vec2 p) { return fract(sin(dot(mod(p, 64.0), vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i), dice(i + vec2(1.0, 0.0)), f.x), mix(dice(i + vec2(0.0, 1.0)), dice(i + 1.0), f.x), f.y);
}
void main() {
  float u = vAt.x, s = vAt.y, edge = 1.0 - u * u;
  float alpha;
  vec3 colour;
  if (vJet.z < 0.5) {
    // Long streaks that run up the jet, and finer grain that runs faster.
    float streak = noise(vec2(u * 2.5 + vJet.x * 37.0, s * vJet.y * 0.3 - time * 4.0));
    float grain = noise(vec2(u * 6.0 + vJet.x * 11.0, s * vJet.y * 1.3 - time * 11.0));
    // The top breaks up into drops.
    float broken = smoothstep(0.55, 1.0, s);
    alpha = edge * (0.55 + 0.45 * streak) * (1.0 - broken * smoothstep(0.3, 0.7, 1.0 - grain))
      * (1.0 - 0.6 * smoothstep(0.85, 1.0, s));
    // By day nothing shines behind it: it takes more water to stand out from the sky.
    alpha = min(1.0, alpha * mix(1.45, 1.0, night));
    // Lit from below: brightest at the foot, the streaks catching what is left.
    colour = vTint * power * mix(1.0, mix(1.0, 0.3, sqrt(s)), night) * (0.65 + 0.9 * streak * grain);
  } else {
    float ripple = noise(vec2(u * 1.5 + vJet.x * 9.0, s * 34.0 - time * 1.6));
    alpha = edge * (1.0 - s) * smoothstep(0.3, 0.65, ripple) * 0.9 * night;
    colour = vTint * power;
  }
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(colour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The ribbons of every jet and their shines on the water, in one mesh. */
function createJets() {
  const points: number[] = [];
  const index: number[] = [];
  for (const shine of [0, 1]) {
    const first = points.length / 3;
    for (let k = 0; k <= PIECES; k++) points.push(-1, k / PIECES, shine, 1, k / PIECES, shine);
    for (let k = 0; k < PIECES; k++) {
      const a = first + k * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  const from = new THREE.InstancedBufferAttribute(
    new Float32Array(NOZZLES.flatMap((n) => [SITE.x + n.x, surface(n.x, n.z) - 0.3, SITE.z + n.z, n.wide])),
    4,
  );
  const way = new THREE.InstancedBufferAttribute(new Float32Array(NOZZLES.length * 4), 4);
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(NOZZLES.length * 3), 3);
  way.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('from', from).setAttribute('way', way).setAttribute('tint', tint);
  geometry.instanceCount = NOZZLES.length;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(SITE.x, 25, SITE.z), 65);
  const uniforms = { time: { value: 0 }, night: { value: 0 }, power: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Or three draws a see-through two-sided mesh twice.
    forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'fountain';
  return { mesh, material, uniforms, way, tint };
}

/** A doira and a plucked string, one beat at a time, as loud as the way there allows. */
function createMusic(volume: () => number) {
  let audio: AudioContext | undefined;
  let noise: AudioBuffer;
  let played = -1;
  // Steps of a scale with a half step above its first note, and four phrases on it.
  const SCALE = [293.66, 311.13, 369.99, 392, 440, 466.16, 523.25, 587.33];
  const PHRASES = [
    [0, 2, 3, 4, 3, 2, 1, 0],
    [4, 4, 5, 4, 3, 2, 3, 4],
    [7, 6, 4, 5, 4, 2, 3, 2],
    [2, 3, 4, 6, 5, 4, 2, 0],
  ];
  const ring = (from: AudioNode, loud: number, at: number, fade: number) => {
    const gain = new GainNode(audio!, { gain: 0 });
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + fade);
    from.connect(gain).connect(audio!.destination);
  };
  const tone = (type: OscillatorType, hertz: number, loud: number, at: number, fade: number, fall = 1) => {
    const source = new OscillatorNode(audio!, { type, frequency: hertz });
    source.frequency.exponentialRampToValueAtTime(hertz * fall, at + fade);
    ring(source, loud, at, fade);
    source.start(at);
    source.stop(at + fade);
  };
  const tak = (loud: number, at: number) => {
    const source = new AudioBufferSourceNode(audio!, { buffer: noise });
    const filter = new BiquadFilterNode(audio!, { type: 'bandpass', frequency: 2600, Q: 1.5 });
    source.connect(filter);
    ring(filter, loud, at, 0.09);
    source.start(at);
    source.stop(at + 0.1);
  };
  /** `beat` of the show's tune; heard `metres` away. */
  return (beat: number, metres: number) => {
    if (beat === played) return;
    played = beat;
    const loud = Math.max(0, 1 - metres / 320) * volume() * 0.22;
    if (loud <= 0.005) return;
    audio ??= new AudioContext();
    // Heard only once the player has touched the page.
    if (audio.state !== 'running') return void audio.resume();
    if (!noise) {
      noise = audio.createBuffer(1, audio.sampleRate / 8, audio.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const at = audio.currentTime + 0.05;
    const step = beat % 8;
    // The usul: dum on the first and the fifth, tak between.
    if (step === 0 || step === 4) tone('sine', 120, loud * 1.4, at, 0.22, 0.6);
    if (step === 2 || step === 3 || step === 6) tak(loud, at);
    if (step === 7) tak(loud * 0.6, at + BEAT / 2);
    const phrase = PHRASES[(Math.floor(beat / FIGURE) + (Math.floor(beat / 8) % 2)) % PHRASES.length];
    tone('triangle', SCALE[phrase[step]], loud, at, 0.7);
    tone('sine', SCALE[phrase[step]] * 2, loud * 0.3, at, 0.35);
  };
}

/** Plays the show the core's clock names; call what comes back before every frame. */
export function createFountain(ctx: Ctx) {
  const particles = ctx.use('particles');
  const { quality, camera, day, scene } = ctx.stage;
  const low = quality.tier === 'low';
  const music = createMusic(() => ctx.find('sound')?.volume ?? 1);
  const jets = createJets();
  jets.mesh.visible = false;
  scene.add(jets.mesh);
  const drop = (shine?: number): Kind =>
    particles.kind({
      look: 'drop',
      life: [1.8, 3],
      size: low ? [0.22, 0.3] : [0.12, 0.2],
      colour: '#e6f4ff',
      alpha: shine ? 0.8 : 0.7,
      shine,
      drag: 0.25,
      weight: 9.8,
      stretch: 0.1,
    });
  const drops: Partial<Record<'day' | 'night', Kind>> = {};
  let mist: Kind | undefined;
  let owed = 0;
  let lamps = '';
  const colour = new THREE.Color();
  const light = (hex: string) => {
    if (hex === lamps) return;
    lamps = hex;
    const { r, g, b } = colour.set(hex || '#000000');
    ctx.stage.lamps?.set(
      'fountain',
      hex
        ? [0, 1, 2, 3].map((i) => ({
            x: SITE.x + 15 * Math.sin((i * Math.PI) / 2),
            y: 0.5,
            z: SITE.z + 15 * Math.cos((i * Math.PI) / 2),
            height: 2,
            colour: [r, g, b] as const,
            power: 1.4,
            reach: 30,
          }))
        : [],
    );
  };

  return (dt: number) => {
    const fx = ctx.use('fx');
    const show = fx.show('fountain');
    const metres = Math.hypot(camera.position.x - SITE.x, camera.position.z - SITE.z);
    jets.mesh.visible = !!show && metres < 900 && !fx.show('fireworks');
    if (!show || !jets.mesh.visible) return light('');
    const dark = day.dark.value > 0.5;
    const part = fx.calm ? 0 : Math.floor(show.at / BEAT / FIGURE) % 4;
    const palette = COLOURS[fx.look('fountain')];
    // The two rings change colours from figure to figure; the column keeps its own.
    const wears = { centre: palette[0], inner: palette[1 + (part % 2)], outer: palette[2 - (part % 2)] };
    const speeds = throws(show.at, show.lasts, fx.calm);
    for (const [i, n] of NOZZLES.entries()) {
      const [vx, vy, vz] = speeds[i];
      jets.way.setXYZW(i, vx, vy, vz, span(vx, vy, vz));
      colour.set(dark ? wears[n.ring] : '#eaf6ff');
      // Five ribbons lie over each other in the column: each gives less light, or it is a white post.
      if (dark && n.ring === 'centre') colour.multiplyScalar(0.5);
      jets.tint.setXYZ(i, colour.r, colour.g, colour.b);
    }
    jets.way.needsUpdate = true;
    jets.tint.needsUpdate = true;
    jets.uniforms.time.value = show.at;
    jets.uniforms.night.value = dark ? 1 : 0;
    // The weak tier has no bloom: as bright as on the others it would all be white.
    jets.uniforms.power.value = dark ? (low ? 0.8 : 1.1) : 0.85;
    // Light adds up in the dark; by day water covers what is behind it.
    jets.material.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    light(dark ? wears.outer : '');
    music(Math.floor(show.at / BEAT), metres);

    drops[dark ? 'night' : 'day'] ??= drop(dark ? (low ? 0.5 : 0.8) : undefined);
    const drip = drops[dark ? 'night' : 'day']!;
    mist ??= particles.kind({
      look: 'smoke',
      life: [2.5, 4],
      size: [1.2, 4],
      colour: '#dfeaf2',
      alpha: 0.07,
      drag: 1.5,
      weight: -0.2,
    });
    // Ten times a second, however fast the frames come.
    for (owed += Math.min(dt, 0.1) * 10; owed >= 1; owed--) {
      for (const [i, n] of NOZZLES.entries()) {
        const [vx, vy, vz] = speeds[i];
        if (vy < 4) continue;
        const rise = vy / G;
        // Drops leave the top of every jet; the column sheds far more.
        const top = surface(n.x, n.z) + (vy * vy) / (2 * G);
        drip.emit(SITE.x + n.x + vx * rise, top, SITE.z + n.z + vz * rise, vx, 0.5, vz, i ? 1 : 3.5, i ? 0.2 : 3);
      }
      mist.emit(SITE.x, SITE.y + 1.5, SITE.z, 0, 0.6, 0, 2, 0.5);
      // Where an arch comes down.
      const i = Math.floor(Math.random() * NOZZLES.length);
      const [vx, vy, vz] = speeds[i];
      const fall = (2 * vy) / G;
      mist.emit(SITE.x + NOZZLES[i].x + vx * fall, SITE.y + 1, SITE.z + NOZZLES[i].z + vz * fall, 0, 0.4, 0, 1, 1);
    }
  };
}
