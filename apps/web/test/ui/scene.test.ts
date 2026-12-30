import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { translate } from '@uz3d/i18n';
import { Window } from 'happy-dom';
import * as THREE from 'three';
import type { Account, Me } from '../../src/net/account.ts';
import type { Phase } from '../../src/scene/index.ts';
import { frame, PLACES } from '../../src/scene/places.ts';
import { bornOn } from '../../src/ui/my-data.ts';
import { declare, known } from '../../src/ui/scene-age.ts';
import { FADE, GLIDE, holdFrame, whenStands } from '../../src/ui/scene-hold.ts';
import { news, type PageParts, showScenePage } from '../../src/ui/scene-page.ts';
import { SIGHT } from '../../src/ui/scene-sights.ts';
import { ADULT_KEY, YOUNG_KEY } from '../../src/ui/settings.ts';

const kept = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  },
});
beforeEach(() => kept.clear());

test('a date of birth is a day that has been, from 1900, day month and year', () => {
  const today = new Date(2026, 11, 30);
  assert.equal(bornOn('5', '3', '1990', today), '1990-03-05');
  assert.equal(bornOn('29', '2', '2008', today), '2008-02-29');
  for (const [d, m, y] of [
    ['31', '2', '1990'],
    ['29', '2', '2001'],
    ['31', '12', '2026'],
    ['1', '1', '1899'],
    ['', '3', '1990'],
    ['5', '', '1990'],
    ['5', '3', ''],
    ['5', '13', '1990'],
  ])
    assert.equal(bornOn(d!, m!, y!, today), undefined, `${d}.${m}.${y}`);
});

const me = (o: Partial<Me> = {}): Me => ({ code: 'a', name: 'n', state: 'guest', age: 'teen', declared: false, ...o });

function service(now: Me | undefined, answer?: Awaited<ReturnType<Account['declareAge']>>) {
  const asked: string[] = [];
  const account = {
    me: async () => now,
    declareAge: async (born: string) => {
      asked.push(born);
      return answer ?? { ok: false as const, why: 'failed' as const };
    },
  };
  return { account: account as unknown as Account, asked };
}

const yearsAgo = (n: number) => `${new Date().getFullYear() - n}-01-01`;

test('who has given the date is not asked again, and a teen does not go in', async () => {
  const adult = service(me({ declared: true, age: 'adult' }));
  assert.equal(await known(adult.account), 'in');
  assert.equal(kept.get(ADULT_KEY), '1');
  assert.equal(await declare(adult.account, yearsAgo(30)), 'in');
  assert.deepEqual(adult.asked, []);

  kept.clear();
  const teen = service(me({ declared: true }));
  assert.equal(await known(teen.account), 'teen');
  assert.ok(kept.has(YOUNG_KEY));
  assert.ok(!kept.get(ADULT_KEY));
  // the device keeps it for the day, whatever account is there now
  assert.equal(await known(service(me()).account), 'teen');
});

test('the date is given to the service once, and its word decides', async () => {
  const young = service(me(), { ok: true, me: me({ declared: true }) });
  assert.equal(await declare(young.account, yearsAgo(15)), 'teen');
  assert.deepEqual(young.asked, [yearsAgo(15)]);
  assert.equal(await known(service(me()).account), 'teen');

  kept.clear();
  assert.equal(await known(service(me()).account), 'ask');
  const grown = service(me(), { ok: true, me: me({ declared: true, age: 'adult' }) });
  assert.equal(await declare(grown.account, yearsAgo(30)), 'in');
  // a refusal or a lost answer is no way in
  assert.equal(await declare(service(me()).account, yearsAgo(30)), 'failed');
  assert.equal(kept.has(YOUNG_KEY), false, 'a grown one may try again');
});

test('a young date that could not be saved still counts: another date is no way in', async () => {
  assert.equal(await declare(service(me()).account, yearsAgo(16)), 'teen');
  assert.equal(await declare(service(undefined).account, yearsAgo(30)), 'in');
  assert.equal(await known(service(me()).account), 'teen', 'the card says so before anything is typed');
});

test('a young one on a device where a grown one played is asked again', async () => {
  kept.set(ADULT_KEY, '1');
  await known(service(me({ declared: true })).account);
  assert.equal(kept.get(ADULT_KEY), '');
});

test('who has no session yet is made a guest by the date', async () => {
  const newcomer = service(undefined, { ok: true, me: me({ declared: true, age: 'adult' }) });
  assert.equal(await declare(newcomer.account, yearsAgo(30)), 'in');
  assert.deepEqual(newcomer.asked, [yearsAgo(30)]);
  assert.equal(kept.get(ADULT_KEY), '1');
});

