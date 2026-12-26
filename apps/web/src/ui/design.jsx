// Every piece of the design system on one page, for checking by eye. Not part of the game or its build.
// Plain JSX until apps/web lists @types/react-dom:
//   /src/ui/design.html?lang=ru  (&sheet to open the window)
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { detectLang, HTML_LANG, LANG_NAMES, LANGS, translate } from '../../../../packages/i18n/src/index.ts';
import { Sheet } from './sheet.tsx';
import './theme.css';

const params = new URLSearchParams(location.search);
const lang = detectLang(params.get('lang'), null, navigator.languages);
const t = (key) => translate(lang, key);
document.documentElement.lang = HTML_LANG[lang];

function Page() {
  const [open, setOpen] = useState(params.has('sheet'));
  return (
    <main className="uz">
      <h1 className="uz-sign">{translate(lang, 'app.title')}</h1>
      <div className="row">
        <button type="button" className="uz-btn" onClick={() => setOpen(true)}>
          {t('hud.car.change')}
        </button>
        <button type="button" className="uz-btn uz-btn--primary">
          {t('play.taxi.accept').replace(/ \(.*/, '')}
        </button>
        <button type="button" className="uz-btn uz-btn--danger">
          {t('play.taxi.cancel').replace(/ \(.*/, '')}
        </button>
        <button type="button" className="uz-btn" disabled>
          {t('hud.reset')}
        </button>
      </div>
      <div className="row">
        <p className="uz-plate">
          <b>48</b>
          <small>{t('unit.kmh')}</small>
        </p>
        <p className="uz-plate">
          <small>{translate(lang, 'play.level', { level: 7 })}</small>
          <b>{translate(lang, 'play.money', { amount: 1254000 })}</b>
        </p>
      </div>
      {open && (
        <Sheet title={t('app.title')} closeLabel={t('ui.close')} onClose={() => setOpen(false)}>
          <fieldset className="uz-seg">
            <legend>ЎқҒҳ Öğşç Oʻgʻ</legend>
            {LANGS.map((l) => (
              <label key={l}>
                <input
                  type="radio"
                  name="lang"
                  checked={l === lang}
                  onChange={() => location.assign(`?lang=${l}&sheet`)}
                />
                {LANG_NAMES[l]}
              </label>
            ))}
          </fieldset>
          <ul className="uz-list">
            <li>
              <label className="uz-row">
                <span>
                  {t('hud.paint')}
                  <small>{t('hud.paint.change')}</small>
                </span>
                {/* biome-ignore lint/a11y/useAriaPropsForRole: a native checkbox carries its own checked state */}
                <input type="checkbox" role="switch" className="uz-switch" defaultChecked />
              </label>
            </li>
            <li>
              <button type="button" className="uz-row">
                <span>{t('help.handbrake')}</span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          </ul>
          <input type="range" className="uz-range" aria-label={t('hud.car')} />
          <label className="uz-field">
            {t('hud.car')}
            <input className="uz-input" type="text" />
          </label>
          <p>{t('load.failed')}</p>
          <button type="button" className="uz-btn uz-btn--primary">
            {t('hud.reset')}
          </button>
        </Sheet>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Page />);
