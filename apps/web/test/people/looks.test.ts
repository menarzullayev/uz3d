import assert from 'node:assert/strict';
import test from 'node:test';
import { PARTS } from '../../src/people/crowd.ts';
import { alike, isWinter, lookBeside, lookFor, seen, trader } from '../../src/people/looks.ts';

const SEEDS = 1000;

test('no look wears more than three layers, in either season', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    assert.ok(lookFor(seed, undefined, false).layers.length <= 3, `summer seed ${seed}`);
    assert.ok(lookFor(seed, undefined, true).layers.length <= 3, `winter seed ${seed}`);
  }
});

test('among twenty neighbours two alike in face, top and colour are rare', () => {
  const WINDOWS = 1000;
  for (const winter of [false, true]) {
    let often = 0;
    for (let from = 0; from < WINDOWS * 20; from += 20) {
      const many = new Map<string, number>();
      for (let seed = from; seed < from + 20; seed++) {
        const { face, top, colour } = seen(lookFor(seed, undefined, winter));
        const key = `${face} ${top} ${colour}`;
        many.set(key, (many.get(key) ?? 0) + 1);
      }
      assert.ok(Math.max(...many.values()) <= 3, `${winter ? 'winter' : 'summer'} from ${from}`);
      if ([...many.values()].reduce((pairs, n) => pairs + (n * (n - 1)) / 2, 0) > 2) often++;
    }
    // At most two pairs alike, in all but one group of a hundred.
    assert.ok(often <= WINDOWS / 100, `${winter ? 'winter' : 'summer'}: ${often} of ${WINDOWS}`);
  }
});

test('the street has many tops, faces and heads of hair', () => {
  for (const winter of [false, true]) {
    const looks = Array.from({ length: SEEDS }, (_, i) => lookFor(i, undefined, winter));
    const count = (of: (l: (typeof looks)[number]) => unknown) => new Set(looks.map(of)).size;
    assert.ok(count((l) => seen(l).top) >= 8);
    for (const body of ['m', 'f']) {
      const own = looks.filter((l) => l.body === body);
      assert.ok(new Set(own.map((l) => l.outfit)).size >= 4, `${body} faces`);
      assert.equal(new Set(own.map((l) => l.hair)).size, 4, `${body} hair`);
    }
    assert.ok(looks.some((l) => l.layers.some((x) => x.name === 'romol')));
  }
});

test('in winter no grown woman goes in short sleeves with nothing over them', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const look = lookFor(seed, undefined, true);
    if (look.body === 'f' && look.outfit === '_b')
      assert.ok(
        look.layers.some((l) => ['palto', 'kurtka', 'xalat', 'koylak'].includes(l.name)),
        `seed ${seed}`,
      );
  }
});

/** CIE lightness, 0 black to 100 white, of a colour as written. */
const lightness = (hex: number) => {
  const [r, g, b] = [16, 8, 0].map((at) => (((hex >> at) & 255) / 255) ** 2.2);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
};

test('at least half of what people wear on top is light or of a middle tone', () => {
  for (const winter of [false, true]) {
    let light = 0;
    for (let seed = 0; seed < SEEDS; seed++)
      if (lightness(seen(lookFor(seed, undefined, winter)).colour) >= 45) light++;
    assert.ok(light >= SEEDS / 2, `${winter ? 'winter' : 'summer'}: ${light} of ${SEEDS}`);
  }
});

test('who walks beside another has another face and is not dressed the same', () => {
  for (const winter of [false, true])
    for (let seed = 1; seed < SEEDS; seed++) {
      const mate = lookFor(seed - 1, undefined, winter);
      assert.ok(!alike(lookBeside(mate, seed, winter), mate), `seed ${seed}`);
    }
});

test('summer looks never wear a padded jacket', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const names = lookFor(seed, undefined, false).layers.map((l) => l.name);
    assert.ok(!names.includes('kurtka'), `summer seed ${seed}`);
  }
});

test('most in winter wear something warm over their clothes, not all the same thing', () => {
  const warm = new Map<string, number>();
  for (let seed = 0; seed < SEEDS; seed++) {
    const over = lookFor(seed, undefined, true).layers.find((l) =>
      ['kurtka', 'palto', 'chapan', 'kamzul'].includes(l.name),
    );
    if (over) warm.set(over.name, (warm.get(over.name) ?? 0) + 1);
  }
  const wearing = [...warm.values()].reduce((a, b) => a + b, 0);
  assert.ok(wearing > SEEDS / 2, `only ${wearing} of ${SEEDS} are wrapped up`);
  for (const [name, n] of warm) assert.ok(n < SEEDS / 3, `${n} of ${SEEDS} in ${name}`);
});

