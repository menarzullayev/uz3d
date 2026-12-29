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

export const BURSTS = ['peony', 'ring', 'star', 'willow', 'palm', 'crackle', 'fountain', 'crown'] as const;
export type Burst = (typeof BURSTS)[number];
// The flag's blue, white, green and red, and gold.
export const COLOURS = ['#14a7d8', '#f2f7ff', '#27c24c', '#e3242b', '#ffbe45'];
// What each turns into at the tips as it goes out.
const ENDS = ['#f2f7ff', '#ffbe45', '#ffbe45', '#ffd9a0', '#ff7a18'];
const GOLD = 4;
/** These are gold whatever the look. */
const GOLDEN: Burst[] = ['willow', 'palm', 'fountain', 'crown'];
/** The last part of the show, seconds, and the opening. */
const FINALE = 30;
const OPENING = 60;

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
  /** How large beside the usual burst of its kind. */
  scale: number;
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
  a: { bursts: ['peony', 'peony', 'ring', 'star', 'star', 'palm', 'crackle', 'willow'], colours: [0, 1, 2, 3, 4] },
  // The flag's colours, and more of the eight-pointed star.
  b: { bursts: ['peony', 'ring', 'ring', 'star', 'star', 'star'], colours: [0, 1, 2, 3] },
  // Gold that hangs long in the air.
  c: { bursts: ['willow', 'palm', 'palm', 'peony', 'crackle', 'star'], colours: [4, 4, 1] },
};

function one<T>(list: readonly T[], rnd: () => number): T {
  return list[Math.floor(rnd() * list.length)];
}

/**
 * The whole show of `lasts` seconds: single golden willows open it, pairs from both places fill it, and a finale of
 * golden fountains under bursts ends in willows over the whole sky and one great eight-pointed star. A holiday's (`big`)
 * goes up oftener and higher.
 */
export function program(day: number, lasts: number, big: boolean, look: Look): Shot[] {
  const rnd = dice(day * 31 + (big ? 1 : 0));
  const { bursts, colours } = LOOKS[look];
  const shots: Shot[] = [];
  const shot = (at: number, burst: Burst, site: number, over: Partial<Shot> = {}) => {
    const high = 90 + rnd() * 60 + (big ? 10 : 0);
    shots.push({
      at,
      rise: burst === 'fountain' ? 0 : 1.6 + rnd() * 0.6,
      burst,
      colour: GOLDEN.includes(burst) ? GOLD : one(colours, rnd),
      site,
      x: (rnd() - 0.5) * 340,
      y: burst === 'fountain' ? 0 : burst === 'palm' ? high * 0.75 : high,
      z: (rnd() - 0.5) * 340,
      scale: 1,
      ...over,
    });
  };
  for (let at = 0.5, i = 0; at < OPENING; at += (big ? 1 : 1.7) + rnd() * 0.5, i++) shot(at, 'willow', i % 2);
  const finale = lasts - FINALE;
  // Each place keeps its own sky full: one burst at each at every step, now together, now by turns.
  const step = big ? 0.35 : 0.75;
  for (let at = OPENING, i = 0; at < finale; at += step + rnd() * 0.08, i++) {
    const burst = one(bursts, rnd);
    shot(at, burst, 0);
    shot(at + (i % 2 ? step / 2 : 0), burst, 1);
  }
  for (let at = finale; at < lasts - 9; at += 1.6)
    for (const site of [0, 1]) for (const x of [-55, 55]) shot(at, 'fountain', site, { x, z: 0 });
  for (let at = finale, i = 0; at < lasts - 12; at += big ? 0.18 : 0.3, i++) shot(at, one(bursts, rnd), i % 2);
  for (let i = 0; i < 4; i++)
    shot(lasts - 10, 'willow', i % 2, { rise: 2, x: i < 2 ? -90 : 90, y: 150, z: (rnd() - 0.5) * 80, scale: 1.45 });
  shot(lasts - 6, 'crown', 0, { rise: 2, x: 0, y: 175, z: 0 });
  return shots.sort((a, b) => a.at - b.at);
}

/**
 * The speeds, m/s, the stars of one burst fly off at; the air stops them some speed / drag metres out. `right` and `up`
 * span the plane flat figures are drawn in, so that they are seen face on. A weak device draws `share` of the stars.
 */
