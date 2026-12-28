import assert from 'node:assert/strict';
import test from 'node:test';
import { current, type Sanction, shut } from '../../src/ui/sanctions.ts';

const NOW = Date.parse('2027-06-01T00:00:00Z');
const one = (id: string, o: Partial<Sanction>): Sanction => ({
  id,
  kind: 'suspension',
  reason: { uz: 'x' },
  from: '2027-05-30T00:00:00Z',
  until: '2027-06-02T00:00:00Z',
  revokedAt: null,
  appeal: null,
  ...o,
});

test('only the sanctions that still matter are shown', () => {
  const shown = current(
    [
      one('in-force', {}),
      one('over', { until: '2027-05-31T00:00:00Z' }),
      one('forever', { kind: 'permanent_ban', from: '2026-01-01T00:00:00Z', until: null }),
      one('taken-back', { revokedAt: '2027-05-31T00:00:00Z' }),
      one('overturned', { revokedAt: '2027-05-31T00:00:00Z', appeal: 'overturned' }),
      one('waiting', { from: '2027-01-01T00:00:00Z', until: '2027-01-02T00:00:00Z', appeal: 'pending' }),
      one('warned', { kind: 'warning', until: null }),
      one('appeal-refused', { kind: 'permanent_ban', from: '2027-01-01T00:00:00Z', until: null, appeal: 'upheld' }),
      one('old-warning', { kind: 'warning', from: '2027-01-01T00:00:00Z', until: null }),
    ],
    NOW,
  );
  assert.deepEqual(
    shown.map((s) => s.id),
    ['in-force', 'forever', 'overturned', 'waiting', 'warned', 'appeal-refused'],
  );
});

test('only a suspension or a ban in force shuts the account', () => {
  const now = Date.parse('2026-12-29T00:00:00Z');
  const s = { id: 'a', reason: null, from: '2026-12-28T00:00:00Z', until: null, revokedAt: null, appeal: null };
  assert.equal(shut([{ ...s, kind: 'permanent_ban' }], now), true);
  assert.equal(shut([{ ...s, kind: 'suspension', until: '2026-12-30T00:00:00Z' }], now), true);
  assert.equal(shut([{ ...s, kind: 'suspension', until: '2026-12-28T12:00:00Z' }], now), false);
  assert.equal(shut([{ ...s, kind: 'permanent_ban', revokedAt: '2026-12-28T12:00:00Z' }], now), false);
  assert.equal(
    shut(
      [
        { ...s, kind: 'warning' },
        { ...s, kind: 'text_mute' },
      ],
      now,
    ),
    false,
  );
});
