// The street races: the city's tracks, the nearest first, each to join at its start line or to be shown the way to.
import { type RaceTrack, TRACKS } from '@uz3d/core/rules/tracks';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { lengthOf, outline } from './race.ts';
import { Sheet, show } from './sheet.tsx';

/** The server lets a car join from this near the start line, m. */
const NEAR = 100;

interface Props {
  lang: Lang;
  /** Where the player is; undefined before the car is there. */
  at: { x: number; z: number } | undefined;
  join(code: string): void;
  way(track: RaceTrack): void;
  onClose(): void;
}

function Tracks({ lang, at, join, way, onClose }: Props) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const rows = TRACKS.map((track) => {
    const start = track.gates[0]!;
    return { track, away: at && Math.hypot(start.x - at.x, start.z - at.z) };
  }).sort((a, b) => (a.away ?? 0) - (b.away ?? 0));
  return (
    <Sheet title={t('race.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <ul className="uz-tracks">
        {rows.map(({ track, away }) => {
          const name = t(`track.${track.code}` as Key);
          const near = away !== undefined && away <= NEAR;
          const action = near ? t('race.join') : t('race.way');
          return (
            <li key={track.code}>
              <svg viewBox="0 0 40 40" aria-hidden="true">
                {track.kind === 'circuit' ? <polygon points={outline(track)} /> : <polyline points={outline(track)} />}
              </svg>
              <h3>{name}</h3>
              <p>
                <span>{track.kind === 'circuit' ? t('race.circuit', { laps: track.laps }) : t('race.sprint')}</span>
                <span>{t('race.km', { km: (lengthOf(track) / 1000).toFixed(1) })}</span>
                {away !== undefined && !near && <span>{t('race.away', { km: (away / 1000).toFixed(1) })}</span>}
              </p>
              <button
                type="button"
                className={near ? 'uz-btn uz-btn--primary' : 'uz-btn'}
                aria-label={`${action}: ${name}`}
                onClick={() => {
                  if (near) join(track.code);
                  else way(track);
                  onClose();
                }}
              >
                {action}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

export function openTracks(props: Omit<Props, 'onClose'>): void {
  show((close) => <Tracks {...props} onClose={close} />);
}
