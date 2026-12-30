// Who a person of the street is: body, clothing layers and colours. Pure and repeatable from a number.

/** A grown body, or a child's of about seven or eleven: pipeline/people/children.py builds those. */
export type Body = 'm' | 'f' | `${Child}${7 | 11}`;
export const BODIES: Body[] = ['m', 'f', 'boy7', 'boy11', 'girl7', 'girl11'];
/** kurtka: padded jacket, palto: long coat, kamzul: a woman's long waistcoat, telpak: fur hat, shapka: knitted cap,
 * nimcha: reflective work vest, xalat: white coat, apron: a trader's. */
/** What a musician plays, or the phone one films with: in the hands, of its own colour. */
export type Held = 'karnay' | 'surnay' | 'doira' | 'telefon';
export type Layer =
  | 'doppi'
  | 'chapan'
  | 'romol'
  | 'koylak'
  | 'kamzul'
  | 'kurtka'
  | 'palto'
  | 'telpak'
  | 'shapka'
  | 'nimcha'
  | 'xalat'
  | 'hood'
  | 'apron'
  | 'sumka'
  /** In the hand of the first scene's hero (hero.ts), not in the people file. */
  | 'smartfon'
  | Held
  | Pinafore;
/** A girl's knee-long skirt, and the front a school pinafore has over the blouse. */
type Pinafore = 'skirt' | 'bib';
/** The parts of a body mesh that take the person's own colour, in the order of the build script. */
export const REGIONS = ['skin', 'hair', 'top', 'bottom', 'shoes', 'thigh', 'shin'] as const;
/** The last two are only on children, whose shorts and bare legs are painted on them. */
type Limbs = 'thigh' | 'shin';
export type Colours = Record<Exclude<(typeof REGIONS)[number], Limbs>, number> & Partial<Record<Limbs, number>>;

export interface Look {
  body: Body;
  /** Clothing over the body. Every layer has one cloth colour. */
  layers: { name: Layer; colour: number }[];
  colours: Colours;
  scale: number;
  /** A grown-up's own clothes and hairstyle among those build.py makes ('', '_b', '_c'). */
  outfit?: string;
  hair?: string;
  /** A child: short legs, so for its speed it steps faster. */
  child?: boolean;
}

export const PALETTE = {
  skin: [0xf2cba4, 0xe6b48c, 0xd59e74, 0xf6d3b3],
  hair: [0x141211, 0x241a15, 0x3a2a1e],
  greyHair: [0xbab7b2, 0x8d8a86],
  // What is on top is light or of a middle tone for two in three: dark ones by the dozen read as one black crowd.
  shirt: [
    0xf1f0ea, 0x9fbbdc, 0xcdbb98, 0xc9c6bd, 0x9a9da1, 0x5b7fa6, 0xa9774f, 0x7f9a72, 0xd9d4c7, 0xc4753f, 0x6fa6a0,
    0x1f3050, 0x23252a, 0x7a2a31, 0x2f6150, 0x3d4a5c,
  ],
  trousers: [0x1b2436, 0x16181b, 0x55585d, 0x4a392b, 0x3c5a80, 0x8c7b60, 0x8a8d91, 0x6a87ad],
  shoes: [0x17171a, 0x4a3326, 0xe9e9ea],
  chapan: [
    0x25447c, 0x28603f, 0x6d242c, 0x55402c, 0x1d5c66, 0xb08d57, 0x5f8fb0, 0x9a8f7a, 0x7fa08a, 0xc0704a, 0xd2c3a0,
    0x8f9fc4,
  ],
  romol: [0xf2efe6, 0xe4d3a6, 0x2e7d80, 0xb4546a, 0x3a5a9a, 0x6e1f26, 0x5a7a4a],
  atlas: [0xc62f3c, 0xe0a12a, 0x1f8a5b, 0x2a55a8, 0x8a2f86],
  blouse: [
    0xf1f0ea, 0xffd98a, 0xc9546b, 0x58a0b8, 0xd08a3c, 0xd77a5a, 0x9ab8a0, 0xb7a58a, 0xaecbe8, 0xe6b8c2, 0xc9c6bd,
    0x2f8f7a, 0x6f4f8f, 0x23252a, 0x7a2a31, 0x2c3e70,
  ],
  kurtka: [
    0x1c1d21, 0x1f2c48, 0x6e1f26, 0x2f5d50, 0x8a6a4a, 0x75797f, 0x4a86c0, 0xb7a58a, 0xd8d5cc, 0x6f8f6a, 0xc4753f,
    0x8fa9c4,
  ],
  palto: [0x2b2b2e, 0x1f2c48, 0x6b2b3a, 0x5b4636, 0xa48a68, 0x8f8a80, 0xc7b8a0, 0xd9d2c3, 0x8a6a4a, 0x9aa3ad, 0xb5927a],
  sumka: [0x23252a, 0x2b4a8f, 0x9a2f2f, 0x8a6a45, 0xd8d2c4, 0x2f6a4a],
  kamzul: [0x23252a, 0x5a1f3a, 0x1f3a5f, 0x2f8f7a, 0x8a3f6a, 0xc0902a, 0x7f9a72, 0x8fa0c0, 0x4a86c0],
  telpak: [0x1a1714, 0x4a3524, 0x8c857c],
  shapka: [0x2b2b2e, 0x6e1f26, 0x1f2c48, 0x75797f, 0xb7a58a, 0x34689a, 0x7c4a7a, 0x4a5234],
  student: [0xf1f0ea, 0xd5e2f2, 0xe9e2cc, 0xcfe0d2, 0xf2dfe0, 0xdcdde2],
  nimcha: [0xff7a00, 0xd8e000],
  xalat: [0xf4f5f4],
  apron: [0x1b2436, 0x23252a, 0x28603f, 0x6d242c, 0xf2efe6],
  // Children's: T-shirts and summer dresses, the dark cloth of a school pinafore, trainers.
  tshirt: [0xd93f3f, 0x2f6fc4, 0x2f9e6a, 0xf2c230, 0xf1f0ea, 0xef7f36, 0x4fa6c9, 0xe9687f],
  uniform: [0x1b2436, 0x23252a, 0x3a1f2b],
  trainers: [0x9aa3b0, 0x1f3050, 0xc23b3b, 0x17171a],
};

