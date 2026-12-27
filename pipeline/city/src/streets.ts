/**
 * One spelling for each street, and no name for what is no name. For the names of streets only, after `written`:
 * the tiles, places.json and the names taken from house addresses go through it.
 */

/** Characters nobody sees, typed into the map with the name. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/** In this order. */
const RULES: [RegExp, string | ((...found: string[]) => string)][] = [
  [/ ?\(dublyor\)/iu, ''],
  [/(?<!\p{L})(\p{Lu})[.,](?=\p{Lu}\p{Ll})/gu, '$1. '],
  [/(?<=[ -])(?:Tor|Berk)(?= )/g, (word) => word.toLowerCase()],
  [/ k[öou]ç?asi, (?=\d)/iu, ' '],
  [/(?<!\p{L})\p{Lu}{5,}(?!\p{L})/gu, (word) => word[0] + word.slice(1).toLowerCase()],
  // Misspelt endings, first: the rules below look for the word spelt right.
  [/(?<=\p{L}{3})köçasi$/iu, ' köçasi'],
  [/ [kq][ʼ']?[öou][ʼ']?ç(?:a|asi|aci|as|si)\.?$/iu, ' köçasi'],
  // The word for street, in Russian or English, before the name or after it.
  [/^(?:ulitsa |uliza |ul\. ?)(.+)$/iu, '$1 köçasi'],
  [/ (?:ulitsa|uliza|ul\.?|street|str\.?)$/iu, ' köçasi'],
  [/^(?:pereulok|proyezd) (.+)$/iu, '$1 tor köçasi'],
  [/ (?:pereulok|proyezd)$/iu, ' tor köçasi'],
  [/^(?:prospekt|prospect) (.+)$/iu, '$1 şoh köçasi'],
  [/ (?:prospekt|prospect)$/iu, ' şoh köçasi'],
  [/ tupik[- ]?(\d+)(?:[- ]köçasi)?$/iu, ' $1-berk köçasi'],
  [/(\d+)-? ?(?:çi|inçi)?[- ]tupik(?: köçasi)?$/iu, '$1-berk köçasi'],
  [/^tupik (.+)$/iu, '$1 berk köçasi'],
  [/ tupik(?: köçasi)?$/iu, ' berk köçasi'],
  [/^(?:ploşad|ploshad) (.+)$/iu, '$1 maydoni'],
  [/ (?:ploşad|ploshad)$/iu, ' maydoni'],
  [/(\d+)-(?:çi|inçi) (?=(?:berk|tor) k)/iu, '$1-'],
  // A passage is called one way.
  [/(\d+)[- ]?(?:çi|inçi)?[- ]ötiş (?:y[öou][ʼ']?li|köçasi)$/iu, '$1-ötiş köçasi'],
  [/(\d+)-(?:çi|inçi) ötiş(?: yöli)? (?=\d)/iu, '$1-ötiş '],
  // A lane or a dead end with its number after the word for street, or with no such word at all.
  [/^(.+) köçasi (\d+)[- ]?(tor|berk)\.?$/iu, '$1 $2-$3 köçasi'],
  [/(\d+)[- ](tor|berk)\.?$/iu, '$1-$2 köçasi'],
  [/^(\d+) tor (.+)$/iu, '$2 $1-tor köçasi'],
  [/^(\d+)-proyezd (.+)$/iu, '$2 $1-tor köçasi'],
  [/ proyezd (\d+)-köçasi$/iu, ' $1-tor köçasi'],
  [/(\d+)-?(?:st|nd|rd|th|y)? passage$/iu, '$1-tor köçasi'],
  [/(\d+)-?y tupik.*$/iu, '$1-berk köçasi'],
  [/ dead end$/iu, ' berk köçasi'],
  [/ avenue$/iu, ' şoh köçasi'],
  [/ (?:ulsa|köşesi|köşasi)$/iu, ' köçasi'],
  [/^ulisi (.+)$/iu, '$1 köçasi'],
  [/ şoss?e(?:ssi)?$/iu, ' yöli'],
  [/^(?:alleya paradov|alley of parades)$/iu, 'Paradlar xiyoboni'],
  [/ y[öou][ʼ']?li$/iu, ' yöli'],
  [/ şo[hx](?: köçasi)?$/iu, ' şoh köçasi'],
  [/^(.+) \(\1\)$/u, '$1'],
  [/Amir Timur/giu, 'Amir Temur'],
  [/^\p{Ll}/u, (first) => first.toUpperCase()],
  // One great street, written three ways.
  [/^(?:A\. |Ali[şs]h?er )Navoi[y]?(?= )/iu, 'Navoiy'],
];

/** Road numbers, directions and remarks of whoever drew the way: better no name than these. */
const NONE =
  /^[^\p{L}]*$|^\p{Lu}-?\d+\p{L}?$|^\d+-?ryad$|^(?:povorot|razvorot|street|alleya|trotuar|shortcut|yölak|yöli|maydoni|(?:(?:berk|tor|şoh) )?köçasi)$|^V [TtÇç]|(?<!\p{L})(?:doroga|hostel|vixoda?|zayezd|vyezd|parkovka|stoyanka|embassy|development)(?!\p{L})|(?<!\p{L})(?:zavod|most)$|lestnis/iu;

/** Read one by one off the trunk, primary and secondary roads. */
const HAND: Record<string, string> = {
  Srkver: 'Amir Temur xiyoboni',
  'Abilay Xana köçasi': 'Abilayxana köçasi',
  'Aerovokzalnaya maydoni': 'Aerovokzal maydoni',
  'Aktepe maydoni': 'Oqtepa maydoni',
  'Sapyornaya maydoni': 'Sapyor maydoni',
  'Sarikulskaya maydoni': 'Sariköl maydoni',
  'Alimkent köçasi': 'Olimkent köçasi',
  'Arnasayskaya köçasi': 'Arnasoy köçasi',
  'Beşagaç köçasi': 'Beşyoğoç köçasi',
  'Beşkayrogoç köçasi': 'Beşqayroğoç köçasi',
  'Bobura köçasi': 'Bobur köçasi',
  'Bogişamol köçasi': 'Boğişamol köçasi',
  'Buyuk Ipak yöli': 'Buyuk Ipak yöli köçasi',
  'Buyuk Ipak Yöli köçasi': 'Buyuk Ipak yöli köçasi',
  'Çarogon köçasi': 'Çaroğon köçasi',
  'Çarvaksaya trassa': 'Çorvoq yöli',
  'Çarvakskaya trassa': 'Çorvoq yöli',
  'Çinar köçasi': 'Çinor köçasi',
  'Çöponota Köçasi': 'Çöponota köçasi',
  'Dexkonabad köçasi': 'Dehqonobod köçasi',
  'Djurdjani köçasi': 'Jurjoniy köçasi',
  'Dombrabad köçasi': 'Dömbirobod köçasi',
  'Dombrobod köçasi': 'Dömbirobod köçasi',
  'Durbeka köçasi': 'Durbek köçasi',
  'Faziltepa köçasi': 'Foziltepa köçasi',
  'Fidoylllar köçasi': 'Fidoyilar köçasi',
  'Gavxar köçasi': 'Gavhar köçasi',
  'Gayrati köçasi': 'Ğayratiy köçasi',
  'Geydar Aliev köçasi': 'Haydar Aliyev köçasi',
  'Husan Boyqaro köçasi': 'Husayn Boyqaro köçasi',
  'Jar-Arik köçasi': 'Jarariq köçasi',
  'Katta Kanʼi köçasi': 'Katta Qaʼni köçasi',
  'Keles yöli': 'Keles yöli köçasi',
  'Pamyati i Poçestey maydoni': 'Xotira va Qadrlash maydoni',
  'Keles Yöli köçasi': 'Keles yöli köçasi',
  'Keles Yöli 5-ötiş köçasi': 'Keles yöli 5-ötiş köçasi',
  'Kelesskaya köçasi': 'Keles köçasi',
  'Kipçak köçasi': 'Qipçoq köçasi',
  'Kudukboşi köçasi': 'Quduqboşi köçasi',
  'Maxamat Urozboeva': 'Maxamat Urozboeva köçasi',
  'Mirzo Tursunzade köçasi': 'Mirzo Tursunzoda köçasi',
  'Moykurgan köçasi': 'Moyqörğon köçasi',
  'Nugmanova köçasi': 'Nuğmonov köçasi',
  'Ohangaron Şosessi': 'Ohangaron yöli',
  'Ohangaron şossesi': 'Ohangaron yöli',
  'Oqqurğon 1-ötiş köçasi': 'Oqqörğon 1-ötiş köçasi',
  'Parkent-Yangibazar': 'Parkent – Yangibozor yöli',
  'Porlok köçasi': 'Porloq köçasi',
  'Presidential Road': 'Prezident yöli',
  'Presidential track': 'Prezident yöli',
  'Ramadan şoh köçasi': 'Ramadon şoh köçasi',
  'Rayxon köçasi': 'Rayhon köçasi',
  'Şifobaxş suvlar': 'Şifobaxş suvlar köçasi',
  'Şoxjaxon köçasi': 'Şohjahon köçasi',
  'Şukur Burkhanov köçasi': 'Şukur Burxonov köçasi',
  'Sokrata köçasi': 'Suqrot köçasi',
  'Taşkent-Keles': 'Toşkent – Keles yöli',
  'Temiryuluvçilar tor köçasi': 'Temiryölçilar tor köçasi',
  'Uç qahramon köçasi': 'Uç Qahramon köçasi',
  'Universitetskaya köçasi': 'Universitet köçasi',
  'Usta-Olim köçasi': 'Usta Olim köçasi',
  'Xanabad köçasi': 'Xonobod köçasi',
  'Yangi orol köçasi': 'Yangi Orol köçasi',
  'Yangi sirğali köçasi': 'Yangi Sirğali köçasi',
  'Yaxʼyo Gulomov köçasi': 'Yahyo Ğulomov köçasi',
  'Yukori Korakamiş köçasi': 'Yuqori Qoraqamiş köçasi',
  'Yunus Ota köçasi': 'Yunusota köçasi',
  'Zulfiyakhonim köçasi': 'Zulfiyaxonim köçasi',
};

/** The Russian and English of a street named by hand, where the mapped ones say only "square". */
export const TOLD: Record<string, { ru: string; en: string }> = {
  'Amir Temur xiyoboni': { ru: 'Сквер Амира Темура', en: 'Amir Temur Square' },
};

/** `spelt` is a name as `written` gives it. */
export function streetName(spelt: string): string | undefined {
  let out = spelt.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  for (const [found, instead] of RULES) out = out.replace(found, instead as string).trim();
  if (NONE.test(out)) return;
  return HAND[out] ?? out;
}
