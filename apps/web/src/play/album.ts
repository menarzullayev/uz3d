// The album: places found, the hidden gates, their stories, and the pictures the camera takes. The pictures stay
// in this browser; the server only knows that a place was photographed.
import { EXPLORE, PLACES } from '@uz3d/core/rules/explore';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import type { Ctx } from '../engine/feature.ts';

type Album = Extract<PlayEvent, { type: 'album' }>;
const PHOTO = 'uz3d.photo.';

/** Where the camera works: a metro station is underground, there is nothing to take there. */
const REACH = new Map(PLACES.filter((p) => p.kind !== 'metro').map((p) => [p.code, p.reach]));
/**
 * What the camera can do with a found place from here: 'shoot' when the car looks at it, 'turn' when one stands by it
 * looking away. The server decides by the same rule when the button is pressed.
 */
export function atPhotoSpot(places: Album['places'], x: number, z: number, yaw: number): 'shoot' | 'turn' | undefined {
  let found: 'turn' | undefined;
  for (const p of places) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (!p.found || !REACH.has(p.code) || d > REACH.get(p.code)! + EXPLORE.photoExtra) continue;
    const turn = Math.atan2(p.x - x, p.z - z) - yaw;
    if (d <= EXPLORE.close || Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= EXPLORE.photoView) return 'shoot';
    found = 'turn';
  }
  return found;
}

const CSS = `#album{position:fixed;right:16px;top:64px;width:min(280px,calc(100vw - 32px));max-height:calc(100vh - 220px);
overflow:auto;background:rgba(10,30,36,.88);border-radius:10px;padding:10px 14px}#album h2{margin:0;font-size:18px}#album .shut{float:right;min-width:44px;margin:-4px -6px 0 8px}
#album p{margin:4px 0}#album ul{margin:8px 0 0;padding:0;list-style:none}#album li{display:flex;flex-wrap:wrap;gap:4px 8px;
justify-content:space-between;margin:6px 0}#album img{width:100%;border-radius:6px}#play .story{color:#bfe9ff}`;

/** A small copy of what is on screen now. */
function snapshot(ctx: Ctx) {
  ctx.stage.render(); // the drawing is only readable right after it is made
  const view = ctx.stage.renderer.domElement;
  const small = document.createElement('canvas');
  small.width = 320;
  small.height = Math.round((320 * view.height) / view.width);
  small.getContext('2d')!.drawImage(view, 0, 0, small.width, small.height);
  return small.toDataURL('image/jpeg', 0.7);
}

/** How near a place the radio speaks of it, metres. */
const RADIO = 150;

