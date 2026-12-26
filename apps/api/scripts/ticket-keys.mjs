// node scripts/ticket-keys.mjs <api env file> <game env file>: adds a new ticket key pair, the private half to the
// API's file only, so a broken-into game server cannot make tickets. The keys are never printed.
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [api, game] = process.argv.slice(2);
if (!api || !game || path.resolve(api) === path.resolve(game))
  throw new Error('usage: node scripts/ticket-keys.mjs <api env file> <game env file>');
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
for (const file of [api, game])
  if (/^TICKET_(PRIVATE|PUBLIC)_KEY=/m.test(read(file))) throw new Error(`${file} already has ticket keys`);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const add = (file, name, key, type) => {
  const old = read(file);
  const line = `${name}=${key.export({ format: 'der', type }).toString('base64')}\n`;
  fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}${line}`, { mode: 0o600 });
};
add(api, 'TICKET_PRIVATE_KEY', privateKey, 'pkcs8');
add(game, 'TICKET_PUBLIC_KEY', publicKey, 'spki');
console.log(`ticket keys added to ${api} and ${game}`);
