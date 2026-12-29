// The race on the screen while one drives: the lobby, the count, place, lap and time, the finish and the table. The
// server judges everything; the car is put on the grid by the server's own word about where it is.
import type { RaceNews } from '@uz3d/core/protocol';
import { type RaceTrack, TRACKS } from '@uz3d/core/rules/tracks';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import type { Ctx } from '../engine/feature.ts';
// `race:tracks` is declared there
import type {} from '../play/index.ts';
import { called } from './near.ts';
import { openOnce } from './open.ts';
import { afterRace, place, type RaceState, raceTime } from './race.ts';

/** The last seconds before the start are counted out loud. */
const COUNT = 5;

/** Returns what draws the race each frame. */
export function startRacing(ctx: Ctx, lang: Lang): () => void {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const panel = document.getElementById('race')!;
  const get = (part: string) => document.getElementById(`race-${part}`)!;
  /** Written only when it changes: a live line must not be said again every frame. */
  const say = (part: string, text: string) => {
    const e = get(part);
    if (e.textContent !== text) e.textContent = text;
    e.hidden = !text && part !== 'line';
  };
  let state: RaceState | undefined;
  /** The server's clock less this one's, ms. */
  let offset = 0;
  const names = new Map<number, string>();
  let gate = '';
  let drawnResults: RaceState['results'];

  const trackOf = (code: string): RaceTrack | undefined => TRACKS.find((x) => x.code === code);
  /**
   * The next gate is shown on the maps as a mark is: the way to it along the streets. Not in the lobby, where a driver
   * who follows it past the line is put out; nor before, where the player's own mark stays.
   */
  const mark = () => {
    const track = state && trackOf(state.track);
    const racing = state?.phase === 'grid' || state?.phase === 'run';
    const next = track && racing ? `${track.code} ${state!.gate}` : '';
    if (next === gate) return;
    gate = next;
    const to = next ? track!.gates[state!.gate % track!.gates.length]! : undefined;
    ctx.emit('race:gate', to && { x: to.x, z: to.z, keep: true });
  };
  const driver = (id: number) =>
    id === ctx.find('link')?.id ? t('race.you') : (names.get(id) ?? t('race.driver', { n: id }));
  const hear = (news: RaceNews) => {
    state = afterRace(state, news);
    // whoever is in sight now has a name; at the finish they may be far away
    for (const o of ctx.find('link')?.others() ?? [])
      names.set(o.id, called(o.look.name, o.look.code, t('chat.guest')));
    mark();
  };

  get('leave').onclick = () => {
    get('leave').blur(); // as the other buttons: otherwise the space bar presses it again instead of braking
    if (state?.phase === 'done' || state?.phase === 'out') state = undefined;
    else ctx.find('link')?.send({ type: 'race', do: 'leave' });
  };

  ctx.on('race:tracks', () => {
    void openOnce(
      () => import('./race.tsx'),
      (m) =>
        m.openTracks({
          lang,
          at: ctx.find('player')?.position,
          join: (track) => void ctx.find('link')?.send({ type: 'race', do: 'join', track }),
          way: (track) => ctx.emit('race:gate', track.gates[0]),
        }),
    );
  });

  let wired = false;
  return () => {
    const link = ctx.find('link');
    if (link && !wired) {
      wired = true;
      link.on('race', hear);
      link.on('pong', (m) => {
        // A count from the server's start is no wall clock (as signals.ts).
        if (m.server > 1e12) offset = m.server - (m.at + Date.now()) / 2;
      });
      // a new line knows nothing of the old race: the server tells again what still runs
      link.on('welcome', () => {
        state = undefined;
        mark();
      });
    }
    // without a line nothing of this is true any more, and a press on leave would go nowhere
    panel.hidden = !state || link?.id === undefined;
    if (!state) return mark();

    const s = state;
    const track = trackOf(s.track);
    const left = s.startAt - (Date.now() + offset);
    const over = s.phase === 'done' || s.phase === 'out';
    const running = s.phase === 'run' || (s.phase === 'grid' && left <= 0);
    const counting = s.phase === 'grid' && left > 0 && left <= COUNT * 1000;
    say('name', t(`track.${s.track}` as Key));
    panel.toggleAttribute('data-count', counting);
    panel.toggleAttribute('data-run', running);

    if (counting) say('line', String(Math.ceil(left / 1000)));
    else if (running) say('line', -left < 1500 ? t('race.go') : '');
    else if (s.phase === 'done') {
      const best = s.best ? ` ${t(`race.best.${s.best}`)}` : '';
      say('line', t('race.done', { place: s.place!, time: raceTime(s.ms!) }) + best);
    } else if (s.phase === 'out') say('line', t(`race.out.${s.why!}`));
    else say('line', t('race.lobby', { n: s.ids.length }));

    const own = running ? place(s, link?.id) : undefined;
    say('place', own ? t('race.place', own) : '');
    say('lap', running && track && track.laps > 1 ? t('race.lap', { lap: s.lap, laps: track.laps }) : '');
    say('time', running ? raceTime(-left) : !over && !counting ? t('race.in', { s: Math.ceil(left / 1000) }) : '');
    say('leave', over ? t('ui.close') : t('race.leave'));

    const table = get('results');
    table.hidden = !over || !s.results;
    if (s.results !== drawnResults) {
      drawnResults = s.results;
      table.replaceChildren(
        ...(s.results ?? []).map(({ id, ms }) => {
          const row = document.createElement('li');
          row.appendChild(document.createElement('span')).textContent = driver(id);
          row.appendChild(document.createElement('b')).textContent = ms === null ? t('race.dnf') : raceTime(ms);
          return row;
        }),
      );
    }
  };
}
