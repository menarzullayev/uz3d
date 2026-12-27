// Sound. Browsers allow it only after the player has pressed or touched something, so it starts then.
import type { Feature } from '../engine/feature.ts';
import { cityMix } from './city.ts';
import { startCity } from './city-synth.ts';
import { motorOf } from './engine.ts';
import { startSynth } from './synth.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** 0 is silent, 1 is full; remembered in this browser. */
    sound: { volume: number };
  }
}

const KEY = 'uz3d.volume';
const GAS = ['KeyW', 'ArrowUp'];

function remembered(): number {
  try {
    const v = Number(localStorage.getItem(KEY) ?? '0.7');
    return v >= 0 && v <= 1 ? v : 0.7;
  } catch {
    return 0.7;
  }
}

let synth: ReturnType<typeof startSynth> | undefined;
let city: ReturnType<typeof startCity> | undefined;
let gas = false;
/** The code of the place one is inside of. */
let inside: string | undefined;

const audio: Feature = {
  name: 'audio',
  late: true,
  after: ['vehicles'], // this frame's speed, not the last one's
  start(ctx) {
    let volume = remembered();
    ctx.provide('sound', {
      get volume() {
        return volume;
      },
      set volume(v) {
        volume = Math.min(1, Math.max(0, v));
        synth?.volume(volume);
        try {
          localStorage.setItem(KEY, String(volume));
        } catch {}
      },
    });

    let context: AudioContext | undefined;
    const wake = () => {
      if (document.hidden) return;
      if (!context) {
        context = new AudioContext();
        synth = startSynth(context);
        city = startCity(context, synth.out);
        synth.volume(volume);
      }
      // iOS says 'interrupted' after a call or an alarm, not 'suspended'
      if (context.state !== 'running') void context.resume();
    };
    for (const type of ['keydown', 'pointerdown', 'pointerup'] as const) addEventListener(type, wake);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void context?.suspend();
      else void context?.resume();
    });
    ctx.on('place:change', (code) => {
      inside = code;
    });
    // the pedal, as the driving code hears it: the thumb pad speaks in the same keys
    const still = () => synth?.still();
    ctx.on('net:place', still);
    document.getElementById('reset')?.addEventListener('click', still);
    addEventListener('keydown', (e) => {
      if (GAS.includes(e.code)) gas = true;
      if (e.code === 'KeyR') still();
    });
    addEventListener('keyup', (e) => {
      if (GAS.includes(e.code)) gas = false;
    });
    addEventListener('blur', () => {
      gas = false;
    });
  },
  update(dt, ctx) {
    const player = ctx.find('player');
    if (!synth || !player) return;
    // on foot the walking keys are not the pedal
    if (player.onFoot) synth.off();
    else synth.update(player.speed, gas, motorOf(player.car), dt);
    city?.update(cityMix(player.position, player.speed, ctx.stage.day.dark.value, inside), dt);
  },
};

export default audio;
