// The skeleton of pipeline/people in the browser, for the one person who is seen from close by and does what no clip of
// people.glb has: a pose says where the hips, hands and feet are, two-bone inverse kinematics finds the rest, as
// poses.py does for the clips. Space: x to the person's left, y up, z forward, metres; angles in degrees.
import * as THREE from 'three';
import type { Model } from './crowd.ts';
import type { Body } from './looks.ts';

/** Bones in the order of build.py, by the number of what each hangs on. */
const PARENT = [-1, 0, 1, 2, 3, 4, 5, 4, 7, 8, 9, 4, 11, 12, 13, 2, 15, 16, 2, 18, 19];
const [HIPS, SPINE, CHEST, NECK, HEAD] = [2, 3, 4, 5, 6];
/** The upper arm and the thigh of either side; the two bones after each hang on it. */
const ARM = { L: 8, R: 12 };
const LEG = { L: 15, R: 18 };
const SIDES = [
  ['L', 1],
  ['R', -1],
] as const;

type Side = 'L' | 'R';
/** Lists of numbers throughout, so that one pose turns into another by the same rule. */
export type Pose = {
  /** The middle of the hips. */
  hips: number[];
  /** The hips' turn to the left and tip forward, the back's bend forward and twist to the left. */
  body: number[];
  /** To the left and down. */
  head: number[];
} & {
  /** The wrist. */
  [K in `hand${Side}`]: number[];
} & {
  /** How far the palm is turned up, the wrist's bend towards the palm, how far out the elbow is (0 behind, 1 aside). */
  [K in `grip${Side}`]: number[];
} & {
  /** The ankle. */
  [K in `foot${Side}`]: number[];
} & {
  /** The foot's turn to the left, how far the heel is up, how far out the knee is. */
  [K in `toe${Side}`]: number[];
};

const rad = THREE.MathUtils.degToRad;
const [X, Y, Z] = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const about = (axis: THREE.Vector3, degrees: number) => new THREE.Quaternion().setFromAxisAngle(axis, rad(degrees));
const between = (a: THREE.Vector3, b: THREE.Vector3) =>
  new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

/**
 * Where the joints of a body are in its bind pose. The file does not say it, but every frame of every clip does: a joint is
 * the one point that a bone and the bone it hangs on move alike.
 */
export function joints({ anim, width, clips }: Pick<Model, 'anim' | 'width' | 'clips'>, body: Body): THREE.Vector3[] {
  const texels = new Uint16Array(anim);
  const abreast = width / 64;
  const m = (row: number, bone: number, i: number) =>
    THREE.DataUtils.fromHalfFloat(
      texels[(Math.floor(row / abreast) * width + (row % abreast) * 64 + bone * 3) * 4 + i],
    );
  const rows: number[] = [];
  for (const [name, { start, frames }] of Object.entries(clips))
    if (name.startsWith(`${body}_`)) for (let i = 0; i < frames; i += 5) rows.push(start + i);
  const out = PARENT.map(() => new THREE.Vector3());
  for (const [bone, parent] of PARENT.entries()) {
    if (bone <= HIPS) continue;
    // Least squares over the frames: (parent's turn - bone's turn) * joint = bone's place - parent's place.
    const square = new Array<number>(9).fill(0);
    const side = [0, 0, 0];
    for (const row of rows)
      for (let r = 0; r < 3; r++) {
        const d = [0, 1, 2].map((c) => m(row, parent, r * 4 + c) - m(row, bone, r * 4 + c));
        const t = m(row, bone, r * 4 + 3) - m(row, parent, r * 4 + 3);
        for (let i = 0; i < 3; i++) {
          side[i] += d[i] * t;
          for (let j = 0; j < 3; j++) square[i * 3 + j] += d[i] * d[j];
        }
      }
    out[bone].fromArray(side).applyMatrix3(new THREE.Matrix3().fromArray(square).invert());
  }
  // The hips move freely, so any point does: the middle between the legs.
  out[HIPS].lerpVectors(out[LEG.L], out[LEG.R], 0.5);
  return out;
}