/** Share of each kind of person on the street, per hundred. Each table sums to 100. */
const KINDS_WARM = [
  ['man', 37],
  ['man-doppi', 9],
  ['elder-man', 6],
  ['woman', 29],
  ['woman-atlas', 8],
  ['elder-woman', 6],
  ['worker', 3],
  ['doctor', 2],
] as const;
const KINDS_WINTER = [
  ['man', 8],
  ['man-doppi', 4],
  ['elder-man', 6],
  ['woman', 8],
  ['woman-atlas', 2],
  ['elder-woman', 6],
  ['man-winter', 33],
  ['woman-winter', 28],
  ['worker', 3],
  ['doctor', 2],
] as const;
export type Kind = (typeof KINDS_WINTER)[number][0];
/** Children are only where a scene puts them, with grown-ups: never among the passers-by, never a player's choice. */
export type Child = 'boy' | 'girl';
/** How the street is dressed: as usual, on a Friday at the time of the juma prayer, or on a holiday. */
export type Dress = 'usual' | 'juma' | 'feast';
type Shares = readonly (readonly [Kind, number])[];
const DRESS: Record<Exclude<Dress, 'usual'>, [warm: Shares, winter: Shares]> = {
  juma: [
    [
      ['man', 15],
      ['man-doppi', 35],
      ['elder-man', 20],
      ['woman', 20],
      ['woman-atlas', 5],
      ['elder-woman', 5],
    ],
    [
      ['man-winter', 25],
      ['man-doppi', 25],
      ['elder-man', 20],
      ['woman-winter', 22],
      ['elder-woman', 8],
    ],
  ],
  feast: [
    [
      ['man', 12],
      ['man-doppi', 28],
      ['elder-man', 14],
      ['woman', 12],
      ['woman-atlas', 24],
      ['elder-woman', 10],
    ],
    [
      ['man-winter', 25],
      ['man-doppi', 15],
      ['elder-man', 15],
      ['woman-winter', 22],
      ['woman-atlas', 10],
      ['elder-woman', 13],
    ],
  ],
};

/** Tashkent is UTC+5 all year. Winter is December, January and February there. */
export function isWinter(ms: number) {
  const month = new Date(ms + 5 * 3600_000).getUTCMonth();
  return month === 11 || month === 0 || month === 1;
}

