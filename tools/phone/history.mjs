// The history of phone measurements: what was measured, whether it is bad news, and the weekly table.
import fs from 'node:fs';

/** GOAL.md, section 1, item 3: the cheapest phone must reach this. */
const FLOOR = 30;
const DROP = 0.1;
const COLUMNS =
  'date,commit,device,tier,screen,frames,fps,p95ms,calls,triangles,loadSeconds,downloadMB,tempBefore,tempAfter,query,accepted'.split(
    ',',
  );
const TEXT = new Set(['date', 'commit', 'device', 'tier', 'screen', 'query']);
/** A comma would shift every later column. */
const cell = (v) => String(v).replaceAll(',', ' ');

export function read(file) {
  if (!fs.existsSync(file)) return [];
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const names = head.split(',');
  return lines.map((line) =>
    Object.fromEntries(line.split(',').map((v, i) => [names[i], TEXT.has(names[i]) ? v : Number(v)])),
  );
}

export function append(file, run) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, `${COLUMNS.join(',')}\n`);
  fs.appendFileSync(file, `${COLUMNS.map((c) => cell(run[c])).join(',')}\n`);
}

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
};
// A run fresh from the phone still has its commas, the ones from the file do not.
const same = (a, b) => ['device', 'tier', 'frames', 'screen', 'query'].every((k) => cell(a[k]) === cell(b[k]));

/**
 * Why this run is bad news (`warnings`, empty when it is fine) and whether it is slower than it used to be.
 * "Used to be" is the best median of five runs in a row of the same kind, so that many small losses add up;
 * it starts again at the last run that was accepted as the new normal.
 */
export function judge(history, run) {
  const warnings = [];
  if (run.fps < FLOOR) warnings.push(`below ${FLOOR} frames a second: ${run.fps}`);
  const kin = history.filter((r) => same(r, run) && !r.commit.endsWith('+'));
  const fps = kin
    .slice(
      Math.max(
        0,
        kin.findLastIndex((r) => r.accepted),
      ),
    )
    .map((r) => r.fps);
  const full = Math.min(5, fps.length);
  const usual = full ? Math.max(...fps.slice(full - 1).map((_, i) => median(fps.slice(i, i + full)))) : 0;
  const slower = run.fps < usual * (1 - DROP);
  if (slower) warnings.push(`${Math.round((1 - run.fps / usual) * 100)}% slower than usual (${usual} frames a second)`);
  return { warnings, slower };
}

/** ISO week, "2026-W53": the week belongs to the year of its Thursday. */
export function week(date) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const year = d.getUTCFullYear();
  return `${year}-W${String(1 + Math.floor((d - Date.UTC(year, 0, 1)) / 604_800_000)).padStart(2, '0')}`;
}

/** One line per week and kind of run: the median frames a second and the change against the week before. */
export function weekly(history) {
  const groups = new Map();
  for (const r of history) {
    const key = `${r.device} ${r.tier} ${r.screen} n=${r.frames}${r.query ? ` ${r.query}` : ''}`;
    const weeks = groups.get(key) ?? groups.set(key, new Map()).get(key);
    const list = weeks.get(week(r.date)) ?? weeks.set(week(r.date), []).get(week(r.date));
    list.push(r.fps);
  }
  const out = [];
  for (const [key, weeks] of groups) {
    let last;
    for (const [w, fps] of weeks) {
      const m = median(fps);
      const change = last ? ` (${m >= last ? '+' : ''}${(m - last).toFixed(1)})` : '';
      out.push(`${w}  ${key}  ${m.toFixed(1)} fps${change}, ${fps.length} runs`);
      last = m;
    }
  }
  return out.join('\n');
}

/**
 * Waits until the phone is cool enough to be measured, at most `limit` ms: a hot phone draws slower, by 3 pictures a
 * second at 39 °C. Returns the temperature the run starts at.
 */
export async function cooled(read, sleep, say, { hot = 35, limit = 300_000, step = 15_000 } = {}) {
  let now = read();
  for (let waited = 0; now > hot && waited < limit; waited += step) {
    if (!waited) say(`the phone is at ${now} °C: waiting up to ${limit / 60_000} minutes for ${hot} °C`);
    await sleep(step);
    now = read();
  }
  if (now > hot) say(`WARNING: still ${now} °C: measured hot, the numbers may be low`);
  return now;
}

/**
 * Old, new, old, new: each side is measured next to the other, so that a phone that warms or cools between runs does
 * not pass for a change. `measure(side)` gives {fps, p95ms}.
 */
export function paired(measure) {
  const runs = ['old', 'new', 'old', 'new'].map((side) => ({ side, ...measure(side) }));
  const of = (side, key) => runs.filter((r) => r.side === side).map((r) => r[key]);
  const mean = (list) => (list[0] + list[1]) / 2;
  // more pictures are better, more milliseconds are worse: the sign alone would not say which
  const line = (key, unit, more) => {
    const [was, is] = [mean(of('old', key)), mean(of('new', key))];
    const apart = (side) => Math.abs(of(side, key)[0] - of(side, key)[1]);
    const gain = is - was;
    // two runs of one side that differ by more than the sides do say nothing
    const unsure = Math.max(apart('old'), apart('new')) >= Math.abs(gain) ? ' (within the spread of the runs)' : '';
    const percent = `${gain < 0 ? '' : '+'}${((100 * gain) / was).toFixed(1)}%`;
    const said = gain === 0 ? percent : `${percent}, ${gain > 0 === more ? 'better' : 'worse'}`;
    return `${unit}: old ${of('old', key).join(' and ')}, new ${of('new', key).join(' and ')}: ${said}${unsure}`;
  };
  return [line('fps', 'fps', true), line('p95ms', '95% of frames, ms', false)].join('\n');
}
