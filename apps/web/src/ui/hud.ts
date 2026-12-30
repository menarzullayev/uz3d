// What lies over the game while driving: the small map and the thumb pad. The speed itself is written by the driving
// code into #kmh; jobs and money are drawn by the play team.
import { Flag, TILE } from '@uz3d/core';
import { type Lang, translate } from '@uz3d/i18n';
import { motorOf, revShare } from '../audio/engine.ts';
import type { Ctx } from '../engine/feature.ts';
import { followTiles } from '../vehicles/tiles.ts';
import { createChat } from './chat.ts';
import { gearText, SKY_ICONS, skyOf } from './dash.ts';
import { clockText, type Picture, paint, startMap } from './minimap.ts';
import { called, type Neighbour, nearby, spoke } from './near.ts';
import { openOnce } from './open.ts';
import { createRenewal } from './renew.ts';
import { boundsOf, overview, type Street, tileStreets } from './roads.ts';
import { bindStick } from './stick.ts';
import { createStreet, ownNames, roadAt, spelt } from './street.ts';
import { createWaypoint } from './waypoint.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** The small map: a place to go to and the way there (x, z, x, z, ... in metres). `show()` alone clears both. */
    minimap: { show(target?: readonly [number, number], route?: readonly number[]): void };
  }
  interface Events {
    /** A way was asked for, on the map or by the play panel: only the last one asked stays on the screen. */
    'way:asked': 'map' | 'play';
    /** The next gate of a race, or the start line one has asked the way to; undefined takes it off the maps. */
    'race:gate': { x: number; z: number; keep?: boolean } | undefined;
  }
}

/** Metres a tile's picture reaches past the tile, so that wide roads are not cut at its edge. */
const PAD = 16;
/** Seconds between two drawings of the map: 20 a second are smooth enough and spare a cheap phone. */
const EVERY = 0.05;
/** Seconds the plate with the street's name stays. */
const TOLD = 8;

const byId = (id: string) => document.getElementById(id)!;

/** The streets of the tiles around the player, for whoever looks for the road at a place (the clip). */
export let streetsNear: () => Iterable<Street> = () => [];

