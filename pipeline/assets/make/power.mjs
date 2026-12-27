// What brings the current to a mahalla: the green transformer cabinet, or (`pole`) the concrete pole with its
// crossarm, insulators and the drum transformer. Wires hang between poles and are not part of a pole.
const GREEN = '#557a5c';
const DARK = '#2f3a33';
const CONCRETE = '#b9b5ab';
const METAL = '#6f767d';
const CLAY = '#8a4a2f';
const YELLOW = '#e5b03a';
const INK = '#20242a';

function cabinet(k, level) {
  k.box(1.5, 0.15, 0.9, CONCRETE);
  k.box(1.3, 1.35, 0.72, GREEN, [0, 0.15, 0]);
  k.box(1.42, 0.08, 0.84, DARK, [0, 1.5, 0]);
  if (level) return;
  k.box(0.02, 1.2, 0.012, DARK, [0, 0.22, 0.366]);
  for (const x of [-0.08, 0.08]) k.box(0.03, 0.16, 0.025, DARK, [x, 0.82, 0.372]);
  for (const x of [-0.35, 0.35])
    for (let i = 0; i < 4; i++) k.box(0.4, 0.025, 0.012, DARK, [x, 0.34 + i * 0.06, 0.366]);
  k.face(
    [
      [-0.14, 0],
      [0.14, 0],
      [0, 0.25],
    ],
    YELLOW,
    [0.35, 1.05, 0.368],
  );
  k.face(
    [
      [-0.02, 0.05],
      [0.03, 0.05],
      [0.005, 0.17],
    ],
    INK,
    [0.35, 1.05, 0.376],
  );
}

function pole(k, level) {
  const height = 8.5;
  if (level > 1) {
    k.box(0.24, height, 0.24, CONCRETE);
    k.panel(1.7, 0.12, METAL, [0, height - 0.4, 0]);
    return;
  }
  k.cylinder(0.11, 0.17, height, level ? 6 : 10, CONCRETE);
  k.box(1.7, 0.1, 0.1, METAL, [0, height - 0.4, 0]);
  k.cylinder(0.3, 0.3, 0.7, level ? 6 : 12, METAL, [0, 5.6, 0.38]);
  if (level) return;
  k.box(0.14, 0.08, 0.3, METAL, [0, 5.8, 0.14]);
  for (const x of [-0.75, -0.3, 0.3, 0.75]) k.cylinder(0.04, 0.05, 0.14, 8, CLAY, [x, height - 0.3, 0]);
  k.box(1.1, 0.07, 0.07, METAL, [0, height - 1.1, 0]);
  for (const x of [-0.45, 0.45]) k.cylinder(0.035, 0.045, 0.12, 8, CLAY, [x, height - 1.03, 0]);
  for (const x of [-0.14, 0.14]) k.cylinder(0.035, 0.035, 0.18, 8, CLAY, [x, 6.3, 0.38]);
}

export default function power(k, level, spec) {
  (spec.pole ? pole : cabinet)(k, level);
}
