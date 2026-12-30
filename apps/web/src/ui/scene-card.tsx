// The first scene's card (0003.A74): the date of birth over the live city, large enough for a thumb. Loaded only when
// it is asked for.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Account } from '../net/account.ts';
import { AgeQuestion } from './account.tsx';
import { declare, known, type Verdict } from './scene-age.ts';
import { read, YOUNG_KEY } from './settings.ts';
import { youngToday } from './stopped.ts';

interface Props {
  lang: Lang;
  /** Resolves once the game has started: there may be no account service at all. */
  account: Promise<Account | undefined>;
  enter(): void;
}

function SceneCard({ lang, account, enter }: Props) {
  const t = (key: Key) => translate(lang, key);
  const [stands, setStands] = useState<Exclude<Verdict, 'in'>>(() =>
    youngToday(read(YOUNG_KEY), Date.now()) ? 'teen' : 'ask',
  );
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLElement>(null);
  const hear = (verdict: Verdict) => {
    setBusy(false);
    if (verdict === 'in') enter();
    else setStands(verdict);
  };
  useEffect(() => {
    box.current!.querySelector('select')?.focus();
    // another device may have given the date already
    void account.then(known).then((verdict) => verdict !== 'ask' && hear(verdict));
  }, []);

  return (
    <section className="uz-account" ref={box}>
      {stands === 'teen' ? (
        <p role="status">{t('net.adults.teen')}</p>
      ) : (
        <>
          <AgeQuestion
            lang={lang}
            off={busy}
            go="door.enter"
            note="door.once"
            save={(born) => {
              setBusy(true);
              setStands('ask');
              void account.then((service) => declare(service, born)).then(hear);
            }}
          />
          <p role="status">{busy ? t('account.loading') : stands === 'ask' ? '' : t(`account.why.${stands}`)}</p>
        </>
      )}
    </section>
  );
}

export function drawSceneCard(box: HTMLElement, props: Props): void {
  createRoot(box).render(<SceneCard {...props} />);
}
