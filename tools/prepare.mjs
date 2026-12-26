// Turns on the shared git hooks after `pnpm install`.
import { execFileSync } from 'node:child_process';

if (!process.env.CI) {
  try {
    execFileSync('git', ['config', 'core.hooksPath', 'tools/hooks'], { stdio: 'ignore' });
  } catch {} // a source archive without git
}
