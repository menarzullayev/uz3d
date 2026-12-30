// Writes assets/registry/{car,bus}-*.json from cars.json and the built fleet: the files of every quality tier with their
// size, hash and triangle count, and where the model came from. build.sh runs it after every build.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assetsDir } from '../../tools/home.mjs';
import { fleetFile, heroFile } from './model.mjs';

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const SPEC = read(path.join(import.meta.dirname, 'cars.json'));
const OUT = path.join(import.meta.dirname, '../../assets/registry');
const fleet = read(path.join(assetsDir(), 'cars', fleetFile('vehicles.json')));

function file(name) {
  const data = fs.readFileSync(path.join(assetsDir(), 'cars', name));
  const entry = { path: `cars/${name}`, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  if (!name.endsWith('.glb')) return entry;
  const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
  const corners = gltf.meshes.flatMap((m) => m.primitives).reduce((n, p) => n + gltf.accessors[p.indices].count, 0);
  return { ...entry, triangles: corners / 3 };
}
const write = (code, entry) =>
  fs.writeFileSync(path.join(OUT, `${code}.json`), `${JSON.stringify({ code, kind: 'vehicle', ...entry }, null, 2)}\n`);

fs.mkdirSync(OUT, { recursive: true });
for (const [key, spec] of Object.entries(SPEC)) {
  const info = fleet[key];
  const fine = [file(heroFile('high', key, spec))];
  write(`${spec.bus ? 'bus' : 'car'}-${key}`, {
    name: { uz: spec.name },
    files: { low: [file(heroFile('low', key, spec))], mid: fine, high: fine },
    size: [info.length, info.width, info.height],
    source: [SPEC[spec.from ?? key].source],
  });
}
const street = (plates) => ['fleet.glb', 'fleet-far.glb', 'vehicles.json', plates].map((name) => file(fleetFile(name)));
const fine = street('plates-4096.ktx2');
write('car-fleet', {
  name: { uz: 'Köçadagi maşinalar parki' },
  files: { low: street('plates-2048.ktx2'), mid: fine, high: fine },
  source: Object.values(SPEC).flatMap((s) => s.source ?? []),
});
console.log(`registry: ${Object.keys(SPEC).length + 1} entries`);