export function speeds(
  burst: Burst,
  rnd: () => number,
  right: [number, number, number] = [1, 0, 0],
  up: [number, number, number] = [0, 1, 0],
  share = 1,
): [number, number, number][] {
  const flat = (x: number, y: number): [number, number, number] => [
    right[0] * x + up[0] * y,
    right[1] * x + up[1] * y,
    right[2] * x + up[2] * y,
  ];
  const some = (full: number, least: number) => Math.max(least, Math.round(full * share));
  const ball = (count: number, speed: number) =>
    Array.from({ length: count }, (_, i): [number, number, number] => {
      // Evenly over a sphere, a little unevenly in speed: a shell is packed by hand.
      const y = 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const s = speed * (0.92 + rnd() * 0.16);
      return [Math.cos(a) * r * s, y * s, Math.sin(a) * r * s];
    });
  // The eight-pointed star of the tiles: sixteen sides, out at eight points and in between them.
  const star = (size: number, side: number) => {
    const corner = (i: number) => {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? size * 0.7 : size;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    return Array.from({ length: 16 * side }, (_, i) => {
      const [x0, y0] = corner(Math.floor(i / side));
      const [x1, y1] = corner(Math.floor(i / side) + 1);
      const t = (i % side) / side;
      return flat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    });
  };
  switch (burst) {
    case 'peony':
      return ball(some(170, 44), 98);
    case 'willow':
      return ball(some(110, 40), 90);
    case 'crackle':
      return ball(some(100, 40), 86);
    case 'ring': {
      const around = some(96, 32);
      return Array.from({ length: around }, (_, i) => {
        const a = (i / around) * Math.PI * 2;
        return flat(Math.cos(a) * 100, Math.sin(a) * 100);
      });
    }
    case 'star':
      return star(108, some(8, 4));
    case 'crown':
      return star(185, some(18, 8));
    case 'fountain':
      return Array.from({ length: some(90, 30) }, () => {
        const a = rnd() * Math.PI * 2;
        const out = rnd() * 13;
        return [Math.cos(a) * out, 45 + rnd() * 38, Math.sin(a) * out];
      });
    case 'palm':
      // Nine fronds, each a bunch flying close together.
      return Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
        const lift = 30 + rnd() * 40;
        const long = some(14, 6);
        return Array.from({ length: long }, (_, k): [number, number, number] => {
          const s = 0.55 + (0.45 * k) / long;
          return [Math.cos(a) * 80 * s, lift * s, Math.sin(a) * 80 * s];
        });
      }).flat();
  }
}