/** The ready sets a new player comes in, one for their number: what build.py makes, in colours that go together. */
const SETS: { outfit: string; top: number; bottom: number; hair: string; extra?: 'hood' | 'doppi' }[] = [
  { outfit: '', top: 0x1f3050, bottom: 0x1b2436, hair: '' }, // a jacket and jeans
  { outfit: '_b', top: 0x9fbbdc, bottom: 0x2b3f63, hair: '_b' }, // a blue shirt
  { outfit: '_e', top: 0x66753f, bottom: 0x232a3a, hair: '', extra: 'hood' }, // an olive hoodie
  { outfit: '_d', top: 0xf1f0ea, bottom: 0x3c5a80, hair: '_b' }, // a white T-shirt
  { outfit: '_e', top: 0x2b2e36, bottom: 0x1c1d21, hair: '_b' }, // dark sportswear
  { outfit: '_e', top: 0x8c2f38, bottom: 0x2b3f63, hair: '', extra: 'hood' }, // a red hoodie
  { outfit: '_b', top: 0xf1f0ea, bottom: 0x2a2c31, hair: '' }, // a white shirt and dark trousers
  { outfit: '', top: 0x1f3050, bottom: 0x1b2436, hair: '_b', extra: 'doppi' }, // the jacket with a do'ppi
];

export function guestLook(id: number, winter = false): Look {
  const rnd = random(id);
  const pick = (list: number[]) => list[Math.floor(rnd() * list.length)];
  let set = SETS[id % SETS.length];
  if (winter && set.outfit === '_d') set = SETS[2]; // no short sleeves in winter
  const { outfit, top, bottom, hair, extra } = set;
  const colours = { skin: pick(PALETTE.skin), hair: pick(PALETTE.hair), top, bottom, shoes: PALETTE.shoes[0] };
  const layers: Look['layers'] = extra ? [{ name: extra, colour: extra === 'hood' ? top : 0xffffff }] : [];
  return { body: 'm', layers, colours, outfit, hair, scale: 0.98 + rnd() * 0.05 };
}

const HAIRS = ['', '_b', '_c', '_d'];
const SLEEVED: Layer[] = ['palto', 'kurtka', 'chapan', 'xalat', 'koylak'];
/** What is worn over everything else, the outermost first. */
const OVER: Layer[] = ['palto', 'kurtka', 'chapan', 'xalat', 'nimcha', 'kamzul', 'koylak'];
/** What one sees of a grown-up from a few metres: the face, what is on top and its colour (0: the outfit's own). */
export function seen({ body, outfit = '', layers, colours }: Look) {
  const over = OVER.map((name) => layers.find((l) => l.name === name)).find((l) => l);
  const painted = body === 'm' && outfit === '_c'; // the old man's suit
  return {
    face: `${body}${outfit}`,
    top: over?.name ?? `own${outfit}`,
    colour: over?.colour ?? (painted ? 0 : colours.top),
  };
}

/** Whether two would look like a pair of the same: one face, or one garment in one colour. */
export function alike(a: Look, b: Look) {
  const [x, y] = [seen(a), seen(b)];
  return x.face === y.face || (x.top === y.top && x.colour === y.colour);
}

/** A passer-by for this number, not like `mate`, beside whom they walk. */
export function lookBeside(mate: Look, seed: number, winter = false, dress: Dress = 'usual') {
  let look = lookFor(seed, undefined, winter, dress);
  for (let k = 1; k < 20 && alike(look, mate); k++) look = lookFor(seed + k * 7919, undefined, winter, dress);
  return look;
}

/** A trader puts an apron over what they wear; not over a long coat or dress. */
export function trader(look: Look, seed: number): Look {
  if (look.child || look.layers.some((l) => ['chapan', 'palto', 'koylak', 'kamzul'].includes(l.name))) return look;
  const colour = PALETTE.apron[Math.floor(random(seed)() * PALETTE.apron.length)];
  return { ...look, layers: [...look.layers, { name: 'apron', colour }] };
}

/** A shopping bag in the right hand. */
export function withBag(look: Look, seed: number): Look {
  if (look.child) return look;
  const colour = PALETTE.sumka[Math.floor(random(seed)() * PALETTE.sumka.length)];
  return { ...look, layers: [...look.layers, { name: 'sumka', colour }] };
}

