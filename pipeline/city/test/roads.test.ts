import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLonLat } from '@uz3d/core';
import { buildGraph, connected, type Edge } from '../src/graph.ts';
import { highway } from '../src/highway.ts';
import { CLEARANCE, densify, GRADE, gap, lift } from '../src/lift.ts';
import { parseOpl } from '../src/opl.ts';

/** OPL text for nodes given in world metres. */
const opl = (points: Record<number, [number, number, string?]>, ways: [number, string, number[]][], rest = '') =>
  [
    ...Object.entries(points).map(([id, [x, z, tags]]) => {
      const { lon, lat } = toLonLat(x, z);
      return `n${id}${tags ? ` T${tags}` : ''} x${lon.toFixed(8)} y${lat.toFixed(8)}`;
    }),
    ...ways.map(([id, tags, nodes]) => `w${id} T${tags} N${nodes.map((n) => `n${n}`).join(',')}`),
    rest,
  ].join('\n');

test('escaped text, way nodes and relation members are read', () => {
  const osm = parseOpl(
    'w7 Thighway=residential,name=Paxtakor%20%ko%2018%chasi,note=a%2c%b%3d%c Nn1,n2\nr3 Trestriction=no_u_turn Mw7@from,n2@via,w7@to\n',
  );
  assert.equal(osm.ways[0].tags.name, 'Paxtakor ko‘chasi');
  assert.equal(osm.ways[0].tags.note, 'a,b=c');
  assert.deepEqual(osm.ways[0].nodes, [1, 2]);
  assert.deepEqual(osm.relations[0].members[1], { type: 'n', ref: 2, role: 'via' });
});

test('lanes, direction and speed follow the tags, with defaults by kind', () => {
  const of = (t: Record<string, string>) => highway(t)!;
  assert.deepEqual(of({ highway: 'primary' }).lanes, [2, 2]);
  assert.deepEqual(of({ highway: 'primary', oneway: 'yes', lanes: '3' }).lanes, [3, 0]);
  assert.deepEqual(of({ highway: 'residential', oneway: '-1' }).lanes, [0, 1]);
  assert.deepEqual(of({ highway: 'secondary', lanes: '5', 'lanes:forward': '3' }).lanes, [3, 2]);
  assert.deepEqual(of({ highway: 'motorway' }).lanes, [3, 0]);
  assert.deepEqual(of({ highway: 'tertiary', junction: 'roundabout' }).lanes, [1, 0]);
  assert.equal(of({ highway: 'trunk', maxspeed: '80' }).speed, 80);
  assert.equal(of({ highway: 'residential', maxspeed: 'signals' }).speed, 30);
  assert.equal(of({ highway: 'service', access: 'no' }).drive, false);
  assert.deepEqual(of({ highway: 'footway' }).lanes, [0, 0]);
  assert.equal(highway({ highway: 'construction' }), undefined);
  assert.equal(highway({ highway: 'pedestrian', area: 'yes' }), undefined);
});

const square: Record<number, [number, number, string?]> = {
  1: [0, 0],
  2: [100, 0, 'highway=traffic_signals'],
  3: [100, 100],
  4: [0, 100],
  5: [200, 0],
};

test('ways are cut at junctions and traffic lights, restrictions name the pieces', () => {
  const graph = buildGraph(
    parseOpl(
      opl(
        square,
        [
          [10, 'highway=residential', [1, 2, 5]],
          [11, 'highway=residential', [2, 3, 4, 1]],
        ],
        'r1 Ttype=restriction,restriction=no_left_turn Mw10@from,n2@via,w11@to',
      ),
    ),
  );
  assert.deepEqual(
    graph.edges.map((e) => [e.id, e.a, e.b]),
    [
      ['10:0', '1', '2'],
      ['10:1', '2', '5'],
      ['11:0', '2', '1'],
    ],
  );
  assert.deepEqual(graph.signals, ['2']);
  assert.deepEqual(graph.turns, [
    ['10:0', '2', '11:0', 'no'],
    ['10:1', '2', '11:0', 'no'],
  ]);
});

