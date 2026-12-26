// Who a person of the street is: body, clothing layers and colours. Pure and repeatable from a number.

export type Body = 'm' | 'f';
export type Layer = 'doppi' | 'chapan' | 'romol' | 'koylak';
/** The parts of a body mesh that take the person's own colour, in the order of the build script. */
export const REGIONS = ['skin', 'hair', 'top', 'bottom', 'shoes'] as const;
export type Colours = Record<(typeof REGIONS)[number], number>;

export interface Look {
  body: Body;
  /** Clothing over the body. Every layer has one cloth colour. */
  layers: { name: Layer; colour: number }[];
  colours: Colours;
  scale: number;
}

export const PALETTE = {
  skin: [0xf2cba4, 0xe6b48c, 0xd59e74, 0xf6d3b3],
  hair: [0x141211, 0x241a15, 0x3a2a1e],
  greyHair: [0xbab7b2, 0x8d8a86],
  shirt: [0xf1f0ea, 0x9fbbdc, 0x1f3050, 0xcdbb98, 0x83878b, 0x23252a, 0x7a2a31, 0x2f6150],
  trousers: [0x1b2436, 0x16181b, 0x55585d, 0x4a392b, 0x3c5a80],
  shoes: [0x17171a, 0x4a3326, 0xe9e9ea],
  chapan: [0x25447c, 0x28603f, 0x6d242c, 0x55402c],
  romol: [0xf2efe6, 0xe4d3a6, 0x2e7d80, 0xb4546a],
  atlas: [0xc62f3c, 0xe0a12a, 0x1f8a5b, 0x2a55a8, 0x8a2f86],
  blouse: [0xf1f0ea, 0xffd98a, 0xc9546b, 0x58a0b8, 0x6f4f8f, 0x23252a],
};

/** Share of each kind of person on the street, per hundred. */
const KINDS = [
  ['man', 40],
  ['man-doppi', 9],
  ['elder-man', 6],
  ['woman', 31],
  ['woman-atlas', 8],
  ['elder-woman', 6],
] as const;
export type Kind = (typeof KINDS)[number][0];

export function random(seed: number) {
  let s = Math.imul(seed + 1, 0x9e3779b1) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function kindFor(r: number): Kind {
  let left = r * 100;
  for (const [kind, share] of KINDS) if ((left -= share) < 0) return kind;
  return 'man';
}

export function lookFor(seed: number, kind?: Kind): Look {
  const rnd = random(seed);
  const pick = (list: number[]) => list[Math.floor(rnd() * list.length)];
  const k = kind ?? kindFor(rnd());
  const elder = k === 'elder-man' || k === 'elder-woman';
  const body: Body = k === 'woman' || k === 'woman-atlas' || k === 'elder-woman' ? 'f' : 'm';
  const colours: Colours = {
    skin: pick(PALETTE.skin),
    hair: pick(elder ? PALETTE.greyHair : PALETTE.hair),
    top: pick(body === 'm' ? PALETTE.shirt : PALETTE.blouse),
    bottom: pick(PALETTE.trousers),
    shoes: pick(PALETTE.shoes),
  };
  const layers: Look['layers'] = [];
  const add = (name: Layer, list: number[]) => layers.push({ name, colour: pick(list) });
  if (k === 'man-doppi' || k === 'elder-man') add('doppi', [0xffffff]); // the pattern is in the mesh itself
  if (k === 'elder-man') add('chapan', PALETTE.chapan);
  if (k === 'elder-woman') {
    add('romol', PALETTE.romol);
    add('koylak', PALETTE.chapan);
  }
  if (k === 'woman-atlas') add('koylak', PALETTE.atlas);
  const scale = (body === 'm' ? 0.97 : 0.96) + rnd() * 0.07;
  return { body, layers, colours, scale: elder ? scale * 0.97 : scale };
}
