// Writes the walk data of every place that can be entered, from the specs its models are built from:
//   node pipeline/assets/places.mjs
// A place is a hall (spec with `"part": "hall"`) and its street entrance (`<code>-kirish`).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSpecs } from './lib.mjs';

/** Every place as `assets/places/<code>.json` holds it. */
export async function places(specs = loadSpecs()) {
  const all = [];
  for (const [code, spec] of Object.entries(specs).filter(([, s]) => s.part === 'hall')) {
    const { place } = await import(`./make/${spec.make}.mjs`);
    const door = specs[`${code}-kirish`];
    all.push({
      code: code.replace(/^lm-/, ''),
      name: spec.name,
      models: { hall: code, street: `${code}-kirish` },
      ground: door.ground,
      ...place(spec, door),
    });
  }
  return all;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = path.join(import.meta.dirname, '../../assets/places');
  fs.mkdirSync(folder, { recursive: true });
  for (const p of await places()) {
    fs.writeFileSync(path.join(folder, `${p.code}.json`), `${JSON.stringify(p)}\n`);
    console.log(`${p.code}: ${p.decks.length / 9} floor triangles, ${p.walls.length} walls`);
  }
}