/** The same person with an instrument or a phone in the hands; a bag is put down for it. */
export function holding(look: Look, name: Held): Look {
  const worn = look.layers.filter((l) => l.name !== 'sumka').slice(0, 3);
  return { ...look, layers: [...worn, { name, colour: 0 }] };
}

/** Every kind there is, in the order the player goes through their own clothes. */
export const WARDROBE: Kind[] = KINDS_WINTER.map(([kind]) => kind);

/** `?season=winter` or `?season=summer` overrides the calendar. */
export const winterAt = (season: string | null, ms: number) => (season ? season === 'winter' : isWinter(ms));

export function random(seed: number) {
  let s = Math.imul(seed + 1, 0x9e3779b1) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function kindFor(r: number, winter = false, dress: Dress = 'usual'): Kind {
  let left = r * 100;
  const shares: Shares = dress === 'usual' ? (winter ? KINDS_WINTER : KINDS_WARM) : DRESS[dress][winter ? 1 : 0];
  for (const [kind, share] of shares) if ((left -= share) < 0) return kind;
  return 'man';
}

/** What a child of Tashkent wears: the clothes are the colours of its body, plus a skirt or a jacket. */
function childLook(rnd: () => number, kind: Child, winter: boolean): Look {
  const pick = (list: number[]) => list[Math.floor(rnd() * list.length)];
  const age = rnd() < 0.5 ? 7 : 11;
  const skin = pick(PALETTE.skin);
  // A T-shirt and shorts to the knee, unless something below says otherwise.
  const colours = {
    skin,
    hair: pick(PALETTE.hair),
    top: pick(PALETTE.tshirt),
    bottom: pick(PALETTE.trousers),
    shoes: pick(PALETTE.trainers),
    thigh: 0,
    shin: skin,
  };
  colours.thigh = colours.bottom;
  const layers: Look['layers'] = [];
  const add = (name: Layer, colour: number) => layers.push({ name, colour });
  if (winter) {
    add('kurtka', pick(PALETTE.atlas));
    if (rnd() < 0.7) add('telpak', pick(PALETTE.telpak));
    colours.shin = colours.bottom;
  } else if (kind === 'boy') {
    if (rnd() < 0.5) colours.shin = colours.bottom;
    if (rnd() < 0.5) add('doppi', 0xffffff);
  } else {
    const wears = rnd();
    if (wears < 0.4) {
      // A plain summer dress to the knee, cut like a T-shirt.
      colours.bottom = colours.thigh = colours.top;
      add('skirt', colours.top);
    } else if (wears < 0.75) {
      // The school pinafore over a white blouse.
      colours.top = 0xf1f0ea;
      colours.bottom = colours.thigh = pick(PALETTE.uniform);
      add('skirt', colours.bottom);
      add('bib', colours.bottom);
    } else colours.shin = colours.bottom;
  }
  // The body of the seven-year-old is 1.22 m tall; at eleven about 1.42 m.
  const scale = (age === 7 ? 1 : 1.18) * (0.97 + rnd() * 0.06);
  return { body: `${kind}${age}`, layers, colours, scale, child: true };
}

export function lookFor(seed: number, kind?: Kind | Child, winter = false, dress: Dress = 'usual'): Look {
  const rnd = random(seed);
  if (kind === 'boy' || kind === 'girl') return childLook(rnd, kind, winter);
  const pick = (list: number[]) => list[Math.floor(rnd() * list.length)];
  // Face and top colour go round by the number instead of falling by chance: people of neighbouring numbers are
  // neighbours in the street, and by chance three of twenty are often one and the same.
  const turn = (step: number) => (seed * step) % 1;
  const next = (list: number[]) => list[Math.floor(turn(Math.SQRT2 - 1) * list.length)];
  const k = kind ?? kindFor(rnd(), winter, dress);
  const elder = k === 'elder-man' || k === 'elder-woman';
  const doctorF = k === 'doctor' && rnd() < 0.6;
  const body: Body =
    k === 'woman' || k === 'woman-atlas' || k === 'elder-woman' || k === 'woman-winter' || doctorF ? 'f' : 'm';
  const colours: Colours = {
    skin: pick(PALETTE.skin),
    hair: pick(elder ? PALETTE.greyHair : PALETTE.hair),
    top: next(body === 'm' ? PALETTE.shirt : PALETTE.blouse),
    bottom: pick(PALETTE.trousers),
    shoes: pick(PALETTE.shoes),
  };
  const layers: Look['layers'] = [];
  const add = (name: Layer, list: number[]) =>
    layers.push({ name, colour: OVER.includes(name) ? next(list) : pick(list) });
  if (k === 'man-doppi' || k === 'elder-man') add('doppi', [0xffffff]); // the pattern is in the mesh itself
  if (k === 'elder-man') add('chapan', PALETTE.chapan);
  if (k === 'elder-woman') {
    add('romol', PALETTE.romol);
    add('koylak', PALETTE.chapan);
    if (winter || rnd() < 0.5) add('kamzul', PALETTE.kamzul);
  }
  if (k === 'woman-atlas') add('koylak', PALETTE.atlas);
  if (k === 'woman' && rnd() < 0.2) add('kamzul', PALETTE.kamzul);
  // In winter: a jacket, a coat, a chapan or a dress with a waistcoat; some go as they are, in a suit or a sweater.
  if (k === 'man-winter') {
    const over = rnd();
    if (over < 0.35) add('kurtka', PALETTE.kurtka);
    else if (over < 0.65) add('palto', PALETTE.palto);
    else if (over < 0.82) add('chapan', PALETTE.chapan);
    const hat = rnd();
    if (hat < 0.22) add('telpak', PALETTE.telpak);
    else if (hat < 0.42) add('doppi', [0xffffff]);
    else if (hat < 0.62) add('shapka', PALETTE.shapka);
  }
  if (k === 'woman-winter') {
    const over = rnd();
    if (over < 0.4) add('palto', PALETTE.palto);
    else if (over < 0.66) add('kurtka', PALETTE.kurtka);
    else if (over < 0.86) {
      add('koylak', over < 0.76 ? PALETTE.atlas : PALETTE.chapan);
      add('kamzul', PALETTE.kamzul);
    }
    const hat = rnd();
    if (hat < 0.3) add('romol', PALETTE.romol);
    else if (hat < 0.52) add('shapka', PALETTE.shapka);
  }
  if (k === 'worker') {
    add('nimcha', PALETTE.nimcha);
    if (winter) add('telpak', PALETTE.telpak);
  }
  if (k === 'doctor') add('xalat', PALETTE.xalat);
  const scale = (body === 'm' ? 0.97 : 0.96) + rnd() * 0.07;
  // Each outfit of build.py is a face of its own. Elders have the old one or the middle-aged one, grey-haired.
  const r = turn((Math.sqrt(5) - 1) / 2);
  const his = r < 0.25 ? '' : r < 0.5 ? '_b' : r < 0.75 ? '_e' : winter ? (r < 0.88 ? '' : '_b') : '_d';
  const hers = r < 0.35 ? '' : r < 0.68 ? '_b' : '_c';
  const own = body === 'm' ? his : hers;
  const old = body === 'm' ? ['_c', '_e'] : ['_d', '_c'];
  let outfit = elder ? old[r < 0.6 ? 0 : 1] : own;
  if (body === 'm' && outfit === '_e' && !layers.length && rnd() < 0.5)
    layers.push({ name: 'hood', colour: colours.top });
  // A student: a light shirt or blouse over dark trousers or a dark skirt.
  if ((k === 'man' || k === 'woman') && rnd() < 0.1) {
    colours.top = next(PALETTE.student);
    colours.bottom = 0x1b2436;
    const fits = body === 'f' ? ['', '_b', '_c'] : winter ? ['', '_b'] : ['', '_b', '_d'];
    outfit = fits[Math.floor(turn((Math.sqrt(5) - 1) / 2) * fits.length)];
    if (layers.at(-1)?.name === 'hood' || layers.at(-1)?.name === 'kamzul') layers.pop();
  }
  // No bare arms in winter: a woman in a T-shirt has something over it, or wears something else.
  if (body === 'f' && winter && outfit === '_b' && !elder && !layers.some((l) => SLEEVED.includes(l.name)))
    outfit = turn(Math.E - 2) < 0.5 ? '' : '_c';
  const hair = HAIRS[Math.floor(rnd() * HAIRS.length)];
  return { body, layers, colours, outfit, hair, scale: elder ? scale * 0.97 : scale };
}
