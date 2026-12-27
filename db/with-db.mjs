// node db/with-db.mjs <command...>
// Runs the command with TEST_DATABASE_URL pointing at a fresh database built by the migrations, then removes it.
// A TEST_DATABASE_URL that is already set is used as it is. Needs Docker and Python.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('usage: node db/with-db.mjs <command...>');
const run = (env) =>
  spawnSync(command === 'node' ? process.execPath : command, args, { stdio: 'inherit', env }).status ?? 1;
if (process.env.TEST_DATABASE_URL) process.exit(run(process.env));

const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', ''], { stdio: 'ignore' }).status === 0);
if (!python) throw new Error('Python is needed to apply the migrations');
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// The worktree and a random part: whoever cleans up by name can tell their own containers from another team's.
const worktree = path.basename(path.join(import.meta.dirname, '..')).replaceAll(/[^a-zA-Z0-9_.-]/g, '');
const name = `uz3d-${worktree}-test-${randomBytes(4).toString('hex')}`;
const password = randomBytes(18).toString('base64url');
docker('build', '-q', '-t', 'uz3d-pg:18', import.meta.dirname);
process.on('SIGINT', () => {}); // the command gets it too; we stay to remove the container
// `timeout` ends and removes the container even when this script itself is killed.
docker(
  ...['run', '-d', '--rm', '--name', name, '--tmpfs', '/var/lib/postgresql:rw,size=1500m', '-p', '127.0.0.1::5432'],
  ...['-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_DB=uz3d', '--entrypoint', 'timeout', 'uz3d-pg:18'],
  ...['900', 'docker-entrypoint.sh', 'postgres', '-c', 'fsync=off'],
);
let code = 1;
try {
  const psql = ['exec', name, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'];
  for (let i = 0; spawnSync('docker', psql).status !== 0; i++) {
    if (i === 120) throw new Error('the database did not start in a minute');
    pause(500);
  }
  const migrate = spawnSync(
    python,
    [
      path.join(import.meta.dirname, 'migrate.py'),
      ...['up', '--', 'docker', 'exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'uz3d'],
    ],
    { encoding: 'utf8' },
  );
  if (migrate.status !== 0) throw new Error(`migrations failed:\n${migrate.stdout}${migrate.stderr}`);
  // the servers' own roles (migration 0014): the tests run each server as its role, as a deployment does
  const logins = `alter role uz3d_api login password '${password}'; alter role uz3d_game login password '${password}';`;
  execFileSync('docker', ['exec', '-i', name, 'psql', '-qv', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'uz3d'], {
    input: logins,
  });
  const port = docker('port', name, '5432/tcp').split('\n')[0].split(':').pop();
  const as = (user) => `postgres://${user}:${password}@127.0.0.1:${port}/uz3d`;
  code = run({
    ...process.env,
    TEST_DATABASE_URL: as('postgres'),
    TEST_API_DATABASE_URL: as('uz3d_api'),
    TEST_GAME_DATABASE_URL: as('uz3d_game'),
  });
} finally {
  spawnSync('docker', ['rm', '-f', '-v', name], { stdio: 'ignore' });
}
process.exit(code);
