// The Uzbek source is written in the 2026 alphabet (Ö Ğ Ş Ç); the current Latin and Cyrillic are made from it.

const isUpper = (c = '') => c !== c.toLowerCase();
const isLetter = (c = '') => /\p{L}/u.test(c);

const OLD: Record<string, string> = { ö: 'oʻ', ğ: 'gʻ', ş: 'sh', ç: 'ch' };

export function toOldLatin(text: string): string {
  return text.replace(/[öğşç]|(?<=s)h/gi, (c, i: number) => {
    const to = OLD[c.toLowerCase()];
    // "s" followed by "h" is two sounds; without the mark it would read as "ş"
    if (!to) return `ʼ${c}`;
    if (!isUpper(c)) return to;
    // Ş is "SH" inside capitals and "Sh" at the start of a word
    const next = text[i + 1];
    const shout = isLetter(next) ? isUpper(next) : isUpper(text[i - 1]);
    return to[0].toUpperCase() + (shout ? to.slice(1).toUpperCase() : to.slice(1));
  });
}

const LETTERS: Record<string, string> = Object.fromEntries(
  'aа bб dд fф gг hҳ iи jж kк lл mм nн oо pп qқ rр sс tт uу vв xх yй zз öў ğғ şш çч ʼъ'
    .split(' ')
    .map((p) => [p[0], p.slice(1)]),
);
const AFTER_Y: Record<string, string> = { a: 'я', o: 'ё', u: 'ю', e: 'е' };
// Borrowed words whose Cyrillic spelling (ь, ъ, ц) cannot be derived. Add a word when a text first needs it.
const LOANS: [string, string][] = Object.entries({
  yanvar: 'январь',
  fevral: 'февраль',
  aprel: 'апрель',
  iyun: 'июнь',
  iyul: 'июль',
  sentyabr: 'сентябрь',
  oktyabr: 'октябрь',
  noyabr: 'ноябрь',
  dekabr: 'декабрь',
  avtomobil: 'автомобиль',
  panel: 'панель',
  model: 'модель',
  kompyuter: 'компьютер',
  obyekt: 'объект',
  sirk: 'цирк',
  militsiya: 'милиция',
  stansiya: 'станция',
  aksiya: 'акция',
  konsert: 'концерт',
});

function word(latin: string): string {
  const lower = latin.toLowerCase();
  let out = '';
  let from = 0;
  const loan = LOANS.find(([stem]) => lower.startsWith(stem));
  if (loan) {
    const [stem, cyrillic] = loan;
    from = stem.length;
    // the soft sign falls away before an ending: сентябрь, сентябрда
    const bare = from < latin.length ? cyrillic.replace(/ь$/, '') : cyrillic;
    out = !isUpper(latin[0])
      ? bare
      : latin.length > 1 && latin === latin.toUpperCase()
        ? bare.toUpperCase()
        : bare[0].toUpperCase() + bare.slice(1);
  }
  for (let i = from; i < latin.length; i++) {
    const c = latin[i];
    const low = lower[i];
    let to = LETTERS[low];
    if (low === 'y' && AFTER_Y[lower[i + 1]]) {
      to = AFTER_Y[lower[i + 1]];
      i++;
    } else if (low === 'e') to = i === 0 || 'aeiouö'.includes(lower[i - 1]) ? 'э' : 'е';
    out += to === undefined ? c : isUpper(c) ? to.toUpperCase() : to;
  }
  return out;
}

export function toCyrillic(text: string): string {
  return text.replace(/[\p{L}ʼ]+/gu, word);
}
