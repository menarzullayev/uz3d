//   node --test deploy/iphone.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reports } from './iphone.mjs';

const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';
const line = (sent, ts = 1798000000) =>
  JSON.stringify({ ts, request: { uri: `/check/report?d=${encodeURIComponent(sent)}` }, user_agent: phone });

test('each report is a line, and nothing a stranger sent reaches the terminal as it is', () => {
  const rows = reports(
    [
      line(JSON.stringify({ fps: 41.5, tier: 'mid', metres: 400, extra: 'x' })),
      'not json',
      line('{broken'),
      line(JSON.stringify({ fps: 'fast' })),
      line(JSON.stringify({ error: '\u001b[31mred' })),
      '',
    ].join('\n'),
  );
  assert.equal(rows.length, 2);
  assert.match(rows[0], /iPhone; CPU iPhone OS 18_0.*, mid: fps 41\.5, metres 400$/);
  assert.match(rows[1], /failed: \[31mred$/);
});

test('reports from an older file come first, and the screen is printed as text', () => {
  const older = line(JSON.stringify({ fps: 30, screen: '844x390@3\u001b' }), 1797000000);
  const rows = reports([line(JSON.stringify({ fps: 60 })), older].join('\n'));
  assert.match(rows[0], /fps 30, screen 844x390@3 \(perhaps low power mode\)$/);
  assert.match(rows[1], /fps 60$/);
});
