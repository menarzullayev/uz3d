// The sound of the streets, made in the browser like the car's: a far hum, birds or crickets, a bazaar's many voices.
import type { Mix } from './city.ts';
import { noise } from './synth.ts';

export function startCity(audio: AudioContext, out: AudioNode) {
  const gain = (value: number, to: AudioNode) => {
    const g = audio.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const hiss = noise(audio);
  const band = (hz: number, q: number, to: AudioNode) => {
    const f = audio.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = hz;
    f.Q.value = q;
    hiss.connect(f);
    f.connect(to);
  };

  // the city far away
  const hum = gain(0.05, out);
  band(180, 0.5, hum);

  // a crowd: a few bands where voices are, each swelling at its own slow pace
  const market = gain(0, out);
  for (const [hz, pace] of [
    [350, 3.1],
    [600, 4.3],
    [900, 5.7],
    [1500, 2.3],
  ]) {
    const voice = gain(0.4, market);
    band(hz, 6, voice);
    const swell = audio.createOscillator();
    swell.frequency.value = pace;
    const depth = audio.createGain();
    depth.gain.value = 0.25;
    swell.connect(depth).connect(voice.gain);
    swell.start();
  }

  // a bird is one tone that slides a few times
  const chirp = (level: number) => {
    const o = audio.createOscillator();
    const g = gain(0, out);
    o.connect(g);
    let at = audio.currentTime;
    const base = 2600 + Math.random() * 1800;
    for (let i = 0, n = 2 + Math.floor(Math.random() * 4); i < n; i++) {
      o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), at);
      o.frequency.exponentialRampToValueAtTime(base * (0.75 + Math.random() * 0.2), at + 0.07);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(level, at + 0.015);
      g.gain.linearRampToValueAtTime(0, at + 0.08);
      at += 0.1 + Math.random() * 0.08;
    }
    o.start();
    o.stop(at);
    o.onended = () => g.disconnect();
  };

  // a cricket is one high tone cut into four quick pulses
  const trill = (level: number) => {
    const o = audio.createOscillator();
    o.frequency.value = 4200 + Math.random() * 500;
    const g = gain(0, out);
    o.connect(g);
    let at = audio.currentTime;
    for (let i = 0; i < 4; i++) {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(level, at + 0.008);
      g.gain.linearRampToValueAtTime(0, at + 0.025);
      at += 0.045;
    }
    o.start();
    o.stop(at);
    o.onended = () => g.disconnect();
  };

  let wait = 1;
  let cricket = 0;
  return {
    update(mix: Mix, dt: number) {
      // a stopped clock would pile every chirp on one instant, to burst out together later
      if (audio.state !== 'running') return;
      market.gain.setTargetAtTime(mix.market, audio.currentTime, 0.4);
      hum.gain.setTargetAtTime(0.05 * mix.traffic, audio.currentTime, 0.4);
      cricket -= dt;
      if (cricket <= 0) {
        cricket = 0.35 + Math.random() * 0.5;
        if (mix.crickets > 0.05) trill(0.025 * mix.crickets);
      }
      wait -= dt;
      if (wait > 0) return;
      wait = 0.6 + Math.random() * 2.5;
      if (mix.birds > 0.05) chirp(0.07 * mix.birds);
    },
  };
}
