import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOpl } from '../src/opl.ts';
import { chain, transit } from '../src/transit.ts';

test('the ways of a route are joined whichever way round they are mapped', () => {
  assert.deepEqual(
    chain([
      [2, 1],
      [2, 3],
      [4, 3],
    ]),
    [1, 2, 3, 4],
  );
  assert.equal(
    chain([
      [1, 2],
      [3, 4],
    ]),
    undefined,
  );
  assert.equal(chain([]), undefined);
});

test('a roundabout is taken the way it runs, as far as the way that leaves it', () => {
  const round = [2, 5, 6, 7, 2];
  assert.deepEqual(chain([[1, 2], round, [6, 8]]), [1, 2, 5, 6, 8]);
  assert.deepEqual(chain([[1, 2], round, [8, 5]]), [1, 2, 5, 8]);
  assert.deepEqual(chain([round, [6, 8]]), [6, 8]);
  assert.equal(chain([[1, 9], round]), undefined);
});

test('routes are written with their stops in order, and broken ones are counted', () => {
  const osm = parseOpl(
    [
      'n1 T x69.2797 y41.3111',
      'n2 T x69.2807 y41.3111',
      'n3 T x69.2817 y41.3111',
      'n4 Thighway=bus_stop,name=Choʻpon%20%ota x69.2800 y41.3112',
      'n5 Tpublic_transport=stop_position,name=Qipçok%20%(eski) x69.2810 y41.3111',
      'w1 Thighway=primary Nn1,n2',
      'w2 Thighway=primary Nn3,n2',
      'r1 Ttype=route,route=bus,ref=7,name=A%20%-%20%B Mn4@platform,w1@,w2@',
      'r2 Ttype=route,route=bus,ref=8 Mw1@,w9@',
      'r3 Ttype=route,route=bus,ref=9 Mn4@platform',
      'r4 Ttype=route,route=subway,ref=M1,colour=#ff0000 Mn5@stop,w1@',
      'r5 Ttype=route,route=subway,ref=M1 Mw2@',
    ].join('\n'),
  );
  const { file, dropped } = transit(osm);
  assert.deepEqual(dropped, { missing: 1, broken: 1 });
  assert.deepEqual(
    file.stops.map((s) => [s.id, s.name]),
    [['n4', 'Çöpon ota']],
  );
  assert.equal(file.bus.length, 1);
  assert.deepEqual([file.bus[0].ref, file.bus[0].stops, file.bus[0].path.length], ['7', ['n4'], 4]);
  assert.ok(file.bus[0].path[0] < file.bus[0].path[2], 'eastwards, as the bus goes');
  assert.equal(file.metro.length, 1);
  assert.deepEqual([file.metro[0].colour, file.metro[0].stations.map((s) => s.name)], ['#ff0000', ['Qipçoq']]);
});
