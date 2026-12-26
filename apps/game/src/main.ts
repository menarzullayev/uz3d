import { startServer } from './server.ts';
import { checkingKey } from './ticket.ts';

const number = (name: string, fallback: number) => {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} must be a whole number`);
  return v;
};
const key = process.env.TICKET_PUBLIC_KEY;
const anonymous = process.argv.includes('--anonymous');
if (!key && !anonymous)
  throw new Error('TICKET_PUBLIC_KEY is not set, so nobody could log in. For local work start with --anonymous.');
const server = await startServer({
  ticketKey: key ? checkingKey(key) : undefined,
  anonymous,
  host: process.env.GAME_HOST ?? '127.0.0.1',
  port: number('GAME_PORT', 4500),
  maxPlayers: number('GAME_MAX_PLAYERS', 600),
  city: process.env.GAME_CITY ?? 'prototype',
  spawn: [0, 0.6, 0],
});
console.log(`game server on port ${server.port}${anonymous ? ', ANONYMOUS players are let in' : ''}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => server.stop());
