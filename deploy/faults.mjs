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

const OPEN = "t.topic = 'bug' and t.account_id is null and t.state = 'open'";
const PAGE = 50;

/** The testers' own reports of the last days, the newest first, each with its picture in base64. */
const rowsOf = (page) => `
  select t.id, t.priority as level, t.title,
    to_char(t.created_at at time zone 'Asia/Tashkent', 'MM-DD HH24:MI') as seen, w.body as text,
    replace(encode(w.picture, 'base64'), E'\\n', '') as picture, f.body as facts
  from ops.support_ticket t
  join ops.support_message w on w.ticket_id = t.id and not w.is_internal
  left join ops.support_message f on f.ticket_id = t.id and f.is_internal and f.body like '{%'
  where ${OPEN}
  order by t.priority, t.created_at desc limit ${PAGE} offset ${(page - 1) * PAGE}`;

/** The first page as a plain list: the account service's test reads a filed report back with it. */
export const REPORTS = `select coalesce(json_agg(r), '[]') from (${rowsOf(1)}) r;`;

export const reportsQuery = (page) => `select json_build_object(
  'total', (select count(*) from ops.support_ticket t where ${OPEN}),
  'list', coalesce(json_agg(r), '[]')) from (${rowsOf(page)}) r;`;

/** A report's number: what `reports` shows before it, and the name of its picture. */
const numberOf = (report) => report.id.slice(-12);

/** Closes the open report of this number, with a word why. Both come from a command line. */
export function closing(number, why) {
  if (!/^[0-9a-f]{12}$/.test(number ?? '')) throw new Error('name the report by its number, as `reports` shows it');
  const word = clean(why).trim().slice(0, 300).replaceAll("'", "''");
  if (!word) throw new Error('say why it is closed');
  return `with closed as (update ops.support_ticket t set state = 'closed', updated_at = now()
      where ${OPEN} and right(t.id::text, 12) = '${number}' returning id),
    noted as (insert into ops.support_message (ticket_id, body, is_internal)
      select id, 'closed: ${word}', true from closed)
  select count(*) from closed;`;
}

/** What `reports` prints: one page, and how many are open in all. */
export function formatPage({ total, list }, page, save) {
  if (!total) return 'no report is open';
  return `${formatReports(list, save)}\n\n${total} open; page ${page} of ${Math.ceil(total / PAGE)}`;
}

const LEVELS = { 1: 'BLOCKS', 2: 'hurts', 3: 'annoys' };

/** `save(name, bytes)` keeps a picture and says where. */
export function formatReports(reports, save) {
  return reports
    .map((r, i) => {
      const facts = JSON.parse(r.facts ?? '{}');
      const file = r.picture ? save(`${numberOf(r)}.jpg`, Buffer.from(r.picture, 'base64')) : undefined;
      return [
        `${i + 1}. ${LEVELS[r.level] ?? r.level}  ${r.seen}  ${clean(r.text)}`,
        `   number ${numberOf(r)}; build ${clean(facts.release)}; ${clean(facts.device)}, ${clean(facts.tier)}, ${clean(facts.city)}`,
        `   steps: ${clean((facts.steps ?? []).join(' > '))}`,
        ...(file ? [`   picture: ${file}`] : []),
      ].join('\n');
    })
    .join('\n');
}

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
