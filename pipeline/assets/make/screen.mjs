// A big LED screen on two posts. It shows the city's name over a girih field, never an advertisement.
const POST = '#5b636b';
const CASE = '#1d2126';
const BLUE = '#1d3c8c';
const TURQUOISE = '#1f9fa0';
const GOLD = '#e7b93c';
const WHITE = '#f4f1e8';

export default function screen(k, level) {
  const [w, h, low] = [6, 3.2, 3.2];
  if (level > 1) {
    for (const x of [-2.2, 2.2]) k.panel(0.28, low, POST, [x, 0, 0]);
    k.panel(w, h, BLUE, [0, low, 0]);
    return;
  }
  for (const x of [-2.2, 2.2]) k.box(0.28, low, 0.28, POST, [x, 0, 0]);
  k.box(w + 0.2, h + 0.2, 0.3, CASE, [0, low - 0.1, 0]);
  k.box(w, h, 0.02, BLUE, [0, low, 0.16]);
  // Far away the name is a white bar.
  if (level) {
    k.box(4.2, 0.8, 0.012, WHITE, [0, low + h * 0.42, 0.176]);
    return;
  }
  k.text('TOSHKENT', 0.74, WHITE, [0, low + h * 0.56, 0.186]);
  // Two bands of eight-pointed stars, above and below the name.
  const star = Array.from({ length: 16 }, (_, i) => {
    const r = i % 2 ? 0.15 : 0.24;
    const a = (i * Math.PI) / 8;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  for (const [y, colour] of [
    [low + 0.45, TURQUOISE],
    [low + h - 0.4, GOLD],
  ])
    for (let i = 0; i < 6; i++) k.face(star, colour, [-2.25 + i * 0.9, y, 0.178]);
}
