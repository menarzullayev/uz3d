// The curtain of the first scene: a wall of glazed stars and crosses, as on the madrasas of Registan. The stars turn over
// one after another and let the living city through. It has a picture of its own over the page, so it can stand before the
// city has drawn anything, and over whatever the page shows by then.
import * as THREE from 'three';
import type { Look } from '../engine/fx.ts';
import { curtain, tiles } from '../film/girih.ts';

/** Seconds from the first tile to turn to the last, and how long each takes. */
const [SPREAD, EACH] = [1.5, 0.95];
export const OPENING = SPREAD + EACH;
/** The wall closes faster than it opens. */
export const CLOSING = 1.1;

/** When a tile begins to turn, 0 to 1, at x and y from the middle, both -1 to 1; `dice` is its own chance, 0 to 1. */
export function turnOf(look: Look, x: number, y: number, star: boolean, dice: number) {
  // a: from the middle outwards, the stars before the crosses between them; c: one here, one there.
  const way = look === 'c' ? dice : 0.82 * Math.min(1, Math.hypot(x, y) / 1.25) + 0.18 * dice;
  return Math.min(1, way * 0.86 + (star ? 0 : 0.14));
}

const PALETTES = {
  // Cobalt and turquoise with white and gold, as Ulugh Beg's and Sher-Dor; c: white and ochre ground, as in Khiva.
  a: { star: ['#0a3fb0', '#0b8f9c', '#0a5fb4'], cross: ['#08246e'], line: '#fff1d0' },
  c: { star: ['#0b8f9c', '#c9822b', '#0a3fb0'], cross: ['#0a5a66'], line: '#fff6dd' },
};

const VERTEX = `attribute vec4 spot; attribute vec3 tint; attribute float dice;
uniform float t;
varying vec3 vAt, vNormal, vTint; varying vec2 vOwn; varying float vStar, vDice, vDeep;
void main() {
  float gone = clamp((t - spot.z * ${SPREAD.toFixed(2)}) / ${EACH.toFixed(2)}, 0.0, 1.0);
  // It comes out of the wall, turns over round the line that lies across its way from the middle, and falls away.
  vec2 out2 = normalize(spot.xy + vec2(0.0001, 0.0002)), axis = vec2(-out2.y, out2.x);
  float ease = gone * gone * (3.0 - 2.0 * gone), angle = ease * (4.2 + 1.2 * dice);
  float lift = sin(min(gone * 1.6, 1.0) * 3.14159) * 0.9 + gone * gone * 2.2;
  vec3 k = vec3(axis, 0.0), p = position, n = normal;
  float c = cos(angle), s = sin(angle);
  p = p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
  n = n * c + cross(k, n) * s + k * dot(k, n) * (1.0 - c);
  p *= 1.0 - smoothstep(0.62, 1.0, gone);
  p += vec3(spot.xy + out2 * gone * gone * 1.6 - vec2(0.0, 2.6 * gone * gone * gone), lift);
  vAt = p; vNormal = n; vTint = tint; vOwn = position.xy; vStar = spot.w; vDice = dice; vDeep = position.z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAGMENT = `uniform vec3 line, eye; uniform vec2 wide; uniform float shine;
