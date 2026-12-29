// The jobs on screen: money and level, the order panel, the way on the road and the place to go to.
// It only shows what the server says and sends what the player asks; every rule is decided on the server.

import { EVENTS } from '@uz3d/core/rules/events';
import { JOB } from '@uz3d/core/rules/jobs';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { createAlbum } from './album.ts';
import { clock, createJam } from './ask.ts';
import { createEstateCard } from './estate.ts';
import { coach, DRIVE_FIRST, holdsBack, stageOf, TOUCH_STEPS, withoutKeys } from './first.ts';
import { createModes } from './modes.ts';
import { celebrate } from './pay.ts';
import { createPassenger, createRemarks } from './remarks.ts';
import { ARROW_CORNERS, chevrons, onRoad } from './ribbon.ts';
import { createShopCard } from './shop.ts';
import { passengerSign } from './sign.ts';
import { createFriendsCard } from './social.ts';
import { again, asked, strayed } from './way.ts';

type Job = Extract<PlayEvent, { type: 'job' }>;
type Goal = Extract<PlayEvent, { type: 'goal' }>;
type Guide = Extract<PlayEvent, { type: 'way' }>;
const live = (job?: Job) => !!job && ['offered', 'accepted', 'picked_up'].includes(job.state);

const CSS = `#play{position:fixed;left:16px;top:64px;width:min(280px,calc(100vw - 32px));box-sizing:border-box;max-height:calc(100vh - 150px);overflow-y:auto;background:rgba(10,30,36,.74);
border-radius:10px;padding:10px 14px}#play p{margin:6px 0 0}#play p:empty{display:none}#play b{font-size:20px;font-variant-numeric:tabular-nums}
#play .menu{display:flex;flex-wrap:wrap}#play .menu>div{order:1;flex-basis:100%}#play .menu>button{min-width:72px}#play .menu.on>button{order:2}
#play .way span{display:inline-block;margin-right:10px;font-variant-numeric:tabular-nums}#play button{margin:8px 8px 0 0}
/* The money stays in sight however long the panel grows: the panel scrolls under it. */
#play .top{position:sticky;top:-10px;z-index:1;margin:-10px -14px 0;padding:10px 14px 2px;background:#0a1e24}
#play .toast{color:#ffd98a}
#play[data-stage=drive] .menu,#play[data-stage=drive] .later,#play[data-stage=first] .later,
#play[data-stage=tour] .extra{display:none}`;

/** This near the place asked for, the way to it is taken away, metres. */
const GUIDED = 40;

declare module '../engine/feature.ts' {
  interface Services {
    modes: Pick<ReturnType<typeof createModes>, 'list' | 'start'>;
  }
  interface Events {
    /** The main menu asked for the street tracks: whoever draws races lists them. */
    'race:tracks': undefined;
    /** Somebody asked to be shown a way: the other of the two takes its own off the map. */
    'way:asked': 'play' | 'map';
  }
}

let update: ((dt: number) => void) | undefined;

