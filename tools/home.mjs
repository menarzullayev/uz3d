// The main project folder, also from inside a worktree. Private files (.env, notes, assets) live there, not in the repository.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function home() {
  if (process.env.UZ3D_HOME) return path.resolve(process.env.UZ3D_HOME);
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }).trim();
  return path.dirname(common);
}
/** Heavy binaries: models, textures, sounds, city tiles. */
export const assetsDir = () => path.resolve(process.env.UZ3D_ASSETS ?? path.join(home(), 'aktivlar'));
