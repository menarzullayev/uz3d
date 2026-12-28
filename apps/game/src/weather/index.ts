// The city's weather, one for everybody like the traffic lights: Tashkent's real weather when the open source
// answers, our own schedule when it does not. Changes are slow.
import { createHash } from 'node:crypto';
import type { Weather } from '@uz3d/core';
import type { GameCtx, GameFeature, Player } from '../feature.ts';

declare module '../feature.ts' {
  interface GameServices {
    /** The weather as it is this moment, each 0..1: for whatever a wet or snowy street changes. */
    weather: { now(): Weather };
  }
}
const KEYS = ['cloud', 'rain', 'snow', 'fog', 'dust', 'wind'] as const;
const sky = (cloud: number, rain = 0, snow = 0, fog = 0, dust = 0) => ({ cloud, rain, snow, fog, dust });

export const KINDS = {
  clear: sky(0),
  fair: sky(0.35),
  overcast: sky(0.9),
  drizzle: sky(0.9, 0.3),
  rain: sky(1, 0.8),
  snow: sky(0.9, 0, 0.8),
  fog: sky(0.6, 0, 0, 0.8),
  dust: sky(0.3, 0, 0, 0, 0.8),
};
export type Kind = keyof typeof KINDS;

/** The WMO code the source gives, and how far one sees in metres. shortcut: it names no dust, a short sight is it. */
export function kindOf(code: number, visibility = Infinity): Kind {
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 63 && code <= 67) || code === 81 || code === 82 || code >= 95) return 'rain';
  if ((code >= 51 && code <= 61) || code === 80) return 'drizzle';
  if (visibility < 5000) return 'dust';
  return code === 0 ? 'clear' : code === 3 ? 'overcast' : 'fair';
}

/** Out of sixteen, by season: a summer in Tashkent has next to no rain, a winter has snow and fog. */
const times = (parts: Partial<Record<Kind, number>>) =>
  (Object.entries(parts) as [Kind, number][]).flatMap(([kind, n]) => Array<Kind>(n).fill(kind));
const WINTER = times({ clear: 2, fair: 3, overcast: 4, drizzle: 2, rain: 1, snow: 2, fog: 2 });
const SPRING = times({ clear: 3, fair: 4, overcast: 3, drizzle: 3, rain: 2, dust: 1 });
const SUMMER = times({ clear: 10, fair: 3, overcast: 1, dust: 2 });
const AUTUMN = times({ clear: 5, fair: 4, overcast: 3, drizzle: 2, rain: 1, fog: 1 });
const BY_MONTH = [WINTER, WINTER, SPRING, SPRING, SPRING, SUMMER, SUMMER, SUMMER, AUTUMN, AUTUMN, AUTUMN, WINTER];

const HALF_HOUR = 30 * 60_000;
/** Our own weather: the same for the same half hour, also after a restart. */
export function scheduled(now: number): Weather {
  const h = createHash('sha256')
    .update(`weather ${Math.floor(now / HALF_HOUR)}`)
    .digest();
  const month = new Date(now + 5 * 3_600_000).getUTCMonth(); // Tashkent is UTC+5
  const kind = BY_MONTH[month]![h[0]! % 16]!;
  return { ...KINDS[kind], wind: kind === 'dust' ? 0.8 : (1 + (h[1]! % 4)) / 10 };
}

export const mix = (a: Weather, b: Weather, t: number) =>
  Object.fromEntries(KEYS.map((k) => [k, Math.round((a[k] + (b[k] - a[k]) * t) * 100) / 100])) as unknown as Weather;

/** Tashkent's middle and nothing else: the request says nothing about us or about anybody who plays. */
export const SOURCE =
  'https://api.open-meteo.com/v1/forecast?latitude=41.31&longitude=69.28&current=weather_code,wind_speed_10m,visibility';
const EVERY = 15 * 60_000;
/** Three readings missed: what was read last is no longer the weather. */
const STALE = 3 * EVERY;
/** Seconds one weather takes to become the next. */
const OVER = 300;

export function weatherFeature(o: { url?: string; fetch?: typeof fetch; firstAfter?: number } = {}): GameFeature {
  const get = o.fetch ?? fetch;
  let ctx: GameCtx;
  let real: { weather: Weather; at: number } | undefined;
  let from: Weather;
  let to: Weather;
  /** When the change from `from` to `to` began, ms. */
  let since = -Infinity;
  let version = 0;
  let askAt = Infinity;
  /** What each player has last been told of. */
  const told = new Map<Player, number>();

  const read = async () => {
    const r = await get(o.url!, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    const { current: c } = (await r.json()) as {
      current?: { weather_code?: unknown; wind_speed_10m?: unknown; visibility?: unknown };
    };
    const { weather_code: code, wind_speed_10m: wind, visibility } = c ?? {};
    if (!Number.isInteger(code) || typeof wind !== 'number' || !(wind >= 0)) throw new Error('said nothing usable');
    const kind = kindOf(code as number, typeof visibility === 'number' ? visibility : undefined);
    // km/h; from 40 on the trees are bent as far as they go
    real = { weather: { ...KINDS[kind], wind: Math.min(1, Math.round(wind / 0.4) / 100) }, at: ctx.now() };
  };
  // not below nothing: the computer's clock may be set back
  const current = (now: number) => mix(from, to, Math.max(0, Math.min(1, (now - since) / (OVER * 1000))));
  const tell = (p: Player, now: number) => {
    const left = since + OVER * 1000 - now;
    const say = (w: Weather, over: number) => ctx.say(p.body.id, { type: 'weather', ...w, over });
    return left > 0 ? say(current(now), 0) && say(to, left / 1000) : say(to, 0);
  };

  return {
    name: 'weather',
    start(c) {
      ctx = c;
      from = to = scheduled(c.now());
      c.provide('weather', { now: () => current(c.now()) });
      // not at once: a server started for a minute, as tests do, asks nobody
      if (o.url) askAt = c.now() + (o.firstAfter ?? 30_000);
    },
    join(p) {
      told.set(p, -1);
    },
    leave(p) {
      told.delete(p);
    },
    tick() {
      const now = ctx.now();
      if (now >= askAt) {
        askAt = now + EVERY;
        read().catch((e: Error) => console.error('weather: the source gave none, our own is used:', e.message));
      }
      const wanted = real && now - real.at < STALE ? real.weather : scheduled(now);
      // a breath of wind more or less is not a change
      if (KEYS.some((k) => Math.abs(wanted[k] - to[k]) > 0.15)) {
        from = current(now);
        to = wanted;
        since = now;
        version++;
      }
      for (const [p, heard] of told) if (heard !== version && tell(p, now)) told.set(p, version);
    },
  };
}

export default weatherFeature({ url: process.env.GAME_WEATHER_URL ?? SOURCE });
