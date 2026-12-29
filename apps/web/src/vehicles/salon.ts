// The inside of a car as the driver sees it: a curved dashboard with its instruments and screen, vents, the wheel
// with the hands on it, door trim, pillars and roof lining. All in a few draw calls, in the cabin's own space: the
// eyes at the origin, +z ahead, +x to the driver's left.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dry, SIDE_GLASS } from './mirror.ts';

/** Where the body's own lines are, seen from the eyes. */
export interface Frame {
  /** Inside, from door to door, and where the middle of the car is. */
  wide: number;
  middle: number;
  /** The foot of the windscreen. */
  high: number;
  far: number;
  /** Its top. */
  up: number;
  reach: number;
  /** The glasses of the side mirrors, left and right; none for a car whose mirrors are not measured. */
  mirrors: THREE.Vector3[];
}

/** The dashboard begins this far ahead of the eyes. */
const NEAR = 0.52;
/** The instruments' face, m, and on the canvas that carries it and the screen. */
const FACE = { width: 0.245, height: 0.1072 },
  SCREEN = { width: 0.22, height: 0.0917 },
  CANVAS = { width: 512, height: 384, face: 224, screen: 384 },
  /** A dial's radius, in pixels of the canvas. */
  RADIUS = 92;
/** Across the canvas: the middles of the dials, and where the window of figures begins. */
const LAYOUT = {
  two: { turns: 108, speed: 404, window: 204 },
  window: { turns: undefined, speed: 168, window: 318 },
  one: { turns: undefined, speed: 256, window: undefined },
};
/** The wheel is this large, and the hands turn with it no further than this. */
const RIM = 0.17,
  HELD = 0.55;
/** Where the hands hold it: this far above level, each on its side. */
const GRIP = 0.24;

/** The top of the scale: km/h on the right dial, thousands of turns on the left. */
export const TOP = { kmh: 200, rpm: 8 };
/** Where a needle points for a share of the scale: clockwise from the lower left, three quarters round. */
export const angle = (share: number) => Math.PI * 1.25 - THREE.MathUtils.clamp(share, 0, 1) * Math.PI * 1.5;

export interface Reading {
  kmh: number;
  /** The gear, or a letter for a car without them. */
  gear: number | string;
  /** The city's hour, 0 to 24. */
  hour: number;
}

