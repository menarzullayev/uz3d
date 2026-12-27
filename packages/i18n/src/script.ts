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
// Borrowed words whose Cyrillic spelling (ь, ъ, ц, йо) cannot be derived. Add a word when a text first needs it.
const LOANS = `
  yanvar:январь fevral:февраль aprel:апрель iyun:июнь iyul:июль sentyabr:сентябрь oktyabr:октябрь noyabr:ноябрь
  dekabr:декабрь avtomobil:автомобиль panel:панель model:модель modelyer:модельер parol:пароль profil:профиль
  rol:роль rul:руль pedal:педаль detal:деталь mebel:мебель bulvar:бульвар asfalt:асфальт film:фильм
  festival:фестиваль albom:альбом kalkulyator:калькулятор kompyuter:компьютер kuryer:курьер premyera:премьера
  interyer:интерьер karyera:карьера vyetnam:вьетнам konyak:коньяк medalyon:медальон batalyon:батальон
  bulyon:бульон budjet:бюджет obyekt:объект obyektiv:объектив subyekt:субъект sirk:цирк sement:цемент sex:цех
  sentner:центнер dotsent:доцент litsey:лицей pitsa:пицца militsiya:милиция stansiya:станция aksiya:акция
  konsert:концерт rayon:район mikrorayon:микрорайон mayor:майор reestr:реестр kvitansiya:квитанция
  konferensiya:конференция funksiya:функция seksiya:секция litsenziya:лицензия
`
  .trim()
  .split(/\s+/)
  .map((pair) => pair.split(':') as [string, string]);
// Endings a borrowed word may carry. Anything else after the stem means another word: sirk (цирк), sirka (сирка).
const ENDINGS =
  /^(?:lar|ni|ning|ga|da|dan|dagi|gaça|day|dek|ça|çi|lik|li|siz|si|i|im|ing|imiz|ingiz|m|ng|miz|ngiz|mi)*$/;

function word(latin: string): string {
  // Uzbek has neither C nor W: a word with one is a name such as "Click" or "WiFi". The game's own name stays too.
  if (/[cw]/i.test(latin) || latin.startsWith('UzLife')) return latin;
  const lower = latin.toLowerCase();
  let out = '';
  let from = 0;
  const loan = LOANS.find(([stem]) => lower.startsWith(stem) && ENDINGS.test(lower.slice(stem.length)));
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
    // "tsiya" is always ция: информация, квитанция
    if (lower.startsWith('tsiya', i)) {
      to = 'ц';
      i++;
    } else if (low === 'y' && AFTER_Y[lower[i + 1]]) {
      to = AFTER_Y[lower[i + 1]];
      i++;
    } else if (low === 'e') to = i === 0 || 'aeiouö'.includes(lower[i - 1]) ? 'э' : 'е';
    out += to === undefined ? c : isUpper(c) ? to.toUpperCase() : to;
  }
  return out;
}

export function toCyrillic(text: string): string {
  // an apostrophe typed between letters is the tutuq belgisi
  return text.replace(/(?<=\p{L})['‘’](?=\p{L})/gu, 'ʼ').replace(/[\p{L}ʼ]+/gu, word);
}

const PLAIN: Record<string, string> = { sh: 's', ch: 'c', қ: 'к', ғ: 'г', ҳ: 'х' };

/** Letters without their marks (Ş and Sh as S, Ö as O) and no apostrophes, so that any way of typing finds a name. */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase('uz')
    .normalize('NFD')
    .replace(/[\p{M}ʻʼ'‘’`]/gu, '')
    .replace(/sh|ch|[қғҳ]/g, (c) => PLAIN[c]);
