import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isKey } from '../../../../packages/i18n/src/index.ts';
import type { Person } from '../../src/people/crowd.ts';
import { GUIDES } from '../../src/people/guides.ts';
import { company, type Spot } from '../../src/people/mahalla.ts';
import { LEAVE, REACH, type Role, said, speakerNear, startTalk, TALKS, voiceFile } from '../../src/people/talk.ts';

test('every conversation can be read in full, always ends, and has its words', () => {
  for (const [role, lines] of Object.entries(TALKS)) {
    assert.ok(isKey(`talk.${role}.name`), role);
    const reached = new Set([0]);
    for (const i of reached)
      for (const [, to] of lines[i].answers) {
        if (typeof to !== 'number') continue;
        assert.ok(lines[to], `${role}: line ${to}`);
        reached.add(to);
      }
    assert.equal(reached.size, lines.length, `${role}: a line nobody can reach`);
    for (const line of lines) {
      assert.ok(isKey(line.say), line.say);
      for (const [text] of line.answers) assert.ok(isKey(text), text);
      // Nobody is held: every line has a way out.
      assert.ok(
        line.answers.some(([, to]) => to === 'end'),
        line.say,
      );
    }
  }
});

test('the keeper offers a game of nard, the cook plov', () => {
  assert.ok(TALKS.keeper[0].answers.some(([, to]) => to === 'nard'));
  assert.ok(TALKS.cook[0].answers.some(([, to]) => to === 'plov'));
});

test('one grown-up of each place can be spoken to, and nobody where children play', () => {
  const roles = new Set<Role>();
  const grown = ['man', 'man-doppi', 'man-winter', 'elder-man'];
  for (const kind of ['choyxona', 'tandir', 'toy', 'play'] as const)
    for (let id = 1; id < 200; id++) {
      const spot: Spot = { id, kind, x: 0, z: 0, yaw: 0 };
      for (const winter of [false, true]) {
        const speakers = company(spot, winter).filter((c) => c.role);
        // At a wedding the cook as well as a guest.
        assert.equal(speakers.length, kind === 'play' ? 0 : kind === 'toy' ? 2 : 1, kind);
        for (const { kind: who, role } of speakers) {
          assert.ok(grown.includes(who), who);
          roles.add(role!);
        }
      }
    }
  for (const { role, kind } of GUIDES) {
    assert.ok(['man', 'elder-man', 'woman'].includes(kind), kind);
    roles.add(role);
  }
  assert.deepEqual([...roles].sort(), Object.keys(TALKS).sort());
});

test('every line said has a voice in the registry', () => {
  const url = new URL('../../../../assets/registry/person-voice.json', import.meta.url);
  const entry = JSON.parse(readFileSync(url, 'utf8'));
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(
      entry.files[tier].map((f: { path: string }) => f.path),
      said().map(voiceFile),
      `${tier}: run pipeline/people/voices.ts again`,
    );
});

const someone = (x: number, z: number) => ({ position: { x, y: 0, z }, yaw: 1, action: 'sit' }) as unknown as Person;

test('the nearest one within reach is the one spoken to', () => {
  const near = { role: 'baker' as const, person: someone(1, 0) };
  const speakers = [{ role: 'keeper' as const, person: someone(2, 0) }, near];
  assert.equal(speakerNear(speakers, { x: 0, z: 0 }), near);
  assert.equal(speakerNear(speakers, { x: 0, z: REACH + 2.1 }), undefined);
  assert.equal(speakerNear(speakers, { x: 0, y: 9, z: 0 }), undefined, 'on the street over a hall');
});

test('talking turns the person round, and going away gives them back their own business', () => {
  const made: Element[] = [];
  const heard: string[] = [];
  interface Element {
    tag: string;
    children: Element[];
    hidden: boolean;
    textContent: string;
    onclick?: () => void;
    [more: string]: unknown;
  }
  const element = (tag: string): Element => {
    const e: Element = {
      tag,
      children: [],
      hidden: false,
      textContent: '',
      style: {},
      setAttribute: () => {},
      append: (...more: Element[]) => e.children.push(...more),
      replaceChildren: (...more: Element[]) => {
        e.children = more;
      },
      focus: () => {},
      show: () => {
        e.open = true;
      },
      close: () => {
        e.open = false;
      },
    };
    made.push(e);
    return e;
  };
  const byId: Record<string, Element> = {};
  let key: (e: object) => void = () => {};
  /** Another window than the talk is open: the menu, the map. */
  let window_ = false;
  const press = (code: string) =>
    key({ code, repeat: false, preventDefault: () => {}, stopImmediatePropagation: () => heard.push('kept') });
  Object.assign(globalThis, {
    document: {
      createElement: element,
      getElementById: (id: string) => {
        byId[id] ??= element('div');
        return byId[id];
      },
      querySelector: () => (window_ ? {} : null),
      body: element('body'),
    },
    addEventListener: (_: string, listener: typeof key) => {
      key = listener;
    },
    Audio: class {
      src = '';
      volume = 1;
      play() {
        heard.push(`${this.src} ${this.volume}`);
        return Promise.resolve();
      }
      pause() {
        heard.push('stop');
      }
    },
  });

  const me = { position: { x: 0, z: 2 }, onFoot: true };
  const person = someone(0, 0);
  person.action = 'door';
  const frame = startTalk(
    () => me,
    () => [{ role: 'baker', person }],
    (key) => key,
    () => 0.5,
  );
  frame(1);
  const offer = made.find((e) => e.tag === 'button')!;
  const panel = made.find((e) => e.tag === 'dialog')!;
  assert.equal(offer.hidden, false);
  const [hint] = byId['help-foot'].children;
  assert.equal(hint.textContent, 'talk.key');
  assert.equal(hint.hidden, false, 'the key is in the list while somebody can be spoken to');
  offer.onclick!();
  assert.equal(hint.hidden, true);
  assert.equal(panel.open, true);
  assert.equal(person.action, 'talk');
  assert.equal(person.yaw, 0, 'turned to the player, who is straight ahead of +z');

  // The first answer goes on to the next line, with its own voice.
  const [, words, answers] = panel.children;
  assert.equal(words.textContent, 'talk.baker.hello');
  answers.children[0].onclick!();
  assert.equal(words.textContent, 'talk.baker.bake');
  assert.deepEqual(heard, ['assets/people/voice/baker.hello.mp3 0.5', 'assets/people/voice/baker.bake.mp3 0.5']);

  me.position.z = LEAVE + 1;
  frame(1);
  assert.equal(panel.open, false);
  assert.equal(person.action, 'door');
  assert.equal(person.yaw, 1);
  assert.equal(heard.at(-1), 'stop');
  frame(1);
  assert.equal(hint.hidden, true, 'too far to speak');

  // In the car there is nobody to speak to.
  me.position.z = 2;
  me.onFoot = false;
  frame(1);
  assert.equal(offer.hidden, true);
  assert.equal(hint.hidden, true);

  // Not offered over another window.
  me.onFoot = true;
  window_ = true;
  frame(1);
  assert.equal(offer.hidden, true);
  window_ = false;

  // The keys: E opens, Escape closes and is not passed on to the menu.
  frame(1);
  window_ = true;
  press('KeyE');
  assert.equal(panel.open, false, 'a window has the keys');
  window_ = false;
  press('KeyE');
  assert.equal(panel.open, true);
  window_ = true;
  press('Escape');
  assert.equal(panel.open, true, 'the window over the talk closes first');
  window_ = false;
  heard.length = 0;
  press('Escape');
  assert.equal(panel.open, false);
  assert.ok(heard.includes('kept'));
});