export const clock = (hour: number) => {
  const minutes = Math.floor(hour * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

/** The instruments' face above, the screen below, on one canvas. The needles are not drawn: they move by themselves. */
export function drawGauges(
  c: CanvasRenderingContext2D,
  { kmh, gear, hour }: Reading,
  { cluster, screen }: Style = PLAIN,
) {
  const text = (words: string, x: number, y: number, size: number, colour: string, weight = 600) => {
    c.font = `${weight} ${size}px system-ui, sans-serif`;
    c.fillStyle = colour;
    c.fillText(words, x, y);
  };
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#05070b';
  c.fillRect(0, 0, CANVAS.width, CANVAS.height);
  const mid = CANVAS.face / 2;
  const { turns, speed, window } = LAYOUT[cluster];
  for (const [x, dial] of [
    [turns, false],
    [speed, true],
  ] as const) {
    if (x === undefined) continue;
    const [top, step, named] = dial ? [TOP.kmh, 10, 40] : [TOP.rpm, 0.5, 1];
    c.lineWidth = 5;
    c.strokeStyle = '#3fc8c0';
    c.beginPath();
    c.arc(x, mid, RADIUS, -angle(0), -angle(1));
    c.stroke();
    for (let v = 0; v <= top; v += step) {
      const a = angle(v / top),
        major = v % named === 0,
        red = !dial && v >= 6.5;
      c.strokeStyle = red ? '#ff4433' : '#dfe6ee';
      c.lineWidth = major ? 4 : 2;
      c.beginPath();
      for (const [r, go] of [
        [RADIUS - (major ? 18 : 11), 'moveTo'],
        [RADIUS - 5, 'lineTo'],
      ] as const)
        c[go](x + Math.cos(a) * r, mid - Math.sin(a) * r);
      c.stroke();
      if (major) text(`${v}`, x + Math.cos(a) * 52, mid - Math.sin(a) * 52, 26, red ? '#ff6a55' : '#ffffff');
    }
    text(dial ? 'km/h' : '×1000', x, mid + 72, 20, '#8fa0b4', 500);
  }
  // the small blue window with the speed in figures; a car without one shows its gear under the needle
  if (window === undefined) text(`${gear}`, speed, mid + 38, 30, '#ffffff', 700);
  else {
    c.fillStyle = '#1140c8';
    c.fillRect(window, 46, 104, 136);
    text(`${kmh}`, window + 52, 98, 64, '#d8f4ff', 700);
    text('km/h', window + 52, 136, 18, '#a9d4ff', 500);
    text(`${gear}`, window + 52, 164, 26, '#ffffff', 700);
  }
  // the screen in the middle of the dashboard
  const at = CANVAS.face;
  if (!screen) {
    // a plain radio: a strip of amber figures and its preset keys
    c.fillStyle = '#101114';
    c.fillRect(0, at, CANVAS.screen, CANVAS.height - at);
    c.fillStyle = '#2a1c06';
    c.fillRect(52, at + 26, 280, 70);
    text(`FM  ${clock(hour)}`, 192, at + 62, 40, '#ffb43c', 700);
    c.fillStyle = '#3a3d44';
    for (let i = 0; i < 5; i++) c.fillRect(56 + i * 57, at + 116, 44, 18);
    return;
  }
  c.fillStyle = '#0c1526';
  c.fillRect(0, at, CANVAS.screen, CANVAS.height - at);
  c.textAlign = 'left';
  text(clock(hour), 22, at + 34, 34, '#eef4ff');
  text('FM', 22, at + 80, 20, '#7f93b5', 500);
  text('Radio', 22, at + 114, 40, '#ffffff');
  c.fillStyle = '#23324f';
  c.fillRect(22, at + 144, 340, 5);
  c.fillStyle = '#4aa8ff';
  c.fillRect(22, at + 144, 190, 5);
}

/** A piece in one colour, ready to be merged: the grain of its surface laid by its place. */
function piece(shape: THREE.BufferGeometry, colour: number, x = 0, y = 0, z = 0) {
  const g = shape.index ? shape.toNonIndexed() : shape;
  g.translate(x, y, z);
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    tint = new THREE.Color(colour),
    colours = new Float32Array(p.count * 3),
    uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    // darker low down, where less light of the windows comes
    const shade = 0.72 + 0.28 * THREE.MathUtils.smoothstep(p.getY(i), -0.75, -0.2);
    colours.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
    const ax = Math.abs(n.getX(i)),
      ay = Math.abs(n.getY(i)),
      az = Math.abs(n.getZ(i));
    const [u, v] =
      ax > ay && ax > az ? [p.getZ(i), p.getY(i)] : ay > az ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.set([u * 6, v * 6], i * 2);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A box with rounded edges; a sliver too thin for it to show is a plain box, a tenth of the triangles. */
const soft = (w: number, h: number, d: number, r = Math.min(w, h, d) * 0.45) =>
  Math.min(w, h, d) < 0.012 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, r);

/** A sheet bent in space: `at` gives the point for two shares, 0 to 1 each. */
function sheet(across: number, along: number, at: (s: number, t: number) => [number, number, number]) {
  const g = new THREE.PlaneGeometry(1, 1, across, along),
    p = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...at(uv.getX(i), uv.getY(i)));
  g.computeVertexNormals();
  return g;
}

/** A round bar from one point to another, thinner at its far end. */
function bar(from: THREE.Vector3, to: THREE.Vector3, thick: number, thin = thick) {
  const way = to.clone().sub(from),
    g = new THREE.CylinderGeometry(thin, thick, way.length(), 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
  return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

const C = {
  top: 0x22252a,
  brow: 0x3c4047,
  face: 0x30343a,
  low: 0x24262b,
  silver: 0x9aa1a9,
  black: 0x0e0f12,
  leather: 0x2a2b31,
  lining: 0xb3afa4,
  visor: 0x9a968c,
  trim: 0x41454c,
  cloth: 0x565c66,
  skin: 0x9e7a68,
  sleeve: 0x2b3a55,
  gold: 0xc9a23a,
};

/** What sets one saloon apart: the instruments, the middle of the dashboard, its colours, the wheel and its badge. */
export interface Style {
  /** Two dials and a window of figures between them, one dial with the window beside it, or one dial alone. */
  cluster: keyof typeof LAYOUT;
  /** A lit screen in the middle; otherwise a plain radio. */
  screen: boolean;
  /** The dashboard's lower half and the doors, its face round the instruments, and the band between. */
  lower: number;
  face: number;
  band: number;
  spokes: 2 | 3 | 4;
  badge: boolean;
}

const COBALT: Style = {
  cluster: 'two',
  screen: true,
  lower: C.low,
  face: C.face,
  band: C.silver,
  spokes: 3,
  badge: true,
};
/** The saloons of the cars Uzbekistan drives most. */
export const STYLES: Record<string, Style> = {
  // grey all over, a plain radio
  nexia2: { ...COBALT, screen: false, lower: 0x5a5d63, face: 0x494c52, band: 0x5a5d63, spokes: 4 },
  nexia3: { ...COBALT, screen: false, lower: 0x33363c, spokes: 3 },
  cobalt: COBALT,
  taksi: COBALT,
  // beige below the dark top, a band of wood
  gentra: { ...COBALT, lower: 0x8a7963, face: 0x9b8a70, band: 0x5e3a22, spokes: 4 },
  // the round speedometer with its window beside it, a red band
  spark: { ...COBALT, cluster: 'window', band: 0x8e2328 },
  matiz: { ...COBALT, cluster: 'one', screen: false, lower: 0x41444b, spokes: 2 },
  damas: { ...COBALT, cluster: 'one', screen: false, lower: 0x2c2e32, band: 0x2c2e32, spokes: 2 },
};
/** A vehicle without a saloon of its own yet: the Cobalt's, without the maker's badge. */
export const PLAIN: Style = { ...COBALT, badge: false };

/** The instruments stand this high: under the foot of the windscreen, but never under the screen's edge. */
const gaugeY = (high: number) => Math.max(high - 0.075, -0.335);

/** Everything that stands still, as one shape. */
function body({ wide, middle, high, far, up, reach, mirrors }: Frame, { lower, face, band }: Style) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: number, x = 0, y = 0, z = 0) => parts.push(piece(g, colour, x, y, z));
  /** How far the dashboard's ends come round towards the doors, by the share of the way from the middle. */
  const wrap = (x: number) => 0.07 * Math.min(1, Math.abs((x - middle) / (wide / 2))) ** 4;
  // The dashboard: its cross-section carried from door to door, each band in its colour.
  const profile: [number, number, number][] = [
    [NEAR + 0.1, high - 0.72, lower],
    [NEAR + 0.05, high - 0.42, lower],
    [NEAR, high - 0.245, band],
    [NEAR - 0.004, high - 0.228, face],
    [NEAR + 0.022, high - 0.09, C.brow],
    [NEAR + 0.05, high - 0.035, C.brow],
    [NEAR + 0.104, high - 0.008, C.trim],
    [NEAR + 0.114, high - 0.005, C.top],
    [(NEAR + far) / 2, high, C.top],
    [far, high - 0.025, C.top],
  ];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [z0, y0, colour] = profile[i],
      [z1, y1] = profile[i + 1];
    add(
      sheet(32, 1, (s, t) => {
        const x = middle + (s - 0.5) * wide,
          z = z0 + (z1 - z0) * t,
          y = y0 + (y1 - y0) * t,
          // the ends drop a little, so that the side mirrors are seen past them
          drop = y > high - 0.05 ? 0.06 * THREE.MathUtils.smoothstep(Math.abs(s * 2 - 1), 0.7, 1) : 0;
        return [x, y - drop, z - wrap(x) * THREE.MathUtils.clamp((far - z) / (far - NEAR), 0, 1)];
      }),
      colour,
    );
  }
  add(soft(wide * 0.66, 0.008, 0.022), C.black, middle, high - 0.012, far - 0.07);
  const speaker = (NEAR + far) / 2 + 0.04;
  add(new THREE.CylinderGeometry(0.065, 0.07, 0.008, 24), C.low, middle, high, speaker);

  /** A vent: a dark mouth, its slats and a bright frame. */
  const vent = (x: number, y: number, z: number, w = 0.1, h = 0.048) => {
    add(soft(w, h, 0.02), C.black, x, y, z);
    for (const k of [-0.25, 0, 0.25]) add(soft(w * 0.86, 0.004, 0.006), C.trim, x, y + h * k, z - 0.012);
    for (const k of [-0.5, 0.5]) {
      add(soft(w + 0.008, 0.006, 0.008), C.silver, x, y + h * k, z - 0.009);
      add(soft(0.006, h + 0.006, 0.008), C.silver, x + w * k, y, z - 0.009);
    }
  };
  // one at each end, one beside the instruments
  for (const x of [middle - wide / 2 + 0.11, Math.min(0.25, middle + wide / 2 - 0.07)])
    vent(x, high - 0.09, NEAR - wrap(x) - 0.002, 0.085, 0.052);
  // The middle: two vents, the screen in its frame, two knobs and a row of keys.
  add(soft(0.29, 0.25, 0.05, 0.02), C.brow, middle, high - 0.13, NEAR + 0.012);
  for (const side of [-0.065, 0.065]) vent(middle + side, high - 0.044, NEAR - 0.018, 0.11, 0.04);
  add(soft(SCREEN.width + 0.02, SCREEN.height + 0.014, 0.024, 0.006), C.black, middle, high - 0.128, NEAR - 0.02);
  for (const side of [-0.11, 0.11]) {
    add(
      new THREE.CylinderGeometry(0.019, 0.021, 0.022, 16).rotateX(Math.PI / 2),
      C.silver,
      middle + side,
      high - 0.213,
      NEAR - 0.022,
    );
    add(
      new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16).rotateX(Math.PI / 2),
      C.black,
      middle + side,
      high - 0.213,
      NEAR - 0.036,
    );
  }
  for (let i = -2; i <= 2; i++)
    add(soft(0.027, 0.018, 0.012), i ? C.black : 0xc0342b, middle + i * 0.033, high - 0.213, NEAR - 0.018);
  // The instruments' hood and the dark box they sit in, and the column of the wheel.
  const gy = gaugeY(high);
  add(
    sheet(24, 2, (s, t) => [
      Math.cos(Math.PI * s) * (0.152 + 0.008 * (1 - t)),
      gy - 0.012 + Math.sin(Math.PI * s) * (0.084 + 0.006 * (1 - t)),
      NEAR - 0.045 + 0.11 * t,
    ]),
    C.top,
  );
  add(soft(0.29, FACE.height + 0.018, 0.02, 0.008), C.black, 0, gy, NEAR - 0.004);
  add(
    bar(new THREE.Vector3(0, gy - 0.12, NEAR + 0.07), new THREE.Vector3(0, gy - 0.065, NEAR - 0.07), 0.05, 0.035),
    C.black,
  );
  // The doors: the sill, the panel under it, the cloth, the arm rest, the handle and the loudspeaker.
  const sill = Math.min(high - 0.165, -0.34);
  for (const side of [1, -1]) {
    const x = middle + side * (wide / 2 + 0.035);
    add(soft(0.08, 0.055, 1.35), C.trim, x, sill, 0.25);
    add(soft(0.04, 0.46, 1.35, 0.015), lower, x + side * 0.02, sill - 0.25, 0.25);
    add(soft(0.03, 0.15, 0.82, 0.012), C.cloth, x - side * 0.006, sill - 0.12, 0.2);
    add(soft(0.08, 0.045, 0.55), C.trim, x - side * 0.035, sill - 0.23, 0.18);
    add(soft(0.018, 0.026, 0.11), C.silver, x - side * 0.024, sill - 0.1, 0.55);
    add(
      new THREE.CylinderGeometry(0.075, 0.075, 0.012, 20).rotateZ(Math.PI / 2),
      C.black,
      x - side * 0.004,
      sill - 0.36,
      0.62,
    );
    // the pillar beside the windscreen
    add(
      bar(
        new THREE.Vector3(middle + side * (wide / 2 + 0.02), high - 0.02, far - 0.08),
        new THREE.Vector3(middle + side * (wide / 2 - 0.07), up + 0.03, reach),
        0.05,
        0.034,
      ),
      C.lining,
    );
  }
  // The roof: the bar above the windscreen, the lining behind it, two sun visors and the lamp.
  add(
    new THREE.CylinderGeometry(0.046, 0.046, wide + 0.06, 12).rotateZ(Math.PI / 2),
    C.lining,
    middle,
    up + 0.052,
    reach + 0.01,
  );
  add(
    sheet(8, 8, (s, t) => [
      middle + (s - 0.5) * (wide + 0.08),
      up + 0.085 + 0.035 * Math.sin(Math.PI * t),
      -0.6 + t * (reach + 0.6),
    ]),
    C.lining,
  );
  for (const x of [0.02, middle * 2 - 0.02]) add(soft(0.36, 0.016, 0.15, 0.007), C.visor, x, up + 0.048, reach - 0.11);
  add(soft(0.11, 0.022, 0.07), 0xd9d5c9, middle, up + 0.095, reach - 0.28);
  add(soft(wide, 0.04, 1.5), C.black, middle, -0.95, 0.1);
  // The side mirrors: a shell larger than the body's own, which it hides.
  for (const [i, m] of mirrors.entries()) {
    const b = m.clone().setLength(m.length() + 0.045),
      shell = soft(SIDE_GLASS.width + 0.03, SIDE_GLASS.height + 0.03, 0.06, 0.028).rotateY(Math.atan2(m.x, m.z));
    add(shell, C.black, b.x, b.y, b.z);
    const foot = new THREE.Vector3(b.x + (i ? 0.1 : -0.1), b.y - 0.08, b.z + 0.05);
    add(bar(new THREE.Vector3(b.x, b.y - 0.05, b.z), foot, 0.018), C.black);
  }
  return mergeGeometries(parts);
}

