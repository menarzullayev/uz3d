// The dancing fountain on Tashkent City's lake (W1). Every quarter of an hour of the day, by the clock everybody
// shares, three minutes of jets that move with a doira and a tune of their own, lit in colour after dusk. The water is
// the city's particles. It rests while the fireworks are in the sky.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Look } from '../engine/fx.ts';
import type { Kind } from '../engine/particles.ts';

/** The middle of the water; y is just under the lake's face, which here lies 1.2 to 1.8 m below zero. */
export const SITE = { x: -2589, y: -1.9, z: -533 };
/** Seconds of one beat of the tune (96 to the minute), and how many beats one figure of the water lasts. */
export const BEAT = 0.625;
const FIGURE = 32;

interface Nozzle {
  ring: 'middle' | 'inner' | 'outer' | 'arc';
  /** From the middle, m. */
  x: number;
  z: number;
  /** Metres a second sideways for each one upwards. */
  leanX: number;
  leanZ: number;
}

const circle = (ring: 'inner' | 'outer', count: number, radius: number, lean: number): Nozzle[] =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    const [x, z] = [Math.sin(a), Math.cos(a)];
    return { ring, x: x * radius, z: z * radius, leanX: x * lean, leanZ: z * lean };
  });

/** One in the middle, six leaning in, twelve round them, and a row on the south side that arches over northwards. */
export const NOZZLES: Nozzle[] = [
  { ring: 'middle', x: 0, z: 0, leanX: 0, leanZ: 0 },
  ...circle('inner', 6, 6, -0.12),
  ...circle('outer', 12, 13, 0),
  ...Array.from({ length: 8 }, (_, i): Nozzle => ({ ring: 'arc', x: -14 + i * 4, z: 14, leanX: 0, leanZ: -0.55 })),
];

/** How hard each nozzle throws, metres a second upwards, at a second of the show. The same for everybody. */
export function figure(at: number, lasts: number, calm = false): number[] {
  const beat = at / BEAT;
  // 0: a wave round the ring. 1: arches and a middle that leaps. 2: every other one by turns. 3: a chase round.
  const part = calm ? 0 : Math.floor(beat / FIGURE) % 4;
  const turn = calm ? beat / 4 : beat;
  // The first jets come up slowly and the last sink.
  const grow = Math.min(1, at / 6, (lasts - at) / 4);
  const finale = !calm && lasts - at < 18;
  return NOZZLES.map((n, i) => {
    const round = Math.atan2(n.x, n.z);
    let speed: number;
    if (finale) speed = { middle: 22, inner: 17, outer: 15, arc: 12 }[n.ring];
    else if (part === 0)
      speed = {
        middle: 14 + 4 * Math.sin((turn * Math.PI) / 8),
        inner: 7,
        outer: 10 + 4.5 * Math.sin((turn * Math.PI) / 4 - round * 2),
        arc: 0,
      }[n.ring];
    else if (part === 1)
      speed = {
        middle: 15 + 7 * Math.max(0, Math.cos((beat * Math.PI) / 2)),
        inner: 0,
        outer: 4,
        arc: 11 + 2 * Math.sin((beat * Math.PI) / 2 + i * 0.7),
      }[n.ring];
    else if (part === 2) {
      const high = (i + Math.floor(beat / 2)) % 2 === 0;
      speed = { middle: 11, inner: high ? 8 : 14, outer: high ? 14 : 6, arc: 0 }[n.ring];
    } else {
      const near = Math.max(0, Math.cos(round - (beat * Math.PI) / 4)) ** 4;
      speed = { middle: 18, inner: 6 + 10 * near, outer: 6 + 9 * near, arc: 0 }[n.ring];
    }
    return speed * Math.max(0, grow);
  });
}

// a: gold and turquoise, as the city lights it; b: the flag; c: cool water with a golden heart.
export const COLOURS: Record<Look, [outer: string, inner: string, rest: string]> = {
  a: ['#ffbe45', '#fff1d2', '#14a7d8'],
  b: ['#14a7d8', '#27c24c', '#f2f7ff'],
  c: ['#35e0d0', '#2f66ff', '#ffbe45'],
};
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
  const { quality, camera, day } = ctx.stage;
  const low = quality.tier === 'low';
  const music = createMusic(() => ctx.find('sound')?.volume ?? 1);
  const water = (colour: string, shine?: number): Kind =>
    particles.kind({
      // Round and soft, drawn long along its way: a stream, not a heap of squares.
      look: 'glow',
      // Long enough to come down again: what falls under the lake is hidden by it.
      life: [4.6, 5.2],
      size: low ? [0.55, 1.1] : [0.34, 0.8],
      colour,
      alpha: shine ? 0.8 : 0.65,
      shine,
      drag: 0.12,
      weight: 9.8,
      stretch: 0.1,
    });
  let white: Kind | undefined;
  let lit: Kind[] | undefined;
  let owed = 0;
  let lamps = '';
  const light = (colour: string) => {
    if (colour === lamps) return;
    lamps = colour;
    const { r, g, b } = new THREE.Color(colour || 0);
    ctx.stage.lamps?.set(
      'fountain',
      colour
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
    if (!show || metres > 900 || fx.show('fireworks')) return light('');
    const dark = day.dark.value > 0.5;
    const part = fx.calm ? 0 : Math.floor(show.at / BEAT / FIGURE) % 4;
    const palette = COLOURS[fx.look('fountain')];
    if (dark) lit ??= palette.map((colour) => water(colour, low ? 0.8 : 1.5));
    else white ??= water('#f4fbff');
    light(dark ? palette[part % 2] : '');
    music(Math.floor(show.at / BEAT), metres);
    const speeds = figure(show.at, show.lasts, fx.calm);
    // Sixteen drops a second from each nozzle, however fast the frames come; fewer where few may fly at once.
    for (owed += Math.min(dt, 0.1) * (quality.tier === 'mid' ? 12 : 16); owed >= 1; owed--)
      for (const [i, n] of NOZZLES.entries()) {
        const up = speeds[i];
        // The weak tier has the middle and the outer ring.
        if (up < 1 || (low && (n.ring === 'inner' || n.ring === 'arc'))) continue;
        // The outer and the inner ring change colours from figure to figure; the middle and the arches keep theirs.
        const nozzle = n.ring === 'inner' ? (part + 1) % 2 : n.ring === 'outer' ? part % 2 : 2;
        const kind = dark ? lit![nozzle] : white!;
        kind.emit(SITE.x + n.x, SITE.y, SITE.z + n.z, n.leanX * up, up, n.leanZ * up, 0.35, 1);
      }
  };
}
