// Traffic light on the right kerb: faces oncoming traffic (+z), an arm reaches over the road towards -x.
// Lens centres in metres (red, amber, green): x = -3.6, y = 5.98 / 5.66 / 5.34 and x = -0.0, y = 3.18 / 2.86 / 2.54;
// z = 0.16. The traffic system puts its lit lamps 1 cm in front of them, at z = 0.17.
import * as THREE from 'three';

const POLE = '#7d848a';
const HEAD = '#1f2224';
const LENSES = ['#a5302a', '#a8801f', '#23834a'];

export default function signal(k, level) {
  if (level > 1) {
    k.box(0.2, 6.1, 0.2, POLE);
    k.box(3.6, 0.12, 0.12, POLE, [-1.8, 5.9, 0]);
    k.panel(0.36, 1.05, HEAD, [-3.6, 5.14, 0.07]);
    return;
  }
  k.cylinder(0.08, 0.12, 6.15, level ? 5 : 10, POLE);
  k.box(3.6, 0.11, 0.11, POLE, [-1.8, 5.9, 0]);
  const head = (x, y) => {
    k.box(0.36, 1.05, 0.24, HEAD, [x, y - 0.84, 0.03]);
    LENSES.forEach((colour, i) => {
      const at = [x, y - i * 0.32, 0.16];
      if (level) k.add(new THREE.PlaneGeometry(0.2, 0.2), colour, at);
      else {
        k.add(new THREE.CircleGeometry(0.115, 12), colour, at);
        k.box(0.28, 0.025, 0.14, HEAD, [x, at[1] + 0.12, 0.21]);
      }
    });
  };
  head(-3.6, 5.98);
  head(0, 3.18);
  if (level > 0) return;
  k.cylinder(0.2, 0.22, 0.3, 10, HEAD);
  k.box(1.98, 0.05, 0.05, POLE, [-0.95, 5.6, 0], [0, 0, -0.282]);
}