/** The maker's sign on the wheel: a cross with slanted ends, gold in a bright rim. */
function badge() {
  const points = [
    [-0.03, 0.006],
    [-0.01, 0.006],
    [-0.007, 0.013],
    [0.014, 0.013],
    [0.011, 0.006],
    [0.032, 0.006],
    [0.028, -0.006],
    [0.008, -0.006],
    [0.005, -0.013],
    [-0.016, -0.013],
    [-0.013, -0.006],
    [-0.034, -0.006],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.ShapeGeometry(new THREE.Shape(points)).rotateY(Math.PI);
}

/** The steering wheel in its own plane, the driver on the -z side. */
function steering({ spokes, badge: sign }: Style) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: number, x = 0, y = 0, z = 0) => parts.push(piece(g, colour, x, y, z));
  add(new THREE.TorusGeometry(RIM, 0.022, 10, 36), C.leather);
  // thicker where it is held
  for (const from of [0.2, Math.PI - 0.2 - 0.6])
    add(new THREE.TorusGeometry(RIM, 0.026, 10, 8, 0.6).rotateZ(from), C.leather);
  add(new THREE.TorusGeometry(RIM - 0.019, 0.0016, 3, 36), C.trim, 0, 0, -0.012);
  for (const side of [-1, 1]) {
    // with four spokes the upper pair stands higher and a second pair goes down
    const y = spokes === 4 ? 0.016 : spokes === 2 ? -0.022 : -0.006;
    add(soft(0.11, spokes === 2 ? 0.062 : 0.046, 0.024), C.leather, side * 0.108, y);
    add(soft(0.05, 0.009, 0.006), C.silver, side * 0.096, y + 0.012, -0.013);
    if (spokes === 4) add(soft(0.03, 0.11, 0.022).rotateZ(side * 0.55), C.leather, side * 0.068, -0.105, 0.004);
  }
  if (spokes === 3) {
    add(soft(0.078, 0.11, 0.024), C.leather, 0, -0.108, 0.004);
    add(soft(0.046, 0.012, 0.006), C.silver, 0, -0.104, -0.01);
  }
  add(soft(spokes === 2 ? 0.18 : 0.14, 0.096, 0.044, 0.022), C.leather, 0, -0.004, -0.004);
  if (sign) {
    add(badge().scale(1.2, 1.3, 1), C.silver, 0, 0, -0.027);
    add(badge(), C.gold, 0, 0, -0.028);
  }
  return mergeGeometries(parts);
}