test('isWinter follows Tashkent months (UTC+5)', () => {
  // 1 December 00:00 in Tashkent is 30 November 19:00 UTC.
  assert.equal(isWinter(Date.UTC(2027, 10, 30, 19, 0)), true);
  // One minute earlier it is still 30 November in Tashkent.
  assert.equal(isWinter(Date.UTC(2027, 10, 30, 18, 59)), false);
  // 1 March 00:00 in Tashkent is 29 February 19:00 UTC.
  assert.equal(isWinter(Date.UTC(2028, 1, 29, 19, 0)), false);
  assert.equal(isWinter(Date.UTC(2027, 6, 1)), false);
});

/** A girl's and a boy's clothes over many seeds, in one season. */
const children = (winter: boolean) =>
  (['boy', 'girl'] as const).flatMap((kind) =>
    Array.from({ length: SEEDS }, (_, seed) => ({ kind, ...lookFor(seed, kind, winter) })),
  );

test('a child has a child’s body of one of two ages, and is that tall', () => {
  const all = children(false);
  assert.deepEqual([...new Set(all.map((c) => c.body))].sort(), ['boy11', 'boy7', 'girl11', 'girl7']);
  for (const c of all) {
    assert.ok(c.child && c.body.startsWith(c.kind));
    // The bodies are built 1.22 m tall.
    const tall = 1.22 * c.scale;
    assert.ok(c.body.endsWith('11') ? tall > 1.36 && tall < 1.5 : tall > 1.17 && tall < 1.27, `${c.body} ${tall}`);
  }
});

test('children wear children’s clothes, never a grown woman’s or man’s', () => {
  for (const winter of [false, true])
    for (const c of children(winter)) {
      for (const l of c.layers) assert.ok(['kurtka', 'telpak', 'doppi', 'skirt', 'bib'].includes(l.name), l.name);
      const { shin, thigh, bottom, skin } = c.colours;
      // Shorts and skirts reach the knee: the thigh is always covered.
      assert.equal(thigh, bottom);
      assert.ok(shin === skin || shin === bottom);
      if (winter) {
        assert.ok(c.layers.some((l) => l.name === 'kurtka'));
        assert.equal(shin, bottom, 'the legs are covered');
      }
      if (c.kind === 'boy') assert.ok(!c.layers.some((l) => l.name === 'skirt'));
    }
});

test('in summer a girl wears a dress, a school pinafore or trousers', () => {
  const worn = new Set(
    children(false)
      .filter((c) => c.kind === 'girl')
      .map((c) => {
        const names = c.layers.map((l) => l.name).join('+');
        if (names === 'skirt') assert.equal(c.layers[0].colour, c.colours.top, 'one dress');
        if (names === 'skirt+bib')
          assert.notEqual(c.layers[0].colour, c.colours.top, 'a dark pinafore, a white blouse');
        return names;
      }),
  );
  assert.deepEqual([...worn].sort(), ['', 'skirt', 'skirt+bib']);
});

test('a grown-up has one of the built outfits and hairstyles; an old man the suit; a child has its own body', () => {
  for (let seed = 0; seed < 500; seed++) {
    const look = lookFor(seed, undefined, seed % 2 === 0);
    assert.ok((look.body === 'm' ? ['', '_b', '_c', '_d', '_e'] : ['', '_b', '_c', '_d']).includes(look.outfit!));
    assert.ok(['', '_b', '_c', '_d'].includes(look.hair!), `seed ${seed}`);
    assert.ok(['_c', '_e'].includes(lookFor(seed, 'elder-man').outfit!));
    assert.ok(['_d', '_c'].includes(lookFor(seed, 'elder-woman').outfit!));
    const child = lookFor(seed, seed % 2 === 0 ? 'boy' : 'girl');
    assert.equal(child.outfit, undefined);
    assert.equal(child.hair, undefined);
  }
});

test('the street wears every set a man has, and a trader an apron unless in a long coat', () => {
  const worn = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const look = lookFor(i);
    if (look.body === 'm') worn.add(look.outfit as string);
    if (look.outfit === '_d') assert.ok(!look.layers.some((l) => l.name === 'kurtka'));
    const winter = lookFor(i, undefined, true);
    if (winter.body === 'm') assert.notEqual(winter.outfit, '_d');
  }
  assert.deepEqual([...worn].sort(), ['', '_b', '_c', '_d', '_e']);
  const plain = Array.from({ length: 20 }, (_, i) => lookFor(i, 'woman')).find((l) => !l.layers.length)!;
  assert.ok(trader(plain, 1).layers.some((l) => l.name === 'apron'));
  for (const kind of ['elder-man', 'elder-woman', 'boy'] as const)
    assert.ok(!trader(lookFor(1, kind), 1).layers.some((l) => l.name === 'apron'), kind);
});

test('nobody is more parts than the crowd has room for', () => {
  for (let seed = 0; seed < 4000; seed++) {
    const kind = (['man', 'woman', 'elder-man', 'boy', 'girl'] as const)[seed % 5];
    const { layers } = trader(lookFor(seed, kind, seed % 2 === 0), seed);
    assert.ok(layers.length + 1 <= PARTS, `${kind} ${seed}: ${layers.map((l) => l.name)}`);
  }
});
