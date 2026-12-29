// The wedding's music, made in the browser: the karnay's call, the surnay's tune and the doira's beat, counted from the
// show's beginning, so that everybody hears the same stroke at the moment the players' hands make it
// (pipeline/people/poses.py festive). No recordings, nothing to download.

/** Seconds of a bar: the doira's loop, the karnay's and the surnay's; a dance takes two, a clap a half. */
export const BAR = 1.2;
/** When in a bar the doira is struck: the low stroke first, then three on the rim. */
export const STROKES = [0, 0.4, 0.6, 0.8];
/** Metres the music is heard to. */
export const HEARD = 90;
// A mode of the region (D, E flat, F sharp, G, A, B flat, C, D) and a tune of four bars in it, four notes a bar.
const MODE = [293.66, 311.13, 369.99, 392, 440, 466.16, 523.25, 587.33];
const TUNE = [4, 4, 5, 4, 3, 4, 3, 2, 3, 3, 4, 3, 2, 1, 2, 0];

export interface Note {
  /** Seconds since the show began. */
  at: number;
  voice: 'low' | 'rim' | 'surnay' | 'karnay';
  hz: number;
  seconds: number;
}

/** What begins in [from, to), seconds since the show began. */
export function notes(from: number, to: number) {
  const out: Note[] = [];
  for (let bar = Math.floor(from / BAR); bar * BAR < to; bar++) {
    const start = bar * BAR;
    const add = (after: number, voice: Note['voice'], hz: number, seconds: number) => {
      const at = start + after;
      if (at >= from && at < to) out.push({ at, voice, hz, seconds });
    };
    for (const [i, after] of STROKES.entries()) add(after, i ? 'rim' : 'low', i ? 900 : 110, i ? 0.08 : 0.25);
    // The karnay calls low through every bar, the surnay plays over it: whoever is seen blowing is heard.
    add(0, 'karnay', bar % 2 ? 146.83 : 110, BAR * 0.92);
    for (let n = 0; n < 4; n++) add(n * (BAR / 4), 'surnay', MODE[TUNE[(bar % 4) * 4 + n]], BAR / 4);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** `only`: the voices of this gathering; all of them when not said. */
export function startMusic(only?: Note['voice'][]) {
  let audio: AudioContext | undefined;
  let out: GainNode;
  let hiss: AudioBuffer;
  /** Seconds of the show up to which the notes are already set. */
  let set = 0;
  const wake = () => {
    if (document.hidden) return;
    if (!audio) {
      audio = new AudioContext();
      out = audio.createGain();
      out.gain.value = 0;
      out.connect(audio.destination);
      hiss = audio.createBuffer(1, audio.sampleRate / 4, audio.sampleRate);
      const samples = hiss.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    if (audio.state !== 'running') void audio.resume();
  };
  let listening = false;
  /** Only once there is a wedding to hear: with the effect off the page gets no listener and no audio. */
  function listen() {
    if (listening || typeof addEventListener !== 'function') return;
    listening = true;
    // A browser lets a page make sound only once it has been touched.
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    if (navigator.userActivation?.hasBeenActive) wake();
  }

  function play(a: AudioContext, note: Note, when: number) {
    const gain = a.createGain();
    const drum = note.voice === 'low' || note.voice === 'rim';
    const loud = { low: 0.9, rim: 0.3, surnay: 0.16, karnay: 0.18 }[note.voice];
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(loud, when + (drum ? 0.004 : 0.05));
    gain.gain.setTargetAtTime(0, when + (drum ? 0.01 : note.seconds * 0.8), drum ? note.seconds / 3 : 0.04);
    gain.connect(out);
    const end = when + note.seconds + 0.2;
    const filter = a.createBiquadFilter();
    filter.connect(gain);
    if (note.voice === 'rim') {
      filter.type = 'highpass';
      filter.frequency.value = note.hz * 3;
      const source = a.createBufferSource();
      source.buffer = hiss;
      source.connect(filter);
      source.start(when);
      source.stop(end);
      return;
    }
    filter.type = 'lowpass';
    filter.frequency.value = note.voice === 'surnay' ? 3200 : note.voice === 'karnay' ? 900 : 400;
    const tone = a.createOscillator();
    tone.type = note.voice === 'low' ? 'sine' : note.voice === 'surnay' ? 'square' : 'sawtooth';
    tone.frequency.setValueAtTime(note.voice === 'low' ? note.hz * 1.6 : note.hz, when);
    if (note.voice === 'low') tone.frequency.exponentialRampToValueAtTime(note.hz, when + 0.08);
    // The surnay's tremble.
    if (note.voice === 'surnay') {
      const shake = a.createOscillator();
      const depth = a.createGain();
      shake.frequency.value = 6.5;
      depth.gain.value = note.hz * 0.012;
      shake.connect(depth).connect(tone.frequency);
      shake.start(when);
      shake.stop(end);
    }
    tone.connect(filter);
    tone.start(when);
    tone.stop(end);
  }

  return {
    /** `at`: seconds since the show began; `far`: metres to the wedding; `volume`: the game's own, 0..1. */
    update(at: number | undefined, far: number, volume: number) {
      if (at !== undefined && far < HEARD) listen();
      if (!audio) return;
      const loud = at === undefined ? 0 : volume * Math.max(0, 1 - far / HEARD) ** 2;
      out.gain.setTargetAtTime(loud * 0.6, audio.currentTime, 0.2);
      if (at === undefined || loud <= 0) return;
      // A new show, or one come back to after a while: nothing is caught up.
      if (set < at || set > at + 1) set = at;
      const to = at + 0.3;
      for (const note of notes(set, to))
        if (!only || only.includes(note.voice)) play(audio, note, audio.currentTime + note.at - at);
      set = to;
    },
  };
}