/** Both hands on the rim: the left one, and its likeness for the right. */
function hands() {
  const left: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number) =>
    left.push(piece(g.translate(x, y, z), C.skin));
  add(new THREE.SphereGeometry(1, 10, 8).scale(0.026, 0.046, 0.022), RIM + 0.02, -0.004, -0.014);
  // four fingers round the rim, the thumb along it
  for (const [i, y] of [-0.031, -0.011, 0.009, 0.029].entries())
    add(
      new THREE.TorusGeometry(0.029, 0.0095 - (i ? 0 : 0.0012), 6, 10, Math.PI * 1.15).rotateX(Math.PI / 2),
      RIM,
      y,
      0,
    );
  add(new THREE.CapsuleGeometry(0.0105, 0.03, 4, 8).rotateZ(-0.22), RIM - 0.017, 0.026, -0.018);
  add(new THREE.CapsuleGeometry(0.022, 0.03, 4, 10).rotateZ(0.55), RIM + 0.028, -0.042, -0.018);
  const one = mergeGeometries(left).rotateZ(GRIP);
  return mergeGeometries([one, one.clone().scale(-1, 1, 1)]);
}

/** From the wrist up the arm along +y: a little bare, then the sleeve. */
function forearm() {
  const up = (y: number) => new THREE.Vector3(0, y, 0);
  return mergeGeometries([
    piece(bar(up(-0.01), up(0.07), 0.025, 0.028), C.skin),
    piece(bar(up(0.06), up(0.34), 0.036, 0.048), C.sleeve),
  ]);
}

