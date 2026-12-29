// The sound of the opening film, made in the browser like the car's: two calls of the karnay, a surnay's answer, and
// the wind of the flight. Nothing to download.
import { noise } from './synth.ts';

/** `at` and `long` in seconds from the film's start; `from` is the pitch a call slides in from. */
export interface Note {
  at: number;
  long: number;
  hz: number;
  from?: number;
}

const KARNAY: Note[] = [
  // the first call as the curtain opens, at the film's second second
  { at: 1, long: 1.3, hz: 116.5, from: 98 },
  { at: 2.5, long: 1.5, hz: 174.6, from: 116.5 },
];
// D E F G A: up to the A, lingering, and down home
let next = 4.1;
const SURNAY: Note[] = (
  [
    [880, 0.55],
    [784, 0.25],
    [698, 0.25],
    [784, 0.3],
    [880, 0.9],
    [784, 0.25],
    [698, 0.3],
    [659, 0.3],
    [587, 1.1],
  ] as const
).map(([hz, long]) => {
  const at = next;
  next += long;
  return { at, long, hz };
});

/** What is played in a film of so many seconds: nothing is left sounding when the car is reached. */
export function score(seconds: number): { karnay: Note[]; surnay: Note[] } {
  const fits = (n: Note) => n.at + n.long <= seconds - 0.5;
  return { karnay: KARNAY.filter(fits), surnay: SURNAY.filter(fits) };
}

/** How loud and how high the wind is when the camera flies `speed` metres a second; a jump between takes is no wind. */
export function windAt(speed: number): { level: number; hz: number } {
  // the flights reach some 450 m/s; a cut moves thousands in one frame
  const part = speed > 1500 ? 0 : Math.min(speed / 160, 1);
  return { level: 0.025 + part * 0.13, hz: 300 + part * 600 };
}

/** Plays into `out`; the fanfare is for who sees the whole film. */
export function filmSound(audio: BaseAudioContext, out: AudioNode, seconds: number, whole: boolean) {
  const bus = audio.createGain();
  bus.connect(out);
  const t0 = audio.currentTime + 0.05;

  const through = (type: BiquadFilterType, hz: number, q: number, to: AudioNode) => {
    const f = audio.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.connect(to);
    return f;
  };
  /** A note of a pipe: it swells, holds and dies away; `shake` is the depth of its trembling, in Hz. */
  const pipe = (to: AudioNode, n: Note, level: number, rise: number, shake: number) => {
    const [start, end] = [t0 + n.at, t0 + n.at + n.long];
    const g = audio.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(level, start + rise);
    g.gain.setValueAtTime(level, end - rise);
    g.gain.linearRampToValueAtTime(0, end + 0.1);
    g.connect(to);
    const o = audio.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(n.from ?? n.hz, start);
    o.frequency.exponentialRampToValueAtTime(n.hz, start + Math.min(0.35, n.long));
    const tremble = audio.createOscillator();
    tremble.frequency.value = 6;
    const depth = audio.createGain();
    depth.gain.value = shake;
    tremble.connect(depth).connect(o.frequency);
    o.connect(g);
    for (const source of [o, tremble]) {
      source.start(start);
      source.stop(end + 0.15);
    }
  };

  if (whole) {
    const { karnay, surnay } = score(seconds);
    // long brass, dark and wide
    const brass = through('lowpass', 900, 3, bus);
    for (const n of karnay) pipe(brass, n, 0.2, 0.18, 0.8);
    // a reed: thin, nasal, high
    const reed = through('bandpass', 1600, 1.4, through('highpass', 500, 0.7, bus));
    for (const n of surnay) pipe(reed, n, 0.22, 0.04, n.long > 0.5 ? 9 : 3);
  }

  const wind = audio.createGain();
  wind.gain.setValueAtTime(0, t0);
  wind.connect(bus);
  const hiss = noise(audio);
  const band = through('bandpass', 450, 0.8, wind);
  hiss.connect(band);
  hiss.stop(t0 + seconds + 1);

  return {
    /** Each frame of the flight: the wind goes with the camera, and dies down over the last second. */
    fly(speed: number) {
      const { level, hz } = windAt(speed);
      const left = t0 + seconds - audio.currentTime;
      wind.gain.setTargetAtTime(level * Math.max(0, Math.min(left, 1)), audio.currentTime, 0.2);
      band.frequency.setTargetAtTime(hz, audio.currentTime, 0.2);
    },
    /** For a skipped film, and at its end. */
    stop() {
      // a context that never started (no tap yet) would play it all later: cut it off instead
      if (audio.state !== 'running') return bus.disconnect();
      bus.gain.setTargetAtTime(0, audio.currentTime, 0.15);
      setTimeout(() => bus.disconnect(), 1000);
    },
  };
}
