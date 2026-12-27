// Talking with grown-ups of the mahalla: walk up, press E or the button, choose what to say. Each conversation is a
// small tree; its words are keys of packages/i18n. Children are never spoken to.
import type { Key } from '@uz3d/i18n';
import type { Person } from './crowd.ts';

/** Those whose lines have a voice: the choyxona keeper, the baker at the tandoor, a guest standing at a wedding. */
export const VOICED = ['keeper', 'baker', 'guest'] as const;
/** And the wedding's cook and the guides (guides.ts), in words only for now. */
export type Role = (typeof VOICED)[number] | 'cook' | 'seller' | 'attendant' | 'gateman';
/** What an answer may open: long nard with the keeper, plov with the cook, a picture together with anybody. */
export type Game = 'nard' | 'plov' | 'photo';
export interface Speaker {
  role: Role;
  person: Person;
}
/** What is said, and what one may answer: each answer goes to another line, ends the conversation, or to a game. */
export interface Line {
  say: Key;
  answers: readonly (readonly [text: Key, to: number | 'end' | Game])[];
}

/** A guide greets, tells about the place, and where an old gate stood. */
function guide(role: 'seller' | 'attendant' | 'gateman', about: Key): Line[] {
  const gate = ['talk.ask.gate', 2] as const;
  return [
    {
      say: `talk.${role}.hello`,
      answers: [[about, 1], gate, photo, ['talk.bye', 'end']],
    },
    { say: `talk.${role}.about`, answers: [gate, ['talk.thanks', 'end']] },
    { say: `talk.${role}.gate`, answers: [['talk.thanks', 'end']] },
  ];
}

const photo = ['talk.ask.photo', 'photo'] as const;

export const TALKS: Record<Role, readonly Line[]> = {
  keeper: [
    {
      say: 'talk.keeper.hello',
      answers: [
        ['talk.keeper.ask.brew', 1],
        ['talk.keeper.ask.see', 2],
        ['talk.keeper.ask.nard', 'nard'],
        photo,
        ['talk.bye', 'end'],
      ],
    },
    {
      say: 'talk.keeper.brew',
      answers: [
        ['talk.keeper.ask.thrice', 3],
        ['talk.thanks', 'end'],
      ],
    },
    {
      say: 'talk.keeper.see',
      answers: [
        ['talk.keeper.ask.brew', 1],
        ['talk.thanks', 'end'],
      ],
    },
    { say: 'talk.keeper.thrice', answers: [['talk.thanks', 'end']] },
  ],
  baker: [
    {
      say: 'talk.baker.hello',
      answers: [
        ['talk.baker.ask.bake', 1],
        ['talk.baker.ask.patir', 2],
        ['talk.baker.ask.upside', 3],
        photo,
        ['talk.bye', 'end'],
      ],
    },
    {
      say: 'talk.baker.bake',
      answers: [
        ['talk.baker.ask.patir', 2],
        ['talk.thanks', 'end'],
      ],
    },
    {
      say: 'talk.baker.patir',
      answers: [
        ['talk.baker.ask.upside', 3],
        ['talk.thanks', 'end'],
      ],
    },
    { say: 'talk.baker.upside', answers: [['talk.thanks', 'end']] },
  ],
  guest: [
    {
      say: 'talk.guest.hello',
      answers: [['talk.guest.ask.bless', 1], ['talk.guest.ask.help', 2], photo, ['talk.bye', 'end']],
    },
    {
      say: 'talk.guest.bless',
      answers: [
        ['talk.guest.ask.help', 2],
        ['talk.thanks', 'end'],
      ],
    },
    { say: 'talk.guest.help', answers: [['talk.thanks', 'end']] },
  ],
  cook: [
    {
      say: 'talk.cook.hello',
      answers: [['talk.cook.ask.plov', 'plov'], ['talk.cook.ask.secret', 1], photo, ['talk.bye', 'end']],
    },
    {
      say: 'talk.cook.secret',
      answers: [
        ['talk.cook.ask.plov', 'plov'],
        ['talk.thanks', 'end'],
      ],
    },
  ],
  seller: guide('seller', 'talk.seller.ask.what'),
  attendant: guide('attendant', 'talk.attendant.ask.station'),
  gateman: guide('gateman', 'talk.gateman.ask.place'),
};

/** Everything said to the player: what has a voice (pipeline/people/voices.ts). */
export const said = () => VOICED.flatMap((role) => TALKS[role].map((line) => line.say));
/** Where its voice lies under `assets/`. */
export const voiceFile = (key: Key) => `people/voice/${key.slice('talk.'.length)}.mp3`;

/** Metres: close enough to start, and so far that the conversation is over. */
export const REACH = 2.4;
export const LEAVE = 4;

/** Metres between them; one on the street over a metro hall is as far as the hall is deep. */
const apart = (person: Person, { x, y, z }: Walking['position']) =>
  Math.hypot(person.position.x - x, y === undefined ? 0 : person.position.y - y, person.position.z - z);

