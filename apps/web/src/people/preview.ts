// Development page of the people: http://localhost:4400/src/people/preview.html
//   ?show=lineup   every kind of person, standing, strolling, walking and on the phone
//   ?show=crowd    ?n=300 people walking in front of the camera (default)
//   ?show=twenty   &n=0&season=winter: twenty passers-by of neighbouring numbers, close up
//   ?show=act      &act=stroll|walk|jog|run|phone|sit|drive|talk|wave|bow|door, &view=side; in the console
//                  play(seconds) freezes the picture that much later and act(name) changes what they do.
//   ?show=game     the car and the person on foot; hold(code, seconds) holds a key down that long, frame by frame
//   ?show=street   the city's walkers with these bodies, as they look in the game
//   ?tier=low|mid|high, ?people=0 to see what the city costs without them, ?frames=240 to measure.
import * as THREE from 'three';
import { startEffects } from '../engine/effects.ts';
import { createCtx } from '../engine/feature.ts';
import { chooseTier, createStage } from '../engine/stage.ts';
import { vehicles } from '../vehicles/index.ts';
import { world } from '../world/index.ts';
import type { Person } from './crowd.ts';
import { people } from './index.ts';
import { guestLook, type Kind, lookFor, random, trader, WARDROBE } from './looks.ts';
import { ACTIONS, type Action, STANDS } from './motion.ts';

const params = new URLSearchParams(location.search);
const show = params.get('show') ?? 'crowd';
if (show !== 'street' && show !== 'game') params.set('walkers', '0');
if (show !== 'game') params.set('still', '');
const stage = createStage(document.getElementById('view') as HTMLCanvasElement, chooseTier(params));
const ctx = createCtx(stage, params);
const effects = startEffects(ctx);
const on = params.get('people') !== '0';
const features = show === 'game' ? [world, vehicles, people] : on ? [world, people] : [world];
for (const f of features) await f.start(ctx);
const { camera } = stage;
const crowd = ctx.find('people');

