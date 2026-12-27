// A tuft of grass: a few blades leaning out from one spot, each seen from both sides.
const GREEN = ['#5f9a3c', '#79b04a', '#4c8433'];

export default function grass(k) {
  for (let i = 0; i < 10; i++) {
    const turn = i * 2.4;
    const [long, out] = [0.16 + (i % 4) * 0.045, 0.03 + (i % 3) * 0.035];
    const blade = [
      [-0.012, 0],
      [0.012, 0],
      [out, long],
    ];
    const spot = [Math.sin(turn) * 0.04, 0, Math.cos(turn) * 0.04];
    for (const half of [0, Math.PI]) {
      const points = half ? blade.map(([x, y]) => [-x, y]).reverse() : blade;
      k.face(points, GREEN[i % 3], spot, [0, turn + half, 0]);
    }
  }
}
