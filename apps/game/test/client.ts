// A real WebSocket client for the login tests.
import { PROTOCOL, readSlow, type SlowFromServer, slowFromServer, writeSlow } from '@uz3d/core';

export async function connect(port: number, headers?: Record<string, string>) {
  // Node's WebSocket takes headers as a second argument, which browser types do not know.
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers } as unknown as string[]);
  ws.binaryType = 'arraybuffer';
  const slow: SlowFromServer[] = [];
  ws.addEventListener('message', (e) => {
    const m = readSlow(slowFromServer, e.data);
    if (m) slow.push(m);
  });
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  const say = (m: Parameters<typeof writeSlow>[0]) => ws.send(writeSlow(m));
  return {
    ws,
    slow,
    say,
    hello: (token?: string) => say({ type: 'hello', protocol: PROTOCOL, token }),
    welcome: () => until(() => slow.find((m) => m.type === 'welcome'), 'welcome'),
    error: (code: string) => until(() => slow.find((m) => m.type === 'error' && m.code === code), `error ${code}`),
  };
}

export async function until<T>(f: () => T | undefined | false, what: string, ms = 3000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`waited too long: ${what}`);
}
