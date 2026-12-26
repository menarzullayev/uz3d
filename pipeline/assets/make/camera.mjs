// Road speed camera: pole, two white housings looking towards +z and a flash unit.
const POLE = '#8d949a';
const BODY = '#e6e8e8';
const DARK = '#24282b';

export default function camera(k, level) {
  if (level > 1) {
    k.box(0.18, 4.6, 0.18, POLE);
    k.panel(1.1, 0.34, BODY, [0, 4.55, 0.1]);
    return;
  }
  k.cylinder(0.08, 0.11, 4.6, level ? 5 : 12, POLE);
  k.box(1.1, 0.07, 0.07, POLE, [0, 4.55, 0]);
  for (const x of [-0.42, 0.42]) {
    k.box(0.3, 0.26, 0.55, BODY, [x, 4.62, 0.12]);
    if (level === 0) {
      k.box(0.34, 0.04, 0.66, DARK, [x, 4.88, 0.17]);
      k.cylinder(0.085, 0.085, 0.07, 12, DARK, [x, 4.75, 0.39], [Math.PI / 2, 0, 0]);
      k.box(0.06, 0.12, 0.06, DARK, [x, 4.53, 0]);
    }
  }
  k.box(0.26, 0.2, 0.16, DARK, [0, 4.62, 0.05]);
  if (level > 0) return;
  k.cylinder(0.19, 0.21, 0.25, 12, DARK);
  k.box(0.34, 0.5, 0.22, BODY, [0, 1.1, 0.14]);
}
