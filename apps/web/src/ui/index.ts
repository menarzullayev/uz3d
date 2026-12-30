// The page in the player's language. Elements name their keys: data-i18n (text), data-i18n-title, -label, -alt, -placeholder.
import { detectLang, HTML_LANG, isKey, isLang, type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import type { Ctx, Feature } from '../engine/feature.ts';
import type { Account } from '../net/account.ts';
import { type PlaceName, PLACES as SCENE_PLACES } from '../scene/places.ts';
import { isMine } from '../vehicles/cars.ts';
import { createDaily } from './daily.ts';
import { opensAtStart, PAID_KEY, PLAYED_KEY, showFront, showroom } from './front.ts';
import { startHud, streetsNear } from './hud.ts';
import { isNewcomer, LANDED_KEY, showLanding } from './landing.ts';
import { memory, type Neighbour, nearby } from './near.ts';
import { openOnce } from './open.ts';
import { phoneStore } from './phone.ts';
import { startRacing } from './racing.ts';
import { createReel, type Moment, mayShow, SHORT, span } from './reel.ts';
import { holdFrame } from './scene-hold.ts';
import { showScenePage } from './scene-page.ts';
import { SIGHT } from './scene-sights.ts';
import {
  ADULT_KEY,
  LANG_KEY,
  read,
  SHAKE_KEY,
  STOPPED_KEY,
  setShake,
  TIER_KEY,
  withTier,
  write,
  YOUNG_KEY,
} from './settings.ts';
import { createShowNote } from './show-note.ts';
import { notices, youngToday } from './stopped.ts';
import { roadAt, spelt } from './street.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** `key` of packages/i18n; an unknown one is shown as it is. */
    i18n: { t(key: string, values?: Params): string };
    /** The player's language, for data that is not a key: inScript(lang, street). */
    lang: Lang;
  }
}

const PLACES = [
  ['data-i18n', (e: HTMLElement, v: string) => void (e.textContent = v)],
  ['data-i18n-title', (e: HTMLElement, v: string) => void (e.title = v)],
  ['data-i18n-label', (e: HTMLElement, v: string) => e.setAttribute('aria-label', v)],
  ['data-i18n-alt', (e: HTMLElement, v: string) => e.setAttribute('alt', v)],
  ['data-i18n-placeholder', (e: HTMLElement, v: string) => e.setAttribute('placeholder', v)],
  // what main.ts shows when the game cannot load
  ['data-i18n-failed', (e: HTMLElement, v: string) => void (e.dataset.failed = v)],
] as const;

export function localizePage(root: ParentNode, lang: Lang): void {
  for (const [attribute, set] of PLACES)
    for (const e of root.querySelectorAll<HTMLElement>(`[${attribute}]`))
      set(e, translate(lang, e.getAttribute(attribute) as Key));
}

const asked = new URLSearchParams(location.search).get('lang');
if (isLang(asked)) write(LANG_KEY, asked);
const lang = detectLang(asked, read(LANG_KEY), navigator.languages);

// The remembered quality goes into the address before the stage reads it (engine/stage.ts chooseTier).
const query = withTier(location.search, read(TIER_KEY));
if (query) history.replaceState(history.state, '', query);

// On import, not in start(): features start one after another and the city comes first, while every module is
// imported before any of them. So the loading screen already speaks the player's language.
document.documentElement.lang = HTML_LANG[lang];
localizePage(document, lang);

// Keys typed into a field are text, not driving. Stopped here, on import, so before any feature that listens for them
// on the way down; the letter is still typed. (`?.`: a test imports this file with no window.)
globalThis.addEventListener?.(
  'keydown',
  (e) => {
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) e.stopImmediatePropagation();
  },
  true,
);

/** Set once the game has started: what the menu offers comes from it. */
let game: Ctx | undefined;
const settings = () =>
  void import('./menu.tsx').then((m) =>
    m.openMenu(
      lang,
      game?.find('sound'),
      game?.find('player')?.onFoot === true,
      undefined,
      undefined,
      undefined,
      game?.find('fx'),
    ),
  );