/** How the stars of a burst live: `stretch` draws them long. Born small, or hundreds in one spot add up to a white ball. */
const STARS: Record<Exclude<Burst, 'ring'>, Omit<Puff, 'colour' | 'end'>> = {
  peony: { look: 'spark', life: [2.2, 3], size: [0.8, 2.6], alpha: 1, shine: 8, drag: 1.3, weight: 4, stretch: 0.05 },
  star: { look: 'glow', life: [2.7, 3.1], size: [1.4, 3.4], alpha: 1, shine: 11, drag: 1.4, weight: 1.5 },
  willow: {
    look: 'spark',
    life: [3.4, 4.4],
    size: [0.8, 1.4],
    alpha: 1,
    shine: 10,
    drag: 1.5,
    weight: 7,
    stretch: 0.25,
  },
  palm: { look: 'spark', life: [2.4, 3.2], size: [1, 2], alpha: 1, shine: 11, drag: 1.1, weight: 8, stretch: 0.18 },
  crackle: { look: 'glow', life: [0.8, 2.6], size: [1.2, 0.6], alpha: 1, shine: 16, drag: 1.6, weight: 5 },
  fountain: {
    look: 'spark',
    life: [1.8, 2.8],
    size: [2.4, 0.5],
    alpha: 1,
    shine: 10,
    drag: 0.8,
    weight: 16,
    stretch: 0.09,
  },
  crown: { look: 'glow', life: [3.4, 3.8], size: [2.5, 5], alpha: 1, shine: 12, drag: 1.4, weight: 1 },
};
/** The gold that stays behind the long stars of willow and palm and hangs. */
const TRAIL: Puff = {
  look: 'glow',
  life: [2.2, 3.2],
  size: [0.6, 1.2],
  colour: '#ffbe45',
  end: '#a3470a',
  alpha: 0.6,
  shine: 5,
  drag: 1.4,
  weight: 6,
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
      // Many shells at once must not clip.
      out.connect(new DynamicsCompressorNode(audio)).connect(audio.destination);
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
  // A weak device flies fewer stars, each of them larger. The weak tier has no glow round them either:
  // as bright as on the others they all come out white and square, so there they are round and keep their colour.
  const grown = (puff: Puff): Puff => {
    const low = ctx.stage.quality.tier === 'low';
    const much = ctx.use('fx').much;
    const grow = low ? 2.6 : much < 0.5 ? 2 : much < 0.8 ? 1.25 : 1;
    // The night's exposure lifts 0.8 to what the screen can just hold; a second colour would only wash it out.
    const shine = low ? Math.min(puff.shine ?? 1, 0.8) : puff.shine;
    const end = low ? undefined : puff.end;
    const look = low && puff.look === 'spark' ? 'glow' : puff.look;
    return { ...puff, look, size: [puff.size[0] * grow, puff.size[1] * grow], shine, end };
  };
  const tail = () =>
    kind('tail', () => {
      const trail: Puff = {
        look: 'spark',
        life: [0.3, 0.7],
        size: [1.4, 0.2],
        colour: '#ffc56a',
        alpha: 0.9,
        shine: 6,
        drag: 2,
      };
      return ctx.stage.quality.tier === 'low' ? grown(trail) : trail;
    });
  const stars = (burst: Burst, colour: number) => {
    // The city's particles hold few kinds for everybody: only the round bursts and the figures come in every colour.
    const own = burst === 'peony' ? `peony${colour}` : burst === 'ring' || burst === 'star' ? `star${colour}` : burst;
    return kind(own, () =>
      grown({
        ...STARS[burst === 'ring' ? 'star' : burst],
        colour: burst === 'crackle' ? '#fff6d8' : COLOURS[colour],
        end: burst === 'crackle' ? undefined : burst === 'willow' ? '#b4540c' : ENDS[colour],
      }),
    );
  };
  const trail = () => kind('trail', () => grown(TRAIL));
  // The sky round a burst lights up for a moment.
  const halo = () =>
    kind('halo', () => ({
      look: 'glow',
      life: [0.45, 0.45],
      size: [40, 100],
      colour: '#ffd9b0',
      alpha: 0.012,
      shine: 2,
    }));
  // The smoke the last shell left, lit in the colour of the next: warm or cold.
  const smoke = (colour: number) => {
    const warm = colour === 3 || colour === GOLD;
    return kind(warm ? 'warm' : 'cold', () => ({
      look: 'smoke',
      life: [4, 6],
      size: [16, 40],
      colour: warm ? '#ff9a5a' : '#7fb4ff',
      alpha: 0.05,
      shine: 0.9,
      drag: 2,
      weight: -0.4,
    }));
  };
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
  let boomed = -1;
  let smoked: [number, number, number] | undefined;

  const burst = (s: Shot, at: number) => {
    const site = SITES[s.site];
    const [x, y, z] = [site.x + s.x, site.y + s.y, site.z + s.z];
    const eye = ctx.stage.camera.position;
    // Flat figures face whoever looks: their plane stands across the line of sight.
    const [dx, dz] = [eye.x - x, eye.z - z];
    const flat = Math.hypot(dx, dz) || 1;
    const much = ctx.use('fx').much;
    // Every star of the figure flies once: the device's share is taken from the figure, not by chance.
    const once = 1.001 / much;
    const k = stars(s.burst, s.colour);
    const long = s.burst === 'willow' || s.burst === 'palm';
    for (const [vx, vy, vz] of speeds(s.burst, dice(shots.indexOf(s)), [dz / flat, 0, -dx / flat], [0, 1, 0], much)) {
      const [ax, ay, az] = [vx * s.scale, vy * s.scale, vz * s.scale];
      k.emit(x, y, z, ax, ay, az, 0.6, once);
      if (long)
        for (const f of much < 0.5 ? [0.72] : [0.62, 0.84]) trail().emit(x, y, z, ax * f, ay * f, az * f, 0.6, once);
    }
    if (s.burst === 'fountain') return;
    // A cloud is cut off below the height it is born at: born low, it climbs to where the last shell was.
    if (smoked) smoke(s.colour).emit(smoked[0], smoked[1] - 42, smoked[2], 0, 84, 0, 3, 2 * once);
    smoked = [x, y, z];
    const { r, g, b } = new THREE.Color(COLOURS[s.colour]);
    // The sky and the ground flash no more than three times a second, and not at all for who asked for less motion.
    if (!ctx.use('fx').calm && at - flashed >= 1 / 3) {
      flashed = at;
      halo().emit(x, y, z, 0, 0, 0, 0, 2);
      flashes.push({ x, y: site.y + 40, z, colour: [r, g, b], age: 0 });
    }
    if (at - boomed < 0.2) return;
    boomed = at;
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
        boomed = -1;
        smoked = undefined;
      }
      last = now.at;
      for (; next < shots.length && shots[next].at <= now.at; next++) rising.push(shots[next]);
      rising = rising.filter((s) => {
        const t = s.rise ? (now.at - s.at) / s.rise : 1;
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
        return { x: f.x, y: f.y, z: f.z, height: 40, colour: f.colour, power: 1.8 * fade, reach: 260 };
      }),
    );
  };
}
