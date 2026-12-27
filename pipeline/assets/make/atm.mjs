// A cash machine under its hood, or (`terminal`) the narrow payment terminal of every shop front.
const BODY = '#e6e8ea';
const SCREEN = '#1b3550';
const DARK = '#2b2f34';
const KEYS = '#8d949b';
const WHITE = '#ffffff';

export default function atm(k, level, spec) {
  const terminal = Boolean(spec.terminal);
  const [w, h, d] = terminal ? [0.6, 1.55, 0.45] : [0.85, 1.7, 0.7];
  const accent = terminal ? '#d8871f' : '#1f7a54';
  k.box(w, h, d, BODY);
  k.box(w * 0.72, 0.36, 0.02, SCREEN, [0, h - 0.62, d / 2 + 0.01]);
  k.box(w + 0.06, 0.26, d + 0.12, accent, [0, h, 0.03]);
  if (level) return;
  k.text(terminal ? 'TÖLOV' : 'BANKOMAT', 0.11, WHITE, [0, h + 0.13, d / 2 + 0.095]);
  // The keys on their shelf, the card slot and the mouth for notes.
  k.box(w * 0.6, 0.05, 0.16, DARK, [0, h - 0.78, d / 2 + 0.08]);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) k.box(0.045, 0.012, 0.03, KEYS, [-0.07 + i * 0.07, h - 0.73, d / 2 + 0.04 + j * 0.04]);
  k.box(0.14, 0.035, 0.03, DARK, [w * 0.27, h - 0.9, d / 2 + 0.012]);
  k.box(w * 0.5, 0.05, 0.03, DARK, [-w * 0.1, h - 1.05, d / 2 + 0.012]);
  k.box(w * 0.86, 0.03, 0.012, accent, [0, h - 0.22, d / 2 + 0.006]);
}
