// Builds the assets listed in specs/*.json. Source models are read from <assets>/, results go to <assets>/<kind>/<code>/
// and assets/registry/<code>.json.
//   node build.mjs              every asset
//   node build.mjs prop-bench   only these
import path from 'node:path';
import { assetsDir } from '../../tools/home.mjs';
import { buildAsset, loadSpecs } from './lib.mjs';

const specs = loadSpecs();
const codes = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(specs);
const out = { assets: assetsDir(), registry: path.join(import.meta.dirname, '../../assets/registry') };
const start = performance.now();
for (const [i, code] of codes.entries()) {
  let line;
  try {
    if (!specs[code]) throw new Error('not in specs/');
    const entry = await buildAsset(code, specs[code], out);
    line = `${code} ${Object.entries(entry.files)
      .map(([tier, list]) => `${tier} ${list.map((f) => f.triangles).join('/')}`)
      .join(', ')}`;
  } catch (e) {
    line = `${code} FAILED: ${e.message}`;
    process.exitCode = 1;
  }
  const spent = (performance.now() - start) / 1000;
  const left = (spent / (i + 1)) * (codes.length - i - 1);
  console.log(
    `Progress: ${i + 1}/${codes.length} (${(((i + 1) / codes.length) * 100).toFixed(1)}%) ${spent.toFixed(0)} s, ETA ${left.toFixed(0)} s | ${line}`,
  );
}
