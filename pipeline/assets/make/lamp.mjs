// Street lamp, 8 m, the arm reaching towards +z over the road.
const STEEL = '#9aa1a6';
const DARK = '#5c6266';
const LIGHT = '#fff2c4';

export default function lamp(k, level) {
  if (level > 1) {
    k.box(0.18, 8, 0.18, STEEL);
    k.panel(0.3, 0.16, LIGHT, [0, 7.95, 0.2]);
    return;
  }
  k.cylinder(0.07, 0.13, 7.4, level ? 5 : 12, STEEL);
  k.box(0.09, 0.09, 1.5, STEEL, [0, 7.62, 0.66], [-0.38, 0, 0]);
  k.box(0.34, 0.13, 0.62, DARK, [0, 7.86, 1.5]);
  if (level > 0) return;
  k.cylinder(0.19, 0.22, 0.45, 12, DARK);
  k.cylinder(0.09, 0.09, 0.5, 8, STEEL, [0, 7.3, 0]);
  k.box(0.26, 0.04, 0.46, LIGHT, [0, 7.82, 1.52]);
}