const heard = phoneStore();
/** The account's name for the greeting; '' while it is asked for, or when there is none. */
let name: string | undefined;
function front(): void {
  const { level, balance } = heard.get();
  // a level means the server knows the player: only then is there an account to ask
  const account = level === undefined ? undefined : game?.find('account');
  if (account && name === undefined) {
    name = '';
    void account.me().then((me) => {
      name = me?.name ?? '';
      if (name && menuOpen()) front();
    });
  }
  showFront(
    lang,
    () => ({
      paid: read(PAID_KEY) === '1',
      modes: game?.find('modes'),
      garage: game?.find('garage'),
      me: { name, level, balance },
    }),
    settings,
  );
}
// A newcomer's page leads into the game's opening film (core's, `src/film`): it is asked for once the city is there.
let built = false;
let entered = false;
const enter = () => {
  entered = true;
  if (built) game?.emit('film:open', undefined);
};
// The first scene's page, where public/landing/boot.js says there is one (`?scene=`).
const place = document.documentElement.dataset?.scene as PlaceName | undefined;
let scenePage: ReturnType<typeof showScenePage> | undefined;
/** The account service, once the game has started: the age card waits for it. */
let started: (account: Account | undefined) => void = () => {};
function firstScene(): void {
  const account = new Promise<Account | undefined>((resolve) => (started = resolve));
  // nobody is asked where there is no service to keep the date, nor a second time on this device, unless somebody
  // young has said so there since
  const asks = import.meta.env.VITE_API_URL && (!read(ADULT_KEY) || youngToday(read(YOUNG_KEY), Date.now()));
  const stopped = read(STOPPED_KEY);
  scenePage = showScenePage(lang, {
    played: Number(read(PLAYED_KEY)) || 0,
    now: Date.now(),
    place: stopped ? spelt(stopped, lang, new Map()) : undefined,
    curtain: { shut: () => curtain('shut'), open: () => curtain('open') },
    pressed: 'pressed' in document.documentElement.dataset,
    card: asks
      ? (box, go) => import('./scene-card.tsx').then((m) => m.drawSceneCard(box, { lang, account, enter: go }))
      : undefined,
    entered: () => write(LANDED_KEY, '1'),
  });
}
// At once, before the city, which loads behind it: the newcomer's page once, the menu after that.
// (`?.`: a test imports this file with a page of a few elements.)
if (place) firstScene();
else if (document.getElementById?.('front') && opensAtStart(location.search, read(PLAYED_KEY), Date.now())) {
  if (!isNewcomer(read, PAID_KEY, PLAYED_KEY, LANDED_KEY) || !showLanding(enter)) front();
}

/** The tiles of src/light, where there are any, over the page while a late city comes. */
function curtain(to: 'shut' | 'open'): void {
  const tiles = game?.find('tiles' as never) as Record<'shut' | 'open', () => Promise<unknown>> | undefined;
  void tiles?.[to]().catch(() => {});
}

/** The camera stays the picture's while the picture goes (scene-hold.ts). Returns what says that it has begun to. */
function hold(ctx: Ctx, name: PlaceName): () => void {
  const { car } = SCENE_PLACES[name];
  const held = holdFrame(SCENE_PLACES[name], () => ctx.find('ground')?.(car.x, car.z) ?? 0);
  const scene = ctx.stage.scene;
  const before = scene.onBeforeRender;
  let holding = true;
  scene.onBeforeRender = function (...drawn) {
    if (holding && drawn[2] === ctx.stage.camera) holding = held.apply(ctx.stage.camera);
    before.apply(this, drawn);
  };
  return held.release;
}

/** Calls `then` once the place's sight is drawn and files have stopped coming, or after a while all the same. */
function whenStands(ctx: Ctx, name: PlaceName, then: () => void): void {
  const since = performance.now();
  let last = since;
  const files = new PerformanceObserver(() => (last = performance.now()));
  files.observe({ type: 'resource' });
  const look = () => {
    const now = performance.now();
    const there = ctx.stage.scene.getObjectByName(SIGHT[name]) && now - last > 1200;
    if (!there && now - since < 15_000) return void setTimeout(look, 200);
    files.disconnect();
    then();
  };
  setTimeout(look, 200);
}
const menuOpen = () => document.querySelector<HTMLDialogElement>('#front')?.open === true;
/** Seconds to the next note of when the player was last here. */
let stamp = 0;

