import assert from 'node:assert/strict';
import test from 'node:test';
import { toCyrillic, toOldLatin } from '../src/script.ts';

test('old Latin: the four new letters and s followed by h', () => {
  assert.equal(toOldLatin('Toşkent, Çilonzor, özbek, ğişt'), 'Toshkent, Chilonzor, oʻzbek, gʻisht');
  assert.equal(toOldLatin('ishoq'), 'isʼhoq');
  assert.equal(toOldLatin('Ishoq'), 'Isʼhoq');
});

test('old Latin: capitals follow the word', () => {
  assert.equal(toOldLatin('Şahar ŞAHAR Ö'), 'Shahar SHAHAR Oʻ');
  assert.equal(toOldLatin('BEŞ Beş Ğ'), 'BESH Besh Gʻ');
});

test('Cyrillic: letters, pairs and e', () => {
  assert.equal(toCyrillic('Toşkent özbek ğişt qöl hovli'), 'Тошкент ўзбек ғишт қўл ҳовли');
  assert.equal(toCyrillic('yangi yomon yulduz yer yöl'), 'янги ёмон юлдуз ер йўл');
  assert.equal(toCyrillic('eşik keldi poema, ishoq'), 'эшик келди поэма, исҳоқ');
  assert.equal(toCyrillic('maʼno YAXŞI Yoz'), 'маъно ЯХШИ Ёз');
  assert.equal(toCyrillic('km/soat 25'), 'км/соат 25');
});

test('Cyrillic: loanwords that spelling rules cannot derive', () => {
  assert.equal(toCyrillic('Sentyabr, sentyabrda'), 'Сентябрь, сентябрда');
  assert.equal(toCyrillic('avtomobil avtomobilni'), 'автомобиль автомобилни');
  assert.equal(toCyrillic('kompyuter sirk'), 'компьютер цирк');
  // "ts" is not ц in native words
  assert.equal(toCyrillic('ketsa'), 'кетса');
});
