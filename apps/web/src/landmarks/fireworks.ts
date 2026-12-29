// The city's fireworks over Mustaqillik square and Tashkent City. What goes up and when follows from the day alone, so
// that everybody sees the same show by the server's clock and no message is sent for it. The bursts are particles of
// the core; they light the wet ground through the city's lamps, and their thunder arrives as late as sound travels.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Look } from '../engine/fx.ts';
import type { Lamp } from '../engine/lamps.ts';
import type { Kind, Puff } from '../engine/particles.ts';

/** Where the mortars stand, world metres: the square by the Independence arch and the park of Tashkent City. */
export const SITES = [
  { x: -884, y: 8, z: -440 },
  { x: -2440, y: -6, z: -230 },
];

export const BURSTS = ['peony', 'ring', 'star', 'willow', 'palm', 'crackle'] as const;
export type Burst = (typeof BURSTS)[number];
// The flag's blue, white, green and red, and gold.
export const COLOURS = ['#14a7d8', '#f2f7ff', '#27c24c', '#e3242b', '#ffbe45'];
const GOLD = 4;

export interface Shot {
  /** Seconds after the show began that it leaves the ground, and that it takes to its height. */
  at: number;
  rise: number;
  burst: Burst;
  colour: number;
  site: number;
  /** Where it bursts, from its site. */
  x: number;
  y: number;
  z: number;
}

/** Numbers 0..1 that follow from `seed` alone. */
export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What each look is made of: how often each burst comes, and in which colours. */
const LOOKS: Record<Look, { bursts: Burst[]; colours: number[] }> = {
  a: { bursts: ['peony', 'peony', 'ring', 'star', 'willow', 'palm', 'crackle'], colours: [0, 1, 2, 3, 4] },
  // The flag's colours, and more of the eight-pointed star.
  b: { bursts: ['peony', 'peony', 'ring', 'star', 'star', 'star'], colours: [0, 1, 2, 3] },
  // Gold that hangs long in the air.
  c: { bursts: ['willow', 'willow', 'palm', 'peony', 'crackle', 'star'], colours: [4, 4, 1] },
};

/** The whole show: `lasts` seconds, ending in a volley. A holiday's (`big`) goes up oftener and higher. */
export function program(day: number, lasts: number, big: boolean, look: Look): Shot[] {
  const rnd = dice(day * 31 + (big ? 1 : 0));
  const { bursts, colours } = LOOKS[look];
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const shots: Shot[] = [];
  const shot = (at: number) => {
    const burst = pick(bursts);
    const high = (big ? 190 : 150) + rnd() * 70;
    shots.push({
      at,
      rise: 1.6 + rnd() * 0.6,
      burst,
      colour: burst === 'willow' || burst === 'palm' ? GOLD : pick(colours),
      site: rnd() < 0.55 ? 0 : 1,
      x: (rnd() - 0.5) * 160,
      y: burst === 'palm' ? high * 0.7 : high,
      z: (rnd() - 0.5) * 160,
    });
  };
  const volley = lasts - 22;
  for (let at = 0.5; at < volley; at += (big ? 0.55 : 0.9) + rnd() * (big ? 0.5 : 0.9)) shot(at);
  for (let at = volley; at < lasts - 6; at += big ? 0.12 : 0.2) shot(at);
  return shots;
}

/**
 * The speeds, m/s, the stars of one burst fly off at. `right` and `up` span the plane flat figures are drawn in, so
 * that they are seen face on.
 */
