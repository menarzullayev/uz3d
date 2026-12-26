import assert from 'node:assert/strict';
import test from 'node:test';
import { format } from '../src/format.ts';

const cars = '{n, plural, =0 {no cars} one {# car} few {# cars~} many {# cars!} other {# cars?}}';

test('parameters and numbers of each language', () => {
  assert.equal(format('{who}: {sum}', { who: 'Ali', sum: -1234567.5 }, 'uz'), 'Ali: -1\u00a0234\u00a0567,5');
  assert.equal(format('{sum}', { sum: 1234567.891 }, 'en'), '1,234,567.89');
});

test('plural categories', () => {
  const of = (n: number, lang: string) => format(cars, { n }, lang);
  assert.deepEqual(
    [0, 1, 2, 5, 11, 21, 22, 1.5].map((n) => of(n, 'ru')),
    ['no cars', '1 car', '2 cars~', '5 cars!', '11 cars!', '21 car', '22 cars~', '1,5 cars?'],
  );
  assert.deepEqual(
    [1, 2].map((n) => of(n, 'en')),
    ['1 car', '2 cars?'],
  );
});

test('parameters inside a plural branch', () => {
  const t = '{n, plural, one {# car of {who}} other {# cars of {who}}}';
  assert.equal(format(t, { n: 3, who: 'Ali' }, 'en'), '3 cars of Ali');
});

test('script conversion touches text only, never parameters or backtick literals', () => {
  const up = (s: string) => s.toUpperCase();
  const t = 'press `w a` to go, {who}: {n, plural, other {# times `x` more}}';
  assert.equal(format(t, { who: 'ali', n: 2 }, 'en', up), 'PRESS w a TO GO, ali: 2 TIMES x MORE');
});

test('missing parameter and missing other are errors', () => {
  assert.throws(() => format('{who}', {}, 'uz'), /who/);
  assert.throws(() => format('{n, plural, one {a}}', { n: 2 }, 'en'), /other/);
});

test('Uzbek numbers do not depend on the browser knowing Uzbek', (t) => {
  const Real = Intl.NumberFormat;
  // what Chrome does: an 'uz' formatter that writes numbers the English way
  class Chrome extends Real {
    constructor(locale: string, options?: Intl.NumberFormatOptions) {
      super(locale.startsWith('uz') ? 'en' : locale, options);
    }
  }
  t.mock.method(Intl, 'NumberFormat', Chrome);
  assert.equal(format('{n}', { n: 1254000.5 }, 'uz'), '1\u00a0254\u00a0000,5');
});
