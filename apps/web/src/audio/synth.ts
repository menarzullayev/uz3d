// The car's voice, made in the browser: two tones for the motor, filtered noise for tyres, wind and crashes.
// No recordings, so nothing to download and every speed has its own pitch.
import { bang, firing, type Motor, revs } from './engine.ts';

/** Seconds for a knob to reach its new value: no clicks, no lag to notice. */
const SMOOTH = 0.05;

export function noise(audio: BaseAudioContext): AudioBufferSourceNode {
  const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

/** `out` carries everything: the city's sound joins it, so one volume rules both. */
export function startSynth(audio: AudioContext) {
  const out = audio.createGain();
  out.connect(audio.destination);
  const gain = (to: AudioNode) => {
    const g = audio.createGain();
    g.gain.value = 0;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, hz: number, to: AudioNode) => {
    const f = audio.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.connect(to);
    return f;
  };

  // the car's own sounds together: the opening film holds them back until it lands
  const car = audio.createGain();
  car.connect(out);

  const motorGain = gain(car);
  const tone = filter('lowpass', 500, motorGain);
  const [main, under] = (['sawtooth', 'square'] as const).map((type) => {
    const o = audio.createOscillator();
    o.type = type;
    o.connect(tone);
    o.start();
    return o;
  });
  const hiss = noise(audio);
  const tyres = gain(car);
  hiss.connect(filter('bandpass', 700, tyres));
  const wind = gain(car);
  hiss.connect(filter('highpass', 1800, wind));
  const crash = gain(car);
  hiss.connect(filter('lowpass', 600, crash));

  const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, audio.currentTime, SMOOTH);
  let last = 0;
  return {
    out,
    volume(v: number) {
      set(out.gain, v);
    },
    /** Silent now, and back over the last two of so many seconds; without them, back at once. */
    hush(seconds?: number) {
      const t = audio.currentTime;
      car.gain.cancelScheduledValues(t);
      if (seconds === undefined) return void car.gain.setTargetAtTime(1, t, 0.2);
      car.gain.setTargetAtTime(0, t, 0.05);
      car.gain.setTargetAtTime(1, t + Math.max(0, seconds - 2), 0.7);
    },
    /** The car was put back on its wheels: the speed it lost was not a crash. */
    still() {
      last = 0;
    },
    /** Nobody is in the car: no motor, no tyres, no wind. */
    off() {
      for (const g of [motorGain, tyres, wind]) set(g.gain, 0);
      last = 0;
    },
    /** `gas`: the pedal is down. */
    update(speed: number, gas: boolean, motor: Motor, dt: number) {
      const { rpm } = revs(speed, motor);
      const electric = motor === 'electric';
      const hz = electric ? 180 + rpm / 9 : firing(rpm, motor);
      const wave = electric ? 'sine' : 'sawtooth';
      if (main.type !== wave) main.type = wave;
      set(main.frequency, hz);
      set(under.frequency, electric ? hz * 2 : hz / 2);
      set(tone.frequency, electric ? 4000 : 250 + rpm * 0.25 + (gas ? 700 : 0));
      const moving = Math.min(Math.abs(speed) / 30, 1);
      set(motorGain.gain, electric ? moving * (gas ? 0.09 : 0.05) : gas ? 0.22 : 0.12);
      set(tyres.gain, moving * 0.14);
      set(wind.gain, Math.min((speed / 40) ** 2, 1) * 0.1);
      const hit = bang(last, speed, dt);
      last = speed;
      if (hit) {
        crash.gain.cancelScheduledValues(audio.currentTime);
        crash.gain.setValueAtTime(1.2 * hit, audio.currentTime);
        crash.gain.setTargetAtTime(0, audio.currentTime + 0.02, 0.12);
      }
    },
  };
}
