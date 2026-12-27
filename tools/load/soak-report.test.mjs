import assert from 'node:assert/strict';
import { test } from 'node:test';
import { picture } from './soak-report.mjs';

const head =
  'time,minute,in,joins,leaves,dropped,p95ms,rate,tickMs,players,bodies,failures,accepted,done,failed,walks,chats,refused,game_mem,game_mem%,game_cpu%,api_mem,db_mem,web_mem,disk_free_gb';
/** One minute of a run; `game` and `api` in MiB. */
const row = (minute, { players = 500, dropped = 0, tick = '8', game = 700, api = 90 } = {}) =>
  [
    new Date(Date.UTC(2030, 0, 1, 0, minute)).toISOString(),
    minute,
    players,
    2,
    1,
    dropped,
    74,
    '15.0',
    tick,
    players,
    1000,
    0,
    0,
    0,
    0,
    0,
    0,
    '',
    `${game}MiB`,
    '1%',
    '1%',
    `${api}MiB`,
    '1.5GiB',
    '100MiB',
    142,
  ].join(',');
const file = (rows, tail = []) => [head, row(0, { players: 100 }), '# started x with 500 of 500 in', ...rows, ...tail];

test('the warm-up is not counted, drops are added up, and only the container that grows is named', () => {
  // ten hours: the game gains 10 MiB an hour, the account server swings and stays
  const rows = Array.from({ length: 600 }, (_, i) =>
    row(i + 1, { game: 700 + i / 6, api: 90 + (i % 2), dropped: i === 5 ? 3 : 0, tick: i === 9 ? '' : '8' }),
  );
  const { text, over } = picture(file(rows).join('\n'));
  assert.equal(over, false);
  assert.match(text, /600 minutes counted, STILL GOING/);
  assert.match(text, /players in: start 500, middle 500, end 500, fewest 500/);
  assert.match(text, /joins 1200, leaves 600, dropped 3,/);
  assert.match(text, /tick \(ms\): median 8, worst 8/);
  assert.match(text, /game: 703 \/ 750 \/ 798, 10\.0/);
  assert.match(text, /db: 1536 \/ 1536 \/ 1536, 0\.0/);
  assert.match(text, /memory STILL GROWS: game \+10\.0 MiB an hour$/m);
});

test('a run that has ended says so, with the lines the bots wrote, and a flat one does not grow', () => {
  const rows = Array.from({ length: 90 }, (_, i) => row(i + 1));
  const { text, over } = picture(file(rows, ['# PASSED', '# the bots have ended: exit 0']).join('\r\n'));
  assert.equal(over, true);
  assert.match(text, /90 minutes counted, over/);
  assert.match(text, /no container still grows/);
  assert.match(text, /# PASSED\n# the bots have ended: exit 0/);
  assert.throws(() => picture('nothing'), /not a file of soak\.sh/);
});

test('a run the monitor stopped is no pass, and the lines the bots wrote again are not counted twice', () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(i + 1));
  const again = [39, 40].map((m) => row(m).split(',').slice(0, 18).join(','));
  const tail = ['# stopped by the monitor: less than 10 GB of disk left', ...again, '# PASSED'];
  const { text, stopped } = picture(file(rows, tail).join('\n'));
  assert.equal(stopped, true);
  assert.match(text, /40 minutes counted, STOPPED EARLY by the monitor: not a pass/);
  assert.match(text, /joins 80, leaves 40,/);
  assert.match(text, /free disk \(GB\): 142 at the start, 142 at the end/);
  assert.doesNotMatch(text, /# PASSED/);
});