let openSignIn: (() => void) | undefined;
let signedIn: (() => Account | undefined) | undefined;
const stopped = notices(
  (why) => void import('./notice.tsx').then((m) => m.openNotice(lang, why, openSignIn, signedIn?.())),
  // the way in has opened while the player was still reading why it was shut
  () => document.querySelector('[data-passing]')?.closest('dialog')?.close('done'),
);
let hearing = false;
let hud: ((dt: number) => void) | undefined;
let watch: ((dt: number) => void) | undefined;
let racing: (() => void) | undefined;
let showNote: ReturnType<typeof createShowNote> | undefined;
// The clip: the drive is kept as it goes; once asked for it waits until the driver is not busy driving.
const reel = createReel();
let wanted:
  | { moments: Moment[]; hurt: number; finished: boolean; until: number; openClip: typeof import('./clip.ts').openClip }
  | undefined;
let askClip: (() => void) | undefined;
let noted: number | undefined;

/** A word about the clip on the page's line for such words, for so many milliseconds. */
function clipLine(key: Key | undefined, ms = 0): void {
  const line = document.getElementById('soon');
  if (!line) return;
  line.textContent = key ? translate(lang, key) : '';
  clearTimeout(noted);
  if (key) noted = window.setTimeout(clipLine, ms);
}

/** How battered one's own car is. */
const hurt = (ctx: Ctx) => {
  const own = ctx.find('cars')?.states().find(isMine);
  return own ? own.pose.damage.reduce((sum, side) => sum + side, 0) : 0;
};

function clipFrame(ctx: Ctx, dt: number): void {
  const player = ctx.find('player');
  const cars = ctx.find('cars');
  if (!player || !cars) return;
  // after a film, a photograph or a clip the drive does not follow on what was kept before
  if (ctx.find('director')?.busy) {
    reel.cut();
    return;
  }
  // on foot the car only stands there
  if (player.onFoot) reel.cut();
  else reel.roll(dt, player.speed, cars.states);
  if (!wanted) return;
  if (performance.now() > wanted.until || player.onFoot) wanted = undefined;
  else if (!document.querySelector('dialog[open]')) {
    if (!mayShow(player.speed, wanted.hurt, hurt(ctx), wanted.finished)) return;
    const { moments, openClip } = wanted;
    wanted = undefined;
    clipLine(undefined);
    openClip(ctx, lang, moments, streetsNear);
  }
}
const met = memory();

