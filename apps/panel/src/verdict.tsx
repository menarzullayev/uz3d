// What a moderator decides, each thing asked twice: close a case, give a sanction, take one back.
import { useEffect, useRef, useState } from 'react';
import { type Decision, KINDS, type Kind, LENGTHS, type Sanction, TIMED } from './api.ts';
import { length, t, when } from './words.ts';

/** What waits to be confirmed. Going back returns the focus to the button that asked; `drop` leaves it where it is. */
export function useSure<T>() {
  const [pending, setPending] = useState<T>();
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!pending) opener.current?.focus();
  }, [pending]);
  const ask = (what: T) => {
    opener.current = document.activeElement as HTMLElement;
    setPending(what);
  };
  const back = () => setPending(undefined);
  const drop = () => {
    opener.current = null;
    setPending(undefined);
  };
  return [pending, ask, back, drop] as const;
}

/** The focus starts on the way back, so that Enter pressed twice decides nothing. */
export function Sure({ question, busy, yes, no }: { question: string; busy: boolean; yes(): void; no(): void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <fieldset className="panel-sure">
      <legend>{question}</legend>
      <button type="button" className="uz-btn uz-btn--danger" disabled={busy} onClick={yes}>
        {t('panel.confirm')}
      </button>
      <button type="button" className="uz-btn" ref={back} disabled={busy} onClick={no}>
        {t('panel.no')}
      </button>
    </fieldset>
  );
}

/** `latest` changes when a newer report comes in: what was about to be confirmed is then asked anew. */
export function Verdict({
  name,
  latest,
  busy,
  send,
}: {
  name: string;
  latest: string;
  busy: boolean;
  send(d: Decision): void;
}) {
  const [kind, setKind] = useState<Kind>('warning');
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');
  const [pending, ask, back, drop] = useSure<Decision>();
  // the focus is not pulled down here: the page puts it on what it says about the new report, at the top
  useEffect(drop, [latest]);
  const timed = TIMED.includes(kind);

  let sure: React.ReactNode;
  if (pending) {
    const s = pending.sanction;
    const what = s && [t(`sanction.kind.${s.kind}`), s.hours && length(s.hours)].filter(Boolean).join(', ');
    const question = what ? t('panel.sure.sanction', { name, what }) : t('panel.sure.dismiss', { name });
    sure = <Sure question={question} busy={busy} yes={() => send(pending)} no={back} />;
  }
  return (
    <>
      {sure}
      <div className="panel-verdict" hidden={!!pending}>
        <button type="button" className="uz-btn" onClick={() => ask({})}>
          {t('panel.dismiss')}
        </button>
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            const why = reason.trim();
            if (why) ask({ sanction: { kind, reason: why, ...(timed && { hours }) } });
          }}
        >
          <h3>{t('panel.sanction')}</h3>
          <label className="uz-field">
            {t('panel.kind')}
            <select className="uz-input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`sanction.kind.${k}`)}
                </option>
              ))}
            </select>
          </label>
          {timed && (
            <label className="uz-field">
              {t('panel.length')}
              <select className="uz-input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {LENGTHS.map((h) => (
                  <option key={h} value={h}>
                    {length(h)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="uz-field">
            {t('panel.reason')}
            <textarea
              className="uz-input"
              rows={3}
              maxLength={1000}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button type="submit" className="uz-btn uz-btn--primary">
            {t('panel.next')}
          </button>
        </form>
      </div>
    </>
  );
}

/** Takes back a sanction that still holds, with the reason for the audit log. */
export function Lift({
  name,
  what,
  busy,
  send,
}: {
  name: string;
  what: string;
  busy: boolean;
  send(why: string): void;
}) {
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, ask, back] = useSure<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), [writing]);
  if (!writing)
    return (
      <div>
        <button type="button" className="uz-btn" disabled={busy} onClick={() => setWriting(true)}>
          {t('panel.overturned')}
        </button>
      </div>
    );
  return (
    <>
      {pending && (
        <Sure question={t('panel.sure.lift', { name, what })} busy={busy} yes={() => send(pending)} no={back} />
      )}
      <form
        className="panel-form"
        hidden={!!pending}
        onSubmit={(e) => {
          e.preventDefault();
          const why = reason.trim();
          if (why) ask(why);
        }}
      >
        <label className="uz-field">
          {t('panel.lift.reason')}
          <textarea
            className="uz-input"
            ref={field}
            rows={2}
            maxLength={1000}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button type="submit" className="uz-btn">
          {t('panel.next')}
        </button>
      </form>
    </>
  );
}

/** A sanction as it was given: what for, when, and whether it was taken back. */
export function Past({ s }: { s: Sanction }) {
  return (
    <>
      <p>
        <b>{t(`sanction.kind.${s.kind}`)}</b>
        {s.reason.uz ? `: ${s.reason.uz}` : ''}
      </p>
      <p className="panel-meta">
        {when(s.from)}
        {s.until ? ` – ${when(s.until)}` : ''}
        {s.revokedAt ? `. ${t('panel.revoked')}` : ''}
      </p>
    </>
  );
}
