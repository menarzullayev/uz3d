// Stops keys, private paths, addresses and heavy files from reaching the public repository.
//   node tools/secrets.mjs                 every file git would publish now
//   node tools/secrets.mjs --staged        what is about to be committed
//   node tools/secrets.mjs --range a..b    every version in these commits, messages and author addresses too
//   node tools/secrets.mjs --self-test
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './home.mjs';

const LIMIT = 1_000_000;
const RULES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['github token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['anthropic or openai key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/],
  ['google key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['telegram bot token', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['key in an assignment', /(token|secret|password|passwd|api_?key)["']?\s*[:=]\s*["'][A-Za-z0-9+/_-]{16,}["']/i],
  ['key in an env line', /^[A-Z0-9_]*(TOKEN|SECRET|PASSWORD|KEY)[A-Z0-9_]*=[^\s$<{]{8,}/m],
  ['login inside an address', /[a-z]+:\/\/[^/\s:@'"`$]+:(?!postgres@)[^/\s:@'"`$]+@/],
  ['personal folder', /\b[A-Za-z]:[\\/]+(Users|projects)\b|\/(home|Users|c\/Users)\/(?!runner\b)[a-z]\w+/],
  [
    'private network address',
    /\b(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/,
  ],
  ['e-mail', /\b[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com|example\.(com|org))[A-Za-z0-9-]+\.[a-z]{2,}\b/],
];
const git = (...a) => execFileSync('git', a, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });

function rules() {
  const f = path.join(home(), '.maxfiy'); // one expression per line, kept out of the repository because the words themselves are private
  if (!fs.existsSync(f)) return RULES;
  const own = fs
    .readFileSync(f, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#'));
  return [...RULES, ...own.map((l) => ['private word', new RegExp(l, 'i')])];
}
function scan(name, data, list) {
  const out = [];
  if (data.length > LIMIT)
    out.push(`${name}: ${(data.length / 1e6).toFixed(1)} MB, heavy files stay outside the repository`);
  if (/(^|\/)\.env(\.|$)/.test(name) && !name.endsWith('.env.example')) out.push(`${name}: environment file`);
  if (data.subarray(0, 8000).includes(0)) return out;
  const text = data.toString('utf8');
  for (const [what, re] of list) {
    const m = re.exec(`${name}\n${text}`);
    if (m)
      out.push(
        `${name}:${Math.max(1, text.slice(0, Math.max(0, m.index - name.length - 1)).split('\n').length)}: ${what}`,
      );
  }
  return out;
}
function run(args) {
  const list = rules();
  const found = new Set();
  let count = 0;
  const add = (name, data) => {
    count++;
    for (const f of scan(name, data, list)) found.add(f);
  };
  if (args[0] === '--range') {
    const commits = git('rev-list', ...args.slice(1))
      .toString()
      .split('\n')
      .filter(Boolean);
    for (const c of commits) {
      add(`commit ${c.slice(0, 9)}`, git('show', '-s', '--format=%an%n%ae%n%cn%n%ce%n%B', c));
      const names = git(
        'diff-tree',
        '--root',
        '--no-commit-id',
        '-r',
        '-m',
        '--diff-filter=ACMR',
        '--name-only',
        '-z',
        c,
      )
        .toString()
        .split('\0');
      for (const n of new Set(names.filter(Boolean))) add(n, git('show', `${c}:${n}`));
    }
  } else {
    const staged = args[0] === '--staged';
    const names = staged
      ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
      : git('ls-files', '-co', '--exclude-standard', '-z');
    for (const n of names.toString().split('\0').filter(Boolean)) {
      if (staged) add(n, git('show', `:${n}`));
      else if (fs.existsSync(n) && fs.statSync(n).isFile()) add(n, fs.readFileSync(n));
    }
  }
  for (const f of found) console.error(f);
  console.log(`secrets: ${count} checked, ${found.size} found`);
  process.exitCode = found.size ? 1 : 0;
}
function selfTest() {
  const j = (...p) => p.join(''); // samples are glued here so that this file does not trip itself
  const bad = [
    j('gh', 'p_', 'a'.repeat(36)),
    j('-----BEGIN RSA PRIV', 'ATE KEY-----'),
    j('123456789', ':', 'A'.repeat(35)),
    j('AK', 'IA', 'ABCDEFGHIJKLMNOP'),
    j('to', 'ken = "', 'x1'.repeat(10), '"'),
    j('SKETCHFAB_API_TO', 'KEN=', 'ab'.repeat(16)),
    j('C:', '\\Users\\someone\\x'),
    j('D:', '/projects/x'),
    j('/ho', 'me/someone/x'),
    j('192.', '168.1.20'),
    j('10.', '20.30.40'),
    j('me', '@', 'mail.ru'),
    j('postgres:/', '/bob:hunter22', '@', 'db/x'),
  ];
  const good = [
    'const token = process.env.TOKEN;',
    'version 10.2.1',
    'postgres://postgres:postgres@127.0.0.1:5432/uz3d',
    'TOKEN=<sizning kalitingiz>',
    'TOKEN=${{ secrets.X }}',
    '/home/runner/work',
    'someone@users.noreply.github.com',
    'keys: 1.5.10.20',
  ];
  for (const b of bad) if (!scan('a.txt', Buffer.from(`x\n${b}`), RULES).length) throw new Error(`missed: ${b}`);
  for (const g of good) {
    const r = scan('a.txt', Buffer.from(g), RULES);
    if (r.length) throw new Error(`false alarm: ${g} -> ${r}`);
  }
  if (!scan('a.bin', Buffer.alloc(LIMIT + 1), RULES).length || !scan('apps/.env', Buffer.from('x'), RULES).length)
    throw new Error('size or env rule');
  if (
    !scan('a.txt', Buffer.from('l1\nl2\nAKIAABCDEFGHIJKLMNOP'.replace('AKIA', j('AK', 'IA'))), RULES)[0].startsWith(
      'a.txt:3',
    )
  )
    throw new Error('line number');
  console.log(`secrets self-test: ${bad.length + 2} caught, ${good.length} left alone`);
}
if (process.argv[2] === '--self-test') selfTest();
else run(process.argv.slice(2));