export function speakerNear(speakers: readonly Speaker[], at: Walking['position']): Speaker | undefined {
  return speakers
    .filter((s) => apart(s.person, at) <= REACH)
    .sort((a, b) => apart(a.person, at) - apart(b.person, at))[0];
}

export interface Walking {
  position: { x: number; y?: number; z: number };
  onFoot?: boolean;
}

/** `speakers`: who can be spoken to now. Returns what has to be done each frame. */
export function startTalk(
  player: () => Walking | undefined,
  speakers: () => Speaker[],
  t: (key: Key) => string,
  /** The game's sound setting, 0 to 1. The voice speaks Uzbek in every language of the text. */
  volume: () => number,
  /** Opens a game's window, or takes the picture with the one spoken to. */
  play: (game: Game, other: Person) => void = () => {},
) {
  const voice = new Audio();
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '') => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  };
  const press = (label: string, action: () => void) => {
    const b = make('button', 'uz-btn');
    b.type = 'button';
    b.textContent = label;
    b.onclick = action;
    return b;
  };
  const offer = press('', () => open());
  offer.hidden = true;
  document.getElementById('top')?.append(offer);
  // In the list of keys on the page (index.html), only while the key does something.
  const key = make('div');
  key.hidden = true;
  document.getElementById('help-foot')?.append(key);
  // Not a modal window: the street goes on. While it is open the person does not walk (onfoot.ts).
  const panel = make('dialog', 'uz-talk');
  panel.style.cssText =
    'position:fixed;inset:auto 0 max(12px,env(safe-area-inset-bottom));margin:auto;box-sizing:border-box;' +
    'width:min(34rem,calc(100% - 24px));max-height:calc(100dvh - 24px);overflow:auto;' +
    'border:0;border-radius:14px;padding:14px;background:var(--uz-cotton);color:var(--uz-ink);' +
    'font-family:var(--uz-text);box-shadow:var(--uz-lift);z-index:5';
  const name = make('strong');
  name.id = 'uz-talk-name';
  const words = make('p');
  words.setAttribute('role', 'status'); // read out when it changes
  words.id = 'uz-talk-words'; // and with the name when the panel opens
  panel.setAttribute('aria-describedby', words.id);
  const answers = make('div');
  answers.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';
  panel.setAttribute('aria-labelledby', name.id);
  panel.append(name, words, answers);
  document.body.append(panel);

  let near: Speaker | undefined;
  let talking: (Speaker & { yaw: number; action: Person['action'] }) | undefined;

  function close() {
    if (!talking) return;
    talking.person.yaw = talking.yaw;
    talking.person.action = talking.action;
    talking = undefined;
    voice.pause();
    panel.close();
  }
  function show(line: Line) {
    words.textContent = t(line.say);
    if ((VOICED as readonly Role[]).includes(talking!.role)) {
      voice.src = `assets/${voiceFile(line.say)}`;
      voice.volume = volume();
      // With no sound the words are still there to read.
      voice.play().catch(() => {});
    }
    const buttons = line.answers.map(([text, to]) =>
      press(t(text), () => {
        if (typeof to === 'number') return show(TALKS[talking!.role][to]);
        const { person } = talking!;
        close();
        if (to !== 'end') play(to, person);
      }),
    );
    answers.replaceChildren(...buttons);
    buttons[0].focus();
  }
  function open() {
    const me = player();
    if (talking || !near || !me) return;
    const { person, role } = near;
    talking = { person, role, yaw: person.yaw, action: person.action };
    person.yaw = Math.atan2(me.position.x - person.position.x, me.position.z - person.position.z);
    person.action = 'talk';
    name.textContent = t(`talk.${role}.name`);
    offer.hidden = key.hidden = true;
    panel.show();
    show(TALKS[role][0]);
  }

  addEventListener(
    'keydown',
    (e) => {
      if (e.repeat) return;
      // A window opened over the talk (the menu, the map) closes first.
      if (e.code === 'Escape' && talking && !document.querySelector('dialog[open]:not(.uz-talk)')) {
        e.preventDefault();
        e.stopImmediatePropagation(); // or the same press opens the menu
        close();
      } else if (e.code === 'KeyE' && !talking && !offer.hidden && !document.querySelector('dialog[open]')) open();
    },
    true,
  );

  let due = 0;
  return (dt: number) => {
    if ((due -= dt) > 0) return;
    due = 0.2;
    const me = player();
    const all = me?.onFoot ? speakers() : [];
    if (talking) {
      const { person } = talking;
      const gone = !all.some((s) => s.person === person) || apart(person, me!.position) > LEAVE;
      if (gone) close();
      return;
    }
    // Not over another window: a game of nard, the menu.
    near = me?.onFoot && !document.querySelector('dialog[open]') ? speakerNear(all, me.position) : undefined;
    offer.hidden = key.hidden = !near;
    if (!near) return;
    offer.textContent = `💬 ${t('talk.start')}`;
    key.textContent = t('talk.key');
  };
}