test('a one-way street that leads nowhere is not connected, a loop is', () => {
  const net = (tags: string) =>
    buildGraph(
      parseOpl(
        opl(square, [
          [10, 'highway=residential,oneway=yes', [1, 2, 3, 4, 1]],
          [11, `highway=residential${tags}`, [2, 5]],
        ]),
      ),
    );
  assert.equal(connected(net('')), 1);
  const share = connected(net(',oneway=yes'));
  assert.ok(Math.abs(share - 0.8) < 0.01, `share ${share}`);
});

const road = (id: string, a: string, b: string, line: number[], more: Partial<Edge> = {}): Edge => ({
  id,
  a,
  b,
  line,
  kind: 'primary',
  drive: true,
  lanes: [2, 2],
  width: 14,
  speed: 70,
  bridge: false,
  tunnel: false,
  layer: 0,
  ...more,
});

for (const [name, more, sign] of [
  ['a bridge clears the road under it and the approaches climb to it', { bridge: true, layer: 1 }, 1],
  ['a tunnel passes under the road above it', { tunnel: true, layer: -1 }, -1],
] as const)
  test(name, () => {
    const ground = () => 10;
    const { roads, crossings } = lift(
      [
        road('w:0', 'a', 'b', [-200, 0, -20, 0]),
        road('o:0', 'b', 'c', [-20, 0, 20, 0], more),
        road('e:0', 'c', 'd', [20, 0, 200, 0]),
        road('s:0', 'n', 's', [0, -100, 0, 100]),
      ],
      ground,
    );
    assert.equal(crossings.length, 1);
    assert.ok(
      sign * gap(roads, sign > 0 ? crossings[0] : { ...crossings[0] }) * (sign > 0 ? 1 : -1) >= CLEARANCE - 1e-6,
    );
    for (const r of roads)
      for (let i = 1; i < r.y.length; i++) {
        const d = Math.hypot(r.line[2 * i] - r.line[2 * i - 2], r.line[2 * i + 1] - r.line[2 * i - 1]);
        assert.ok(Math.abs(r.y[i] - r.y[i - 1]) <= GRADE * d + 0.02, `${r.id} is too steep`);
      }
    assert.equal(roads[0].y[0], 10);
    assert.equal(roads[2].y.at(-1), 10);
    assert.ok(roads[3].y.every((v) => v === 10));
    assert.equal(roads[0].y.at(-1), roads[1].y[0]);
  });

test('a footbridge climbs by stairs and leaves the streets where they are', () => {
  const walk: Partial<Edge> = { kind: 'footway', drive: false, lanes: [0, 0], width: 2 };
  const { roads, crossings } = lift(
    [
      road('s:0', 'p', 'q', [-40, -50, -40, 0]),
      road('s:1', 'q', 'r', [-40, 0, -40, 50]),
      road('up:0', 'q', 'b', [-40, 0, -10, 0], walk),
      road('deck:0', 'b', 'c', [-10, 0, 10, 0], { ...walk, bridge: true, layer: 1 }),
      road('down:0', 'c', 'd', [10, 0, 40, 0], walk),
      road('under:0', 'n', 's', [0, -50, 0, 50]),
    ],
    () => 0,
  );
  assert.ok(gap(roads, crossings[0]) >= CLEARANCE - 1e-6);
  assert.ok([...roads[0].y, ...roads[1].y, ...roads[5].y].every((v) => v === 0));
  assert.equal(roads[2].y[0], 0);
});

test('a bridge over a dip spans straight from end to end', () => {
  const { roads } = lift(
    [
      road('w:0', 'a', 'b', [-100, 0, -40, 0]),
      road('o:0', 'b', 'c', [-40, 0, 40, 0], { bridge: true, layer: 1 }),
      road('e:0', 'c', 'd', [40, 0, 100, 0]),
    ],
    (x) => (Math.abs(x) < 30 ? 2 : 10),
  );
  assert.ok(roads[1].y.every((v) => v === 10));
});

test('long segments get points every few metres', () => {
  const line = densify([0, 0, 30, 0, 30, 4]);
  assert.deepEqual(line, [0, 0, 7.5, 0, 15, 0, 22.5, 0, 30, 0, 30, 4]);
});
