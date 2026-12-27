// A yard playground. `set: 'a'` is swings, a slide and a sandbox; `set: 'b'` a climbing frame, a seesaw and a
// merry-go-round.
const RED = '#c6473a';
const YELLOW = '#e5b03a';
const BLUE = '#3170b8';
const GREEN = '#4f8f4a';
const METAL = '#9aa0a6';
const SAND = '#e3cc92';
const WOOD = '#b5793f';

/** A round bar from one point to another; far away it has three sides. */
const bar = (k, level, a, b, colour, r = 0.035) => k.tube([a, b], [r, r], level ? 3 : 8, colour);

function swings(k, level, [x, z]) {
  for (const end of [-1.4, 1.4]) {
    for (const lean of [-0.7, 0.7]) bar(k, level, [x + end, 0, z + lean], [x + end, 2.2, z], RED, 0.045);
  }
  bar(k, level, [x - 1.4, 2.2, z], [x + 1.4, 2.2, z], RED, 0.05);
  for (const seat of [-0.65, 0.65]) {
    for (const chain of [-0.2, 0.2])
      bar(k, level, [x + seat + chain, 2.2, z], [x + seat + chain, 0.55, z], METAL, 0.012);
    k.box(0.5, 0.05, 0.22, BLUE, [x + seat, 0.5, z]);
  }
}

function slide(k, level, [x, z]) {
  const top = 1.5;
  for (const u of [-0.35, 0.35]) {
    for (const v of [-0.35, 0.35]) bar(k, level, [x + u, 0, z + v], [x + u, top + 0.8, z + v], BLUE);
    // The chute, its sides and the ladder.
    bar(k, level, [x + u, top + 0.15, z + 0.35], [x + u, 0.4, z + 2.4], RED, 0.05);
    bar(k, level, [x + u, 0, z - 1.1], [x + u, top, z - 0.35], METAL);
  }
  k.box(0.8, 0.08, 0.8, WOOD, [x, top - 0.08, z]);
  k.tube(
    [
      [x, top, z + 0.35],
      [x, 0.42, z + 2.1],
      [x, 0.35, z + 2.55],
    ],
    [
      [0.32, 0.03],
      [0.32, 0.03],
      [0.32, 0.03],
    ],
    4,
    YELLOW,
  );
  bar(k, level, [x, 0, z + 2.4], [x, 0.36, z + 2.4], METAL);
  k.box(1, 0.1, 1, GREEN, [x, top + 0.8, z]);
  for (let i = 1; i < 5 && !level; i++) {
    const t = i / 5;
    bar(k, level, [x - 0.35, top * t, z - 1.1 + 0.75 * t], [x + 0.35, top * t, z - 1.1 + 0.75 * t], METAL, 0.02);
  }
}

function sandbox(k, [x, z]) {
  for (const [w, d, u, v] of [
    [1.8, 0.14, 0, 0.83],
    [1.8, 0.14, 0, -0.83],
    [0.14, 1.52, 0.83, 0],
    [0.14, 1.52, -0.83, 0],
  ])
    k.box(w, 0.3, d, WOOD, [x + u, 0, z + v]);
  k.box(1.52, 0.18, 1.52, SAND, [x, 0, z]);
}

function frame(k, level, [x, z]) {
  const spots = [-0.9, 0, 0.9];
  for (const u of spots) for (const v of [-0.5, 0.5]) bar(k, level, [x + u, 0, z + v], [x + u, 1.8, z + v], BLUE);
  for (const y of level ? [1.8] : [0.6, 1.2, 1.8]) {
    for (const v of [-0.5, 0.5]) bar(k, level, [x - 0.9, y, z + v], [x + 0.9, y, z + v], y > 1.5 ? RED : YELLOW);
    for (const u of spots) bar(k, level, [x + u, y, z - 0.5], [x + u, y, z + 0.5], y > 1.5 ? RED : YELLOW);
  }
}

function seesaw(k, level, [x, z]) {
  k.box(0.24, 0.45, 0.5, BLUE, [x, 0, z]);
  /** The plank's height `u` metres from the middle: one end rests on the ground. */
  const plank = (u) => 0.51 + u * 0.28;
  bar(k, level, [x - 1.5, plank(-1.5), z], [x + 1.5, plank(1.5), z], YELLOW, 0.09);
  for (const end of [-1.3, 1.3]) {
    const grip = end * 0.85;
    bar(k, level, [x + grip, plank(grip), z], [x + grip, plank(grip) + 0.4, z], RED);
    k.box(0.36, 0.05, 0.3, RED, [x + end, plank(end) + 0.05, z]);
  }
}

function roundabout(k, level, [x, z]) {
  k.cylinder(0.12, 0.12, 0.25, level ? 5 : 10, METAL, [x, 0, z]);
  k.cylinder(1, 1, 0.08, level ? 8 : 20, GREEN, [x, 0.25, z]);
  bar(k, level, [x, 0.33, z], [x, 1.05, z], METAL, 0.05);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rim = [x + 0.85 * Math.sin(a), 0.33, z + 0.85 * Math.cos(a)];
    bar(k, level, rim, [rim[0], 0.95, rim[2]], i % 2 ? RED : YELLOW, 0.025);
    bar(k, level, [rim[0], 0.95, rim[2]], [x, 0.95, z], i % 2 ? RED : YELLOW, 0.025);
  }
}

export default function playground(k, level, spec) {
  if (spec.set === 'b') {
    frame(k, level, [-2, -0.8]);
    seesaw(k, level, [0.6, 1.4]);
    roundabout(k, level, [2.2, -1]);
    return;
  }
  swings(k, level, [-2.2, -0.8]);
  slide(k, level, [1, -1]);
  sandbox(k, [2.9, 0.9]);
}