const moving: Person[] = [];
const centre = new THREE.Vector3(0, 0.12, 0);
const rnd = random(11);
if (show === 'lineup' && crowd) {
  for (const [row, speed] of [0, 0.6, 1.4].entries())
    for (const [i, kind] of WARDROBE.entries()) {
      const at = new THREE.Vector3((i - 4.5) * 0.75, 0.12, -row * 1.6);
      crowd.add(lookFor(i + row * 7, kind), { position: at, speed, onPhone: row === 1 && i % 3 === 0 });
    }
  camera.position.set(0.4, 1.9, 5.6);
  camera.lookAt(0, 0.8, -1.4);
} else if (show === 'act' && crowd) {
  const act = params.get('act') ?? 'walk';
  const kinds: Kind[] = ['man', 'woman', 'elder-man', 'woman-atlas'];
  const speed = { stroll: 0.6, walk: 1.4, jog: 2.2, run: 3.8 }[act] ?? 0;
  for (const [i, kind] of kinds.entries()) {
    const at = new THREE.Vector3((i - 1.5) * 1.4, 0.12, 0);
    const p = crowd.add(lookFor(i, kind), { position: at, speed, onPhone: act === 'phone' });
    if (act in ACTIONS) p.action = act as Action;
    moving.push(p);
    p.speed = speed;
    // A seat for those who sit, the driver's side of a car for those who get in.
    if (act === 'sit' || act === 'drive') {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.4), new THREE.MeshStandardMaterial());
      seat.position.set(at.x - (act === 'drive' ? 0.75 : 0), 0.12 + 0.225, at.z - (act === 'drive' ? 0.1 : 0.34));
      stage.scene.add(seat);
    }
  }
  const side = params.get('view') === 'side';
  camera.position.set(side ? 5.5 : 0.8, 1.6, side ? 2.2 : 4.6);
  camera.lookAt(0, 0.8, 0);
} else if (show === 'face' && crowd) {
  // Faces and clothes from 1.5 m, as someone one stands before; `back` turns them round, as the player is seen.
  const kinds: Kind[] = ['man-doppi', 'woman-atlas', 'elder-man', 'worker'];
  for (const [i, kind] of kinds.entries()) {
    const at = new THREE.Vector3((i - 1.5) * 0.62, 0.12, 0);
    const seed = i + Number(params.get('n') ?? 0);
    const look = lookFor(seed, kind); // `trader`: in their aprons
    crowd.add(params.has('trader') ? trader(look, seed) : look, {
      position: at,
      yaw: params.has('back') ? Math.PI : 0,
    });
  }
  camera.position.set(0, 1.62, 1.5);
  camera.lookAt(0, 1.45, 0);
} else if (show === 'twenty' && crowd) {
  // Twenty passers-by of numbers `n` onwards, close enough to see face, clothes and hat.
  for (let i = 0; i < 20; i++) {
    const at = new THREE.Vector3(((i % 10) - 4.5) * 0.66, 0.12, i < 10 ? 0.9 : -0.9);
    const look = lookFor(i + Number(params.get('n') ?? 0), undefined, params.get('season') === 'winter');
    crowd.add(look, { position: at, yaw: 0, speed: 0, stand: STANDS[i % STANDS.length] });
  }
  camera.position.set(0, 2.5, 5.2);
  camera.lookAt(0, 0.9, -0.2);
} else if (show === 'children' && crowd) {
  // Boys and girls between grown-ups, front and `back`, in the season asked for.
  for (let i = 0; i < 8; i++) {
    const look = lookFor(i, i % 2 ? 'girl' : 'boy', params.get('season') === 'winter');
    const at = new THREE.Vector3((i - 3.5) * 0.6, 0.12, 0);
    crowd.add(look, { position: at, yaw: params.has('back') ? Math.PI : 0 });
  }
  camera.position.set(0, 1.2, 3.4);
  camera.lookAt(0, 0.7, 0);
} else if (show === 'guests' && crowd) {
  // The eight sets a new player comes in, as the player is seen (from behind) or with `front`.
  for (let id = 0; id < 8; id++) {
    const at = new THREE.Vector3((id - 3.5) * 0.75, 0.12, 0);
    const look = guestLook(id, params.get('season') === 'winter');
    crowd.add(look, { position: at, yaw: params.has('front') ? 0 : Math.PI });
  }
  const one = Number(params.get('one') ?? -1); // `one=2`: that set at arm's length
  const x = one < 0 ? 0 : (one - 3.5) * 0.75;
  camera.position.set(x, 1.5, one < 0 ? 4.4 : 1.6);
  camera.lookAt(x, one < 0 ? 0.9 : 1.35, 0);
} else if (show === 'crowd' && crowd) {
  const n = Number(params.get('n') ?? 300);
  const side = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const at = new THREE.Vector3(((i % side) - side / 2) * 1.6 + rnd(), 0.12, -Math.floor(i / side) * 1.8 + rnd());
    moving.push(crowd.add(lookFor(i), { position: at, yaw: rnd() < 0.5 ? 0 : Math.PI, speed: 0.6 + rnd() * 1.1 }));
  }
  camera.position.set(side * 0.55, 7, 9);
  camera.lookAt(0, 0, -side * 0.55);
} else if (crowd) {
  const walkers = ctx.use('world').people;
  let best = 0;
  for (let i = 0; i < walkers.count; i++) {
    const d = (k: number) => Math.hypot(walkers.matrices[k * 16 + 12], walkers.matrices[k * 16 + 14]);
    if (d(i) < d(best)) best = i;
  }
  centre.set(walkers.matrices[best * 16 + 12], 0.12, walkers.matrices[best * 16 + 14]);
  camera.position.set(centre.x + 6, 2.4, centre.z + 6);
  camera.lookAt(centre.x, 1, centre.z);
} else if (show !== 'game') {
  camera.position.set(9, 7, 9);
  camera.lookAt(0, 0, -9);
}

const frame = (dt: number) => {
  const depth = 1.8 * Math.ceil(Math.sqrt(moving.length || 1));
  for (const p of show === 'crowd' ? moving : []) {
    p.position.z += Math.cos(p.yaw) * p.speed * dt;
    // Those who leave the square come back from the other side.
    if (p.position.z > 2) p.position.z -= depth;
    if (p.position.z < -depth) p.position.z += depth;
  }
  for (const f of features) f.update?.(dt, ctx);
  effects.frame(dt);
  stage.render();
};
let last = 0;
let still = false;
stage.renderer.setAnimationLoop((t: number) => {
  if (!still) frame(Math.min((t - (last || t)) / 1000, 0.1));
  last = t;
});

/** Frame times with the graphics card finished every time, the same way as /bench.html. */
function measure(frames = 240) {
  still = true;
  const ms: number[] = [];
  for (let i = 0; i < frames; i++) {
    const a = performance.now();
    frame(1 / 60);
    stage.finish();
    ms.push(performance.now() - a);
  }
  still = false;
  ms.sort((a, b) => a - b);
  return {
    tier: stage.quality.tier,
    show,
    people: crowd ? { ...crowd.stats } : null,
    ...stage.counters(),
    ms: +(ms.reduce((a, b) => a + b, 0) / frames).toFixed(2),
    p95ms: +ms[Math.floor(frames * 0.95)].toFixed(2),
    screen: `${stage.canvas.width}x${stage.canvas.height}`,
  };
}
function play(seconds: number) {
  still = true;
  for (let i = 0; i < Math.round(seconds * 60); i++) frame(1 / 60);
  stage.render();
}
function act(name?: Action) {
  for (const p of moving) p.action = name;
}
function hold(code: string, seconds: number) {
  const key = (type: string) => document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  key('keydown');
  play(seconds);
  key('keyup');
}
Object.assign(window, { uz3d: ctx, measure, play, act, hold, ready: true });
