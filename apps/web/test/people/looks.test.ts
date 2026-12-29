import assert from 'node:assert/strict';
import test from 'node:test';
import { PARTS } from '../../src/people/crowd.ts';
import { isWinter, lookFor, trader } from '../../src/people/looks.ts';

const SEEDS = 1000;

test('no look wears more than two layers, in either season', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    assert.ok(lookFor(seed, undefined, false).layers.length <= 2, `summer seed ${seed}`);
    assert.ok(lookFor(seed, undefined, true).layers.length <= 2, `winter seed ${seed}`);
  }
});

test('summer looks never wear a padded jacket', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const names = lookFor(seed, undefined, false).layers.map((l) => l.name);
    assert.ok(!names.includes('kurtka'), `summer seed ${seed}`);
  }
});

test('more than half of winter looks wear a padded jacket', () => {
  let wearing = 0;
  for (let seed = 0; seed < SEEDS; seed++) {
    if (lookFor(seed, undefined, true).layers.some((l) => l.name === 'kurtka')) wearing++;
  }
  assert.ok(wearing > SEEDS / 2, `only ${wearing} of ${SEEDS} wear kurtka`);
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
    assert.ok((look.body === 'm' ? ['', '_b', '_c', '_d', '_e'] : ['', '_b']).includes(look.outfit!), `seed ${seed}`);
    assert.ok(['', '_b'].includes(look.hair!), `seed ${seed}`);
    assert.equal(lookFor(seed, 'elder-man').outfit, '_c');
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
    assert.notEqual(lookFor(i, undefined, true).outfit, '_d');
  }
  assert.deepEqual([...worn].sort(), ['', '_b', '_c', '_d', '_e']);
  assert.ok(trader(lookFor(1, 'woman'), 1).layers.some((l) => l.name === 'apron'));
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
