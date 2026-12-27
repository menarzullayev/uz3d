import assert from 'node:assert/strict';
import { test } from 'node:test';
import { named, written } from '../src/names.ts';
import { streetName } from '../src/streets.ts';

const street = (name: string) => streetName(written(name));

const becomes = (cases: Record<string, string | undefined>) => {
  for (const [from, to] of Object.entries(cases)) assert.equal(street(from), to, from);
};

test('nothing unseen stays in a name, and one space between its words', () => {
  becomes({ 'Tarix \u200b ko‘chasi': 'Tarix köçasi', ' Zarkent  ko‘chasi ': 'Zarkent köçasi' });
});

test('a word for street in Russian or English is said in Uzbek, in its place', () => {
  becomes({
    'Muqimiy street': 'Muqimiy köçasi',
    'Kazina pereulok': 'Kazina tor köçasi',
    'prospekt Ramadan': 'Ramadon şoh köçasi',
    'ul.Daçnaya': 'Daçnaya köçasi',
    'Erkin tupik-5 köçasi': 'Erkin 5-berk köçasi',
    'Labzak 1-çi ötiş yöli': 'Labzak 1-ötiş köçasi',
    'ploşad Aktepe': 'Oqtepa maydoni',
    'Jastar köşesi': 'Jastar köçasi',
  });
});

test('misspelt endings', () => {
  becomes({
    'Obinazir köças': 'Obinazir köçasi',
    'Çilonzor koçasi': 'Çilonzor köçasi',
    'Bunyod köça': 'Bunyod köçasi',
    'Keles Yoli': 'Keles yöli köçasi',
    'Sag‘bon 11-çi o‘tish yo‘li 1-çi berk ko‘cha': 'Sağbon 11-ötiş 1-berk köçasi',
    'Bardavom 2-tor': 'Bardavom 2-tor köçasi',
    'Amir Temur shoh': 'Amir Temur şoh köçasi',
  });
});

test('a dead end in the middle of the name, and a small first letter', () => {
  becomes({
    'Duslik 1-çi tupik ko‘chasi': 'Duslik 1-berk köçasi',
    'Duslik 1-chi tupik ko‘cha': 'Duslik 1-berk köçasi',
    'Mirzo Golib 1-tupik ko‘chasi': 'Mirzo Golib 1-berk köçasi',
    'Xalqobod 2- tupik ko‘chasi': 'Xalqobod 2-berk köçasi',
    'Xujayli tupik ko‘chasi': 'Xujayli berk köçasi',
    'Beshkentskaya tupik 1-ko‘chasi': 'Beşkentskaya 1-berk köçasi',
    'iftixor 8-o‘tish ko‘chasi': 'Iftixor 8-ötiş köçasi',
    'yangi orol ko‘chasi': 'Yangi Orol köçasi',
  });
});

test('one street, one spelling', () => {
  const navoiy = ['A.Navoiy köçasi', 'Navoiy köçasi', 'Alisher Navoiy ko‘chasi'];
  assert.deepEqual([...new Set(navoiy.map(street))], ['Navoiy köçasi']);
  becomes({ 'OHANGARON ŞOSESSI': 'Ohangaron yöli', 'Çarvakskaya trassa': 'Çorvoq yöli' });
});

test('the square at the start is Amir Temur’s, not a slip of the finger', () => {
  becomes({ Srkver: 'Amir Temur xiyoboni' });
});

test('the list of places says it in every language', () => {
  const tags = { highway: 'primary', name: 'Srkver', 'name:ru': 'Сквер', 'name:en': 'Square' };
  const geometry = {
    type: 'LineString',
    coordinates: [
      [69.28, 41.31],
      [69.281, 41.31],
    ],
  };
  const place = named(JSON.stringify({ properties: tags, geometry }));
  assert.deepEqual(
    [place?.name, place?.ru, place?.en],
    ['Amir Temur xiyoboni', 'Сквер Амира Темура', 'Amir Temur Square'],
  );
});

test('better no name than a number, a remark or a road number', () => {
  const gone = [
    '5',
    'most',
    'M39',
    'V Taşkent',
    'hostel karadeniz',
    'mestnaya doroga dlya vixoda iz lesa',
    'Gruzovaya razbitaya doroga',
    '"MEXNAT GRUP" zavod',
    'berk köça',
    '3-ryad',
  ];
  for (const name of gone) assert.equal(street(name), undefined, name);
  becomes({ 'Zavod köçasi': 'Zavod köçasi', 'Mostobud köçasi': 'Mostobud köçasi' });
});