test('with the service away a young one still does not go in', async () => {
  assert.equal(await declare(service(undefined).account, yearsAgo(16)), 'teen');
  assert.ok(kept.has(YOUNG_KEY));
  kept.clear();
  assert.equal(await declare(service(undefined).account, yearsAgo(30)), 'in');
  assert.equal(kept.has(ADULT_KEY), false, 'nothing is known for good: the date was not kept');
});

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

function page(parts: Partial<PageParts> = {}) {
  const view = new Window();
  view.document.body.innerHTML = html.slice(html.indexOf('<dialog id="scene"'), html.indexOf('<section id="race"'));
  Object.assign(globalThis, { document: view.document });
  const said: Phase[] = [];
  let [entered, enter] = [0, () => {}];
  const card = (_: HTMLElement, go: () => void) => {
    enter = go;
  };
  const scene = showScenePage('uz', {
    played: 0,
    now: Date.now(),
    pressed: false,
    card,
    entered: () => entered++,
    ...parts,
  });
  const get = (id: string) => view.document.getElementById(id) as unknown as HTMLElement;
  const game = {
    phase: 'living' as Phase,
    place: 'tower' as const,
    go: (p: Phase) => void said.push(p),
    hour: (city: number) => city,
  };
  return { view, scene, game, said, get, entered: () => entered, enter: () => enter() };
}

test('the page opens at once, in three languages, and «Öynaş» asks the age over the live city', () => {
  const p = page();
  const dialog = p.get('scene') as HTMLDialogElement;
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelectorAll('nav a[href*="lang="]').length, 3);
  p.get('scene-play').click();
  assert.equal(p.get('scene-card').hidden, false);
  assert.equal(p.get('scene-welcome').hidden, true);
  p.scene.start(p.game);
  assert.deepEqual(p.said, [], 'nothing is said before the live frame stands');
  p.scene.live();
  assert.deepEqual(p.said, ['asking']);
  assert.ok(dialog.classList.contains('is-live'));
  p.enter();
  assert.deepEqual(p.said, ['asking', 'boarding']);
});

test('nobody gets into a car that is not drawn yet, and the button says that the city is coming', () => {
  const p = page({ card: undefined });
  p.scene.start(p.game);
  p.get('scene-play').click();
  assert.deepEqual(p.said, []);
  assert.equal(p.get('scene-play').textContent, translate('uz', 'load.wait'));
  p.scene.live();
  assert.deepEqual(p.said, ['boarding']);
});

test('a press made before the scripts came is not lost', () => {
  const p = page({ pressed: true });
  assert.equal(p.get('scene-card').hidden, false);
});

test('the page leaves once one is getting in, and its keys never drive', () => {
  const p = page();
  let heard = 0;
  p.view.addEventListener('keydown', () => heard++);
  const press = () =>
    p.view.document.body.dispatchEvent(new p.view.KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
  press();
  assert.equal(heard, 0);
  p.scene.phase('living');
  p.scene.phase('asking');
  assert.equal(p.entered(), 0);
  p.scene.phase('boarding');
  p.scene.phase('flying');
  assert.equal(p.entered(), 1);
  assert.ok(p.get('scene').classList.contains('is-gone'));
  press();
  assert.equal(heard, 1);
});

test('the page’s own keys do not reach the car, and once it has left it is off the screen', async () => {
  const p = page({ card: undefined });
  p.view.document.documentElement.dataset.scene = 'tower';
  let heard = 0;
  p.view.addEventListener('keydown', () => heard++);
  p.get('scene-play').dispatchEvent(new p.view.KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }) as never);
  assert.equal(heard, 0);
  p.scene.phase('boarding');
  await p.view.happyDOM.waitUntilComplete();
  assert.equal((p.get('scene') as HTMLDialogElement).open, false);
  assert.equal(p.view.document.documentElement.dataset.scene, undefined, 'the style would keep it there, unseen');
});

test('a card that cannot be fetched lets nobody in: the page offers to load again', async () => {
  const p = page({ card: () => Promise.reject(new Error('gone')) });
  p.scene.start(p.game);
  p.scene.live();
  p.get('scene-play').click();
  await new Promise((done) => setTimeout(done, 0));
  assert.deepEqual(p.said, ['asking']);
  assert.equal(p.get('scene-card').querySelector('button')!.textContent, translate('uz', 'load.failed'));
});

test('tiles hide a city that is late for one who has gone in, and only then', () => {
  const told: string[] = [];
  const curtain = { shut: () => told.push('shut'), open: () => told.push('open') };
  const early = page({ card: undefined, curtain });
  early.scene.start(early.game);
  early.scene.live();
  early.get('scene-play').click();
  assert.deepEqual(told, []);
  const late = page({ card: undefined, curtain });
  late.scene.start(late.game);
  late.get('scene-play').click();
  assert.equal(late.scene.waiting, true);
  late.scene.live();
  assert.deepEqual(told, ['shut', 'open']);
});

