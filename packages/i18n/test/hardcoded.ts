// Finds text a player would see that is written into code instead of packages/i18n.
import uz from '../src/messages/uz.ts';

const WORD = /\p{L}{2}/u;
/** Letters no English identifier has: Uzbek in either Latin alphabet, or Cyrillic. */
const LOCAL = /[ÖöĞğŞşÇçʻʼ‘]|\p{Script=Cyrillic}/u;
const COMMENT_OR_STRING = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
/** Just before a literal: the places of the DOM that show their value. */
const SHOWN =
  /(?:\.(?:textContent|innerText|innerHTML|title|alt|placeholder|ariaLabel)\s*=|setAttribute\(\s*['"](?:title|alt|placeholder|aria-label)['"]\s*,)\s*$/;

export function inCode(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(COMMENT_OR_STRING)) {
    if (m[0].startsWith('/')) continue;
    const body = m[0].slice(1, -1).replace(/\$\{[^}]*\}/g, '');
    if (LOCAL.test(body) || (WORD.test(body) && SHOWN.test(source.slice(0, m.index)))) found.push(body);
  }
  // JSX text
  for (const m of source.matchAll(/>([^<>{}=;()'"`]+)<\//g)) if (WORD.test(m[1])) found.push(m[1].trim());
  return found;
}

const ATTRIBUTES = { title: 'data-i18n-title', 'aria-label': 'data-i18n-label', alt: 'data-i18n-alt' };

export function inHtml(source: string): string[] {
  const found: string[] = [];
  const body = source.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/g, '');
  for (const [, , attrs, after] of body.matchAll(/<(\/?[a-z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>([^<]*)/gi)) {
    const value = (name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
    const text = after.trim();
    const key = value('data-i18n');
    // Text in a keyed element is what shows before the script runs: it must be the Uzbek source.
    if (WORD.test(text) && (!key || (uz as Record<string, string>)[key] !== text)) found.push(text);
    for (const [name, keyed] of Object.entries(ATTRIBUTES)) {
      const v = value(name);
      const k = value(keyed);
      if (v && WORD.test(v) && (!k || (uz as Record<string, string>)[k] !== v)) found.push(v);
    }
  }
  return found;
}
