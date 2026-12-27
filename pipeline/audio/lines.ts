// The 20 sentences every voice model reads, taken from the game's own texts and spelled as the models learnt them.
// Usage: node pipeline/audio/lines.ts lines.tsv
// It writes the file itself: a shell redirect in Windows PowerShell would write another encoding.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import uz from '../../packages/i18n/src/messages/uz.ts';
import { toOldLatin } from '../../packages/i18n/src/script.ts';

export const KEYS = [
  'story.amir-temur',
  'story.temurid-museum',
  'story.chimes',
  'story.history-museum',
  'story.navoi-theatre',
  'story.romanov-palace',
  'story.courage-monument',
  'story.tv-tower',
  'story.minor-mosque',
  'story.chorsu-bazaar',
  'story.sheikhantaur',
  'story.gate-kokand',
  'place.kukeldash',
  'place.gate-chigatoy',
  'play.taxi.accepted',
  'play.taxi.picked_up',
  'play.taxi.too-late',
  'play.delivery.broken',
  'play.warm.2',
  'play.warm.1',
] as const;

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10 };

/** A model reads "XIV asr" as letters. Written "14-asr", its own text normaliser spells the number out. */
export const centuries = (text: string) =>
  text.replace(/\b([IVX]+) asr/g, (_, r: string) => {
    const n = [...r].reduce((sum, c, i) => sum + (ROMAN[c] < ROMAN[r[i + 1]] ? -ROMAN[c] : ROMAN[c]), 0);
    return `${n}-asr`;
  });

/** One line per sentence: its key, a length that nothing reads, and the words. */
export const lines = () => KEYS.map((key) => `${key}\t0\t${centuries(toOldLatin(uz[key]))}`);

if (import.meta.main) {
  assert.equal(centuries('XIV asrda, XIX asr, XVI asr'), '14-asrda, 19-asr, 16-asr');
  writeFileSync(process.argv[2], `${lines().join('\n')}\n`);
}
