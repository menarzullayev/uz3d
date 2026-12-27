// Movement as the server checks it: claimed heights against the ground, and an honest drive over a bad line.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { writeInput } from '@uz3d/core';
import { cityGround } from '../src/ground.ts';
import { startServer } from '../src/server.ts';
import { World } from '../src/world.ts';
import { connect, until } from './client.ts';

const assets = mkdtempSync(path.join(tmpdir(), 'uz3d-ground-'));
after(() => rmSync(assets, { recursive: true, force: true }));
mkdirSync(path.join(assets, 'city', 'test-1', 'logic'), { recursive: true });
writeFileSync(
  path.join(assets, 'city', 'manifest.json'),
  JSON.stringify({
    format: 1,
    version: 'test-1',
    created: '2027-01-01T00:00:00Z',
    sources: [],
    layers: {},
    // 0/9_9 is listed but its file is missing.
    logic: ['0/0_0', '0/9_9'],
  }),
);
// a slope: 100 m at the western side of the tile, 116 m at the eastern
writeFileSync(
  path.join(assets, 'city', 'test-1', 'logic', '0_0.json'),
  JSON.stringify({ heights: Array.from({ length: 289 }, (_, i) => 100 + (i % 17)) }),
);

test('the ground is read from the tiles of the city', () => {
  const ground = cityGround(assets);
  assert.equal(ground(0, 50), 100);
  assert.equal(ground(136, 200), 108.5);
  assert.equal(ground(-10, 0), undefined, 'no tile there');
  assert.equal(ground(9 * 256 + 1, 9 * 256 + 1), undefined, 'its file cannot be read');
});

const input = (seq: number, x: number, y: number, z: number) => ({ seq, gas: 1, steer: 0, flags: 0, x, y, z, yaw: 0 });

test('nobody flies over the city or hides under it; one who is off already may come back', () => {
  const world = new World(() => 100);
  const b = world.add(0, 100.8, 0, 0);
  assert.ok(world.apply(b, input(1, 0, 110, 1), 1000), 'on a bridge');
  assert.ok(!world.apply(b, input(2, 0, 117, 1), 2000), 'above it');
  assert.ok(!world.apply(b, input(3, 0, 83, 1), 3000), 'under the city');
  assert.equal(b.refused, 2);
  b.y = 150; // an old place under a new city
  assert.ok(!world.apply(b, input(4, 1, 150, 1), 4000), 'no farther off, nor along');
  assert.ok(world.apply(b, input(5, 0, 120, 1), 5000), 'towards the ground');
  // where the ground is not known nothing is held against a height
  const free = new World(() => undefined);
  assert.ok(free.apply(free.add(0, 0, 0, 0), input(1, 0, 60, 0), 2000));
});

/**
 * A line with 100 ms there and back on which one piece in fifty is lost: TCP sends it again 300 ms later, and what came
 * after it waits.
 */
function badLine(to: number) {
  const carry = (from: net.Socket, into: net.Socket) => {
    // counted each way by itself: with one count for both, the lost ones would always go the same way
    let pieces = 0;
    let free = 0;
    // one after another whatever the timers do: a byte stream in another order is another stream
    let sent = Promise.resolve();
    from.on('data', (piece) => {
      const now = performance.now();
      free = Math.max(free, now + 50 + (++pieces % 50 === 10 ? 300 : 0));
      const due = sleep(free - now);
      sent = sent.then(async () => {
        await due;
        if (into.writable) into.write(piece);
      });
    });
    from.on('close', () => into.destroy());
    from.on('error', () => into.destroy());
  };
  const line = net.createServer((near) => {
    const far = net.connect(to, '127.0.0.1');
    carry(near, far);
    carry(far, near);
  });
  return new Promise<{ port: number; close(): void }>((ok) =>
    line.listen(0, '127.0.0.1', () =>
      ok({ port: (line.address() as net.AddressInfo).port, close: () => line.close() }),
    ),
  );
}

test('the fastest car over 100 ms and 2% loss is never put back; a jump over the same line is', async () => {
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 2,
    city: 'test',
    spawn: [0, 0.6, 0, 0],
    ground: () => 0,
  });
  const line = await badLine(server.port);
  const c = await connect(line.port);
  c.hello();
  const welcome = await c.welcome();
  const body = server.world.bodies.get((welcome as { id: number }).id)!;
  // 200 km/h for five seconds, 15 claims a second
  const [SPEED, STEP] = [200 / 3.6, 1000 / 15];
  const from = performance.now();
  let seq = 0;
  let z = 0;
  while (seq < 75) {
    await new Promise((r) => setTimeout(r, from + (seq + 1) * STEP - performance.now()));
    z = (SPEED * (performance.now() - from)) / 1000;
    c.ws.send(writeInput(input(++seq, 0, 0.6, z)));
  }
  await until(() => body.ack === seq, 'the last claim has arrived');
  assert.equal(body.refused, 0);
  assert.ok(Math.abs(body.z - z) < 0.02, `${body.z} for ${z}`);
  c.ws.send(writeInput(input(++seq, 0, 0.6, z + 400)));
  c.ws.send(writeInput(input(++seq, 0, 30, z)));
  await until(() => body.ack === seq, 'both cheats have arrived');
  assert.equal(body.refused, 2);
  c.ws.close();
  line.close();
  await server.stop();
});
