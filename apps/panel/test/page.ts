// A page for React to draw on, and vite to turn the .tsx into what node runs.
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

export async function open() {
  const page = new Window({ url: 'http://localhost/panel/?lang=en' });
  for (const name of ['window', 'document', 'location', 'localStorage', 'navigator', 'HTMLElement'] as const)
    Object.defineProperty(globalThis, name, { value: name === 'window' ? page : page[name], configurable: true });
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    addEventListener: page.addEventListener.bind(page),
  });
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  return { page, vite };
}
