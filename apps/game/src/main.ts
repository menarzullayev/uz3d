import { startServer } from './server.ts';

const number = (name: string, fallback: number) => {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} must be a whole number`);
  return v;
};
const server = await startServer({
  host: process.env.GAME_HOST ?? '127.0.0.1',
  port: number('GAME_PORT', 4500),
  maxPlayers: number('GAME_MAX_PLAYERS', 600),
  city: process.env.GAME_CITY ?? 'prototype',
  spawn: [0, 0.6, 0],
});
console.log(`game server on port ${server.port}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => server.stop());
