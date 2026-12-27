// A game server with saving only, for the test to kill.
import { ticketIdentify } from '../../src/identify.ts';
import { saveFeature } from '../../src/save/index.ts';
import { startServer } from '../../src/server.ts';
import { checkingKey } from '../../src/ticket.ts';

const [url, file, key] = process.argv.slice(2);
const server = await startServer({
  host: '127.0.0.1',
  port: 0,
  maxPlayers: 5,
  city: 't',
  spawn: [0, 0, 0, 0],
  identify: ticketIdentify(checkingKey(key)),
  features: [saveFeature({ url, file, everySeconds: 0.2 })],
});
console.log(server.port);