/** Returns what to call before every frame. */
export function startHud(
  ctx: Ctx,
  lang: Lang,
  /** The windows of `ui/index.ts` that a chat line or the game's words open. */
  windows: { report(who: Neighbour): void; age(): void; recall(id: number): Neighbour | undefined },
): (dt: number) => void {
  // the buttons wrap into two rows on a narrow phone: what hangs below them starts where they end (hud.css)
  const top = byId('top');
  new ResizeObserver(() =>
    document.documentElement.style.setProperty('--uz-under-top', `${top.getBoundingClientRect().bottom + 8}px`),
  ).observe(top);

  // an upright phone stacks the dashboard on the bar (hud.css): the card ends above the two
  new ResizeObserver(([box]) =>
    document.documentElement.style.setProperty('--uz-deck', `${box.contentRect.height}px`),
  ).observe(byId('deck'));

  const pad = byId('stick');
  const ring = byId('ring');
  bindStick(pad, ring, byId('knob'));
  // The smoke test presses the middle of [data-key="w"]. It names the ring, which lets the finger through to the pad:
  // on the pad itself the walking code would take every touch for "forward" and the pad could not turn or step back.
  // Named only now, so that the driving code, which gives every such element its own handlers, has already looked.
  ctx.on('ready', () => {
    ring.dataset.key = 'w';
  });
  // the car's own code listens to these; here they only show what is on
  const bits: Record<string, number> = {
    lights: Flag.Lights,
    left: Flag.Left,
    right: Flag.Right,
    both: Flag.Left | Flag.Right,
  };
  const lamps = [...byId('lamps').querySelectorAll('button')];
  for (const b of lamps) {
    b.addEventListener('click', (e) => {
      if (e.detail) b.blur(); // a finger or a mouse: the space bar goes back to braking
    });
    // the browser gives no click to a second thumb while the first one drives
    b.addEventListener('pointerup', (e) => {
      if (!e.isPrimary) b.click();
    });
  }
  // out of the car: no speed plate, and the pad says it walks
  let walking = false;
  // what one does on foot (and getting out of the car) belongs at the bottom: `people` puts its buttons in the row above
  const acts = () => byId('acts').append(...top.querySelectorAll(':scope > button:not([id])'));
  new MutationObserver(acts).observe(top, { childList: true });
  acts();
  /** The keyboard's map: on F1 or the "?" button, gone at the next press or at Esc. */
  const list = byId('help');
  const opener = byId('keys-open');
  let from: Element | null = null;
  const keyMap = (open: boolean) => {
    if (open) from = document.activeElement;
    // back to the button somebody reached with Tab; a click has given its focus up already
    else if (list.contains(document.activeElement)) (from as HTMLElement | null)?.focus();
    list.hidden = !open;
    opener.setAttribute('aria-expanded', String(open));
    if (open) list.focus(); // so that a screen reader reads it; Space still brakes
  };
  opener.addEventListener('click', (e) => {
    if (e.detail) opener.blur(); // a finger or a mouse: the space bar goes back to braking
    keyMap(!!list.hidden);
  });
  // on the way down, before the menu's own Escape hears it
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Escape' && !list.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return keyMap(false);
      }
      if (e.code !== 'F1') return;
      e.preventDefault(); // the browser's own help
      if (!e.repeat && !document.querySelector('dialog[open]')) keyMap(!!list.hidden);
    },
    true,
  );
  const show = () => {
    const now = ctx.find('player')?.onFoot === true;
    if (now === walking) return;
    walking = now;
    byId('info').hidden = walking;
    byId('lamps').hidden = walking;
    byId('help-car').hidden = walking;
    byId('help-foot').hidden = !walking;
    // of no use on foot: the driving code only greys them
    for (const id of ['car', 'paint', 'reset']) byId(id).hidden = walking;
    byId('street').hidden = walking;
    pad.setAttribute('aria-label', translate(lang, walking ? 'hud.stick.walk' : 'hud.stick'));
  };
  const world = ctx.find('world');
  if (!world) return () => {};
  // the big map's streets and the way to a mark: the prototype's own, or the tile city's main roads once they come
  let streets = world.streets;
  let pictures: () => Iterable<Picture>;
  let follow: ((x: number, z: number) => unknown) | undefined;
  // the near tiles' streets, for the name of the one under the car; the prototype's streets have no names
  const under = new Map<string, Street[]>();
  let own: ReadonlyMap<string, string> = new Map();
  // as the world and the car read it
  if (ctx.params.get('world') === 'tiles') {
    const near = new Map<string, Picture>();
    pictures = () => near.values();
    const roads = {
      add: (key: string, x: number, z: number, tile: Parameters<typeof tileStreets>[2]) => {
        const box = { minX: x - PAD, minZ: z - PAD, maxX: x + TILE + PAD, maxZ: z + TILE + PAD };
        const streets = tileStreets(x, z, tile);
        under.set(key, streets);
        near.set(key, paint(streets, box, 1));
      },
      remove: (key: string) => {
        under.delete(key);
        near.delete(key);
      },
    };
    // after the first picture, which is not kept waiting for a map
    ctx.on('ready', () => {
      followTiles(roads as unknown as Parameters<typeof followTiles>[0]).then(
        (f) => {
          follow = f;
        },
        (e) => console.error('the small map has no streets', e),
      );
      overview().then(
        (all) => {
          streets = all ?? streets;
        },
        (e) => console.error('the big map has no city', e),
      );
      // only these two write streets otherwise than the tiles do
      if (lang === 'ru' || lang === 'en')
        fetch('assets/city/places.json')
          .then((r) => r.json())
          .then((json) => {
            own = ownNames(json, lang);
          })
          .catch((e) => console.error('the streets keep their Uzbek names', e));
    });
  } else {
    const box = boundsOf(streets);
    // at most 2048 pixels a side
    const city = paint(streets, box, Math.min(0.5, 2048 / Math.max(box.maxX - box.minX, box.maxZ - box.minZ, 1)));
    pictures = () => [city];
  }
  const map = startMap(byId('map') as HTMLCanvasElement, pictures);
  ctx.provide('minimap', { show: map.show });

  const waypoint = createWaypoint(
    () => streets,
    map.mark,
    () => ctx.emit('way:asked', 'map'),
  );
  ctx.on('way:asked', (by) => {
    const at = ctx.find('player')?.position;
    if (by === 'play' && at) waypoint.set(undefined, at.x, at.z);
  });
  // a race's gate stands where a mark would, so the way to it is on both maps
  ctx.on('race:gate', (gate) => {
    const at = ctx.find('player')?.position;
    // the way to a start line goes on arrival; a kept one (in a race) waits for the next
    if (at) waypoint.set(gate && [gate.x, gate.z], at.x, at.z, gate?.keep ? 0 : 15);
  });
  // the places the player has been to, as the game server tells: only there can one be taken for a fare
  let found: ReadonlySet<string> = new Set();
  // Listened to from the moment the server places the player, which comes before the album. This starts before the line
  // does (`net` waits for the cars), so the greeting cannot go by unheard.
  let listening = false;
  const chat = createChat(
    {
      box: byId('chat'),
      button: byId('chat-open') as HTMLButtonElement,
      log: byId('chat-log'),
      form: byId('chat-form') as HTMLFormElement,
      input: byId('chat-text') as HTMLInputElement,
      note: byId('chat-note'),
      count: byId('chat-count'),
    },
    (text) => ctx.find('link')?.send({ type: 'chat', text }) === true,
    () => translate(lang, 'chat.offline'),
  );
  /** A line as it is shown; somebody else's can be pressed, to report or block them. */
  const hear = (m: { from: number; text: string; name?: string; code?: string }) => {
    const { from, text } = m;
    const link = ctx.find('link');
    if (from === link?.id) return chat.hear(translate(lang, 'chat.you'), text, { mine: true });
    const player = ctx.find('player');
    const around = player ? nearby(link?.others() ?? [], player.position.x, player.position.z, player.yaw) : [];
    const who = spoke(m, around, windows.recall);
    // a message that carries a name is never from just "somebody": an empty one is a guest's
    if (!who) {
      const unnamed = translate(lang, m.name === undefined ? 'chat.someone' : 'chat.guest');
      return chat.hear(m.name || unnamed, text);
    }
    const name = called(who.name, who.code, translate(lang, 'chat.guest'));
    if (!who.code || !ctx.find('account')) return chat.hear(name, text);
    // as they were when they spoke: one who drove off can still be reported
    const at = performance.now();
    const act = () => windows.report({ ...who, name, ago: Math.floor((performance.now() - at) / 60_000) });
    chat.hear(name, text, { act, title: translate(lang, 'chat.act') });
  };
  // the version of the city the server has read
  let served: string | undefined;
  const renewal = createRenewal(
    () => {
      byId('renewed').textContent = translate(lang, 'city.renewed');
    },
    () => location.reload(),
  );
  ctx.on('net:place', () => {
    if (listening) return;
    listening = true;
    ctx.find('link')?.on('chat', hear);
    ctx.find('link')?.on('error', (m) => {
      if (m.code === 'muted') chat.refuse(translate(lang, 'chat.muted'));
      if (m.code === 'chat-too-fast') chat.refuse(translate(lang, 'chat.fast'));
      // the account window asks the age; once it is said the line starts again, and the words are still here
      if (m.code === 'say-age-first')
        chat.refuse(
          translate(lang, 'chat.age'),
          ctx.find('account') && { label: translate(lang, 'chat.age.say'), act: windows.age },
        );
    });
    ctx.find('link')?.on('welcome', (m) => {
      chat.hush();
      served = m.tiles;
    });
    ctx.find('link')?.on('play', ({ events }) => {
      for (const e of events) {
        if (e.type === 'album') found = new Set(e.places.filter((p) => p.found).map((p) => p.code));
        // one reached just now shows on the map without joining again
        if (e.type === 'found') found = new Set([...found, e.code]);
        if (e.type === 'friends') map.friends(e.list.map((f) => [f.x, f.z]));
        // said again on every join, and friends after it: the marks of before are gone
        if (e.type === 'me') map.friends([]);
      }
    });
  });
  const open = () => {
    const player = ctx.find('player');
    if (!player) return;
    const car = { x: player.position.x, z: player.position.z, yaw: player.yaw };
    const link = ctx.find('link');
    const travel =
      link?.state === 'in' && !player.onFoot
        ? { go: (code: string) => link.send({ type: 'play', cmd: { type: 'travel', code } }) }
        : undefined;
    void openOnce(
      () => import('./map.tsx'),
      (m) => m.openMap({ lang, streets, car, waypoint, been: found, travel }),
    );
  };
  const button = byId('map-open');
  button.onclick = () => {
    button.blur(); // as the other buttons: otherwise the space bar presses it again instead of braking
    open();
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !document.querySelector('dialog[open]')) {
      e.preventDefault(); // or the letter lands in the search field
      open();
    }
  });
  // a weak phone draws the small map half as often
  const every = ctx.stage.quality.tier === 'low' ? EVERY * 2 : EVERY;
  const clock = byId('clock');
  const time = clock.querySelector('time')!;
  let waited = every;
  const street = createStreet();
  const plate = byId('street');
  let plateFor = 0;
  const speedPlate = byId('speed');
  const gear = byId('gear');
  const limit = byId('limit');
  const sky = byId('sky');
  /** Writes a text only when it is another one: a screen reader is not told the same thing twice a second. */
  const put = (on: HTMLElement, text: string) => {
    if (on.textContent !== text) on.textContent = text;
  };
  function* roads() {
    for (const list of under.values()) yield* list;
  }
  streetsNear = roads;
  return (dt) => {
    show();
    waited += dt;
    const player = ctx.find('player');
    // still: not moving, and not in the middle of the first scene or of typing into a window
    const still = () =>
      Math.abs(player?.speed ?? 0) < 0.5 &&
      (ctx.find('scene')?.phase ?? 'driving') === 'driving' &&
      !document.querySelector('dialog[open]');
    renewal(served, ctx.find('cityIndex')?.version, still, dt);
    chat.available(ctx.find('link')?.state === 'in');
    if (waited < every || !player) return;
    waypoint.move(waited, player.position.x, player.position.z);
    const road = walking ? undefined : roadAt(roads(), player.position.x, player.position.z, player.yaw);
    const name = walking ? undefined : street(road?.name, waited);
    if (name) {
      plate.textContent = spelt(name, lang, own);
      plateFor = TOLD;
    } else if ((plateFor -= waited) < 0 && plate.textContent) plate.textContent = '';
    waited = 0;
    put(gear, gearText(player.speed, motorOf(player.car)));
    speedPlate.style.setProperty('--rev', `${Math.round(revShare(player.speed, motorOf(player.car)) * 100)}%`);
    limit.hidden = !road?.speed;
    if (road?.speed) {
      put(limit, String(road.speed));
      limit.setAttribute('aria-label', translate(lang, 'hud.limit', { limit: road.speed }));
    }
    speedPlate.toggleAttribute('data-over', !!road?.speed && Math.abs(player.speed) * 3.6 > road.speed + 1);
    const over = skyOf(ctx.stage.day.weather, ctx.stage.day.dark.value);
    if (sky.dataset.sky !== over) {
      sky.dataset.sky = over;
      sky.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SKY_ICONS[over]}</svg>`;
      sky.setAttribute('aria-label', translate(lang, `hud.sky.${over}`));
    }
    follow?.(player.position.x, player.position.z);
    // nothing is heard off the line, so where friends were says nothing any more
    if (ctx.find('link')?.state !== 'in') map.friends([]);
    map.draw(player.position.x, player.position.z, player.yaw);
    const now = clockText(ctx.stage.day.hour);
    if (time.textContent !== now) time.textContent = now;
    clock.hidden = false;
    // the driving code also lights the head lamps by itself at dusk
    for (const b of lamps) {
      const bit = bits[b.dataset.lamp ?? ''];
      if (bit) b.setAttribute('aria-pressed', String((player.flags & bit) === bit));
    }
  };
}
