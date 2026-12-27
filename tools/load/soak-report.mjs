// The picture of a day's run (soak.sh): node tools/load/soak-report.mjs [file.csv], or the file on stdin.
// Exit code 2: the run is still going. 3: the monitor stopped it early.
import fs from 'node:fs';

const num = (text) => (text === '' || text === undefined ? Number.NaN : Number(text));
/** MiB from what `docker stats` writes. */
const mib = (text) => {
  const [, value, unit] = /^([\d.]+)(KiB|MiB|GiB)$/.exec(text ?? '') ?? [];
  return Number(value) * ({ KiB: 1 / 1024, MiB: 1, GiB: 1024 }[unit] ?? Number.NaN);
};
const at = (values, q) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};
const median = (values) => at(values, 0.5);

/** How much a value gains in an hour: the slope of a straight line through the rows. */
function perHour(rows, value) {
  const points = rows.map((r) => [Date.parse(r.time) / 3_600_000, value(r)]).filter(([, y]) => Number.isFinite(y));
  const mean = (i) => points.reduce((sum, p) => sum + p[i], 0) / points.length;
  const [x, y] = [mean(0), mean(1)];
  const spread = points.reduce((sum, p) => sum + (p[0] - x) ** 2, 0);
  return spread ? points.reduce((sum, p) => sum + (p[0] - x) * (p[1] - y), 0) / spread : 0;
}

/** A container that gains more than this in an hour of the last six (48 MiB a day) is still growing. */
const GROWS = 2;
const SERVERS = ['game', 'api', 'db', 'web'];

export function picture(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const columns = lines.find((l) => l.startsWith('time,'))?.split(',');
  if (!columns) throw new Error('not a file of soak.sh: no "time," line');
  // the minutes before the city was full are not the run
  const started = lines.findIndex((l) => l.startsWith('# started'));
  const rows = lines
    .slice(started + 1)
    .filter((l) => /^20\d\d-/.test(l))
    .map((l) => l.split(','))
    // a stopped run ends with the bots' own last lines once more, without the servers' columns: not counted twice
    .filter((values) => values.length === columns.length)
    .map((values) => Object.fromEntries(values.map((v, i) => [columns[i], v])));
  if (!rows.length) throw new Error('no minute of the run in the file yet');
  const stopped = lines.some((l) => l.startsWith('# stopped by the monitor'));
  const over = stopped || lines.some((l) => l.startsWith('# the bots have ended'));

  const column = (name, of = rows) => of.map((r) => num(r[name]));
  const sum = (name) => column(name).reduce((a, b) => a + (b || 0), 0);
  // half an hour at each of three places, so that one minute's garbage does not speak for it
  const half = (from) => rows.slice(Math.max(0, from), Math.max(0, from) + 30);
  const places = [half(0), half(Math.floor(rows.length / 2) - 15), half(rows.length - 30)];
  const last = rows.slice(-360);
  const memory = SERVERS.map((name) => {
    const value = (r) => mib(r[`${name}_mem`]);
    return { name, at: places.map((p) => median(p.map(value))), perHour: perHour(last, value) };
  });
  const growing = memory.filter((m) => m.perHour > GROWS);
  const whole = (v) => (Number.isFinite(v) ? Math.round(v) : '?');
  const inRun = places.map((p) => whole(median(column('in', p))));
  const report = [
    `run: ${rows[0].time} to ${rows.at(-1).time}, ${rows.length} minutes counted, ${stopped ? 'STOPPED EARLY by the monitor: not a pass' : over ? 'over' : 'STILL GOING'}`,
    `players in: start ${inRun[0]}, middle ${inRun[1]}, end ${inRun[2]}, fewest ${Math.min(...column('in'))}`,
    `joins ${sum('joins')}, leaves ${sum('leaves')}, dropped ${sum('dropped')}, server failures ${column('failures')
      .filter(Number.isFinite)
      .reduce((a, b) => Math.max(a, b), 0)}`,
    `delay, p95 of each minute (ms): median ${median(column('p95ms'))}, 95% of minutes under ${at(column('p95ms'), 0.95)}, worst ${at(column('p95ms'), 1)}`,
    `snapshots a second: median ${median(column('rate'))}, lowest ${at(column('rate'), 0)}`,
    `tick (ms): median ${median(column('tickMs'))}, worst ${at(column('tickMs'), 1)}`,
    'memory (MiB): start / middle / end, then the gain an hour over the last six',
    ...memory.map((m) => `  ${m.name}: ${m.at.map(whole).join(' / ')}, ${m.perHour.toFixed(1)}`),
    growing.length
      ? `memory STILL GROWS: ${growing.map((m) => `${m.name} +${m.perHour.toFixed(1)} MiB an hour`).join(', ')}`
      : 'no container still grows',
    `free disk (GB): ${column('disk_free_gb')[0]} at the start, ${column('disk_free_gb').at(-1)} at the end`,
    // bots that were stopped from outside say PASSED when nobody was dropped until then
    ...lines.slice(started + 1).filter((l) => l.startsWith('#') && !(stopped && l.startsWith('# PASSED'))),
  ];
  return { text: report.join('\n'), over, stopped };
}

if (import.meta.main) {
  const { text, over, stopped } = picture(fs.readFileSync(process.argv[2] ?? 0, 'utf8'));
  console.log(text);
  process.exitCode = stopped ? 3 : over ? 0 : 2;
}
