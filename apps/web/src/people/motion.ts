// Which animation a person plays, where in it, and which detail level is drawn. No graphics here.
import type { Body } from './looks.ts';

const GAITS = ['stroll', 'walk', 'jog', 'run'] as const;
type Gait = (typeof GAITS)[number];
export type Clip =
  | Gait
  | 'idle'
  | 'idle_back'
  | 'idle_hip'
  | 'phone'
  | 'phonestand'
  | 'wave'
  | 'talk'
  | 'bow'
  | 'door'
  | 'sitdown'
  | 'sit'
  | 'standup'
  | 'getin'
  | 'drive'
  | 'getout'
  | 'jump'
  | 'dance'
  | 'sitground'
  | 'onground'
  | 'riseground'
  // The festivals' (pipeline/people/poses.py festive).
  | 'karnay'
  | 'surnay'
  | 'doira'
  | 'clap'
  | 'stir'
  | 'kite'
  | 'film'
  | 'lookup';
/** What is done at a festival, for as long as one is told to. */
const FESTIVE = ['karnay', 'surnay', 'doira', 'clap', 'stir', 'kite', 'film', 'lookup'] as const;
/** What a standing person is told to do. `bow` and `door` happen once, the others last until taken back. */
export type Action = 'sit' | 'drive' | 'talk' | 'wave' | 'bow' | 'door' | 'dance' | 'rest' | (typeof FESTIVE)[number];
export const ACTIONS: Record<Action, { enter?: Clip; hold?: Clip; leave?: Clip }> = {
  sit: { enter: 'sitdown', hold: 'sit', leave: 'standup' },
  // The person stands beside the left door, facing the way the car does; the seat is 0.75 m to their right.
  drive: { enter: 'getin', hold: 'drive', leave: 'getout' },
  talk: { hold: 'talk' },
  wave: { hold: 'wave' },
  bow: { enter: 'bow' },
  door: { enter: 'door' },
  dance: { hold: 'dance' },
  // On the ground, cross-legged.
  rest: { enter: 'sitground', hold: 'onground', leave: 'riseground' },
  ...(Object.fromEntries(FESTIVE.map((clip) => [clip, { hold: clip }])) as Record<
    (typeof FESTIVE)[number],
    { hold: Clip }
  >),
};
/** What the protocol's gestures look like, by their number: none, wave, bow, sit, dance. */
export const GESTURES: (Action | undefined)[] = [undefined, 'wave', 'bow', 'rest', 'dance'];
/** Every clip the game asks people.glb for. */
export const CLIP_NAMES: Clip[] = [
  ...GAITS,
  'idle',
  'idle_back',
  'idle_hip',
  'phone',
  'phonestand',
  'jump',
  ...Object.values(ACTIONS).flatMap((a) => [a.enter, a.hold, a.leave].filter((c) => c !== undefined)),
];
/** Clips that stop at their last frame. */
const ONCE = new Set<Clip>(['bow', 'door', 'sitdown', 'standup', 'getin', 'getout', 'jump', 'sitground', 'riseground']);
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
  /** How this person waits. */
  stand: Clip;
}
/** The ways of waiting, handed out in turn: arms down, hands behind the back, a hand on the hip, at the phone. */
export const STANDS: Clip[] = ['idle', 'idle_back', 'idle', 'idle_hip', 'phonestand'];
export const FADE = 0.3;

export const motion = (clip: Clip = 'idle', time = 0, stand: Clip = 'idle'): Motion => ({
  clip,
  time,
  from: clip,
  fromTime: 0,
  fade: 0,
  stand,
});

/** m/s between neighbouring gaits. */
const LIMITS = [1.0, 1.9, 2.8];
const STILL = 0.12;

/** The margins keep a person at a border speed from switching every frame. */
function gait(speed: number, now: Clip): Gait {
  const was = GAITS.indexOf(now as Gait);
  let i = 0;
  while (i < LIMITS.length && speed >= LIMITS[i] + (was < 0 ? 0 : was > i ? -0.1 : 0.1)) i++;
  return GAITS[i];
}

/** The next clip. `done`: the clip that plays once has reached its end. */
export function clipFor(
  speed: number,
  onPhone: boolean,
  now: Clip,
  action?: Action,
  done = false,
  airborne = false,
  stand: Clip = 'idle',
): Clip {
  if (airborne) return 'jump';
  const moving = now === 'phone' || (GAITS as readonly Clip[]).includes(now);
  if (speed >= (moving ? STILL : STILL + 0.08)) {
    if (onPhone && speed < LIMITS[0] + (now === 'phone' ? 0.4 : 0.2)) return 'phone';
    return gait(speed, now);
  }
  const want = action && ACTIONS[action];
  // Getting up from a seat comes before anything else; asking for the same seat again turns back.
  const seat = Object.values(ACTIONS).find((a) => a.leave && (a.hold === now || a.enter === now));
  if (seat && seat !== want) return seat.leave!;
  if ((now === 'standup' || now === 'getout' || now === 'riseground') && !done && want?.leave !== now) return now;
  if (!want) return onPhone ? 'phonestand' : stand;
  const { enter, hold } = want;
  if (now === hold) return now;
  if (!enter) return hold!;
  return now === enter && done && hold ? hold : enter;
}

/** Sitting down and getting up (also into and out of the car) are the same movement, one played backwards. */
const reverses = (a: Clip, b: Clip) =>
  Object.values(ACTIONS).some((x) => x.leave && ((x.enter === a && x.leave === b) || (x.enter === b && x.leave === a)));

/** Moves a person on by `dt` seconds. True when an action that happens once is over. */
export function advance(
  m: Motion,
  clips: Clips,
  body: Body,
  speed: number,
  onPhone: boolean,
  fps: number,
  dt: number,
  action?: Action,
  airborne = false,
): boolean {
  const done = ONCE.has(m.clip) && m.time >= clips[`${body}_${m.clip}`].frames - 1;
  const over = done && action !== undefined && ACTIONS[action].enter === m.clip && !ACTIONS[action].hold;
  const next = clipFor(speed, onPhone, m.clip, action, done, airborne, m.stand);
  if (next !== m.clip) {
    m.from = m.clip;
    m.fromTime = m.time;
    const was = clips[`${body}_${m.clip}`];
    const is = clips[`${body}_${next}`];
    const back = reverses(m.clip, next);
    // Turning back half way goes on from the same pose. Gaits start with the same foot forward, so the step goes on
    // at the same point of the cycle.
    if (back) m.time = Math.max(0, is.frames - 1 - m.time);
    else m.time = was.speed && is.speed ? ((m.time % was.frames) / was.frames) * is.frames : 0;
    m.clip = next;
    m.fade = back ? 0 : 1;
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
  return over;
}

/** Row of the animation texture for the current clip and for the fading one. */
export function rows(m: Motion, clips: Clips, body: Body): [now: number, before: number, fade: number] {
  const row = (clip: Clip, time: number) => {
    const span = clips[`${body}_${clip}`];
    const frame = Math.floor(time);
    return span.start + (ONCE.has(clip) ? Math.min(frame, span.frames - 1) : frame % span.frames);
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
  // The finest body has faces and fingers, some 7000 triangles: such a phone draws none.
  low: { near: 5, mid: 12, far: 90, nearCap: 0 },
  mid: { near: 16, mid: 45, far: 350, nearCap: 12 },
  high: { near: 22, mid: 60, far: 500, nearCap: 30 },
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
