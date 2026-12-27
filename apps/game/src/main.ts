import { findFeatures } from './feature.ts';
import { ticketIdentify } from './identify.ts';
import { startServer } from './server.ts';
import { checkingKey } from './ticket.ts';

const number = (name: string, fallback: number) => {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} must be a whole number`);
  return v;
};
const features = await findFeatures();
const adults = process.env.GAME_ADULTS_ONLY || '0';
// `true` or `yes` must not quietly open an 18+ server to everybody
if (adults !== '0' && adults !== '1') throw new Error('GAME_ADULTS_ONLY must be 0 or 1');
const key = process.env.TICKET_PUBLIC_KEY;
if (!key) console.warn('TICKET_PUBLIC_KEY is not set: login is off, everybody is a guest');
const server = await startServer({
  host: process.env.GAME_HOST ?? '127.0.0.1',
  port: number('GAME_PORT', 4500),
  maxPlayers: number('GAME_MAX_PLAYERS', 600),
  city: process.env.GAME_CITY ?? 'prototype',
  // The straightest street near Amir Temur square. The real start (last place, home) comes with accounts.
  spawn: [43.63, 0.7, -191.71, 2.9696],
  features,
  identify: key ? ticketIdentify(checkingKey(key)) : undefined,
  adultsOnly: adults === '1',
  addressHeader: process.env.GAME_ADDRESS_HEADER?.toLowerCase(),
});
console.log(`game server on port ${server.port}, features: ${features.map((f) => f.name).join(', ') || 'none'}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void server.stop().then(() => process.exit(0)));