test('who comes back is told when they stopped and when the fireworks are, and presses «Davom etiş»', () => {
  // 2026-12-30, 12:00 in Tashkent
  const noon = Date.UTC(2026, 11, 30, 7);
  const day = 86_400_000;
  const place = 'Amir Temur köçasi';
  assert.deepEqual(news('uz', noon - day, noon, place), [
    'Keça Amir Temur köçasida töxtagansiz',
    translate('uz', 'scene.show.today', { time: '21:00' }),
  ]);
  assert.equal(news('uz', noon - 3_600_000, noon, place)[0], translate('uz', 'scene.back.today', { place }));
  assert.equal(news('uz', noon - 5 * day, noon, place)[0], translate('uz', 'scene.back.before', { place }));
  // no name of the place, no line about it
  assert.deepEqual(news('uz', noon - day, noon), [translate('uz', 'scene.show.today', { time: '21:00' })]);
  assert.equal(news('uz', noon, noon + 9 * 3_600_000 + 60_000)[0], translate('uz', 'scene.show.now'));
  assert.equal(news('uz', noon, noon + 10 * 3_600_000)[0], translate('uz', 'scene.show.tomorrow', { time: '21:00' }));

  const p = page({ played: noon - day, now: noon, place });
  assert.equal(p.get('scene-play').textContent, translate('uz', 'scene.continue'));
  assert.equal(p.get('scene-news').hidden, false);
  assert.equal(p.get('scene-news').childElementCount, 2);
});

test('the script before the scripts marks the page only for a place of the first scene', () => {
  const boot = readFileSync(new URL('../../public/landing/boot.js', import.meta.url), 'utf8');
  const marked = (search: string) => {
    const dataset: Record<string, string> = {};
    new Function('location', 'document', 'addEventListener', boot)(
      { search },
      { documentElement: { dataset } },
      () => {},
    );
    return dataset.scene;
  };
  assert.equal(marked('?debug&scene=tower&hour=18.5'), 'tower');
  assert.equal(marked('?scene=chorsu'), 'chorsu');
  for (const search of ['', '?scene=moon', '?scene=towering', '?still&scene=tower'])
    assert.equal(marked(search), undefined);
  // every place it knows has its two pictures, its style and what it is known by
  const css = readFileSync(new URL('../../src/ui/scene.css', import.meta.url), 'utf8');
  for (const name of Object.keys(PLACES) as (keyof typeof PLACES)[]) {
    assert.equal(marked(`?scene=${name}`), name);
    assert.ok(SIGHT[name]);
    for (const shape of ['wide', 'tall']) {
      const file = `scene-${name}-${shape}.webp`;
      assert.ok(css.includes(`/landing/${file}`), file);
      const size = readFileSync(new URL(`../../public/landing/${file}`, import.meta.url)).length;
      assert.ok(size < 150_000, `${file}: ${size} bytes`);
    }
  }
});

test('the camera is the picture’s while the picture goes, then glides to the scene’s own', () => {
  let now = 0;
  const held = holdFrame(
    PLACES.tower,
    () => 30,
    () => now,
  );
  const { eye, aim } = frame(PLACES.tower, 30, 16 / 9);
  const picture = new THREE.PerspectiveCamera(60, 16 / 9);
  picture.position.copy(eye);
  picture.lookAt(aim);
  const off = new THREE.PerspectiveCamera(60, 16 / 9);
  off.position.copy(eye).x += 2;
  off.lookAt(aim.x + 50, aim.y, aim.z);
  const camera = off.clone();
  /** What the scene says each frame, and then what the hold leaves of it. */
  const seen = () => {
    camera.copy(off);
    const holding = held.apply(camera);
    return {
      holding,
      far: camera.position.distanceTo(picture.position),
      turned: camera.quaternion.angleTo(picture.quaternion),
    };
  };
  const whole = off.quaternion.angleTo(picture.quaternion);
  for (const at of [0, 30_000]) {
    now = at;
    const before = seen();
    assert.ok(before.far < 1e-9 && before.turned < 1e-6, 'the picture’s camera until it begins to go');
  }
  held.release();
  now += FADE * 1000;
  assert.ok(seen().far < 1e-9);
  now += (GLIDE / 2) * 1000;
  const half = seen();
  assert.ok(
    Math.abs(half.far - 1) < 0.01 && Math.abs(half.turned - whole / 2) < 0.01,
    `${half.far} m, ${half.turned} rad`,
  );
  now += GLIDE * 1000;
  const after = seen();
  assert.equal(after.holding, false);
  assert.ok(Math.abs(after.far - 2) < 1e-9 && Math.abs(after.turned - whole) < 1e-6);
});

