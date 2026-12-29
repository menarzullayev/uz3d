// The instruments of an Uzbek wedding: karnay (a straight brass trumpet over two metres long), surnay (a wooden reed
// pipe) and doira (a frame drum hung with rings inside). The karnay and the surnay have their mouthpiece at the origin
// and run along +z, the finger holes upward; the doira has its centre there, its skin facing +z.
import * as THREE from 'three';

const BRASS = '#d9aa3c';
const BRASS_DARK = '#a0751f';
const BORE = '#2a1d0c';
const WOOD = '#74401f';
// The pipe's grain: strips of these shades along it.
const GRAIN = [WOOD, '#663619', '#834b25', '#6e3c1c'];
const FRAME = '#7d2b1c';
const SKIN = '#e8d5ae';
const SKIN_BACK = '#c9ae80';
const STEEL = '#c3c6ca';

/** A profile of [radius, along] points turned around the z axis: rising `along` faces outward, falling faces inward. */
const turned = (k, profile, sides, colour) =>
  k.add(
    new THREE.LatheGeometry(
      profile.map(([r, z]) => new THREE.Vector2(r, z)),
      sides,
    ).rotateX(Math.PI / 2),
    colour,
  );

/** A swelling ring round a tube of radius `r` at `z`. */
const knob = (k, z, r, out, sides) =>
  turned(
    k,
    [
      [r, z - out * 1.3],
      [r + out, z],
      [r, z + out * 1.3],
    ],
    sides,
    BRASS_DARK,
  );

function karnay(k, level) {
  const sides = level ? 6 : 32;
  if (!level) for (const brass of [BRASS, BRASS_DARK]) k.metal(brass, 0.25);
  turned(
    k,
    [
      [0.03, 0],
      [0.012, 0.05],
      [0.013, 0.75],
      [0.017, 1.45],
      [0.028, 1.9],
      [0.055, 2.08],
      [0.09, 2.16],
      [0.15, 2.22],
    ],
    sides,
    BRASS,
  );
  // The bell's inside, seen from in front: up close brass shows round the dark of the throat.
  const mouth = [
    [0.148, 2.22],
    [0.085, 2.155],
    [0.02, 1.9],
  ];
  if (level) turned(k, mouth, sides, BORE);
  else {
    turned(k, mouth.slice(0, 2), sides, BRASS_DARK);
    turned(k, mouth.slice(1), sides, BORE);
  }
  for (const [z, r] of [
    [0.75, 0.013],
    [1.45, 0.017],
  ])
    knob(k, z, r, 0.026, sides);
  if (!level) knob(k, 2.16, 0.088, 0.008, sides);
}

function surnay(k, level) {
  const sides = level ? 6 : 32;
  if (!level) for (const brass of [BRASS, BRASS_DARK]) k.metal(brass, 0.25);
  // The reed, the disc the lips rest on, and the wooden pipe opening into its bell.
  turned(
    k,
    [
      [0.004, 0],
      [0.005, 0.045],
    ],
    sides,
    BORE,
  );
  k.add(new THREE.CylinderGeometry(0.032, 0.032, 0.006, sides).rotateX(Math.PI / 2), BRASS, [0, 0, 0.046]);
  const pipe = [
    [0.012, 0.046],
    [0.017, 0.31],
    [0.022, 0.4],
    [0.036, 0.46],
    [0.062, 0.5],
  ].map(([r, z]) => new THREE.Vector2(r, z));
  // Up close the grain shows: every one of the sides takes its own shade. From afar it is one piece of wood.
  const strips = level ? 1 : sides;
  for (let i = 0; i < strips; i++)
    k.add(
      new THREE.LatheGeometry(pipe, sides / strips, (i / strips) * Math.PI * 2, (Math.PI * 2) / strips).rotateX(
        Math.PI / 2,
      ),
      level ? WOOD : GRAIN[(i * 7 + (i >> 2)) % GRAIN.length],
    );
  turned(
    k,
    [
      [0.06, 0.5],
      [0.02, 0.41],
    ],
    sides,
    BORE,
  );
  if (level) return;
  for (const [z, r] of [
    [0.07, 0.013],
    [0.4, 0.022],
  ])
    knob(k, z, r, 0.005, sides);
  for (let i = 0; i < 7; i++) {
    const z = 0.12 + i * 0.03;
    const r = 0.012 + ((z - 0.046) / 0.264) * 0.005;
    k.add(new THREE.CircleGeometry(0.0055, 7).rotateX(-Math.PI / 2), BORE, [0, r + 0.0006, z]);
  }
}

function doira(k, level) {
  const sides = level ? 10 : 32;
  // The frame as one closed profile: back edge, outside, front edge, inside.
  turned(
    k,
    [
      [0.212, -0.035],
      [0.224, -0.035],
      [0.231, -0.02],
      [0.231, 0.02],
      [0.224, 0.035],
      [0.212, 0.035],
      [0.212, -0.035],
    ],
    sides,
    FRAME,
  );
  k.add(new THREE.CircleGeometry(0.214, sides), SKIN, [0, 0, 0.031]);
  k.add(new THREE.CircleGeometry(0.214, sides).rotateY(Math.PI), SKIN_BACK, [0, 0, 0.03]);
  if (level) return;
  for (const z of [-0.014, 0.014])
    turned(
      k,
      [
        [0.2325, z - 0.004],
        [0.2325, z + 0.004],
      ],
      sides,
      BRASS,
    );
  // The rings hang loose along the inside of the frame, each at its own slant.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const ring = new THREE.TorusGeometry(0.014, 0.0024, 3, 7).rotateY(Math.PI / 2 + (i % 3) * 0.35 - 0.35).rotateZ(a);
    k.add(ring, STEEL, [Math.cos(a) * 0.197, Math.sin(a) * 0.197, -0.006]);
  }
}

const MADE = { karnay, surnay, doira };

export default function instrument(k, level, { instrument: name }) {
  MADE[name](k, level);
}
