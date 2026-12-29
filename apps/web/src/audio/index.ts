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
    /**
     * `volume`: 0 is silent, 1 is full; remembered in this browser. `tape`: the game's own sound for a clip, nothing
     * while muted or before a first press. It holds what the game makes, never a microphone or anybody's voice.
     */
    sound: { volume: number; tape(): Tape | undefined };
  }
}

export interface Tape {
  stream: MediaStream;
  /** What the clip's car does, told each frame: it is heard instead of the one standing by. */
  car(speed: number, gas: boolean, horn: boolean): void;
  end(): void;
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
let context: AudioContext | undefined;
let synth: ReturnType<typeof startSynth> | undefined;
let city: ReturnType<typeof startCity> | undefined;
let gas = false;
/** The car of a clip that is being recorded. */
let taped: { speed: number; gas: boolean; horn: boolean } | undefined;
/** The opening film's sound while it plays, and where its camera was a frame ago. */
let filmed: ReturnType<typeof filmSound> | undefined;
let was: { x: number; y: number; z: number; t: number } | undefined;
/** The code of the place one is inside of. */
let inside: string | undefined;

const audio: Feature = {
  name: 'audio',
  // Not `late`: the opening film begins with `ready`, and is heard from its first second. No sound is a file, and the
  // city's and the horns' voices are made only once one can drive (`update`).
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
      tape() {
        // iOS keeps it 'interrupted' after a call until the next press: its silent track would stall the recorder
        if (context?.state !== 'running' || !synth || !volume) return;
        const { out, still } = synth;
        const sink = context.createMediaStreamDestination();
        out.connect(sink);
        return {
          stream: sink.stream,
          car(speed, gas, horn) {
            if (!taped) still(); // another drive starts: no crash is heard for the jump to its speed
            taped = { speed, gas, horn };
          },
          end() {
            out.disconnect(sink);
            taped = undefined;
            still();
          },
        };
      },
    });

    const wake = () => {
      if (document.hidden) return;
      if (!context) {
        context = new AudioContext();
        synth = startSynth(context);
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
      // muted: nothing is even made
      if (!context || !synth || !volume) return;
      filmed = filmSound(context, synth.out, seconds, whole);
      synth.hush(seconds);
      was = undefined;
      // after the frame's drawing the camera stands where the film put it: during `update` the car's own has it
      const follow = (t: number) => {
        if (!filmed) return;
        const { x, y, z } = ctx.stage.camera.position;
        if (was && t > was.t) filmed.fly((Math.hypot(x - was.x, y - was.y, z - was.z) * 1000) / (t - was.t));
        was = { x, y, z, t };
        requestAnimationFrame(follow);
      };
      requestAnimationFrame(follow);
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
      filmed.stop();
      synth?.hush();
      filmed = undefined;
    }
    const player = ctx.find('player');
    if (!player) return;
    const blowing = horn.step(dt, !player.onFoot);
    // the others are told by the car's flags: the driving code writes them before this in a frame, `net` sends after
    if (!player.onFoot) player.flags = blowing ? player.flags | Flag.Horn : player.flags & ~Flag.Horn;
    if (!synth || !context) return;
    // made at the first frame, not while the city loads: a press on the loading screen must not cost it time
    city ??= startCity(context, synth.out);
    horns ??= [hornVoice(context, synth.out), hornVoice(context, synth.out)];
    horns[0]((taped?.horn ?? blowing) ? 1 : 0, motorOf(player.car) === 'diesel');
    const { x, z } = player.position;
    horns[1](othersHorns(ctx.find('link')?.others() ?? [], x, z, dt));
    // on foot the walking keys are not the pedal
    const car = taped ?? (player.onFoot ? undefined : { speed: player.speed, gas });
    if (car) synth.update(car.speed, car.gas, motorOf(player.car), dt);
    else synth.off();
    city.update(cityMix(player.position, car?.speed ?? player.speed, ctx.stage.day.dark.value, inside), dt);
  },
};

export default audio;
