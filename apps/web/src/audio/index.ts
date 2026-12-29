// Sound. Browsers allow it only after the player has pressed or touched something, so it starts then.
import { Flag } from '@uz3d/core';
import type { Feature } from '../engine/feature.ts';
import { cityMix } from './city.ts';
import { startCity } from './city-synth.ts';
import { motorOf } from './engine.ts';
import { filmSound } from './film.ts';
import { createHorn, createOthersHorns, hornVoice } from './horn.ts';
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

const horn = createHorn();
const othersHorns = createOthersHorns();
/** One's own horn, and one for the loudest of the others. */
let horns: [ReturnType<typeof hornVoice>, ReturnType<typeof hornVoice>] | undefined;
let synth: ReturnType<typeof startSynth> | undefined;
let city: ReturnType<typeof startCity> | undefined;
let gas = false;
/** What silences the opening film's sound while it plays. */
let filmed: (() => void) | undefined;
/** The code of the place one is inside of. */
let inside: string | undefined;

const audio: Feature = {
  name: 'audio',
  // not `late`: the opening film begins with `ready`, and is heard from its first second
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
        horns = [hornVoice(context, synth.out), hornVoice(context, synth.out)];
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
    ctx.on('film:began', ({ seconds, whole }) => {
      // the click that asked for the film may have been before this, or a key the newcomer's page kept to itself
      if (navigator.userActivation?.hasBeenActive) wake();
      if (context && synth) filmed = filmSound(context, synth.out, seconds, whole);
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
      if (e.code === 'KeyZ' && !e.ctrlKey && !e.metaKey && !e.altKey) horn.press();
    });
    addEventListener('keyup', (e) => {
      if (GAS.includes(e.code)) gas = false;
      if (e.code === 'KeyZ') horn.release();
    });
    addEventListener('blur', () => {
      gas = false;
      horn.release();
    });
    const button = document.getElementById('horn');
    // held by a thumb, the second one too, while the first drives
    button?.addEventListener('pointerdown', (e) => {
      // first: a screen reader's made-up pointer cannot be captured, and that throws
      horn.press();
      button.setPointerCapture(e.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button?.addEventListener(type, () => horn.release());
    button?.addEventListener('contextmenu', (e) => e.preventDefault());
    button?.addEventListener('click', (e) => {
      if (!e.detail) horn.blow();
      else button.blur(); // a finger or a mouse: the space bar goes back to braking
    });
  },
  update(dt, ctx) {
    // skipped or over: what has not sounded yet is not owed
    if (filmed && !ctx.find('director')?.busy) {
      filmed();
      filmed = undefined;
    }
    const player = ctx.find('player');
    if (!player) return;
    const blowing = horn.step(dt, !player.onFoot);
    // the others are told by the car's flags: the driving code writes them before this in a frame, `net` sends after
    if (!player.onFoot) player.flags = blowing ? player.flags | Flag.Horn : player.flags & ~Flag.Horn;
    if (!synth) return;
    horns?.[0](blowing ? 1 : 0, motorOf(player.car) === 'diesel');
    const { x, z } = player.position;
    horns?.[1](othersHorns(ctx.find('link')?.others() ?? [], x, z, dt));
    // on foot the walking keys are not the pedal
    if (player.onFoot) synth.off();
    else synth.update(player.speed, gas, motorOf(player.car), dt);
    city?.update(cityMix(player.position, player.speed, ctx.stage.day.dark.value, inside), dt);
  },
};

export default audio;
