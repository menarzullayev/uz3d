import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { createGzip } from 'node:zlib';
import type { Connect } from 'vite';
import { defineConfig } from 'vite';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../tools/home.mjs';

const TYPES: Record<string, string> = {
  '.bin': 'application/octet-stream',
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
  // The city's lists are long and shrink to a quarter; models and pictures are compressed already.
  if (['.bin', '.json'].includes(path.extname(file)) && `${req.headers['accept-encoding']}`.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    pipeline(fs.createReadStream(file), createGzip(), res, () => {});
  } else pipeline(fs.createReadStream(file), res, () => {}); // closes the file when the browser gives up half way
};

/** Every team works on its own port. */
const port = Number(process.env.UZ3D_PORT ?? 4400);
const page = (name: string) => path.join(import.meta.dirname, `${name}.html`);
export default defineConfig({
  base: './',
  // the commit of the build, so that a report of a fault says which code it was (deploy/server.sh)
  define: { __RELEASE__: JSON.stringify(process.env.UZ3D_RELEASE || 'dev') },
  plugins: [
    {
      // The public address is not written in the repository: the build is given it (VITE_SITE). Without it the link
      // picture is relative and the page names no address of its own.
      name: 'site-address',
      transformIndexHtml: {
        order: 'pre',
        handler(html: string) {
          const site = process.env.VITE_SITE?.replace(/\/$/, '');
          return site
            ? html.replaceAll('%VITE_SITE%', site)
            : html.replace(/\s*<meta property="og:url"[^>]*>/, '').replaceAll('%VITE_SITE%', '.');
        },
      },
    },
    {
      name: 'assets',
      configureServer: (s) => void s.middlewares.use('/assets', assets),
      configurePreviewServer: (s) => void s.middlewares.use('/assets', assets),
    },
    {
      // The physics engine carries its binary as text inside the script: a third more to download, and a phone has to
      // unpack it before it may start. The package holds the same binary as a file, which is compiled while it arrives.
      name: 'physics-binary',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
        if (!/rapier3d[^/]*-compat\/dist\/rapier\.mjs/.test(id.replaceAll('\\', '/'))) return;
        const parts = code.split(/\w+\.toByteArray\("[\w+/=]{99999,}"\)\.buffer/);
        if (parts.length !== 2) this.error('rapier carries its binary in another way now: look at physics-binary');
        return { code: parts.join("new URL('./rapier_wasm3d_bg.wasm', import.meta.url)"), map: null };
      },
    },
  ],
  build: {
    target: 'es2023',
    // not linked from the scripts: `staging.mjs faults` reads them to say where in the source a fault was. They are
    // served like any file: the repository is public, so they tell nobody anything new
    sourcemap: 'hidden',
    assetsDir: 'code',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: ['index', 'garage', 'bench'].map(page) },
  },
  server: { host: '127.0.0.1', port, strictPort: true },
  preview: { host: '127.0.0.1', port: port + 1, strictPort: true },
});