export function speeds(
  burst: Burst,
  rnd: () => number,
  right: [number, number, number] = [1, 0, 0],
  up: [number, number, number] = [0, 1, 0],
): [number, number, number][] {
  const flat = (x: number, y: number): [number, number, number] => [
    right[0] * x + up[0] * y,
    right[1] * x + up[1] * y,
    right[2] * x + up[2] * y,
  ];
  const ball = (count: number, speed: number) =>
    Array.from({ length: count }, (_, i): [number, number, number] => {
      // Evenly over a sphere, a little unevenly in speed: a shell is packed by hand.
      const y = 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const s = speed * (0.92 + rnd() * 0.16);
      return [Math.cos(a) * r * s, y * s, Math.sin(a) * r * s];
    });
  switch (burst) {
    case 'peony':
      return ball(190, 110);
    case 'willow':
      return ball(160, 88);
    case 'crackle':
      return ball(100, 80);
    case 'ring':
      return Array.from({ length: 90 }, (_, i) => {
        const a = (i / 90) * Math.PI * 2;
        return flat(Math.cos(a) * 108, Math.sin(a) * 108);
      });
    case 'star': {
      // The eight-pointed star of the tiles: sixteen sides, out at eight points and in between them.
      const corner = (i: number) => {
        const a = (i / 16) * Math.PI * 2;
        const r = i % 2 ? 84 : 120;
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      return Array.from({ length: 16 * 8 }, (_, i) => {
        const [x0, y0] = corner(Math.floor(i / 8));
        const [x1, y1] = corner(Math.floor(i / 8) + 1);
        const t = (i % 8) / 8;
        return flat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      });
    }
    case 'palm':
      // Nine fronds, each a bunch flying close together.
      return Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
        const lift = 38 + rnd() * 42;
        return Array.from({ length: 16 }, (_, k): [number, number, number] => {
          const s = 0.55 + (0.45 * k) / 16;
          return [Math.cos(a) * 70 * s, lift * s, Math.sin(a) * 70 * s];
        });
      }).flat();
  }
}

/** How the stars of a burst live: `trail` draws them long. */
const STARS: Record<Exclude<Burst, 'ring'>, Omit<Puff, 'colour' | 'end'>> = {
  peony: { look: 'spark', life: [2, 2.8], size: [2.6, 0.9], alpha: 1, shine: 10, drag: 1.3, weight: 4, stretch: 0.05 },
  star: { look: 'glow', life: [2.6, 3], size: [3.4, 1.6], alpha: 1, shine: 10, drag: 1.4, weight: 1.5 },
  willow: {
    look: 'spark',
    life: [3.2, 4.2],
    size: [1.5, 0.4],
    alpha: 1,
    shine: 9,
    drag: 1.5,
    weight: 7,
    stretch: 0.14,
  },
  palm: { look: 'spark', life: [2.2, 2.8], size: [2.4, 0.6], alpha: 1, shine: 10, drag: 1.1, weight: 8, stretch: 0.09 },
  crackle: { look: 'glow', life: [0.6, 2.2], size: [2, 0.2], alpha: 1, shine: 14, drag: 1.6, weight: 5 },
};

