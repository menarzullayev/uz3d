/**
 * Prints what 90 days of made-up players do to the money: `node apps/game/src/play/balance-report.ts [players] [days]`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { simulate } from '@uz3d/core/rules/balance';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';
import { prototypeBuildings } from './index.ts';

const [players = 10_000, days = 90] = process.argv.slice(2).map(Number);
const city = readFileSync(path.join(assetsDir() as string, 'city', 'prototype', 'scene.json'), 'utf8');
const started = performance.now();
const r = simulate({ players, days, seed: 1, buildings: prototypeBuildings(city) });
const soums = (n: number) => Math.round(n).toLocaleString('en-US');
console.log(`${r.players} players, ${r.days} days, ${((performance.now() - started) / 1000).toFixed(0)} s`);
console.table(
  r.snapshots.map((s) => ({
    day: s.day,
    supply: soums(s.supply),
    median: soums(s.median),
    p90: soums(s.p90),
    p99: soums(s.p99),
    level: s.level,
  })),
);
console.log('net money made by the world, by reason:');
for (const [reason, amount] of Object.entries(r.flow).sort((a, b) => b[1] - a[1]))
  console.log(' ', reason, soums(amount));
console.log(
  'an hour of work:',
  Object.entries(r.perHour)
    .map(([k, v]) => `${k} ${soums(v)}`)
    .join(', '),
);
console.log(`buildings owned: ${r.deeds}; rent pays a building back in ${r.paybackDays} days`);
console.log(`players with no room for another building: ${(100 * r.full).toFixed(0)} %`);
console.log(
  `last ten days: work ${soums(r.last.work)}, rent ${soums(r.last.rent)}, trade ${soums(r.last.trade)}, bought ${soums(r.last.bought)}`,
);
console.log(`peak memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
