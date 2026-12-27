// The daily look: players, faults, frames, how far newcomers get in their first ten minutes, and what waits for somebody.
// All of it from what the game keeps anyway; nothing more is recorded for it.
//   node deploy/staging.mjs daily

/** The first ten minutes, for those who came in the last 24 hours and have had their ten minutes. */
export const QUERY = `select json_build_object(
  'players', (select row_to_json(t) from (select
      count(*) filter (where created_at > now() - interval '24 hours') as new, count(*) as total
    from iam.account where state <> 'deleted') t),
  'newcomers', (select row_to_json(t) from (select count(*) as came,
      count(*) filter (where p.last_position is not null) as entered,
      count(*) filter (where exists (select from game.job_order j where j.player_id = p.id
        and j.created_at < a.created_at + interval '10 minutes')) as took_job,
      count(*) filter (where exists (select from game.job_order j where j.player_id = p.id and j.state = 'done'
        and j.finished_at < a.created_at + interval '10 minutes')) as did_job,
      count(*) filter (where exists (select from game.player_place l where l.player_id = p.id
        and l.found_at < a.created_at + interval '10 minutes')) as found,
      count(*) filter (where exists (select from game.player_place l where l.player_id = p.id
        and l.photo_at < a.created_at + interval '10 minutes')) as photo
    from iam.account a left join game.player p on p.account_id = a.id
    where a.created_at > now() - interval '24 hours' and a.created_at < now() - interval '10 minutes') t),
  'faults', (select row_to_json(t) from (select count(*) as seen,
      count(*) filter (where created_at > now() - interval '24 hours') as new
    from ops.client_error where last_seen_at > now() - interval '24 hours') t),
  'frames', (select coalesce(json_agg(t), '[]') from (select quality_code as tier, count(*) as n,
      percentile_cont(0.5) within group (order by fps_p50) as fps,
      percentile_cont(0.5) within group (order by fps_p5) as slow,
      percentile_cont(0.5) within group (order by load_ms) as load
    from ops.perf_sample where at > now() - interval '24 hours' group by quality_code order by quality_code) t),
  'waiting', (select row_to_json(t) from (select
      (select count(*) from ops.support_ticket where topic = 'bug' and account_id is null and state = 'open'
        and priority = 1) as blockers,
      (select count(*) from social.moderation_case where state in ('open', 'assigned')) as cases) t)
) as daily;`;

/** The last line of the daily look: GOOD, or what is not. `server` is what `server.sh wrong` found. */
export function verdict(server, { faults, waiting }) {
  const wrong = [...server];
  if (waiting.cases) wrong.push(`${waiting.cases} reports about players wait in the panel`);
  if (waiting.blockers) wrong.push(`${waiting.blockers} blocking reports of testers are open`);
  if (faults.new) wrong.push(`${faults.new} new kinds of faults`);
  return wrong.length ? `NOT GOOD: ${wrong.join('; ')}` : 'GOOD';
}

export function format({ players, newcomers, faults, frames }) {
  const steps = [
    ['entered the city (at any time)', newcomers.entered],
    ['took a first job', newcomers.took_job],
    ['finished it', newcomers.did_job],
    ['found a place', newcomers.found],
    ['took a picture', newcomers.photo],
  ];
  return [
    `players: ${players.new} new in 24 h, ${players.total} in all`,
    `newcomers of the last 24 h, ${newcomers.came} with ten minutes behind them, within those ten minutes:`,
    ...steps.map(
      ([name, n]) => `  ${name}: ${n}${newcomers.came ? ` (${Math.round((100 * n) / newcomers.came)} %)` : ''}`,
    ),
    `faults: ${faults.seen} kinds seen in 24 h, ${faults.new} of them new (staging.mjs faults)`,
    frames.length ? 'frames a second after two minutes of play, the middle device:' : 'frames: nothing sent in 24 h',
    ...frames.map(
      (f) =>
        `  ${f.tier}: ${f.n} devices, ${Math.round(f.fps)} usually, ${Math.round(f.slow)} in slow moments, loaded in ${(f.load / 1000).toFixed(1)} s`,
    ),
  ].join('\n');
}
