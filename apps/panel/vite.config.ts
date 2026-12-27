import { defineConfig } from 'vite';

// Served beside the game under /panel/: the same origin, so the sign-in made in the game is the one used there.
const port = Number(process.env.UZ3D_PORT ?? 4400) + 2;
export default defineConfig({
  base: './',
  build: { target: 'es2023' },
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    // as the web server does in front of the built game
    proxy: {
      '/api': { target: 'http://127.0.0.1:4600', rewrite: (p) => p.slice(4) },
      '/health/game': { target: 'http://127.0.0.1:4500', rewrite: () => '/health' },
    },
  },
});