varying vec3 vAt, vNormal, vTint; varying vec2 vOwn; varying float vStar, vDice, vDeep;
float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
// Two squares laid over one another are the star: 1 on its edge, 0 in its middle.
float star(vec2 p) { return min(max(abs(p.x), abs(p.y)), max(abs(p.x + p.y), abs(p.x - p.y)) * 0.70711) * 1.41421; }
float stroke(float d, float at, float wide) { float e = fwidth(d) + 1e-5; return 1.0 - smoothstep(wide - e, wide + e, abs(d - at)); }
float fill(float d, float at) { float e = fwidth(d) + 1e-5; return 1.0 - smoothstep(at - e, at + e, d); }
// The evening the wall stands in: warm low, blue above, and the sun a hand's breadth over the roofs.
vec3 evening(vec3 to) {
  vec3 sun = normalize(vec3(0.55 + 0.5 * sin(shine), 0.42, 0.72));
  float at = max(dot(to, sun), 0.0);
  // Straight ahead is the dark the eye stands in: glaze looked at squarely shows its own colour.
  return mix(vec3(0.95, 0.5, 0.26), vec3(0.2, 0.3, 0.55), smoothstep(-0.25, 0.7, to.y)) * (0.12 + 1.1 * smoothstep(0.08, 0.7, length(to.xy)))
    + vec3(1.0, 0.6, 0.3) * (0.9 * pow(at, 14.0) + 7.0 * pow(at, 420.0));
}
void main() {
  vec3 normal = normalize(vNormal);
  vec2 p = vOwn;
  float turn = atan(p.y, p.x), far = length(p);
  // The painter's hand: the glaze lies thicker here and thinner there.
  float hand = noise(p * 7.0 + vDice * 90.0) * 0.6 + noise(p * 19.0 - vDice * 40.0) * 0.4;
  vec3 deep = vTint, gold = vec3(0.8, 0.43, 0.11), white = line;
  vec3 paint = deep * (0.78 + 0.5 * hand);
  float gilt = 0.0;
  if (vStar > 0.5) {
    float d = star(p);
    paint = mix(paint, white * (0.85 + 0.2 * hand), stroke(d, 0.8, 0.022));
    paint = mix(paint, (deep.g > 0.2 ? vec3(0.004, 0.035, 0.3) : vec3(0.004, 0.26, 0.31)) * (0.75 + 0.5 * hand), fill(d, 0.62));
    float ring = stroke(d, 0.62, 0.016);
    // Eight petals round a golden heart, and a leaf in every point.
    float petal = far - 0.31 * pow(abs(cos(turn * 4.0)), 0.6) - 0.06;
    paint = mix(paint, white * (0.8 + 0.25 * hand), fill(petal, 0.0));
    paint = mix(paint, deep * 1.25, fill(far - 0.2 * pow(abs(cos(turn * 4.0)), 0.8), 0.0));
    float leaf = length(vec2(far - 0.5, 0.34 * sin(turn * 4.0 + 1.5708))) - 0.055;
    paint = mix(paint, vec3(0.1, 0.62, 0.6), fill(leaf, 0.0));
    gilt = max(max(ring, fill(far, 0.075)), stroke(d, 0.93, 0.014));
  } else {
    vec2 q = abs(p);
    float d = star(q - 1.0) - 1.0; // out from the nearest of the four stars round it
    paint = mix(paint, white * (0.85 + 0.2 * hand), stroke(d, 0.1, 0.02));
    float bud = far - 0.17 * (0.55 + 0.45 * abs(cos(turn * 2.0)));
    paint = mix(paint, vec3(0.1, 0.6, 0.62), fill(bud, 0.0));
    float arm = length(vec2(max(q.x, q.y) - 0.44, min(q.x, q.y))) - 0.05;
    paint = mix(paint, white * 0.9, fill(arm, 0.0));
    gilt = max(fill(far, 0.05), stroke(d, 0.035, 0.012));
  }
  // Fired clay at the sides; behind it is gilded, so that a wall that opens flashes.
  float clay = (1.0 - smoothstep(-0.075, -0.05, vDeep)) * smoothstep(-0.2, -0.19, vDeep), back = 1.0 - smoothstep(-0.2, -0.19, vDeep);
  gilt = mix(gilt, 0.8 + 0.2 * stroke(vStar > 0.5 ? star(p) : star(abs(p) - 1.0) - 0.75, 0.55, 0.03), back);
  paint = mix(paint, gold * mix(1.0, 0.75 + 0.5 * hand, back), gilt);
  paint = mix(paint, vec3(0.62, 0.42, 0.27) * (0.8 + 0.4 * hand), clay);
  if (!gl_FrontFacing) normal = -normal;
  normal = normalize(normal + (1.0 - clay) * 0.09 * vec3(noise(p * 5.0 + vDice * 30.0) - 0.5, noise(p.yx * 5.0 - vDice * 20.0) - 0.5, 0.0));
  vec3 to = normalize(eye - vAt), sun = normalize(vec3(0.8, 0.4, 0.42));
  float edge = pow(1.0 - max(dot(to, normal), 0.0), 5.0);
  // The low sun comes from the right, along the wall: every rounded edge catches it.
  float pool = 0.62 + 0.55 * smoothstep(-1.1, 1.1, dot(vAt.xy / wide, vec2(0.75, 0.35)));
  vec3 light = vec3(0.34, 0.4, 0.56) + vec3(2.5, 1.65, 1.0) * max(dot(normal, sun), 0.0) * pool;
  vec3 seen = evening(reflect(-to, normal)) * (0.7 + 0.6 * pool);
  vec3 colour = paint * light * (1.0 - 0.72 * gilt) + seen * mix(vec3(0.09 + 0.91 * edge) * (1.0 - 0.85 * clay), gold * 1.7, gilt * (1.0 - clay));
  float grey = dot(colour, vec3(0.21, 0.72, 0.07));
  colour = max(mix(vec3(grey), colour, 1.12), 0.0);
  colour = 1.0 - exp(-colour * 1.5);
  gl_FragColor = vec4(pow(clamp(colour, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

/** One tile, a thick piece with a rounded edge; its outline is exactly the pattern's, so the shut wall has no gap. */
function piece(form: [number, number][]) {
  const bevel = 0.045;
  const shape = new THREE.Shape(form.map(([x, y]) => new THREE.Vector2(x * 1.003, y * 1.003)));
  const body = new THREE.ExtrudeGeometry(shape, {
    ...{ depth: 0.16, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 },
  });
  return body.translate(0, 0, -0.16 - bevel);
}

/** Draws the wall `t` seconds after it began to open; 0 is shut. `seconds` moves the light over it. */
export function wall(canvas: HTMLCanvasElement, look: Look, sharp = 1.5) {
  if (look === 'b') return { draw: curtain(canvas) as (t: number, seconds: number) => void, dispose() {} };
  // A window that is folded away has no size.
  const [across, down] = [Math.max(1, innerWidth), Math.max(1, innerHeight)];
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, sharp));
  renderer.setSize(across, down, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shader writes the screen's own colours
  const camera = new THREE.PerspectiveCamera(34, across / down, 0.1, 100);
  // Eight stars and a half across the shorter side, as in the flat one.
  const high = down / Math.max(44, Math.min(across, down) / 9);
  const away = high / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.z = away;
  const uniforms = {
    t: { value: 0 },
    shine: { value: 0 },
    eye: { value: camera.position },
    wide: { value: new THREE.Vector2() },
    line: { value: new THREE.Color(PALETTES[look].line) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT });
  const scene = new THREE.Scene();
  const [w, h] = [(high * camera.aspect) / 2, high / 2];
  uniforms.wide.value.set(w, h);
  const [nx, ny] = [Math.ceil(w / 2) + 1, Math.ceil(h / 2) + 1];
  const { star, cross } = tiles();
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const [i, form] of [star, cross].entries()) {
    const geometry = new THREE.InstancedBufferGeometry().copy(piece(form) as unknown as THREE.InstancedBufferGeometry);
    const [spot, tint, dice]: number[][] = [[], [], []];
    const paints = (i ? PALETTES[look].cross : PALETTES[look].star).map((c) => new THREE.Color(c));
    for (let a = -nx; a <= nx; a++)
      for (let b = -ny; b <= ny; b++) {
        const [x, y, own] = [2 * a + i, 2 * b + i, random()];
        spot.push(x, y, turnOf(look, x / w, y / h, !i, own), i ? 0 : 1);
        paints[Math.abs(a + 2 * b) % paints.length].toArray(tint, tint.length);
        dice.push(own);
      }
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spot), 4));
    geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(tint), 3));
    geometry.setAttribute('dice', new THREE.InstancedBufferAttribute(new Float32Array(dice), 1));
    geometry.instanceCount = dice.length;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  return {
    draw(t: number, seconds: number) {
      uniforms.t.value = t;
      uniforms.shine.value = seconds * 0.5;
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/**
 * There is none until somebody shuts it, and it stays shut until somebody opens it, as often as they like. Both promises
 * are always kept, also in a page in the background, which draws no frames, and when nothing had to move.
 */
export interface Curtain {
  /**
   * Closes the wall over whatever the page shows, at once or tile by tile. Resolves when it is shut and not before, also
   * when it is asked to open meanwhile; only where there can be no wall does it resolve without one.
   */
  shut(atOnce?: boolean): Promise<void>;
  /**
   * Lets see what is there by now, and takes the wall away; one that is still closing closes first. Resolves when the last
   * tile is gone, or when somebody has shut it again.
   */
  open(): Promise<void>;
  /** Whether any of it is before the page. */
  readonly there: boolean;
}

/** With no frame drawn for so long, ms, and as long again, nobody sees the tiles: they are where they were going. */
const SILENT = 1500;

/** The city could not be loaded: the loading screen has its words for it instead of its bar, and they must be read. */
function failed() {
  const wait = document.getElementById('wait');
  return !!wait && !wait.hidden && !wait.querySelector('progress');
}

/** `calm`: nothing turns or flies, the wall fades. */
export function createCurtain(look: Look, calm: boolean, sharp: number, make = wall): Curtain {
  let shown: { canvas: HTMLCanvasElement; wall: ReturnType<typeof wall> } | undefined;
  /** Where it stands, seconds of its opening, and how fast that goes on. */
  let [t, pace] = [0, 0];
  /** The moment of the last frame; before the first two there is none, for the first one still builds what it draws. */
  let last = -1;
  let [turn, shuts] = [0, 0];
  let told = () => {};
  let way = Promise.resolve();
  let watch: ReturnType<typeof setTimeout> | undefined;
  let [drawn, over] = [false, false];

  function build() {
    const canvas = document.createElement('canvas');
    canvas.className = 'tiles';
    canvas.setAttribute('aria-hidden', 'true');
    // Over the loading screen (5), and seen while a film hides the rest of the page.
    canvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none;z-index:6;pointer-events:none;visibility:visible';
    document.body.append(canvas);
    // A page that is an open dialog lies over everything but what is put there after it. A question asked later stays on
    // top. The focus is left in the dialog on purpose: whoever shuts the wall over their own page closes that page too, and
    // one that is still there when it opens is found as it was.
    if (over) {
      canvas.popover = 'manual';
      canvas.showPopover();
    }
    try {
      return { canvas, wall: make(canvas, look, sharp) };
    } catch (e) {
      console.error('no glazed wall, a painted one:', e); // the card gives no second picture
    }
    try {
      return { canvas, wall: make(canvas, 'b') };
    } catch (e) {
      canvas.remove();
      throw e;
    }
  }
  function remove() {
    cancelAnimationFrame(turn);
    removeEventListener('resize', again);
    shown?.wall.dispose();
    shown?.canvas.remove();
    shown = undefined;
  }
  /** It is where it was going, or has to be by now. */
  function end() {
    clearTimeout(watch);
    if (pace > 0) remove();
    else t = 0;
    pace = 0;
    told();
  }
  /** There can be no wall any more, or there may be none: the page goes on without it, and so does whoever waits. */
  function quit(why?: unknown) {
    if (why) console.error('the wall of tiles is gone, the page goes on:', why);
    pace = 1;
    end();
  }
  function again() {
    shown?.wall.dispose();
    shown?.canvas.remove();
    shown = undefined;
    try {
      shown = build();
    } catch (e) {
      quit(e);
    }
  }
  function frame(ms: number) {
    if (!shown) return;
    turn = requestAnimationFrame(frame);
    if (failed()) return quit();
    drawn = true;
    // By the clock, however few frames a device draws.
    if (last > 0) t = THREE.MathUtils.clamp(t + ((ms - last) / 1000) * pace, 0, OPENING);
    last = last < 0 ? 0 : ms;
    try {
      shown.wall.draw(calm ? 0 : t, calm ? 0 : ms / 1000);
    } catch (e) {
      return quit(e);
    }
    if (calm) shown.canvas.style.opacity = String(1 - t / OPENING);
    if ((pace < 0 && t === 0) || (pace > 0 && t === OPENING)) end();
  }
  /** A page that is held up draws again after it; one in the background does not. */
  function wait() {
    clearTimeout(watch);
    watch = setTimeout(() => {
      if (!drawn) return end();
      drawn = false;
      wait();
    }, SILENT);
  }
  /** `seconds` it takes from one end to the other, less than 0 to shut. Whoever waits for the other way is told too. */
  function go(seconds: number) {
    if (pace * seconds > 0) return way;
    told();
    pace = (OPENING / seconds) * (calm ? 4 : 1);
    drawn = true;
    wait();
    way = new Promise<void>((done) => {
      told = done;
    });
    return way;
  }
  function open(): Promise<void> {
    if (!shown) return Promise.resolve();
    if (pace >= 0) return go(OPENING);
    const mine = shuts;
    return way.then(() => (mine === shuts ? open() : undefined)); // not if it was asked to stay shut since
  }
  return {
    get there() {
      return !!shown;
    },
    shut(atOnce = false) {
      shuts++;
      if (shown && pace === 0) return Promise.resolve();
      if (!shown) {
        over = document.querySelector('dialog[open]') !== null;
        again();
        if (!shown) return Promise.resolve();
        t = atOnce ? 0 : OPENING;
        last = -1;
        addEventListener('resize', again);
        turn = requestAnimationFrame(frame);
      }
      return go(-CLOSING);
    },
    open,
  };
}