/** Thunder: filtered noise that dies away, as late as sound needs for the way. */
function createThunder(volume: () => number) {
  let audio: AudioContext | undefined;
  let noise: AudioBuffer | undefined;
  let out: GainNode | undefined;
  const clap = (metres: number, crackle: boolean) => {
    const loud = Math.max(0, 1 - metres / 4000) * volume();
    if (loud <= 0.01) return;
    audio ??= new AudioContext();
    // Heard only once the player has touched the page: until then nothing is queued.
    if (audio.state !== 'running') return void audio.resume();
    if (!noise) {
      noise = audio.createBuffer(1, audio.sampleRate * 1.6, audio.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp((-i / audio.sampleRate) * 3.2);
    }
    const at = audio.currentTime + metres / 343;
    const source = new AudioBufferSourceNode(audio, { buffer: noise, playbackRate: crackle ? 2.4 : 0.8 });
    // Far away only the low of it is left.
    const filter = new BiquadFilterNode(audio, { type: 'lowpass', frequency: crackle ? 3200 : 400 + loud * 600 });
    const gain = new GainNode(audio, { gain: loud * 0.55 });
    if (!out) {
      out = new GainNode(audio);
      out.connect(audio.destination);
    }
    source.connect(filter).connect(gain).connect(out);
    source.start(at);
  };
  return Object.assign(clap, {
    hush(off: boolean) {
      if (out) out.gain.value = off ? 0 : 1;
    },
  });
}

/** Launches the show the core's switch names; call what comes back before every frame. */
export function createFireworks(ctx: Ctx) {
  const particles = ctx.use('particles');
  const kinds = new Map<string, Kind>();
  const kind = (name: string, puff: () => Puff) => {
    let k = kinds.get(name);
    if (!k) {
      k = particles.kind(puff());
      kinds.set(name, k);
    }
    return k;
  };
  const tail = () =>
    kind('tail', () => ({
      look: 'spark',
      life: [0.3, 0.7],
      size: [1.4, 0.2],
      colour: '#ffc56a',
      alpha: 0.9,
      shine: 6,
      drag: 2,
    }));
  const stars = (burst: Burst, colour: number) => {
    // The city's particles hold few kinds for everybody: only the round bursts and the figures come in every colour.
    const own = burst === 'peony' ? `peony${colour}` : burst === 'ring' || burst === 'star' ? `star${colour}` : burst;
    return kind(own, () => ({
      ...STARS[burst === 'ring' ? 'star' : burst],
      colour: burst === 'crackle' ? '#fff6d8' : COLOURS[colour],
      end: burst === 'willow' ? '#b4540c' : undefined,
    }));
  };
  // The sky round a burst lights up for a moment.
  const halo = () =>
    kind('halo', () => ({
      look: 'glow',
      life: [0.45, 0.45],
      size: [40, 110],
      colour: '#ffd9b0',
      alpha: 0.03,
      shine: 2.5,
    }));
  const thunder = createThunder(() => ctx.find('sound')?.volume ?? 1);

  let shots: Shot[] = [];
  let show = '';
  let last = 0;
  let next = 0;
  let rising: Shot[] = [];
  let flashes: { x: number; y: number; z: number; colour: Lamp['colour']; age: number }[] = [];
  let lit = false;
  let since = 0;
  let flashed = -1;

  const burst = (s: Shot, at: number) => {
    const site = SITES[s.site];
    const [x, y, z] = [site.x + s.x, site.y + s.y, site.z + s.z];
    const eye = ctx.stage.camera.position;
    // Flat figures face whoever looks: their plane stands across the line of sight.
    const [dx, dz] = [eye.x - x, eye.z - z];
    const flat = Math.hypot(dx, dz) || 1;
    const k = stars(s.burst, s.colour);
    for (const [vx, vy, vz] of speeds(s.burst, dice(next), [dz / flat, 0, -dx / flat]))
      k.emit(x, y, z, vx, vy, vz, 0.6, 1);
    const { r, g, b } = new THREE.Color(COLOURS[s.colour]);
    // The sky and the ground flash no more than three times a second, and not at all for who asked for less motion.
    if (!ctx.use('fx').calm && at - flashed >= 1 / 3) {
      flashed = at;
      halo().emit(x, y, z, 0, 0, 0, 0, 2);
      flashes.push({ x, y: site.y + 40, z, colour: [r, g, b], age: 0 });
    }
    thunder(Math.hypot(dx, eye.y - y, dz), s.burst === 'crackle');
  };

  return (dt: number) => {
    thunder.hush(!ctx.use('fx').on('fireworks'));
    const now = ctx.use('fx').show('fireworks');
    if (now) {
      const day = Math.floor(((ctx.find('now') ?? Date.now)() + 5 * 3600_000) / 86_400_000);
      const own = `${day} ${now.lasts} ${now.big}`;
      // A new show, or a clock that jumped: go on from here, without firing what was missed.
      if (own !== show || now.at < last || now.at - last > 2) {
        if (own !== show) shots = program(day, now.lasts, now.big, ctx.use('fx').look('fireworks'));
        show = own;
        next = shots.findIndex((s) => s.at >= now.at - 0.1);
        if (next < 0) next = shots.length;
        rising = [];
        flashed = -1;
      }
      last = now.at;
      for (; next < shots.length && shots[next].at <= now.at; next++) rising.push(shots[next]);
      rising = rising.filter((s) => {
        const t = (now.at - s.at) / s.rise;
        if (t >= 1) {
          burst(s, now.at);
          return false;
        }
        const site = SITES[s.site];
        const up = 1 - (1 - t) * (1 - t);
        tail().emit(site.x + s.x * up, site.y + s.y * up, site.z + s.z * up, 0, -6, 0, 1.5, 1);
        return true;
      });
    }
    if (!flashes.length && !lit) return;
    // The flashes on the ground and the walls, a dozen times a second.
    for (const f of flashes) f.age += dt;
    flashes = flashes.filter((f) => f.age < 1.6);
    since += dt;
    if (since < 0.08) return;
    since = 0;
    lit = flashes.length > 0;
    ctx.stage.lamps?.set(
      'fireworks',
      flashes.map((f): Lamp => {
        const fade = (1 - f.age / 1.6) ** 2;
        return { x: f.x, y: f.y, z: f.z, height: 40, colour: f.colour, power: 1.4 * fade, reach: 190 };
      }),
    );
  };
}
