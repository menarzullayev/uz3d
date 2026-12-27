// The part of ICU MessageFormat the game needs: {name}, {n, plural, ...} with # inside, and `literal` text.

export type Params = Record<string, string | number>;

const TOKEN = /`([^`]*)`|\{(\w+)(?:\s*,\s*plural\s*,((?:\s*(?:=\d+|\w+)\s*\{(?:[^{}]|\{\w+\})*\})+)\s*)?\}/g;
const BRANCH = /(=\d+|\w+)\s*\{((?:[^{}]|\{\w+\})*)\}/g;

/**
 * Numbers are grouped by thousands: pass a year or a code as a string.
 * @param convert applied to the text of the template only: never to parameters or `literals`.
 * @param count the number that "#" stands for inside a plural branch.
 */
export function format(
  template: string,
  params: Params,
  locale: string,
  convert: (s: string) => string = (s) => s,
  count?: number,
): string {
  // Chrome formats 'uz' like English. Russian writes numbers exactly as Uzbek does.
  const number = new Intl.NumberFormat(locale === 'uz' ? 'ru' : locale, { maximumFractionDigits: 2 });
  const text = (s: string) => (count === undefined ? convert(s) : s.split('#').map(convert).join(number.format(count)));
  let out = '';
  let end = 0;
  for (const m of template.matchAll(TOKEN)) {
    out += text(template.slice(end, m.index));
    end = m.index + m[0].length;
    const [, literal, name, forms] = m;
    if (literal !== undefined) {
      out += literal;
      continue;
    }
    if (!Object.hasOwn(params, name)) throw new Error(`missing parameter "${name}"`);
    const value = params[name];
    if (forms === undefined) {
      out += typeof value === 'number' ? number.format(value) : value;
      continue;
    }
    const branches = new Map([...forms.matchAll(BRANCH)].map((b) => [b[1], b[2]]));
    const n = Number(value);
    const branch =
      branches.get(`=${n}`) ?? branches.get(new Intl.PluralRules(locale).select(Math.abs(n))) ?? branches.get('other');
    if (branch === undefined) throw new Error(`plural "${name}" has no "other" form`);
    out += format(branch, params, locale, convert, n);
  }
  return out + text(template.slice(end));
}
