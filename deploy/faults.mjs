// What went wrong on players' devices (apps/api/src/faults.ts), the most frequent first.
//   node deploy/staging.mjs faults
import { SourceMap } from 'node:module';

/** One JSON list: the thirty most frequent faults, each with the newest device that met it. */
export const QUERY = `select coalesce(json_agg(t), '[]') as faults from (
  select e.message, e.occurrences, e.first_release, e.last_release,
    to_char(e.last_seen_at at time zone 'Asia/Tashkent', 'MM-DD HH24:MI') as seen, s.device, s.context, s.stack
  from ops.client_error e left join lateral
    (select device, context, stack from ops.client_error_sample where error_id = e.id order by id desc limit 1) s on true
  order by e.occurrences desc, e.last_seen_at desc limit 30) t;`;

// anybody can send a fault: nothing of it may act on the terminal
const clean = (text) => String(text ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '');

/** `mapOf(file)` gives the source map of a built script of the running version, or nothing: then the place stays. */
export function format(faults, mapOf) {
  const maps = new Map();
  const source = (file) => {
    if (!maps.has(file)) {
      const text = mapOf(file);
      maps.set(file, text ? new SourceMap(JSON.parse(text)) : undefined);
    }
    return maps.get(file);
  };
  // the file's name goes into a command on the server: letters, digits, dots and dashes only, no folder
  const placed = (line) =>
    line.replace(/code\/(\w[\w.-]*\.js):(\d+):(\d+)/, (whole, file, row, column) => {
      const found = source(file)?.findEntry(row - 1, column - 1);
      if (!found?.originalSource) return whole;
      const at = `${found.originalSource.replace(/^(\.\.\/)+/, '')}:${found.originalLine + 1}`;
      return `${whole} = ${at}${found.name ? ` (${found.name})` : ''}`;
    });
  return faults
    .map((f, i) => {
      const builds = f.first_release === f.last_release ? f.last_release : `${f.first_release}..${f.last_release}`;
      const { tier, city, steps = [] } = f.context ?? {};
      return [
        `${i + 1}. ${f.occurrences} x  ${clean(f.message)}`,
        `   last ${f.seen}, build ${clean(builds)}; ${clean(f.device)}, ${clean(tier)}, ${clean(city)}`,
        `   steps: ${clean(steps.join(' > '))}`,
        // Chrome's stack starts with the message once more
        ...String(f.stack ?? '')
          .split('\n')
          .filter((line) => line.trim() !== f.message)
          .slice(0, 6)
          .map((line) => `     ${placed(clean(line).trim())}`),
      ].join('\n');
    })
    .join('\n');
}