test('a lift of the frame, as on a phone held upright, comes only with the glide', () => {
  let now = 0;
  const held = holdFrame(
    PLACES.tower,
    () => 30,
    () => now,
  );
  const camera = new THREE.PerspectiveCamera(60, 390 / 844);
  camera.setViewOffset(390, 844, 0, 101, 390, 844);
  const lifted = camera.projectionMatrix.elements[9]!;
  assert.ok(Math.abs(lifted) > 0.1);
  assert.ok(held.apply(camera));
  assert.ok(Math.abs(camera.projectionMatrix.elements[9]!) < 1e-9, 'the picture’s frame has no lift');
  held.release();
  now += (FADE + GLIDE / 2) * 1000;
  held.apply(camera);
  assert.ok(Math.abs(camera.projectionMatrix.elements[9]! - lifted / 2) < 1e-9, 'half way');
  now += GLIDE * 1000;
  assert.equal(held.apply(camera), false);
  assert.equal(camera.projectionMatrix.elements[9], lifted);
  assert.equal(camera.view!.offsetY, 101, 'the stage’s own figure is left');
});

test('the picture goes once the sight and its ground are drawn, whatever is still coming', async () => {
  const frames: (() => void)[] = [];
  let pictures = 0;
  const draw = (n: number) => {
    for (let i = 0; i < n; i++) {
      pictures++;
      frames.shift()?.();
    }
  };
  let [sight, stood, at] = [true, 0, 0];
  let there = () => {};
  const ground = new Promise<void>((done) => (there = done));
  const stand = () =>
    whenStands(
      () => sight,
      ground,
      () => stood++,
      () => pictures,
      (look) => frames.push(look),
      () => at,
    );
  stand();
  draw(10);
  assert.equal(stood, 0, 'no ground yet');
  there();
  await ground;
  sight = false;
  draw(10);
  assert.equal(stood, 0, 'no sight yet');
  sight = true;
  for (let i = 0; i < 9; i++) frames.shift()?.();
  assert.equal(stood, 0, 'looks with nothing new drawn count for nothing');
  draw(3);
  assert.equal(stood, 0, 'a few frames of them first');
  draw(1);
  assert.equal(stood, 1);
  sight = false;
  stand();
  at = 15_000;
  draw(1);
  assert.equal(stood, 2, 'and it does not stay for ever');
});

test('one who waited behind the tiles gets in once they have parted', async () => {
  let part = () => {};
  const curtain = { shut: () => {}, open: () => new Promise<void>((done) => (part = done)) };
  const p = page({ card: undefined, curtain });
  p.scene.start(p.game);
  p.get('scene-play').click();
  p.scene.live();
  await new Promise(setImmediate);
  assert.deepEqual(p.said, [], 'the door does not open behind the tiles');
  part();
  await new Promise(setImmediate);
  assert.deepEqual(p.said, ['boarding']);
});

test('a date given already is judged by what is kept', async () => {
  let given = false;
  const account = {
    me: async () => me(given ? { declared: true, age: 'adult' } : {}),
    declareAge: async () => {
      given = true;
      return { ok: false, why: 'age-given' };
    },
  } as unknown as Account;
  assert.equal(await declare(account, yearsAgo(30)), 'in');
});

test('a game script that does not come is said on the button, which loads again', () => {
  const boot = readFileSync(new URL('../../public/landing/boot.js', import.meta.url), 'utf8');
  const heard: Record<string, (e: unknown) => void> = {};
  const play = { textContent: 'Öynaş', onclick: undefined as (() => void) | undefined };
  let reloaded = 0;
  new Function('location', 'document', 'addEventListener', boot)(
    { search: '?scene=tower', reload: () => reloaded++ },
    {
      documentElement: { dataset: {} },
      readyState: 'complete',
      getElementById: (id: string) => (id === 'scene-play' ? play : { dataset: { failed: 'not loaded' } }),
    },
    (kind: string, hears: (e: unknown) => void) => (heard[kind] = hears),
  );
  heard.error!({ target: { tagName: 'IMG' } });
  heard.error!({ target: { tagName: 'SCRIPT', type: '' } });
  assert.equal(play.textContent, 'Öynaş');
  heard.error!({ target: { tagName: 'SCRIPT', type: 'module' } });
  assert.equal(play.textContent, 'not loaded');
  play.onclick!();
  assert.equal(reloaded, 1);
});

test('when the card closes the focus is on the button, not lost with the fields', () => {
  const p = page();
  p.scene.start(p.game);
  p.get('scene-play').click();
  p.scene.live();
  p.get('scene-card')
    .appendChild(p.view.document.createElement('select') as unknown as HTMLElement)
    .focus();
  p.enter();
  assert.equal(p.view.document.activeElement as unknown, p.get('scene-play'));
});
