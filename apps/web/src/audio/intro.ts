// The sound of the first scene (0003.A75), made in the browser and our own notes: the door and the motor as the hero
// gets in, a dutar as the camera lifts, then the doira and a wide pad, and at the end the tune goes low and narrow into
// the car's radio, which plays it on.

export type Voice = 'door' | 'shut' | 'starter' | 'dutar' | 'dum' | 'tak' | 'pad';
export interface Cue {
  /** Seconds from the moment the hero reaches for the door. */
  at: number;
  voice: Voice;
  hz?: number;
}

/** An eighth of the tune, s. Six make a bar, as the doira counts them. */
const EIGHTH = 0.22;
export const BAR = 6 * EIGHTH;
// on D, with the second lowered and the third raised
export const [D, Eb, Fs, G, A, Bb, C] = [293.66, 311.13, 369.99, 392, 440, 466.16, 523.25];
const TUNE = [
  [D, A, A, Bb, A, G],
  [Fs, G, A, G, Fs, Eb],
  [D, Fs, G, A, C, Bb],
  [A, G, Fs, Eb, D],
];
const DOIRA = ['dum', undefined, 'tak', 'dum', 'tak', 'tak'] as const;

/** One bar of the dutar, over its low open string, and of the doira. */
function bar(n: number, at: number, drum: boolean): Cue[] {
  const cues: Cue[] = [{ at, voice: 'dutar', hz: D / 2 }];
  for (const [i, hz] of TUNE[n % TUNE.length]!.entries()) cues.push({ at: at + i * EIGHTH, voice: 'dutar', hz });
  for (const [i, voice] of DOIRA.entries()) if (drum && voice) cues.push({ at: at + i * EIGHTH, voice });
  return cues;
}

/** What is heard from the door to the camera's landing: `boarding` s to get in, then `flying` s of flight. */
export function score(boarding: number, flying: number): Cue[] {
  const cues: Cue[] = [
    { at: 0.25, voice: 'door' },
    { at: 1.75, voice: 'shut' },
    { at: boarding - 0.1, voice: 'starter' },
    { at: boarding + 2.4, voice: 'pad' },
  ];
  // the dutar as the camera lifts, the doira from its second bar
  for (let n = 0, at = boarding + 0.2; at < boarding + flying; n++, at += BAR) cues.push(...bar(n, at, n > 0));
  return cues;
}

/** The starter turns the motor over, it catches and settles: as the hero gets in, and at every later turn of the key. */
export function starter(audio: BaseAudioContext, out: AudioNode, at = audio.currentTime + 0.02) {
  /** A level of its own behind a low-pass. */
  const through = (hz: number) => {
    const level = audio.createGain();
    level.gain.value = 0;
    level.connect(out);
    const low = audio.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = hz;
    low.connect(level);
    return { level: level.gain, low };
  };
  const saw = (from: number, long: number, to: AudioNode) => {
    const o = audio.createOscillator();
    o.type = 'sawtooth';
    o.connect(to);
    o.start(from);
    o.stop(from + long);
    return o.frequency;
  };
  const cranked = through(700);
  cranked.level.setValueAtTime(0.1, at);
  for (let i = 1; i <= 6; i++) cranked.level.linearRampToValueAtTime(i % 2 ? 0.02 : 0.1, at + i * 0.09);
  cranked.level.setValueAtTime(0, at + 0.6);
  saw(at, 0.6, cranked.low).value = 62;
  const caught = through(500);
  caught.level.setValueAtTime(0, at + 0.55);
  caught.level.linearRampToValueAtTime(0.22, at + 0.75);
  caught.level.linearRampToValueAtTime(0, at + 1.6);
  const turns = saw(at + 0.55, 1.1, caught.low);
  turns.setValueAtTime(45, at + 0.55);
  turns.exponentialRampToValueAtTime(95, at + 0.85);
  turns.exponentialRampToValueAtTime(55, at + 1.6);
}