export function createAlbum(
  ctx: Ctx,
  panel: HTMLElement,
  more: HTMLElement,
  t: (key: string, values?: Record<string, string | number>) => string,
  send: (cmd: PlayCommand) => void,
  say: (message: string) => void,
) {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element, text = '') => {
    const e = parent.appendChild(document.createElement(tag));
    e.textContent = text;
    return e;
  };
  add('style', document.head, CSS);
  const hint = add('p', panel);
  hint.className = 'later';
  hint.setAttribute('role', 'status');
  const story = add('p', panel);
  story.className = 'story later';
  story.setAttribute('role', 'status');
  const list = add('section', document.body);
  list.id = 'album';
  list.hidden = true;

  let album: Album | undefined;
  let storyUntil = 0;
  /** What the radio has spoken of on this delivery, and when it may speak again. */
  const told = new Set<string>();
  let radioAt = 0;
  let measured = 0;
  /** The rows of places still to be found, for their distances. */
  let waiting: { row: HTMLElement; far: HTMLElement; x: number; z: number }[] = [];

  const away = (p: { x: number; z: number }) => {
    const player = ctx.find('player');
    return player ? Math.round(Math.hypot(p.x - player.position.x, p.z - player.position.z)) : 0;
  };
  /** Distances change as one drives; what is still to be found stays on top, the nearest first. */
  const measure = () => {
    for (const w of waiting) w.far.textContent = t('play.distance', { metres: away(w) });
    const order = [...waiting].sort((a, b) => away(a) - away(b));
    if (order.every((w, i) => w === waiting[i])) return;
    waiting = order;
    const first = order[0].row.parentElement!;
    first.prepend(...order.map((w) => w.row));
  };

  const draw = () => {
    if (list.hidden || !album) return;
    list.replaceChildren();
    const shut = button(list, 'ui.close', shutAlbum);
    shut.className = 'shut';
    shut.textContent = '✕';
    shut.setAttribute('aria-label', t('ui.close'));
    add('h2', list, t('play.album.title'));
    add('p', list, t('play.album.gates', { found: album.gates, total: album.gatesTotal }));
    const rows = add('ul', list);
    waiting = [];
    for (const p of [...album.places].sort((a, b) => Number(a.found) - Number(b.found) || away(a) - away(b))) {
      const row = add('li', rows);
      const name = t(`place.${p.code}`);
      add('span', row, name);
      const far = add('small', row, p.found ? '✓' : '');
      if (!p.found) waiting.push({ row, far, x: p.x, z: p.z });
      button(row, 'play.way.show', () => {
        shutAlbum();
        send({ type: 'way', code: p.code });
      });
      let picture: string | null = null;
      try {
        if (p.photo) picture = localStorage.getItem(PHOTO + p.code);
      } catch {} // storage closed in some private windows
      if (picture) Object.assign(add('img', row), { src: picture, alt: name });
    }
    measure();
  };

  const shoot = () => send({ type: 'photo' });
  /** Where a keyboard player was when the album opened; a finger or a mouse leaves nothing to go back to. */
  let from: HTMLElement | undefined;
  function shutAlbum() {
    list.hidden = true;
    // the button that opened it folds away with the card's menu: then the button that unfolds that menu
    const back = !from || from.offsetParent ? from : (more.previousElementSibling as HTMLElement | null);
    back?.focus();
    from = undefined;
  }
  const toggle = (at?: Element | null) => {
    if (!list.hidden) return shutAlbum();
    from = at instanceof HTMLElement && at !== document.body ? at : undefined;
    list.hidden = false;
    draw();
  };
  const button = (parent: Element, key: string, act: () => void) => {
    const b = add('button', parent, t(key));
    b.type = 'button';
    b.onclick = () => {
      b.blur(); // otherwise the space bar presses it again instead of braking
      act();
    };
    return b;
  };
  const camera = button(panel, 'play.photo.shoot', shoot);
  camera.hidden = true; // until the car stands where there is something to photograph
  camera.classList.add('later');
  const opener = add('button', more, t('play.album.open'));
  opener.type = 'button';
  opener.dataset.folds = '';
  opener.onclick = (e) => {
    if (e.detail) opener.blur(); // a finger or a mouse, as the other buttons; from the keyboard it is remembered
    toggle(e.detail ? null : opener);
  };
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyF') shoot();
    if (e.code === 'KeyB') toggle(document.activeElement);
  });
  // on the document, so before the menu's own Escape on the window: this press shuts the album and nothing else
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || list.hidden || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    e.stopPropagation();
    shutAlbum();
  });

  return {
    hear(e: PlayEvent) {
      if (e.type === 'me') hint.textContent = story.textContent = '';
      if (e.type === 'album') {
        album = e;
        draw();
      }
      if (e.type === 'warm') hint.textContent = e.level ? t(`play.warm.${e.level}`) : '';
      if (e.type === 'found') {
        story.textContent = `${t('play.found', { place: t(`place.${e.code}`) })} ${t(`story.${e.code}`)}`;
        storyUntil = performance.now() + 15_000;
      }
      if (e.type === 'sight') {
        const key = e.taxi ? `play.sight.taxi.${e.side}` : `play.sight.${e.side}`;
        story.textContent = t(key, { place: t(`place.${e.code}`) });
        storyUntil = performance.now() + 12_000;
      }
      if (e.type === 'photo') {
        try {
          localStorage.setItem(PHOTO + e.code, snapshot(ctx));
        } catch {} // a full or closed storage loses the picture, not the game
        say(t('play.photo.taken', { place: t(`place.${e.code}`) }));
        draw();
      }
    },
    /** Every frame. `carrying` is a parcel aboard: the radio says a word about the places it passes. */
    tick(now: number, online: boolean, carrying: boolean) {
      const player = ctx.find('player');
      if (!carrying) told.clear();
      // Not while the story line is hidden from a newcomer: it would be read out long after the place was passed.
      else if (album && player && panel.dataset.stage === 'all' && !story.textContent && now > radioAt) {
        // Places not yet found tell their story when they are, so the radio keeps to the others.
        const near = album.places.find((p) => p.found && !told.has(p.code) && away(p) < RADIO);
        if (near) {
          told.add(near.code);
          radioAt = now + 30_000;
          const words = t(`story.${near.code}`);
          if (!words.startsWith('story.')) {
            story.textContent = t('play.radio', { place: t(`place.${near.code}`), story: words });
            storyUntil = now + 12_000;
          }
        }
      }
      const spot = player && album && atPhotoSpot(album.places, player.position.x, player.position.z, player.yaw);
      camera.hidden = !spot;
      const words = t(spot === 'turn' ? 'play.photo.turn' : 'play.photo.shoot');
      if (spot && camera.textContent !== words) camera.textContent = words;
      // A newcomer's story waits until it can be seen, after their first pay.
      if (panel.dataset.stage !== 'all') storyUntil = now + 15_000;
      if (story.textContent && now > storyUntil) story.textContent = '';
      if (!online) list.hidden = true;
      if (!list.hidden && now - measured > 1000) {
        measured = now;
        measure();
      }
    },
  };
}
