// The voices of the people one can speak to (apps/web/src/people/talk.ts): every line they say, in Uzbek.
// Usage: NAVOIY=<folder> NAVOIY_PYTHON=<python of the model> node pipeline/people/voices.ts
// Writes the mp3 files into the assets folder and the registry entry person-voice. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { said, type VOICED, voiceFile } from '../../apps/web/src/people/talk.ts';
import uz from '../../packages/i18n/src/messages/uz.ts';
import { toOldLatin } from '../../packages/i18n/src/script.ts';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../tools/home.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const assets = assetsDir() as string;
const source = path.join(assets, 'source', 'people', 'voice');
mkdirSync(source, { recursive: true });
mkdirSync(path.join(assets, 'people', 'voice'), { recursive: true });

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
/** A line is made again only when its words have changed. */
const todo = said().filter(
  (key) =>
    !existsSync(path.join(source, `${key}.wav`)) || read(path.join(source, `${key}.txt`)) !== toOldLatin(uz[key]),
);
if (todo.length) {
  const lines = path.join(source, 'lines.tsv');
  writeFileSync(lines, todo.map((key) => `${key}\t${toOldLatin(uz[key])}\n`).join(''));
  const python = process.env.NAVOIY_PYTHON;
  if (!python || !process.env.NAVOIY) throw new Error('set NAVOIY and NAVOIY_PYTHON: see the top of this file');
  execFileSync('python', ['tools/gpu.py', 'life: voices', '--', python, 'pipeline/people/voices.py', lines, source], {
    cwd: root,
    stdio: 'inherit',
    // The model takes 5.3 GB at its highest, more than the queue asks for by itself.
    env: { UZ3D_NEED_GB: '6', ...process.env },
  });
}

// One model and one sample voice: they are told apart by depth (the formants move with the pitch, as between a
// bigger man and a smaller one). The length of a line stays.
const DEPTH: Record<(typeof VOICED)[number], number> = { keeper: 1, baker: 0.9, guest: 1.1, cook: 0.94 };

const files = said().map((key) => {
  const depth = DEPTH[key.split('.')[1] as keyof typeof DEPTH];
  const file = voiceFile(key);
  const out = path.join(assets, file);
  // Speech only: one channel, the same loudness for every line.
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-i', path.join(source, `${key}.wav`)],
    ...['-af', `asetrate=${Math.round(24000 * depth)},aresample=24000,atempo=${1 / depth},loudnorm=I=-18:TP=-1.5`],
    ...['-ac', '1', '-ar', '24000', '-b:a', '48k', out],
  ]);
  const bytes = readFileSync(out);
  return { path: file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
});

const entry = {
  code: 'person-voice',
  kind: 'voice',
  name: { uz: 'Suhbatdoşlar ovozi', ru: 'Голоса собеседников', en: 'Voices of the people one talks to' },
  files: { low: files, mid: files, high: files },
  source: [
    {
      title: 'Lison Navoiy TTS',
      author: 'Aisha',
      url: 'https://huggingface.co/aisha-org/navoiy-tts',
      date: '2026-12-27',
    },
    {
      title: 'CosyVoice sample voice cross_lingual_prompt.wav',
      author: 'FunAudioLLM',
      url: 'https://github.com/FunAudioLLM/CosyVoice',
      date: '2026-12-27',
    },
  ],
};
writeFileSync(path.join(root, 'assets', 'registry', 'person-voice.json'), `${JSON.stringify(entry, null, 2)}\n`);
console.log(`${files.length} voices, ${Math.round(files.reduce((n, f) => n + f.bytes, 0) / 1024)} KB`);
