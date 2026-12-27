import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { loadSpecs } from '../lib.mjs';
import make, { hankin, ornament, paint } from '../make/ornament.mjs';

const ORNAMENTS = Object.entries(loadSpecs()).filter(([, s]) => s.make === 'ornament');

test('a star starts at the middle of every side and is as regular as its polygon', () => {
  const corners = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  const points = hankin(corners, 60);
  assert.equal(points.length, 8);
  assert.deepEqual(
    points.filter((_, i) => i % 2 === 0),
    [
      [5, 0],
      [10, 5],
      [5, 10],
      [0, 5],
    ],
  );
  const inner = points.filter((_, i) => i % 2).map(([x, y]) => Math.hypot(x - 5, y - 5).toFixed(6));
  assert.equal(new Set(inner).size, 1, `inner corners at ${inner}`);
});

test('every ornament draws a full picture, and all but silk a height for its relief', async () => {
  assert.ok(ORNAMENTS.length >= 9);
  for (const [code, spec] of ORNAMENTS) {
    const { colour, height } = await ornament(spec);
    const { width, channels } = await sharp(colour).metadata();
    assert.deepEqual([width, channels], [1024, 3], code);
    const { channels: stats } = await sharp(colour).stats();
    assert.ok(
      stats.some((c) => c.stdev > 10),
      `${code}: a flat colour`,
    );
    assert.equal(Boolean(height), spec.pattern !== 'adras', `${code}: relief`);
  }
});

test('an ornament that is unknown or would not repeat is refused', async () => {
  await assert.rejects(make(null, 0, { pattern: 'no', palette: 'ganch', metres: 1 }), /no ornament/);
  await assert.rejects(make(null, 0, { pattern: 'girih', palette: 'no', metres: 1 }), /no ornament/);
  await assert.rejects(make(null, 0, { pattern: 'islimi', palette: 'ganch', cells: 3, metres: 1 }), /even number/);
});

test('a material laid into a sheet fills it with its lines', async () => {
  const defs = await paint('p', 'mat-girih', 64);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs>${defs}</defs>
<rect width="128" height="128" fill="url(#p)"/></svg>`;
  const image = await sharp(Buffer.from(svg)).png().toBuffer();
  const { channels } = await sharp(image).stats();
  assert.ok(
    channels.some((c) => c.stdev > 10),
    'the pattern did not render',
  );
});
