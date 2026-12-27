// Which animation a person plays, where in it, and which detail level is drawn. No graphics here.
import type { Body } from './looks.ts';

export type Clip = 'idle' | 'walk' | 'stroll' | 'phone';
/** One clip of the baked animation texture: its rows and the ground speed at which the feet do not slide. */
export interface Span {
  start: number;
  frames: number;
  speed: number;
}
export type Clips = Record<`${Body}_${Clip}`, Span>;

export interface Motion {
  clip: Clip;
  /** Frames into the clip, not wrapped. */
  time: number;
  from: Clip;
  fromTime: number;
  /** Share of the previous clip that is still visible, 1 → 0. */
  fade: number;
}
export const FADE = 0.3;

export const motion = (clip: Clip = 'idle', time = 0): Motion => ({ clip, time, from: clip, fromTime: 0, fade: 0 });

/** Walking speeds below this look better with the slow gait. */
const BRISK = 1.0;
const STILL = 0.12;

/** The clip for a ground speed. The margins keep a person at a border speed from switching every frame. */
export function clipFor(speed: number, onPhone: boolean, now: Clip): Clip {
  if (speed < (now === 'idle' ? STILL + 0.08 : STILL)) return 'idle';
  if (onPhone && speed < BRISK + (now === 'phone' ? 0.4 : 0.2)) return 'phone';
  return speed < (now === 'walk' ? BRISK - 0.1 : BRISK + 0.1) ? 'stroll' : 'walk';
}

export function advance(m: Motion, clips: Clips, body: Body, speed: number, onPhone: boolean, fps: number, dt: number) {
  const next = clipFor(speed, onPhone, m.clip);
  if (next !== m.clip) {
    m.from = m.clip;
    m.fromTime = m.time;
    // Walking clips start with the same foot forward, so the step goes on at the same point of the cycle.
    const was = clips[`${body}_${m.clip}`];
    const is = clips[`${body}_${next}`];
    m.time = was.speed && is.speed ? ((m.time % was.frames) / was.frames) * is.frames : 0;
    m.clip = next;
    m.fade = 1;
  }
  const step = (clip: Clip) => {
    const span = clips[`${body}_${clip}`];
    const rate = span.speed ? Math.min(1.8, Math.max(0.4, speed / span.speed)) : 1;
    return dt * fps * rate;
  };
  m.time += step(m.clip);
  if (m.fade > 0) {
    m.fromTime += step(m.from);
    m.fade = Math.max(0, m.fade - dt / FADE);
  }
}

/** Row of the animation texture for the current clip and for the fading one. */
export function rows(m: Motion, clips: Clips, body: Body): [now: number, before: number, fade: number] {
  const row = (clip: Clip, time: number) => {
    const span = clips[`${body}_${clip}`];
    return span.start + (Math.floor(time) % span.frames);
  };
  return [row(m.clip, m.time), row(m.from, m.fromTime), m.fade];
}

export interface Ranges {
  /** Metres: finest mesh up to here... */
  near: number;
  /** ...middle mesh up to here, coarse mesh beyond... */
  mid: number;
  /** ...and nothing beyond this. */
  far: number;
  /** At most this many people in the finest mesh. */
  nearCap: number;
}
export const RANGES: Record<'low' | 'mid' | 'high', Ranges> = {
  // Redmi A5 draws 23 frames a second without people: they are seen only close by there.
  low: { near: 8, mid: 24, far: 90, nearCap: 4 },
  mid: { near: 16, mid: 45, far: 350, nearCap: 24 },
  high: { near: 22, mid: 60, far: 500, nearCap: 40 },
};

/** The radius of the finest mesh: `near`, or less when more than `nearCap` people stand inside it. */
export function nearRadius(distances: number[], r: Ranges): number {
  const close = distances.filter((d) => d < r.near);
  return close.length > r.nearCap ? close.sort((a, b) => a - b)[r.nearCap] : r.near;
}

/** 0, 1, 2 = detail level; -1 = not drawn. */
export function lodFor(distance: number, r: Ranges, finest = r.near): number {
  if (distance >= r.far) return -1;
  if (distance < finest) return 0;
  return distance < r.mid ? 1 : 2;
}