/** Turns a pose into the matrices the crowd's shader reads: bind position -> posed position, a bone after the other. */
export function createRig(head: THREE.Vector3[]) {
  const done = PARENT.map(() => new THREE.Matrix4());
  const turned = PARENT.map(() => new THREE.Quaternion());
  const back = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  /** The bone turns by `r` about its joint, which comes to lie at `at`. */
  function set(bone: number, r: THREE.Quaternion, at: THREE.Vector3) {
    turned[bone].copy(r);
    const { x, y, z } = head[bone];
    done[bone].compose(at, r, one).multiply(back.makeTranslation(-x, -y, -z));
  }
  const hang = (bone: number, r = new THREE.Quaternion()) =>
    set(bone, turned[PARENT[bone]].clone().multiply(r), head[bone].clone().applyMatrix4(done[PARENT[bone]]));
  /** Upper bone, lower bone and tip: the tip to `target`, the joint between them towards `pole`. */
  function limb(upper: number, target: THREE.Vector3, pole: THREE.Vector3) {
    const [lower, tip] = [upper + 1, upper + 2];
    const from = turned[PARENT[upper]];
    const a = head[upper].clone().applyMatrix4(done[PARENT[upper]]);
    const [first, second] = [head[lower].clone().sub(head[upper]), head[tip].clone().sub(head[lower])];
    const [l1, l2] = [first.length(), second.length()];
    const way = target.clone().sub(a);
    // Never quite straight; what is out of reach is reached for.
    const reach = THREE.MathUtils.clamp(way.length(), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999);
    way.normalize();
    const cos = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach);
    const bend = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
    const middle = a
      .clone()
      .addScaledVector(way, l1 * cos)
      .addScaledVector(bend, l1 * Math.sqrt(Math.max(0, 1 - cos * cos)));
    const end = a.clone().addScaledVector(way, reach);
    const r1 = between(first.applyQuaternion(from), middle.clone().sub(a)).multiply(from);
    const along = end.clone().sub(middle).normalize();
    const r2 = between(second.applyQuaternion(r1), along).multiply(r1);
    set(upper, r1, a);
    return { lower, tip, r2, along, middle, end };
  }
  const point = (p: number[]) => new THREE.Vector3().fromArray(p);

  return {
    head,
    pose(p: Pose): THREE.Matrix4[] {
      const [turn, tip, bend, twist] = p.body;
      hang(1);
      set(HIPS, about(Y, turn).multiply(about(X, tip)), point(p.hips));
      const half = about(Y, twist / 2).multiply(about(X, bend / 2));
      hang(SPINE, half);
      hang(CHEST, half);
      const nod = about(Y, p.head[0] / 2).multiply(about(X, p.head[1] / 2));
      hang(NECK, nod);
      hang(HEAD, nod);
      for (const [s, side] of SIDES) {
        const [palm, wrist, out] = p[`grip${s}`];
        hang(ARM[s] - 1);
        const elbow = new THREE.Vector3(side * out, -0.5, out - 1).applyQuaternion(turned[CHEST]);
        const arm = limb(ARM[s], point(p[`hand${s}`]), elbow);
        // The forearm takes half of the palm's turn, as a real one does.
        set(arm.lower, about(arm.along, -side * palm * 0.5).multiply(arm.r2), arm.middle);
        const hand = about(arm.along, -side * palm).multiply(arm.r2);
        set(arm.tip, hand.multiply(about(Z, -side * wrist)), arm.end);
        const [yaw, heel, knee] = p[`toe${s}`];
        const foot = about(Y, yaw).multiply(about(X, heel));
        const ahead = new THREE.Vector3(side * knee, 0, 1).applyQuaternion(about(Y, turn));
        const leg = limb(LEG[s], point(p[`foot${s}`]), ahead);
        set(leg.lower, leg.r2, leg.middle);
        set(leg.tip, foot, leg.end);
      }
      return done;
    },
  };
}
export type Rig = ReturnType<typeof createRig>;

/** The pose as somebody has it who stands at (x, z) and looks along `turn`, seen from where those are counted from. */
export function placed(p: Pose, x: number, z: number, turn: number): Pose {
  const [sin, cos] = [Math.sin(rad(turn)), Math.cos(rad(turn))];
  const move = ([a, y, b]: number[]) => [x + a * cos + b * sin, y, z + b * cos - a * sin];
  const face = ([yaw, ...rest]: number[]) => [yaw + turn, ...rest];
  return {
    ...p,
    hips: move(p.hips),
    body: face(p.body),
    handL: move(p.handL),
    handR: move(p.handR),
    footL: move(p.footL),
    footR: move(p.footR),
    toeL: face(p.toeL),
    toeR: face(p.toeR),
  };
}

export type Track = [at: number, value: number[]][];
/** A smooth way through the keys, standing still at the first and at the last. */
export function along(keys: Track, t: number): number[] {
  if (t <= keys[0][0]) return keys[0][1];
  const next = keys.findIndex(([at]) => at > t);
  if (next < 0) return keys[keys.length - 1][1];
  const [[t0, a], [t1, b]] = [keys[next - 1], keys[next]];
  const span = t1 - t0;
  const k = (t - t0) / span;
  /** How fast it goes through a key: 0 at the ends and where it turns round. */
  const slope = (at: number, i: number) => {
    const [before, here, after] = [keys[at - 1], keys[at], keys[at + 1]];
    if (!before || !after) return 0;
    const [u, v] = [
      (here[1][i] - before[1][i]) / (here[0] - before[0]),
      (after[1][i] - here[1][i]) / (after[0] - here[0]),
    ];
    return u * v <= 0 ? 0 : (2 * u * v) / (u + v);
  };
  return a.map((from, i) => {
    const [m0, m1] = [slope(next - 1, i) * span, slope(next, i) * span];
    const [k2, k3] = [k * k, k * k * k];
    return (2 * k3 - 3 * k2 + 1) * from + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * b[i] + (k3 - k2) * m1;
  });
}
