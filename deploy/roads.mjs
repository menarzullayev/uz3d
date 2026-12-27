// The road graph (build/city) goes to the test server with the assets: without it the game server runs the prototype,
// with no traffic and no check of claimed heights.
//   docker logs --since <its start> uz3d-game 2>&1 | node deploy/roads.mjs      exit 1 when something is missing
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FILES = ['build/city/roads.json', 'build/city/roads.bin'];

/**
 * What to send of the graph under `root`; `theirs` is what sha256sum said over there. Both files when either differs:
 * the server reads roads.bin only when it is not older than roads.json, so one sent alone could be passed over.
 */
export function roadsToSend(root, theirs) {
  const here = FILES.filter((f) => fs.existsSync(path.join(root, f)));
  const sum = (f) =>
    createHash('sha256')
      .update(fs.readFileSync(path.join(root, f)))
      .digest('hex');
  return here.every((f) => theirs.includes(`${sum(f)}  ${f}`)) ? [] : here;
}

/** What a server that runs on the whole city has not said, or has said and should not have. */
export function unmet(log) {
  return [
    !/^city: whole$/m.test(log) && 'the game server does not run the whole city: is build/city/roads.json there?',
    !/bus lines: [1-9]\d* from/.test(log) && 'no real bus lines',
    /claimed heights are not checked|^heights: /m.test(log) && 'claimed heights are not checked',
  ].filter(Boolean);
}

if (process.argv[1] === import.meta.filename) {
  const log = fs.readFileSync(0, 'utf8');
  for (const line of log.split('\n'))
    if (/^(city|roads|traffic|heights): |bus lines|claimed/.test(line)) console.log(line);
  const wrong = unmet(log);
  for (const w of wrong) console.error(w);
  process.exit(wrong.length ? 1 : 0);
}
