/** Where the files are and how the Docker tools are called. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../tools/home.mjs';
import type { Source } from './sources.ts';

export const project = path.join(import.meta.dirname, '..');
export const assets = assetsDir() as string;
export const sources = path.join(assets, 'source', 'city');

/** The frozen file of a source; the list in sources.json says which one it is. */
export function sourceFile(name: string): string {
  const list: Source[] = JSON.parse(fs.readFileSync(path.join(project, 'sources.json'), 'utf8'));
  const source = list.find((s) => s.name === name);
  if (!source) throw new Error(`no source "${name}" in sources.json`);
  const file = path.join(sources, source.file);
  if (!fs.existsSync(file) || fs.statSync(file).size !== source.bytes)
    throw new Error(`${file} is missing or not the frozen one: pnpm --filter @uz3d/pipeline-city sources`);
  return source.file;
}

let built = false;
/** Runs a command in the map tools image: the sources at /src, `out` at /out, the scripts of gdal/ at /gdal. */
export function docker(out: string, command: string[]) {
  const stdio = ['ignore', 'inherit', 'inherit'] as const;
  if (!built)
    execFileSync('docker', ['build', '-q', '-t', 'uz3d-map-tools', project], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  built = true;
  // On Linux the result must belong to the caller, not to root.
  const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid?.()}`] : [];
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      ...user,
      '--name',
      `uz3d-map-${process.pid}`,
      '-v',
      `${sources}:/src:ro`,
      '-v',
      `${out}:/out`,
      '-v',
      `${path.join(project, 'gdal')}:/gdal:ro`,
      'uz3d-map-tools',
      ...command,
    ],
    { stdio: [...stdio] },
  );
}
