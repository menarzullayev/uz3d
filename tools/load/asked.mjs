// Which of the game's own source files asked for each file a page fetched: the stack the browser noted at the request,
// read through the build's source maps.
import fs from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';

/** `cdp` is the page's session, listened to before the page loads; `built` is the folder of the build. */
export async function asking(cdp, built) {
  const asked = new Map();
  const maps = new Map();
  const source = ({ url, lineNumber, columnNumber }) => {
    const name = url && new URL(url).pathname;
    if (!name?.startsWith('/code/')) return;
    if (!maps.has(name)) {
      const file = path.join(built, `${name}.map`);
      maps.set(name, fs.existsSync(file) ? new SourceMap(JSON.parse(fs.readFileSync(file, 'utf8'))) : undefined);
    }
    const from = maps.get(name)?.findEntry(lineNumber, columnNumber).originalSource ?? '';
    if (from.includes('node_modules')) return;
    const [, pack, file] = /(?:packages\/(\w+)\/)?src\/(.*)$/.exec(from) ?? [];
    return file && (pack ? `${pack}:${file}` : file);
  };
  cdp.on('Network.requestWillBeSent', ({ request, initiator }) => {
    const { pathname } = new URL(request.url);
    if (asked.has(pathname)) return;
    const seen = new Set();
    // the stack at the call, then those of what awaited it
    for (let stack = initiator.stack; stack; stack = stack.parent)
      for (const frame of stack.callFrames) {
        const file = source(frame);
        if (file) seen.add(file);
      }
    asked.set(pathname, seen.size ? [...seen] : [`(${initiator.type})`]);
  });
  await cdp.send('Network.enable');
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.setAsyncCallStackDepth', { maxDepth: 32 });
  return asked;
}
