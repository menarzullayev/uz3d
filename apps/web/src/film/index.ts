// The first seconds of a visit: a flight over the living city, by its own hour and weather, that ends behind one's car.
// The whole of it is seen once; whoever comes back sees the camera go round from the menu to its place.
import * as THREE from 'three';
import type { Ctx, Feature } from '../engine/feature.ts';
import { showroom } from '../ui/front.ts';
import { read, write } from '../ui/settings.ts';
import { curtain, OPENING } from './girih.ts';
import { type Car, cuts, fall, flight, round, type Take } from './path.ts';

declare module '../engine/feature.ts' {
  interface Events {
    /** The visitor goes in: said by the newcomer's page (ui/landing.ts), which has no menu after it to close. */
    'film:open': undefined;
    /** The film has begun and lasts so many seconds; `whole` is the one for who is here for the first time. */
    'film:began': { seconds: number; whole: boolean };
  }
}

/** Set once the whole film was seen, or left, on this device. */
const SEEN_KEY = 'uz3d.film';
/** The curtain waits this long for the city behind it, ms; then it opens on what is there. */
const PATIENCE = 2500;
/** With no word from the server for so long, ms, the film begins without it. */
const SILENT = 8000;
/**
 * May the film begin: nothing stands over the picture or will in a moment. A line that is not in yet can still ask a
 * newcomer for the age, and it puts the car somewhere else when it comes in.
 */
export const clear = (line: string | undefined, covered: boolean, waited: number): boolean =>
  !covered && ((line !== 'connecting' && line !== 'full') || waited > SILENT);
const WAYS = { a: flight, b: fall, c: cuts };
const { smoothstep } = THREE.MathUtils;

/** The curtain before the first picture, the name, and the button past the film. */
function overlay(ctx: Ctx, skip: () => void) {
  const t = ctx.find('i18n')?.t ?? ((key: string) => key);
  const box = document.body.appendChild(document.createElement('div'));
  box.className = 'film';
  const draw = curtain(box.appendChild(document.createElement('canvas')));
  const said = box.appendChild(document.createElement('p'));
  said.append(Object.assign(document.createElement('b'), { textContent: t('app.name') }), t('app.tagline'));
  const past = box.appendChild(document.createElement('button'));
  Object.assign(past, { type: 'button', className: 'uz-btn', textContent: t('film.skip'), onclick: skip });
  draw(0);
  box.animate({ opacity: [0, 1] }, 180);
  return { box, draw };
}