/** Plays the scene into `out`; nothing at all is made for who has the sound off. */
export function startIntro(audio: BaseAudioContext, out: AudioNode, volume: number, boarding: number, flying: number) {
  if (!volume) return;
  const rate = audio.sampleRate;
  const t0 = audio.currentTime + 0.05;
  const end = boarding + flying;

  const gain = (to: AudioNode, value = 1) => {
    const g = audio.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, hz: number, to: AudioNode, q = 0.7) => {
    const f = audio.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.connect(to);
    return f;
  };
  // the tune apart from the door and the motor: it alone goes into the radio, and the radio's button rules it
  const power = gain(out);
  const low = filter('lowpass', 12_000, power);
  const high = filter('highpass', 20, low);
  const music = gain(high);
  const turn = t0 + end - 1;
  for (const [param, from, to] of [
    [low.frequency, 12_000, 2200],
    [high.frequency, 20, 320],
    [music.gain, 1, 0.45],
  ] as const) {
    param.setValueAtTime(from, turn);
    param.linearRampToValueAtTime(to, turn + 1.2);
  }

  const hiss = audio.createBuffer(1, rate / 2, rate);
  const samples = hiss.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  /** A plucked string (Karplus and Strong): noise going round a delay of one period and dulling. */
  const strings = new Map<number, AudioBuffer>();
  const string = (hz: number) => {
    let buffer = strings.get(hz);
    if (buffer) return buffer;
    buffer = audio.createBuffer(1, Math.round(rate * 1.1), rate);
    const d = buffer.getChannelData(0);
    const period = Math.round(rate / hz);
    for (let i = 0; i < d.length; i++)
      d[i] = i < period ? Math.random() * 2 - 1 : 0.498 * (d[i - period]! + (d[i - period - 1] ?? 0));
    strings.set(hz, buffer);
    return buffer;
  };
  const play = (buffer: AudioBuffer, at: number, long: number, to: AudioNode) => {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(to);
    source.start(at);
    source.stop(at + long);
  };
  /** A level that starts at once and dies away. */
  const dying = (to: AudioNode, at: number, level: number, long: number) => {
    const g = gain(to, 0);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + long);
    return g;
  };
  const burst = (at: number, hz: number, q: number, level: number, long: number, to: AudioNode) =>
    play(hiss, at, long, filter('bandpass', hz, dying(to, at, level, long), q));
  const tone = (type: OscillatorType, at: number, long: number, to: AudioNode) => {
    const o = audio.createOscillator();
    o.type = type;
    o.connect(to);
    o.start(at);
    o.stop(at + long);
    return o;
  };
  /** A blow: a low tone that falls. */
  const thump = (at: number, from: number, to: number, level: number, long: number, into: AudioNode) => {
    const o = tone('sine', at, long, dying(into, at, level, long));
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + long);
  };

  const voices: Record<Voice, (at: number, hz: number) => void> = {
    door(at) {
      burst(at, 2200, 3, 0.5, 0.05, out);
      burst(at + 0.07, 700, 4, 0.2, 0.3, out);
    },
    shut(at) {
      thump(at, 110, 45, 0.8, 0.25, out);
      burst(at, 1200, 1, 0.5, 0.08, out);
    },
    starter: (at) => starter(audio, out, at),
    dutar(at, hz) {
      play(string(hz), at, 1.1, gain(music, hz < D ? 0.22 : 0.4));
    },
    dum(at) {
      thump(at, 150, 62, 0.5, 0.35, music);
    },
    tak(at) {
      burst(at, 3200, 5, 0.45, 0.09, music);
    },
    pad(at) {
      const swell = gain(music, 0);
      swell.gain.setValueAtTime(0, at);
      swell.gain.linearRampToValueAtTime(0.04, at + 1.8);
      swell.gain.setValueAtTime(0.04, at + 2.8);
      swell.gain.linearRampToValueAtTime(0, at + 4.6);
      const open = filter('lowpass', 300, swell);
      open.frequency.setValueAtTime(300, at);
      open.frequency.exponentialRampToValueAtTime(1800, at + 2.4);
      for (const note of [D / 4, A / 4, D / 2, Fs / 2])
        for (const cents of [-7, 7]) {
          const o = tone('sawtooth', at, 4.6, open);
          o.frequency.value = note;
          o.detune.value = cents;
        }
    },
  };
  const sound = (cues: Cue[], from: number) => {
    for (const cue of cues) voices[cue.voice](from + cue.at, cue.hz ?? 0);
  };
  const cues = score(boarding, flying);
  sound(cues, t0);

  // the radio goes on where the flight's last bar ends
  let n = cues.filter((c) => c.voice === 'dutar' && c.hz === D / 2).length;
  let next = t0 + boarding + 0.2 + n * BAR;
  let heard = true;
  return {
    /** Once a frame after the scene: whether the radio is on, and its next bar in time. */
    radio(on: boolean) {
      const now = audio.currentTime;
      if (on !== heard) {
        heard = on;
        power.gain.setTargetAtTime(on ? 1 : 0, now, 0.1);
      }
      if (!on || now + 0.5 < next) return;
      next = Math.max(next, now + 0.05);
      sound(bar(n++, 0, true), next);
      next += BAR;
    },
  };
}
