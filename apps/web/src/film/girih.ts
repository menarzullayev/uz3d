// The curtain of the opening: a wall of stars and crosses, as on the tiles of Registan, that opens from the middle.

/** Corners of one star with eight points round 0,0, and of the cross between four such stars; the star is 1 from middle to point. */
export function tiles(): { star: [number, number][]; cross: [number, number][] } {
  const deep = Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8);
  const corner = (i: number): [number, number] => {
    const r = i % 2 ? deep : 1;
    return [Math.cos((i * Math.PI) / 8) * r, Math.sin((i * Math.PI) / 8) * r];
  };
  const star = Array.from({ length: 16 }, (_, i) => corner(i));
  // Each of the four stars around gives the cross the quarter of its edge that looks at it.
  const cross = [0, 1, 2, 3].flatMap((q) => {
    const [sx, sy] = [q > 1 ? 1 : -1, q === 1 || q === 2 ? 1 : -1];
    const part = [0, 1, 2, 3, 4].map((i): [number, number] => [sx - sx * corner(i)[0], sy - sy * corner(i)[1]]);
    return q % 2 ? part.reverse() : part;
  });
  return { star, cross };
}

const COLOURS = ['#0f3d82', '#12658f', '#157f8c', '#0c2f66'];
/** Seconds from the first tile to go to the last, and how long each takes. */
const [SPREAD, EACH] = [0.75, 0.5];
export const OPENING = SPREAD + EACH;

/** Draws the curtain `t` seconds after it began to open; 0 is shut. */
export function curtain(canvas: HTMLCanvasElement) {
  const [w, h] = [innerWidth, innerHeight];
  Object.assign(canvas, { width: w, height: h });
  const pen = canvas.getContext('2d')!;
  const r = Math.max(44, Math.min(w, h) / 9);
  const { star, cross } = tiles();
  const [nx, ny] = [Math.ceil(w / 4 / r) + 1, Math.ceil(h / 4 / r) + 1];
  const wall: { x: number; y: number; form: [number, number][]; colour: string; late: number }[] = [];
  for (let i = -nx; i <= nx; i++)
    for (let j = -ny; j <= ny; j++)
      for (const half of [0, 1]) {
        const [x, y] = [w / 2 + (2 * i + half) * r, h / 2 + (2 * j + half) * r];
        const late = Math.min(1, Math.hypot(x - w / 2, y - h / 2) / (Math.hypot(w, h) / 2)) * SPREAD;
        const colour = COLOURS[half ? 3 : Math.abs(i + 2 * j) % 3];
        wall.push({ x, y, form: half ? cross : star, colour, late });
      }
  pen.lineWidth = Math.max(1.5, r / 26);
  pen.strokeStyle = '#e8b84a';
  return (t: number) => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, w, h);
    for (const { x, y, form, colour, late } of wall) {
      const gone = Math.min(1, Math.max(0, (t - late) / EACH));
      if (gone === 1) continue;
      const left = 1 - gone * gone * (3 - 2 * gone);
      const [c, s] = [Math.cos(gone * 0.8) * left, Math.sin(gone * 0.8) * left];
      pen.setTransform(c, s, -s, c, x, y);
      pen.beginPath();
      for (const [px, py] of form) pen.lineTo(px * r, py * r);
      pen.closePath();
      pen.fillStyle = colour;
      pen.fill();
      pen.stroke();
    }
  };
}