/** A small uneven grey: cloth, leather and plastic all have a grain, and flat colour looks like paper. */
function grain() {
  const side = 64,
    data = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const n = Math.sin(i * 12.9898 + 4.1) * 43758.5453,
      v = 188 + Math.floor((n - Math.floor(n)) * 68);
    data.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, side, side);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** The two flat pictures, the face of the instruments and the screen, as one shape. */
function glass({ middle, high }: Frame) {
  const plane = (size: typeof FACE, u: number, top: number, bottom: number) => {
    const g = new THREE.PlaneGeometry(size.width, size.height).rotateY(Math.PI),
      uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, 1 - (uv.getY(i) ? top : bottom) / CANVAS.height);
    return g;
  };
  return mergeGeometries([
    plane(FACE, 1, 0, CANVAS.face).translate(0, gaugeY(high), NEAR - 0.016),
    plane(SCREEN, CANVAS.screen / CANVAS.width, CANVAS.face, CANVAS.height).translate(
      middle,
      high - 0.128,
      NEAR - 0.034,
    ),
  ]);
}

export function createSalon(group: THREE.Group) {
  const cloth = dry(new THREE.MeshLambertMaterial({ vertexColors: true, map: grain(), side: THREE.DoubleSide }));
  // the pictures light themselves, by night as by day
  const canvas = typeof document === 'undefined' ? undefined : document.createElement('canvas');
  if (canvas) Object.assign(canvas, { width: CANVAS.width, height: CANVAS.height });
  const context = canvas?.getContext('2d'),
    picture = canvas && new THREE.CanvasTexture(canvas);
  if (picture) {
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 4;
  }
  const lit = dry(
    new THREE.MeshBasicMaterial(picture ? { map: picture, toneMapped: false, fog: false } : { color: 0x05070b }),
  );
  const red = dry(new THREE.MeshBasicMaterial({ color: 0xff3a20, toneMapped: false, side: THREE.DoubleSide }));
  const mesh = (g: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = group, name = '') => {
    const m = new THREE.Mesh(g, material);
    m.name = name;
    parent.add(m);
    return m;
  };

  const shell = mesh(new THREE.BufferGeometry(), cloth, group, 'salon'),
    screens = mesh(new THREE.BufferGeometry(), lit, group, 'screens');

  // The two needles, in the plane of the face as the driver sees it: +x to the right.
  const dial = new THREE.Group();
  dial.name = 'dial';
  dial.rotation.y = Math.PI;
  group.add(dial);
  const long = (RADIUS / CANVAS.width) * FACE.width,
    place = (x: number) => (x / CANVAS.width - 0.5) * FACE.width;
  const pointer = new THREE.BufferGeometry().setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.008, -0.0031, 0, long * 0.95, 0, 0, -0.008, 0.0031, 0], 3),
  );
  const [turns, speed] = ['turns', 'speed'].map((name) => {
    const needle = mesh(pointer, red, dial, name);
    needle.rotation.z = angle(0);
    return needle;
  });

  // The wheel on its column, tilted: its top leans away. The hands turn with it a little way.
  const column = new THREE.Group();
  column.rotation.x = 0.45;
  group.add(column);
  const wheel = mesh(new THREE.BufferGeometry(), cloth, column, 'wheel'),
    held = mesh(hands(), cloth, column, 'hands');
  const arm = forearm(),
    arms = [1, -1].map((side) => ({ side, mesh: mesh(arm, cloth, column), shoulder: new THREE.Vector3() }));
  const wrist = new THREE.Vector3(),
    Y = new THREE.Vector3(0, 1, 0),
    away = new THREE.Vector3();
  /** The arms from the wrists, turned by `turn`, to the shoulders. */
  const reachFor = (turn: number) => {
    held.rotation.z = turn;
    for (const { side, mesh: m, shoulder } of arms) {
      // the left wrist, or its likeness on the right: the same place mirrored, then turned with the hands
      const x = (RIM + 0.034) * Math.cos(GRIP) + 0.052 * Math.sin(GRIP),
        y = (RIM + 0.034) * Math.sin(GRIP) - 0.052 * Math.cos(GRIP);
      m.position.copy(wrist.set(side * x, y, -0.018).applyAxisAngle(away.set(0, 0, 1), turn));
      m.quaternion.setFromUnitVectors(Y, away.copy(shoulder).sub(m.position).normalize());
    }
  };

  let style = PLAIN,
    shown = '',
    wait = 0;
  return {
    /** Builds the cabin round the eyes of one car, as its saloon is. */
    fit(frame: Frame, next: Style) {
      style = next;
      shown = '';
      wait = 0;
      const { turns: left, speed: right } = LAYOUT[style.cluster];
      turns.visible = left !== undefined;
      if (left !== undefined) turns.position.x = place(left);
      speed.position.x = place(right);
      shell.geometry.dispose();
      shell.geometry = body(frame, style);
      screens.geometry.dispose();
      screens.geometry = glass(frame);
      wheel.geometry.dispose();
      wheel.geometry = steering(style);
      const y = gaugeY(frame.high);
      dial.position.set(0, y, NEAR - 0.019);
      column.position.set(0, y - 0.078, NEAR - 0.09);
      column.updateMatrix();
      for (const { side, shoulder } of arms)
        shoulder.set(side * 0.24, y - 0.16, -0.02).applyMatrix4(column.matrix.clone().invert());
      reachFor(0);
    },
    /** `turn` is the wheel's angle, `rpm` in turns a minute. */
    update(turn: number, rpm: number, night: boolean, reading: Reading) {
      wheel.rotation.z = turn;
      reachFor(THREE.MathUtils.clamp(turn, -HELD, HELD));
      turns.rotation.z = angle(rpm / 1000 / TOP.rpm);
      speed.rotation.z = angle(reading.kmh / TOP.kmh);
      // a little light of its own by night, as from the instruments
      cloth.emissive.setRGB(night ? 0.006 : 0, night ? 0.008 : 0, night ? 0.013 : 0);
      // the scales and needles burn brighter in the dark
      lit.color.setScalar(night ? 1.5 : 1);
      red.color.set(0xff3a20).multiplyScalar(night ? 1.6 : 1);
      const now = `${reading.kmh} ${reading.gear} ${clock(reading.hour)}`;
      // the canvas is drawn and sent to the card a few times a second at most: a weak phone feels each time
      if (!context || !picture || wait-- > 0 || now === shown) return;
      wait = 7;
      shown = now;
      drawGauges(context, reading, style);
      picture.needsUpdate = true;
    },
  };
}
