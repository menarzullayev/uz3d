// The game for the check page (deploy/check), as a page of its own that keeps nothing: the check must not be the player
// whose phone this is. node deploy/alone.ts <built web folder> writes <folder>/check/game.html.
import fs from 'node:fs';
import path from 'node:path';

// Runs before the game: its storage is gone with the page, so the game makes a new guest, at the start of the city.
const SHIM = `<script>{ const kept = new Map(); Object.defineProperty(window, 'localStorage', { value: {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => kept.set(key, String(value)),
  removeItem: (key) => kept.delete(key),
} }); }</script>`;

export function alone(web: string) {
  const page = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  if (!page.includes('<head>')) throw new Error('the built page has no <head>: the check would use the phone’s player');
  fs.mkdirSync(path.join(web, 'check'), { recursive: true });
  // the files the page names by a relative path are still found from the root
  fs.writeFileSync(
    path.join(web, 'check/game.html'),
    page.replace('<head>', () => `<head><base href="/">${SHIM}`),
  );
}

if (import.meta.main) alone(process.argv[2]);
