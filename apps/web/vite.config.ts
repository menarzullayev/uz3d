import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import type { Connect } from 'vite';
import { defineConfig } from 'vite';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../tools/home.mjs';

const TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.ktx2': 'image/ktx2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.webp': 'image/webp',
};
let root: string | undefined; // asked once: finding it starts git, half a second on Windows
/** Heavy files live outside the repository; in development they are served from there under /assets. */
const assets: Connect.NextHandleFunction = (req, res, next) => {
  const url = decodeURIComponent((req.url ?? '').split('?')[0]);
  root ??= assetsDir() as string;
  const file = path.resolve(root, `.${path.posix.normalize(url)}`);
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(root + path.sep) || !fs.existsSync(file)) return next();
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  pipeline(fs.createReadStream(file), res, () => {}); // closes the file when the browser gives up half way
};

/** Every team works on its own port. */
const port = Number(process.env.UZ3D_PORT ?? 4400);
const page = (name: string) => path.join(import.meta.dirname, `${name}.html`);
export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'assets',
      configureServer: (s) => void s.middlewares.use('/assets', assets),
      configurePreviewServer: (s) => void s.middlewares.use('/assets', assets),
    },
  ],
  build: {
    target: 'es2023',
    assetsDir: 'code',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: ['index', 'garage', 'bench'].map(page) },
  },
  server: { host: '127.0.0.1', port, strictPort: true },
  preview: { host: '127.0.0.1', port: port + 1, strictPort: true },
});