/** Runs the takes one after another; the last ends exactly where the player's own camera is by then. */
function run(ctx: Ctx, takes: Take[], each: (seconds: number) => void, over: () => void) {
  const [eye, aim, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  const [turn, view] = [new THREE.Matrix4(), new THREE.Quaternion()];
  let [i, t, all] = [0, 0, 0];
  const stop = ctx.use('director').take((camera, dt) => {
    t += dt;
    all += dt;
    each(all);
    if (t >= takes[i].seconds) {
      t -= takes[i].seconds;
      if (++i === takes.length) return false;
    }
    const part = t / takes[i].seconds;
    // Off gently and down gently, but a take that is cut away goes on moving.
    const last = i === takes.length - 1;
    takes[i].at(last ? (part + smoothstep(part, 0, 1)) / 2 : part, eye, aim);
    view.setFromRotationMatrix(turn.lookAt(eye, aim, up));
    const home = last ? smoothstep(part, 0.75, 1) : 0;
    camera.position.lerpVectors(eye, camera.position, home);
    camera.quaternion.slerpQuaternions(view, camera.quaternion, home);
    return true;
  }, over);
  return stop;
}

const film: Feature = {
  name: 'film',
  after: ['vehicles'],
  start(ctx) {
    const fx = ctx.use('fx');
    // `?film=3`: without a menu, three seconds after the city is there, for looking at it.
    const asked = ctx.params.get('film');
    const [front, page] = ['front', 'landing'].map((id) => document.getElementById(id) as HTMLDialogElement | null);
    // The newcomer's page may be left before the features start: it keeps a mark, and says `film:open` once the city is there.
    const due = asked !== null || front?.open || page?.open || (page && 'entered' in page.dataset);
    if (!fx.on('opening') || fx.calm || !due) return;
    // The whole one flies over parts of the city that then have to be fetched: not for who asked to save on that.
    const thrifty = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const whole = asked !== null || (read(SEEN_KEY) !== '1' && !thrifty);
    const car = (): Car => {
      const { position, yaw } = ctx.use('player');
      return { x: position.x, y: position.y, z: position.z, yaw };
    };
    const way = () => WAYS[fx.look('opening')](car());
    let [ready, wanted, played] = [false, false, false];

    /** The first picture of the film is fetched while the menu is open. */
    let left = () => 0;
    const prepare = () => {
      const [eye, aim] = [new THREE.Vector3(), new THREE.Vector3()];
      way()[0].at(0, eye, aim);
      const to = aim.sub(eye).setY(0).normalize();
      left = ctx.find('world')?.ahead?.({ x: eye.x, z: eye.z, dx: to.x, dz: to.z, up: eye.y - car().y }) ?? left;
    };

    function play() {
      if (!ready || played) {
        wanted = true;
        return;
      }
      played = true;
      let stop = () => {};
      const heard = new AbortController();
      let over = () => heard.abort();
      // Any key or touch is a wish to play, but not the answer to a question asked over the curtain.
      const press = (e: Event) => {
        if (!(e.target as Element).closest?.('dialog')) stop();
      };
      for (const kind of ['keydown', 'pointerdown'] as const) addEventListener(kind, press, { signal: heard.signal });

      if (!whole) {
        const { position, yaw } = ctx.use('player');
        const takes = round(car(), showroom(position, yaw, innerWidth / innerHeight, performance.now()).from);
        ctx.emit('film:began', { seconds: takes[0].seconds, whole });
        stop = run(ctx, takes, () => {}, over);
        return;
      }
      const { box, draw } = overlay(ctx, () => stop());
      let held: ReturnType<typeof setTimeout>;
      over = () => {
        clearTimeout(held);
        heard.abort();
        box.style.opacity = '0';
        setTimeout(() => box.remove(), 300);
        ctx.find('world')?.ahead?.();
        write(SEEN_KEY, '1');
      };
      stop = over;
      const begin = () => {
        const takes = way();
        const seconds = takes.reduce((sum, take) => sum + take.seconds, 0);
        ctx.emit('film:began', { seconds, whole });
        let open = false;
        const each = (t: number) => {
          if (!open) draw(t);
          open = t > OPENING;
          box.classList.toggle('said', t > OPENING * 0.6 && t < seconds * 0.55);
        };
        stop = run(ctx, takes, each, over);
      };
      const loading = document.getElementById('wait');
      let since = performance.now();
      let looks = 0;
      // Held behind the curtain, so that nobody sees the city being put together, or is asked for the age in mid-film.
      const wait = () => {
        try {
          const now = performance.now();
          // three looks: the car is put in its place, and its ground asked for, a frame after the line is in
          if (looks < 3) {
            const asked = document.querySelector('dialog[open]') !== null;
            if (asked) since = now;
            const covered = asked || loading?.hidden === false;
            looks = clear(ctx.find('link')?.state, covered, now - since) ? looks + 1 : 0;
            if (looks === 3) {
              prepare(); // the car may stand elsewhere by now
              since = now;
            }
          }
          if (looks < 3 || (left() && now - since < PATIENCE)) held = setTimeout(wait, 50);
          else begin();
        } catch (e) {
          console.error('no opening film, the game goes on:', e); // nobody may stay behind the curtain
          over();
        }
      };
      wait();
    }

    front?.addEventListener('close', play, { once: true });
    ctx.on('film:open', play);
    ctx.on('ready', () => {
      ready = true;
      if (whole) prepare();
      if (wanted) play();
      if (asked !== null) setTimeout(play, Number(asked) * 1000 || 0);
    });
  },
};
export default film;
