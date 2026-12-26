// node scripts/ticket-keys.mjs <env file>: adds a new ticket key pair to the file. The keys are never printed.
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('usage: node scripts/ticket-keys.mjs <env file>');
const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
if (/^TICKET_(PRIVATE|PUBLIC)_KEY=/m.test(old)) throw new Error(`${file} already has ticket keys`);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const line = (name, key, type) => `${name}=${key.export({ format: 'der', type }).toString('base64')}\n`;
fs.appendFileSync(
  file,
  `${old && !old.endsWith('\n') ? '\n' : ''}${line('TICKET_PRIVATE_KEY', privateKey, 'pkcs8')}${line('TICKET_PUBLIC_KEY', publicKey, 'spki')}`,
  { mode: 0o600 },
);
console.log(`ticket keys added to ${file}`);