const ui: Feature = {
  name: 'ui',
  after: ['world'], // the map is painted from its streets
  start(ctx) {
    ctx.provide('lang', lang);
    ctx.provide('i18n', { t: (key, values) => (isKey(key) ? translate(lang, key, values) : key) });
    // the style sheets leave the soft shadows out on a weak phone
    document.documentElement.dataset.tier = ctx.stage.quality.tier;
    const shake = read(SHAKE_KEY);
    if (shake !== null) setShake(ctx.find('fx'), shake === '1');
    const note = document.getElementById('soon');
    if (note) showNote = createShowNote(note, (minutes) => translate(lang, 'show.fireworks.soon', { minutes }));
    hud = startHud(ctx, lang, { report: (who) => near(who), age: () => account(), recall: met.find });
    racing = startRacing(ctx, lang);
    const page = scenePage;
    if (page) {
      let release: (() => void) | undefined;
      ctx.on('scene:phase', ({ phase }) => {
        page.phase(phase);
        // the hero stands by the car and the camera sets off: now the picture may give way
        if (phase === 'living')
          whenStands(ctx, place!, () => {
            release?.();
            page.live();
          });
      });
      ctx.on('ready', () => {
        started(ctx.find('account'));
        page.start(ctx.use('scene'));
        release = hold(ctx, place!);
        if (page.waiting) curtain('shut');
      });
    }
    // where one stops, for the greeting of the next visit
    document.addEventListener('visibilitychange', () => {
      const player = ctx.find('player');
      if (!document.hidden || !player || (ctx.find('scene')?.phase ?? 'driving') !== 'driving') return;
      const road = roadAt(streetsNear(), player.position.x, player.position.z, player.yaw);
      write(STOPPED_KEY, road?.name ?? '');
    });
    // the car's radio is the car team's: its button shows where there is one
    ctx.on('ready', () => {
      if (ctx.find('radio' as never)) document.querySelector('[data-radio]')?.removeAttribute('hidden');
    });
    // fetched while it still exists: after a release the server may no longer have this build's files
    ctx.on('ready', () => {
      built = true;
      if (entered) ctx.emit('film:open', undefined);
      if (ctx.find('link')?.state !== 'off') void import('./notice.tsx');
      // the modes and the cars are there by now
      if (heard.get().level === undefined) name = undefined;
      if (menuOpen()) front();
    });
    game = ctx;
    // Behind the menu the car is the picture, in the hour and the weather there are. A weak phone, and whoever asks
    // for less motion, gets it still. Set at the drawing, after whoever moves the camera in the frame.
    const still = ctx.stage.quality.tier === 'low' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = ctx.stage.scene.onBeforeRender;
    ctx.stage.scene.onBeforeRender = function (...drawn) {
      const player = ctx.find('player');
      const camera = drawn[2];
      if (player && camera === ctx.stage.camera && menuOpen()) {
        const time = still ? 0 : performance.now();
        const { from, at } = showroom(player.position, player.yaw, ctx.stage.camera.aspect, time);
        camera.position.set(from.x, from.y, from.z);
        camera.lookAt(at.x, at.y, at.z);
        camera.updateMatrixWorld();
      }
      before.apply(this, drawn);
    };
    // a new car or a jump elsewhere: what was kept is not one drive any more
    ctx.on('car:changed', reel.cut);
    ctx.on('net:place', reel.cut);
    askClip = () => {
      const moments = reel.take();
      if (span(moments) < SHORT) return clipLine('clip.short', 6000);
      // loaded before it is waited for: nothing comes between the car standing and the clip opening
      const then = hurt(ctx);
      void import('./clip.ts').then(
        ({ openClip }) => {
          wanted = { moments, hurt: then, finished: false, until: performance.now() + 60_000, openClip };
        },
        () => clipLine('clip.failed', 6000),
      );
      clipLine('clip.wait', 60_000);
    };
    const account = () => {
      const service = ctx.find('account');
      if (service)
        void openOnce(
          () => import('./account.tsx'),
          (m) => m.openAccount(lang, service, () => ctx.find('link')?.state),
        );
    };
    openSignIn = account;
    signedIn = () => ctx.find('account');
    // the link may not be there yet; the first place the server gives comes before anything it has to tell
    let subscribed = false;
    ctx.on('net:place', () => {
      if (subscribed) return;
      subscribed = true;
      ctx.find('link')?.on('welcome', heard.reset); // this first one too: it has not been told yet
      const daily = createDaily(lang);
      ctx.find('link')?.on('play', ({ events }) => {
        heard.hear(events);
        daily(events);
        if (wanted && events.some((e) => e.type === 'job' && e.kind === 'race' && e.state === 'done'))
          wanted.finished = true;
      });
    });
    // everybody met is remembered from the start: one who drove off can still be reported
    let due = 0;
    let listening = false;
    const around = () => {
      const link = ctx.find('link');
      const player = ctx.find('player');
      if (!link || !player) return [];
      if (!listening) {
        listening = true;
        link.on('welcome', met.renumbered);
      }
      const { x, z } = player.position;
      return met(nearby(link.others(), x, z, player.yaw), performance.now());
    };
    watch = (dt) => {
      if ((due -= dt) > 0) return;
      due = 1;
      around();
    };
    /** Everybody around, or the one whose chat line was pressed. */
    const near = (line?: Neighbour) => {
      const service = ctx.find('account');
      if (service)
        void openOnce(
          () => import('./near.tsx'),
          (m) => m.openNear(lang, service, line ? [line] : around(), line !== undefined),
        );
    };
    const phone = () =>
      void openOnce(
        () => import('./phone.tsx'),
        (m) =>
          m.openPhone({
            lang,
            store: heard,
            at: ctx.find('player')?.position,
            send: (cmd) => void ctx.find('link')?.send({ type: 'play', cmd }),
            account: ctx.find('account') && account,
            near: ctx.find('account') && (() => near()),
          }),
      );
    const handset = document.getElementById('phone')!;
    let had: number | undefined;
    heard.listen(() => {
      const { ask, friends, newcomer, balance } = heard.get();
      if (newcomer === false && balance !== undefined) write(PAID_KEY, '1');
      if (menuOpen()) front();
      // money that came in makes its pill jump once
      if (
        had !== undefined &&
        balance !== undefined &&
        balance > had &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        document.querySelector('#play .top')?.animate({ scale: [1, 1.15, 1] }, 250);
      had = balance ?? had;
      // on the screen once there is somebody in it (hud.css), and it stays: passers-by must not move the row
      if (ask || friends.length) handset.setAttribute('data-new', '');
      // until the first pay the pad and the camera are all there is to press. A reconnect forgets who the player is
      // for a moment, and the buttons must not flash meanwhile
      if (balance !== undefined) document.getElementById('lamps')?.toggleAttribute('data-first', newcomer === true);
    });
    handset.onclick = (e) => {
      if (e.detail) handset.blur(); // a finger or a mouse; from the keyboard the focus comes back here
      phone();
    };
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyO' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (ctx.find('link')?.state === 'in') phone();
    });
    const menu = () =>
      void openOnce(
        () => import('./menu.tsx'),
        (m) =>
          m.openMenu(
            lang,
            ctx.find('sound'),
            ctx.find('player')?.onFoot === true,
            ctx.find('account') && account,
            ctx.find('account') && ctx.find('link')?.state === 'in' ? () => near() : undefined,
            front,
            ctx.find('fx'),
            ctx.find('director') &&
              ctx.find('player') &&
              (() => void import('./photo.ts').then((m) => m.openPhoto(ctx, lang))),
            ctx.find('director') && ctx.find('cars') && typeof MediaRecorder === 'function' ? askClip : undefined,
          ),
      );
    const button = document.getElementById('menu')!;
    button.onclick = () => {
      button.blur(); // as the other buttons: otherwise the space bar presses it again instead of braking
      menu();
    };
    addEventListener('keydown', (e) => {
      // keys typed inside a window never get here, so Escape in the menu only closes it; in the opening film it only
      // goes past the film
      const scene = ctx.find('scene')?.phase ?? 'driving';
      if (e.code === 'Escape' && !e.repeat && scene === 'driving' && !document.querySelector('dialog[open], .film')) {
        e.preventDefault(); // or the same press closes the window it opens
        menu();
      }
    });
  },
  update(dt, ctx) {
    clipFrame(ctx, dt);
    // told only to somebody who is in the game, and who has not switched the fireworks off
    const paged =
      menuOpen() ||
      document.querySelector('#landing[open], #scene[open]') !== null ||
      ctx.find('director')?.busy === true;
    showNote?.(dt, ctx.use('now'), !paged && ctx.find('fx')?.on('fireworks') === true);
    if ((stamp -= dt) <= 0 && !menuOpen() && !document.querySelector('#landing[open], #scene[open]')) {
      stamp = 10;
      write(PLAYED_KEY, String(Date.now()));
    }
    hud?.(dt);
    watch?.(dt);
    racing?.();
    const link = ctx.find('link');
    if (link) {
      if (!hearing) {
        hearing = true;
        link.on('error', (m) => {
          // the first scene's card asks the age itself: the door comes only after the scene, to whoever it still refuses
          if (m.code !== 'adults-only' || (ctx.find('scene')?.phase ?? 'driving') === 'driving')
            stopped.refused(m.code);
        });
      }
      stopped.state(link.state);
    }
    // the phone shows what the server says: without the server there is nothing in it
    const handset = document.getElementById('phone');
    if (handset && handset.hidden !== (link?.state !== 'in')) handset.hidden = link?.state !== 'in';
  },
};

export default ui;
