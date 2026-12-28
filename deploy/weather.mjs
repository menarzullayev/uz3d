// Tashkent's weather for the game server, which has no way out. One fixed address is fetched on a timer; nothing the
// game asks for changes what is fetched or when. The answer is passed on as it came.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const SOURCE =
  'https://api.open-meteo.com/v1/forecast?latitude=41.31&longitude=69.28&current=weather_code,wind_speed_10m,visibility';
const MINUTE = 60_000;

export function weather({ get = fetch, now = Date.now } = {}) {
  let body;
  let at = Number.NEGATIVE_INFINITY;
  return {
    /** Once a minute: a fetch when the copy is ten minutes old, so that a failure is tried again soon. */
    async take() {
      if (now() - at < 10 * MINUTE) return;
      try {
        const r = await get(SOURCE, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
        const text = await r.text();
        if (!r.ok || text.length > 10_000) return;
        JSON.parse(text);
        body = text;
        at = now();
      } catch {} // the copy grows old, and is then no longer given out
    },
    /** The game takes what it gets as the weather of now, so an old copy is no answer. */
    answer(_, res) {
      if (now() - at > 30 * MINUTE) return res.writeHead(503).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(body);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const w = weather();
  w.take();
  setInterval(w.take, MINUTE);
  createServer(w.answer).listen(8080);
  process.on('SIGTERM', () => process.exit(0));
}
