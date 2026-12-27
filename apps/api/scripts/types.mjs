// Writes src/db.gen.ts from the database at TEST_DATABASE_URL; `--check` only compares. Run with `pnpm db:types`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const api = path.join(import.meta.dirname, '..');
const root = path.join(api, '../..');
const file = path.join(api, 'src/db.gen.ts');
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is not set');

const bin = (from, request) => createRequire(path.join(from, 'package.json')).resolve(request);
const node = (args, options) =>
  execFileSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...options });
const codegen = path.join(path.dirname(bin(api, 'kysely-codegen/package.json')), 'dist/cli/bin.js');
const raw = node([
  codegen,
  ...['--dialect', 'postgres', '--url', url, '--print', '--log-level', 'error'],
  // the schemas the API works with; add one here when a feature needs it
  ...['--include-pattern', '{public.schema_migration,core.*,iam.*,game.*,social.*,pay.*,ops.*,biz.mxik_code}'],
]);
const last = fs
  .readdirSync(path.join(root, 'db/migrations'))
  .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
  .sort()
  .at(-1)
  .slice(0, -4);
const text = node([bin(root, '@biomejs/biome/bin/biome'), 'format', '--stdin-file-path=apps/api/src/db.gen.ts'], {
  cwd: root,
  input: `${raw}\n/** The migration these types were made from. */\nexport const SCHEMA = '${last}';\n`,
});

if (!process.argv.includes('--check')) fs.writeFileSync(file, text);
else if (fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== text)
  throw new Error('src/db.gen.ts is out of date: pnpm --filter @uz3d/api db:types');