const play: Feature = {
  name: 'play',
  after: ['net', 'vehicles', 'ui'],
  start(ctx) {
    const link = ctx.use('link');
    if (link.state === 'off') return; // built without a server, nothing to play with
    /** The way last asked for: an answer about anything else, or one that comes after it was closed, is dropped. */
    let wanted: Extract<PlayCommand, { type: 'way' }> | undefined;
    let wantedAt = 0;
    const send = (cmd: PlayCommand) => {
      if (cmd.type === 'way') {
        wanted = cmd;
        wantedAt = performance.now();
      }
      link.send({ type: 'play', cmd });
    };
    const touch = matchMedia('(pointer:coarse)').matches;
    const t = (key: string, values: Record<string, string | number> = {}) => {
      const said = ctx.find('i18n')?.t(key, values) ?? [key, ...Object.values(values)].join(' ');
      return touch ? withoutKeys(said) : said;
    };

    const add = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element, className = '') => {
      const e = parent.appendChild(document.createElement(tag));
      e.className = className;
      return e;
    };
    add('style', document.head).textContent = CSS;
    const panel = add('section', document.body);
    panel.id = 'play';
    panel.hidden = true; // until the server says who we are
    let known = false;
    const top = add('div', panel, 'top');
    const money = add('b', top);
    const level = add('span', top);
    const text = add('p', panel);
    text.setAttribute('aria-live', 'polite');
    const hint = add('p', panel);
    const holiday = add('p', panel, 'later extra');
    const way = add('p', panel, 'way');
    const arrow = add('span', way);
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↑';
    const far = add('span', way);
    const left = add('span', way);
    const stop = add('button', way);
    stop.type = 'button';
    stop.textContent = '✕';
    // The panel stays small: the jobs are behind one button, and what can wait behind another. What a button opens
    // follows it in the page, so that Tab goes into it; the style sheet still shows the two buttons side by side.
    const menu = add('div', panel, 'menu');
    const jobs = add('button', menu);
    const work = add('div', menu);
    const extras = add('button', menu, 'later extra');
    const more = add('div', menu, 'later extra');
    const main = add('button', work);
    const parcel = add('button', work, 'later');
    const bus = add('button', work, 'later');
    const race = add('button', work, 'later');
    const cancel = add('button', work);
    const toast = add('p', panel, 'toast');
    toast.setAttribute('role', 'status');
    jobs.type = extras.type = main.type = parcel.type = bus.type = race.type = cancel.type = 'button';

    let unfolded: HTMLElement | undefined;
    const fold = (open?: HTMLElement) => {
      unfolded = open;
      // Before the first pay there is one job and one button for it: nothing to unfold.
      const first = panel.dataset.stage === 'drive' || panel.dataset.stage === 'first';
      jobs.hidden = live(job) || first;
      work.hidden = !first && !live(job) && open !== work; // a job on offer keeps its button in sight
      more.hidden = open !== more;
      jobs.setAttribute('aria-expanded', String(open === work));
      extras.setAttribute('aria-expanded', String(open === more));
    };
    for (const [button, part] of [
      [jobs, work],
      [extras, more],
    ] as const) {
      button.onclick = (e) => {
        if (e.detail) button.blur(); // a finger or a mouse; from the keyboard the focus stays where it is
        fold(unfolded === part ? undefined : part);
      };
    }
    // a button that shows something elsewhere in the panel folds the menu out of its way
    more.addEventListener('click', (e) => (e.target as Element).closest('[data-folds]') && fold());

    let job: Job | undefined;
    let goal: Goal | undefined;
    /** The first call to work was heard on this visit. */
    let newcomer = false;
    /** The way asked for from the album or the friends list; a running job comes before it. */
    let guide: Guide | undefined;
    let guideAt = 0;
    /** Where the way last looked up leads: a friend drives on, and past some distance the way is asked anew. */
    let ledTo: readonly number[] = [0, 0];
    /** When the card of an ended job is taken away. */
    let fadeAt = 0;
    /** Where a newcomer started, and how far they have driven from there. */
    let began: { x: number; z: number } | undefined;
    let moved = 0;
    let deadline = 0;
    let hotUntil = 0;
    /** When the car on the first ride was last moving. */
    let stoodAt = 0;
    const jam = createJam();
    const remarks = createRemarks();
    const passenger = createPassenger();
    let toastUntil = 0;
    const say = (message: string) => {
      toast.textContent = message;
      toastUntil = performance.now() + 4000;
    };

    const beam = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, fog: false });
    // The way's arrows are not lit, so at night they glow a little by themselves.
    const road = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(JOB.reach - 1.5, JOB.reach, 48), beam);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.35;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 60, 12, 1, true), beam);
    post.position.y = 30;
    const sign = passengerSign();
    sign.position.y = 3;
    marker.add(ring, post, sign);
    /** Where the second parcel of a delivery waits. */
    const gift = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, fog: false });
    gift.color.set(0xffc53d);
    const second = new THREE.Group();
    second.add(new THREE.Mesh(ring.geometry, gift), new THREE.Mesh(post.geometry, gift));
    second.children[0].rotation.x = -Math.PI / 2;
    second.children[0].position.y = 0.35;
    second.children[1].position.y = 30;
    const corners = new THREE.BufferAttribute(new Float32Array(ARROW_CORNERS * 3), 3);
    const fading = new THREE.BufferAttribute(new Float32Array(ARROW_CORNERS * 4), 4);
    const line = new THREE.Mesh(new THREE.BufferGeometry(), road);
    line.geometry.setAttribute('position', corners.setUsage(THREE.DynamicDrawUsage));
    line.geometry.setAttribute('color', fading.setUsage(THREE.DynamicDrawUsage));
    line.geometry.setDrawRange(0, 0);
    line.frustumCulled = false;
    marker.visible = line.visible = second.visible = false;
    ctx.stage.scene.add(marker, line, second);

    /** Money waiting in one's buildings: the button that hides "collect" says so, or nobody finds it. */
    let owed = 0;
    const label = () => {
      extras.textContent = owed ? t('play.more.due', { due: owed }) : t('play.more');
    };
    const draw = () => {
      const on = live(job);
      newcomer ||= goal?.step === 'job';
      panel.dataset.stage = stageOf(goal?.step, on, moved, newcomer);
      marker.visible = line.visible = on || !!guide;
      // Somebody waiting is shown by their own sign; other places by the column of light.
      // A parcel sent by taxi has nobody standing there.
      sign.visible = on && job!.kind === 'taxi' && job!.ride !== 'parcel' && job!.state !== 'picked_up';
      post.visible = !sign.visible;
      way.hidden = !on && !guide;
      second.visible = on && !!job!.side && !job!.side.taken;
      stop.hidden = on;
      stop.setAttribute('aria-label', t('play.way.stop'));
      cancel.hidden = !on;
      menu.classList.toggle('on', on); // the running job's buttons first, "Yana" after them
      main.hidden = on && job?.state !== 'offered';
      parcel.hidden = bus.hidden = race.hidden = on;
      jobs.textContent = t('play.work');
      label();
      fold(unfolded);
      main.textContent = t(job?.state === 'offered' ? 'play.taxi.accept' : 'play.taxi.ask');
      parcel.textContent = t('play.delivery.ask');
      bus.textContent = t('play.bus.ask');
      race.textContent = t('play.race.ask');
      cancel.textContent = t('play.taxi.cancel');
      text.textContent = job ? describe(job) : '';
    };
    const describe = (j: Job) => {
      if (j.state === 'failed' || j.state === 'cancelled') {
        // A parcel that was not taken in time is nobody's passenger leaving.
        return t(`play.${j.ride === 'parcel' ? 'delivery' : j.kind}.${j.why ?? 'cancelled'}`);
      }
      let note = j.fragile ? ` ${t('play.condition', { condition: j.condition ?? 100 })}` : '';
      if (j.food && j.state === 'picked_up')
        note = ` ${t('play.food.warmth', { heat: j.heat ?? 100, condition: j.condition ?? 100 })}`;
      if (j.stops && j.state !== 'done') note += ` ${t('play.stop', { stop: j.stop ?? 1, stops: j.stops })}`;
      if (j.passengers) note += ` ${t('play.passengers', { passengers: j.passengers })}`;
      if (j.fuel) note += ` ${t('play.fuel', { fuel: j.fuel })}`;
      if (j.side && j.state === 'picked_up')
        note += ` ${t(j.side.taken ? 'play.parcel.taken' : 'play.parcel.side', { fare: j.side.fare })}`;
      // A parcel sent by taxi has nobody to pick up or set down.
      const things = j.food ? '.food' : j.ride === 'parcel' && j.state !== 'offered' ? '.parcel' : '';
      const named = j.food ? `play.food.${j.food}` : j.ride ? `play.ride.${j.ride}` : '';
      const kind = named ? `${t(named)} · ` : '';
      if (j.state !== 'done') return kind + t(`play.${j.kind}.${j.state}${things}`, { fare: j.fare }) + note;
      // Every number is passed: a translation takes the ones its sentence uses.
      const paid = { fare: j.fare, earned: j.earned ?? 0, tip: j.tip ?? 0 };
      const values = {
        ...paid,
        rating: j.rating ?? 0,
        condition: j.condition ?? 100,
        heat: j.heat ?? 100,
        place: j.place ?? 0,
      };
      return kind + t(`play.${j.kind}.done${things}`, values) + note;
    };

    const primary = () => {
      fold();
      if (job?.state === 'offered') send({ type: 'job', kind: job.kind, do: 'accept' });
      else if (!live(job)) send({ type: 'job', kind: 'taxi', do: 'ask' });
    };
    const order = (kind: Job['kind']) => () => {
      fold();
      if (!live(job)) send({ type: 'job', kind, do: 'ask' });
    };
    const [deliver, drive, run] = [order('delivery'), order('bus'), order('race')];
    const drop = () => {
      if (live(job)) send({ type: 'job', kind: job!.kind, do: 'cancel' });
    };
    for (const [button, act] of [
      [main, primary],
      [parcel, deliver],
      [bus, drive],
      [race, run],
      [cancel, drop],
    ] as const) {
      button.onclick = () => {
        button.blur(); // otherwise the space bar presses it again instead of braking
        act();
      };
    }
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyT') primary();
      if (e.code === 'KeyY') deliver();
      if (e.code === 'KeyU') drive();
      if (e.code === 'KeyJ') run();
      if (e.code === 'KeyX') drop();
    });

    const album = createAlbum(ctx, panel, more, t, send, say);
    const estate = createEstateCard(ctx, panel, more, t, send);
    const friends = createFriendsCard(ctx, panel, more, t, send, say);
    const shop = createShopCard(ctx, panel, more, t, send, say);

    /** Where to go and what to do: the running job, else a newcomer's next step. */
    const point = () => {
      const to = live(job) ? job : (guide ?? goal);
      ctx.find('minimap')?.show(to?.target, to?.route);
      const step = panel.dataset.stage === 'drive' ? 'drive' : goal?.step;
      const key =
        !job && !guide && step ? `play.goal.${step}${touch && TOUCH_STEPS.includes(step) ? '.touch' : ''}` : '';
      const said = key ? t(key) : '';
      hint.textContent = said === key ? '' : said; // nothing rather than a bare key, until `ui` has the text
    };

    /** Puts marker and route on the ground. Only the tiles around the player know their height, so this is done again and again. */
    let layAt = 0;
    const lay = () => {
      const player = ctx.find('player');
      const height = ctx.find('ground') ?? (() => undefined);
      // Away from the car, or before its tile has come, the player's own height is the best guess.
      const here = player ? (height(player.position.x, player.position.z) ?? player.position.y - 0.6) : 0;
      // The route ends at the target, so its last height is the target's: the marker stays under a bridge there.
      const to = live(job) ? job : guide;
      if (to)
        marker.position.set(
          to.target[0],
          onRoad(height(to.target[0], to.target[1]), to.heights?.at(-1)) ?? here,
          to.target[1],
        );
      const side = live(job) ? job!.side : undefined;
      if (side) {
        // On a bridge the road is not the ground under it: the way's own height there says where it is.
        const [x, z] = side.at;
        const r = job!.route ?? [];
        let k = -1;
        for (let i = 0; i < r.length; i += 2)
          if (k < 0 || Math.hypot(r[i] - x, r[i + 1] - z) < Math.hypot(r[2 * k] - x, r[2 * k + 1] - z)) k = i / 2;
        second.position.set(x, onRoad(height(x, z), job!.heights?.[k]) ?? here, z);
      }
      layAt = performance.now() + 3000;
    };

    const show = (next: Job | undefined) => {
      // An order taken is a way asked for: the map's own mark gives way to it, once.
      if (next?.state === 'accepted' && job?.state !== 'accepted') ctx.emit('way:asked', 'play');
      job = next;
      if (!live(job)) stoodAt = 0;
      else guide = wanted = undefined;
      fadeAt = performance.now() + 8000;
      deadline = performance.now() + (job?.secondsLeft ?? 0) * 1000;
      hotUntil = performance.now() + (job?.hot ?? 0) * 1000;
      if (job) {
        beam.color.set(job.state === 'picked_up' ? 0x3fd07a : 0xffc53d);
        road.color.copy(beam.color);
      }
      lay();
      point(); // a job that has ended is still `job` for its message, but has nowhere to go to
      draw();
    };

    const close = () => {
      guide = wanted = undefined;
    };
    /** Draws the way anew after what is shown has changed. */
    const lead = () => {
      draw();
      lay();
      point();
    };
    // The map's own mark is the newer wish: this way gives way to it.
    ctx.on('way:asked', (whose) => {
      if (whose !== 'map' || !(guide || wanted)) return;
      close();
      lead();
    });
    stop.onclick = () => {
      stop.blur();
      close();
      lead();
    };

    const modes = createModes({
      ready: () => known && link.state === 'in',
      busy: () => live(job),
      ask: (kind) => send({ type: 'job', kind, do: 'ask' }),
      tracks: () => ctx.emit('race:tracks', undefined),
    });
    ctx.provide('modes', modes);
    link.on('play', ({ events }) => {
      for (const e of events) {
        if (e.type === 'me') known = true;
        // The server repeats a running job right after `me`; one it no longer knows disappears here.
        if (e.type === 'me') {
          goal = undefined; // said again right after, if there is one
          close();
          holiday.textContent = ''; // likewise
          show(undefined);
        }
        if (e.type === 'events') {
          const texts = e.on.map((code) => {
            const key = `play.event.${code}`;
            const said = t(key, { percent: EVENTS[code].percent });
            return said.startsWith(key) ? '' : said; // nothing rather than a bare key, until `ui` has the text
          });
          holiday.textContent = texts.filter(Boolean).join(' ');
        }
        if (e.type === 'goal') {
          goal = e;
          draw();
          point();
        }
        if (e.type === 'refused' && (e.code === 'no-job' || e.code === 'no-offer')) show(undefined);
        if (e.type === 'me') level.textContent = ` · ${t('play.level', { level: e.level })}`;
        if (e.type === 'me' || e.type === 'money') money.textContent = t('play.money', { amount: e.balance });
        if (e.type === 'level') {
          level.textContent = ` · ${t('play.level', { level: e.level })}`;
          // Not over the one thing a newcomer is being told before their first pay.
          if (panel.dataset.stage !== 'drive' && panel.dataset.stage !== 'first') {
            say(t('play.level_up', { level: e.level }));
          }
        }
        if (e.type === 'xp' && panel.dataset.stage === 'all') say(t('play.xp', { gained: e.gained }));
        if (e.type === 'fine' && !holdsBack(!!e.hint, panel.dataset.stage, job?.state)) {
          const what = t(`play.offence.${e.kind}`);
          const key = e.hint ? 'play.fine.hint' : e.amount ? 'play.fine.paid' : 'play.fine.warned';
          say(t(key, { what, amount: e.amount }));
        }
        if (e.type === 'refused') say(t(`play.refused.${e.code}`));
        if (e.type === 'job') {
          if (e.state === 'done' && job?.state !== 'done') {
            const sum = `+${t('play.money', { amount: e.earned ?? 0 })}`;
            celebrate(sum, ctx.find('sound')?.volume ?? 0.7);
          }
          show(e);
        }
        // What was last pressed, or the way already shown, looked up anew.
        if (e.type === 'way' && wanted && (asked(wanted, e) || (guide && asked(again(guide), e)))) {
          const at = ctx.find('player')?.position;
          const other = guide?.code !== e.code || guide?.friend !== e.friend || guide?.building !== e.building;
          if (live(job)) {
            wanted = undefined;
            say(t('play.refused.busy'));
          } else if (other && at && Math.hypot(e.target[0] - at.x, e.target[1] - at.z) < GUIDED) {
            close(); // it would be taken away in the same breath: say why nothing is drawn
            say(t('play.way.here'));
            lead();
          } else {
            guide = e;
            ledTo = e.target;
            guideAt = performance.now() + 5000;
            ctx.emit('way:asked', 'play');
            beam.color.set(0x4da3ff);
            road.color.copy(beam.color);
            lead();
          }
        }
        // A friend moves, and one who has gone cannot be led to.
        if (e.type === 'friends' && guide?.friend !== undefined) {
          const there = e.list.find((f) => f.id === guide!.friend);
          if (there) guide = { ...guide, target: [there.x, there.z] };
          else close();
          lead();
        }
        album.hear(e);
        estate.hear(e);
        if (e.type === 'estate') {
          owed = e.owned.reduce((sum, o) => sum + o.due, 0);
          label();
        }
        friends.hear(e);
        shop.hear(e);
      }
    });
    show(undefined); // the server introduces the player when the connection is made, and again after every reconnect
    // Its first words may have come while this feature was still waiting for the cars, and nobody heard them.
    if (link.state === 'in') send({ type: 'me' });

    // Its first words may have come while this feature was still waiting for the cars, and a question asked before
    // the server has finished the join is refused: ask until heard.
    let askAt = 0;
    update = () => {
      const now = performance.now();
      if (!known && link.state === 'in' && now >= askAt) {
        askAt = now + 2000;
        send({ type: 'me' });
      }
      panel.hidden = !known || link.state !== 'in';
      modes.tick();
      const parcel = live(job) && job!.kind === 'delivery' && job!.state === 'picked_up' ? job : undefined;
      album.tick(now, !panel.hidden, !!parcel);
      estate.tick();
      friends.tick();
      if (toast.textContent && now > toastUntil) toast.textContent = '';
      // Without a line the job is not known to be running; the server says so again after a reconnect.
      if (job && link.state !== 'in') show(undefined);
      const player = ctx.find('player');
      if (player && goal?.step === 'job' && moved < DRIVE_FIRST) {
        const { x, z } = player.position;
        began ??= { x, z };
        moved = Math.max(moved, Math.hypot(x - began.x, z - began.z));
        if (moved >= DRIVE_FIRST) {
          draw();
          point();
        }
      }
      // "Delivered" has been read: the card goes, and the next step takes its place.
      if (job && !live(job) && now > fadeAt) show(undefined);
      if (player) {
        const door = parcel
          ? Math.hypot(parcel.target[0] - player.position.x, parcel.target[1] - player.position.z)
          : 0;
        const remark = remarks(parcel, door, now);
        if (remark) say(t(`play.remark.${remark}`));
        const rider = job?.who ? Math.hypot(job.target[0] - player.position.x, job.target[1] - player.position.z) : 0;
        const moment = passenger(job, rider, now);
        if (moment) say(t(`play.pax.${job!.who}.${moment}`));
      }
      const to = live(job) ? job : guide;
      if (!to || !player) return;
      if (now > layAt) lay();
      // Nothing of the job hangs in the sky over a film.
      const film = ctx.find('director')?.busy;
      marker.visible = line.visible = !film;
      second.visible = !film && live(job) && !!job!.side && !job!.side.taken;
      const ground = ctx.find('ground') ?? (() => undefined);
      const under = ground(player.position.x, player.position.z) ?? player.position.y - 0.6;
      const [at, rgba] = [corners.array as Float32Array, fading.array as Float32Array];
      line.geometry.setDrawRange(
        0,
        chevrons(to.route ?? [], player.position, now / 1000, ground, under, to.heights, at, rgba),
      );
      corners.needsUpdate = fading.needsUpdate = true;
      sign.position.y = 3 + Math.sin(now / 300) * 0.3;
      const dx = to.target[0] - player.position.x;
      const dz = to.target[1] - player.position.z;
      // Positive yaw turns left on screen, positive CSS rotation turns right.
      arrow.style.transform = `rotate(${player.yaw - Math.atan2(dx, dz)}rad)`;
      far.textContent = t('play.distance', { metres: Math.round(Math.hypot(dx, dz)) });
      if (!live(job)) {
        left.textContent = '';
        // The roads may end farther from a place than that: their end is arrival too.
        const [x, z] = guide!.route.slice(-2);
        const near = (px: number, pz: number) => Math.hypot(px - player.position.x, pz - player.position.z) < GUIDED;
        if (near(to.target[0], to.target[1]) || (guide!.route.length > 1 && near(x, z))) {
          close();
          lead();
        } else if (
          now > guideAt &&
          // Not while another press waits for its answer: this one would take its place in the server's queue.
          (asked(wanted!, guide!) || now - wantedAt > 5000) &&
          strayed(guide!.route, ledTo, to.target, player.position)
        ) {
          // A search costs the server: only when the car has left the line or the friend has moved far.
          guideAt = now + 5000;
          send(again(guide!));
        }
        return;
      }
      if (panel.dataset.stage === 'first' && job!.state !== 'offered') {
        // Counted only once the car has moved: whoever is still reading is not blocked.
        if (Math.abs(player.speed) >= 1) stoodAt = now;
        const said = coach(Math.hypot(dx, dz), player.speed, stoodAt ? (now - stoodAt) / 1000 : 0);
        const sentence = said ? t(`play.first.${said}${said === 'gas' && touch ? '.touch' : ''}`) : describe(job!);
        if (text.textContent !== sentence) text.textContent = sentence;
      }
      const held = jam(player.position.x, player.position.z, now, player.onFoot ? undefined : job!.pace);
      deadline += held;
      // The meal does not cool in a jam either.
      if (hotUntil > now) hotUntil += held;
      // A first job has no limit, and no clock to look at.
      // How long the meal stays hot stands beside the time left.
      const hot = hotUntil > now ? ` ♨ ${clock(Math.ceil((hotUntil - now) / 1000))}` : '';
      left.textContent =
        job!.secondsLeft === undefined ? hot : `⏳ ${clock(Math.max(0, Math.ceil((deadline - now) / 1000)))}${hot}`;
    };
  },
  update(dt) {
    update?.(dt);
  },
};
export default play;
