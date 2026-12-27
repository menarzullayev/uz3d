// The horn: held by a key or a finger, told to the others by the flag the protocol has for it, and heard from their
// cars when near. Nobody may lean on it: after a few seconds it falls silent until let go.
import { Flag } from '@uz3d/core';

/** Seconds one blow may sound. */
export const LONGEST = 3;
/** Metres a horn is heard to. */
export const HEARD = 90;
/** Seconds a blow lasts that no finger holds. */
const TAP = 0.6;
/** The shortest a press sounds: a tap quicker than a slow phone's frame must not be lost. */
const SHORT = 0.25;

export function createHorn() {
  let held = false;
  let tap = 0;
  let sounded = 0;
  return {
    press() {
      held = true;
    },
    release() {
      if (held) tap = Math.max(tap, SHORT - sounded);
      held = false;
    },
    /** From a keyboard's Enter or a screen reader, which hold nothing down. */
    blow() {
      tap = TAP;
    },
    /** Whether it sounds in this frame. */
    step(dt: number, driving: boolean) {
      if (!driving) tap = 0;
      if (!driving || !(held || tap > 0)) {
        sounded = 0;
        return false;
      }
      tap -= dt;
      sounded += dt;
      return sounded <= LONGEST;
    },
  };
}

interface Other {
  id: number;
  x: number;
  z: number;
  flags: number;
}

/** How loud the horns around are, 0..1: the nearest counts. A car that never stops sounding is left unheard. */
export function createOthersHorns() {
  let since = new Map<number, number>();
  return (others: readonly Other[], x: number, z: number, dt: number) => {
    const sounding = new Map<number, number>();
    let loud = 0;
    for (const o of others) {
      // on foot the same bits say which gesture is made (protocol.ts), and two of them have the horn's bit
      if (!(o.flags & Flag.Horn) || o.flags & Flag.OnFoot) continue;
      const long = (since.get(o.id) ?? 0) + dt;
      sounding.set(o.id, long);
      // half a second over: what arrives over the network is stretched a little
      if (long <= LONGEST + 0.5) loud = Math.max(loud, 1 - Math.hypot(o.x - x, o.z - z) / HEARD);
    }
    since = sounding;
    return loud;
  };
}

/** Two pipes a third apart, silent until told a level; a heavy car's are lower. */
export function hornVoice(audio: AudioContext, out: AudioNode) {
  const gain = audio.createGain();
  gain.gain.value = 0;
  gain.connect(out);
  const soften = audio.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.value = 2400;
  soften.connect(gain);
  const pipes = [420, 505].map((hz) => {
    const o = audio.createOscillator();
    o.type = 'square';
    o.frequency.value = hz;
    o.connect(soften);
    o.start();
    return { o, hz };
  });
  let was = 0;
  return (level: number, heavy = false) => {
    if (level === was) return;
    was = level;
    if (level) for (const { o, hz } of pipes) o.frequency.value = heavy ? hz * 0.7 : hz;
    gain.gain.setTargetAtTime(level * 0.16, audio.currentTime, 0.015);
  };
}
