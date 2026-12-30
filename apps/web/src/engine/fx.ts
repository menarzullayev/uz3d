// Which of the city's effects are on, in which of their looks, and how much of them this device can bear. Every effect asks
// here before it draws, so that one can be compared with none, and later shown to one half of the visitors only.

import type { Tier } from '@uz3d/core';
import { nextShow, SHOWS, type Show, type ShowKind, showAt } from '@uz3d/core/rules/shows';

export const FX = [
  'opening',
  'smoke',
  'dust',
  'sparks',
  'skids',
  'spray',
  'blur',
  'shake',
  'nightlights',
  'fireworks',
  'fountain',
  'wedding',
  'navruz',
  'replay',
  // Of the first scene (src/scene): the camera's own play, light through the trees, glow, depth, the sky on the road,
  // what lives round the car, and the tiles that part before it.
  'parallax',
  'rays',
  'glow',
  'depth',
  'mirror',
  'life',
  'tiles',
] as const;
export type Fx = (typeof FX)[number];
export type Look = 'a' | 'b' | 'c';

/** What makes some people sick: off for whoever asked their device for less motion. */
const MOVING: Fx[] = ['blur', 'shake', 'parallax'];
const SHARE: Record<Tier, number> = { low: 0.35, mid: 0.6, high: 1 };

export interface FxService {
  on(name: Fx): boolean;
  /** The player's own choice, from the settings; the address still wins. */
  set(name: Fx, on: boolean): void;
  /** Of the looks an effect was made in, the one to draw. */
  look(name: Fx): Look;
  /** 0..1: how much of an effect to draw, by the device's strength and by how well it keeps up. */
  readonly much: number;
  /** The device was asked for less motion: long camera flights are cut short too. */
  readonly calm: boolean;
  /** What the city shows now, by the clock everybody shares; nothing when its effect is off. */
  show(kind: ShowKind): Show | undefined;
}
declare module './feature.ts' {
  interface Services {
    fx: FxService;
  }
}

/**
 * `?fx=none` turns all off, `?fx=-smoke,opening:b` one off and another to its second look, `?fx=none,dust` leaves one.
 * `?show=fireworks` begins that show with the page, whatever the hour, and begins it again when it is over.
 */
export function createFx(params: URLSearchParams, tier: Tier, now: () => number, calm = false) {
  const asked = new Map<Fx, boolean>();
  const looks = new Map<Fx, Look>();
  for (const word of (params.get('fx') ?? '').split(',')) {
    if (word === 'none') for (const name of FX) asked.set(name, false);
    const [, off, name, look] = /^(-?)(\w+)(?::([abc]))?$/.exec(word) ?? [];
    if (!FX.includes(name as Fx)) continue;
    asked.set(name as Fx, !off);
    if (look) looks.set(name as Fx, look as Look);
  }
  const chosen = new Map<Fx, boolean>(calm ? MOVING.map((name) => [name, false]) : []);
  const forced = SHOWS.find((kind) => kind === params.get('show'));
  const since = now();
  let share = 1;
  const on = (name: Fx) => asked.get(name) ?? chosen.get(name) ?? true;
  return {
    on,
    set: (name: Fx, is: boolean) => void chosen.set(name, is),
    look: (name: Fx) => looks.get(name) ?? 'a',
    get much() {
      return SHARE[tier] * share;
    },
    calm,
    show(kind: ShowKind) {
      if (!on(kind)) return;
      if (kind !== forced) return showAt(kind, now());
      const { lasts } = showAt(kind, nextShow(kind, since))!;
      return { kind, at: ((now() - since) / 1000) % lasts, lasts, big: params.has('big') };
    },
    /** The picture is drawn with this part of its pixels because the device was too slow (pace.ts): fewer effects as well. */
    slower(scale: number) {
      share = Math.min(1, Math.max(0.3, (scale - 0.5) * 2));
    },
  };
}
