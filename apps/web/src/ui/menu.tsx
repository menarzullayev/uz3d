// The menu: language, picture quality and how to drive. Loaded only when somebody opens it.
import { type Key, LANG_NAMES, LANGS, type Lang, translate } from '@uz3d/i18n';
import type { Services } from '../engine/feature.ts';
import type { FxService } from '../engine/fx.ts';
import { openOnce } from './open.ts';
import {
  chosenQuery,
  QUALITY_CHOICES,
  read,
  SHAKE_KEY,
  STEADY_KEY,
  setShake,
  shakes,
  TIER_KEY,
  write,
} from './settings.ts';
import { Sheet, show } from './sheet.tsx';

/** The buttons that are not on the screen (hud.css): pressed from here, while they would do something. */
const PUT_AWAY = ['car', 'paint', 'reset', 'phone', 'chat-open'];

/** Nothing when the game runs without sound. */
type Sound = Services['sound'] | undefined;

interface Choice {
  legend: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChoose(value: string): void;
}

// Buttons, not radios: an arrow key in a radio group chooses at once, and choosing here reloads the page.
function Choices({ legend, value, options, onChoose }: Choice) {
  return (
    <fieldset className="uz-seg">
      <legend>{legend}</legend>
      {options.map(([option, label]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChoose(option)}>
          {label}
        </button>
      ))}
    </fieldset>
  );
}

interface MenuProps {
  lang: Lang;
  sound: Sound;
  /** Not there when the game has no account service. */
  account: (() => void) | undefined;
  /** The players around; not there without the account service or the line. */
  near: (() => void) | undefined;
  onFoot: boolean;
  /** Back to the main menu; not there when the menu is opened from it. */
  home: (() => void) | undefined;
  onClose(): void;
  /** The photographer; not there before the city is. */
  photo: (() => void) | undefined;
  /** The clip of the last seconds; not there where no video can be written. */
  clip: (() => void) | undefined;
  /** The effects' switches; not there before the city is. */
  fx: Pick<FxService, 'on' | 'set'> | undefined;
}

function Menu({ lang, sound, account, near, onFoot, home, onClose, fx, photo, clip }: MenuProps) {
  const t = (key: Key) => translate(lang, key);
  // the city, the car and every text are built at start: a new choice is a new start
  const restart = (name: 'lang' | 'tier', value: string) => {
    location.search = chosenQuery(location.search, name, value);
  };
  const tier = new URLSearchParams(location.search).get('tier') ?? read(TIER_KEY) ?? 'auto';
  const moving: Key[] = onFoot
    ? ['help.walk', 'help.run', 'help.jump', 'help.car', 'help.door', 'help.clothes']
    : ['help.drive', 'help.handbrake', 'help.keys', 'help.lamps', 'help.hazard', 'help.horn', 'help.foot'];
  const keys: Key[] = matchMedia('(pointer:coarse)').matches
    ? [onFoot ? 'hud.stick.walk' : 'hud.stick']
    : [...moving, 'help.map', 'help.chat', 'help.phone', 'help.menu'];
  // hidden: on foot, or no line to the server; disabled: nobody is in the car
  const away = PUT_AWAY.flatMap((id) => {
    const b = document.getElementById(id) as HTMLButtonElement | null;
    return b && !b.hidden && !b.disabled ? [b] : [];
  });
  return (
    <Sheet title={t('menu.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-actions">
        {home && (
          <button
            type="button"
            className="uz-btn"
            onClick={(e) => {
              e.currentTarget.closest('dialog')!.close();
              home();
            }}
          >
            {t('front.home')}
          </button>
        )}
        {away.map((b) => (
          <button
            key={b.id}
            type="button"
            className="uz-btn"
            data-for={b.id}
            onClick={(e) => {
              // closed first: the car is to be seen, and the phone and the chat open windows of their own
              e.currentTarget.closest('dialog')!.close();
              b.click();
            }}
          >
            {b.title || b.textContent}
          </button>
        ))}
      </div>
      <Choices
        legend={t('menu.language')}
        value={lang}
        options={LANGS.map((l) => [l, LANG_NAMES[l]] as const)}
        onChoose={(l) => restart('lang', l)}
      />
      <Choices
        legend={t('menu.quality')}
        value={tier}
        options={QUALITY_CHOICES.map((q) => [q, t(`menu.quality.${q}`)] as const)}
        onChoose={(q) => {
          write(TIER_KEY, q);
          restart('tier', q);
        }}
      />
      {sound && (
        <label className="uz-field">
          {t('menu.volume')}
          <input
            type="range"
            className="uz-range"
            max={100}
            step={10}
            defaultValue={Math.round(sound.volume * 100)}
            onChange={(e) => {
              sound.volume = Number(e.target.value) / 100;
            }}
          />
        </label>
      )}
      <div className="uz-actions">
        {(
          [
            [photo, 'photo.title'],
            [clip, 'clip.title'],
            [account, 'account.title'],
            [near, 'near.title'],
          ] as const
        ).map(
          ([open, title]) =>
            open && (
              <button
                key={title}
                type="button"
                className="uz-btn"
                onClick={(e) => {
                  // closed first, at once: only one window is opened at a time
                  e.currentTarget.closest('dialog')!.close();
                  open();
                }}
              >
                {t(title)}
              </button>
            ),
        )}
        {/* only where there is a server of ours to tell */}
        {import.meta.env.VITE_API_URL && (
          <button
            type="button"
            className="uz-btn"
            onClick={(e) => {
              // closed first, or the picture would be taken behind this window
              e.currentTarget.closest('dialog')!.close();
              void openOnce(
                () => import('./feedback.tsx'),
                (m) => m.openFeedback(lang),
              );
            }}
          >
            {t('feedback.title')}
          </button>
        )}
      </div>
      <h3>{t('menu.driving')}</h3>
      {/* the car reads this while it drives: no restart */}
      <label className="uz-row">
        <span>{t('menu.steady')}</span>
        <input
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: a native checkbox carries its own checked state
          role="switch"
          className="uz-switch"
          defaultChecked={read(STEADY_KEY) === '1'}
          onChange={(e) => write(STEADY_KEY, e.target.checked ? '1' : null)}
        />
      </label>
      <label className="uz-row">
        <span>{t('menu.shake')}</span>
        <input
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: a native checkbox carries its own checked state
          role="switch"
          className="uz-switch"
          defaultChecked={
            fx ? fx.on('shake') : shakes(read(SHAKE_KEY), matchMedia('(prefers-reduced-motion: reduce)').matches)
          }
          onChange={(e) => setShake(fx, e.target.checked)}
        />
      </label>
      {keys.map((key) => (
        <p key={key}>{t(key).replaceAll('`', '')}</p>
      ))}
    </Sheet>
  );
}

export function openMenu(
  lang: Lang,
  sound: Sound,
  onFoot: boolean,
  account?: () => void,
  near?: () => void,
  home?: () => void,
  fx?: MenuProps['fx'],
  photo?: () => void,
  clip?: () => void,
): void {
  show((close) => (
    <Menu
      lang={lang}
      sound={sound}
      account={account}
      near={near}
      onFoot={onFoot}
      home={home}
      fx={fx}
      photo={photo}
      clip={clip}
      onClose={close}
    />
  ));
}
