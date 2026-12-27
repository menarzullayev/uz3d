// The big map: find a sight by name, or tap anywhere, and the way there shows on the small map. Loaded when opened.
import { PLACES, TRAVEL, travelFare } from '@uz3d/core/rules/explore';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import type { City } from './minimap.ts';
import { findPlaces } from './places.ts';
import { Sheet, show } from './sheet.tsx';
import type { Spot, Waypoint } from './waypoint.ts';

/** A tap this close to a sight's dot, in screen pixels, means the sight. */
const TAP = 16;

interface Props {
  lang: Lang;
  city: City;
  /** Where the car is and where it looks; the game goes on behind the window, but the player is not driving. */
  car: { x: number; z: number; yaw: number };
  waypoint: Waypoint;
  /** Undefined when nobody can be taken: off the line, or on foot. `found` are the places the player has been to. */
  travel: { found: ReadonlySet<string>; go(code: string): void } | undefined;
  onClose(): void;
}

function CityMap({ lang, city, car, waypoint, travel, onClose }: Props) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const [typed, setTyped] = useState('');
  const [target, setTarget] = useState(waypoint.target);
  const [here, setHere] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const choice = useRef<HTMLDivElement>(null);
  const { picture, scale, minX, minZ } = city;
  // only what is on this map: the small prototype city does not reach every sight
  const places = findPlaces(
    typed,
    car.x,
    car.z,
    (p) => p.x >= minX && p.x <= minX + picture.width / scale && p.z >= minZ && p.z <= minZ + picture.height / scale,
  );
  const mark = (spot: Spot | undefined, reach?: number) => {
    const stands = waypoint.set(spot, car.x, car.z, reach);
    setTarget(waypoint.target);
    setHere(spot !== undefined && !stands);
  };
  const chosen = (p: { x: number; z: number }) => target?.[0] === p.x && target[1] === p.z;
  // the chosen sight, when it is far enough to be taken there for a fare
  const sight = travel && target ? PLACES.find((p) => p.kind === 'sight' && chosen(p)) : undefined;
  const far = sight ? Math.hypot(sight.x - car.x, sight.z - car.z) : 0;
  const fare = sight && far >= TRAVEL.near ? travelFare(far) : undefined;
  // north up; `at` gives the pixels of a place on a square of `size`, `k` is pixels for a metre
  const view = (size: number) => {
    const fit = size / Math.max(picture.width, picture.height);
    const left = (size - picture.width * fit) / 2;
    const top = (size - picture.height * fit) / 2;
    const k = fit * scale;
    const at = (x: number, z: number): [number, number] => [left + (x - minX) * k, top + (z - minZ) * k];
    return { fit, left, top, k, at };
  };

  // a mouse and keyboard player types at once; on a phone the keyboard would cover the map
  useEffect(() => {
    if (matchMedia('(pointer:fine)').matches) input.current!.focus();
  }, []);

  // chosen from the list on a phone, the buttons for it are above, out of sight
  useEffect(() => {
    // touch only: a keyboard's focus stays in the list. Braces: a browser may return a promise here
    if (matchMedia('(pointer:coarse)').matches) choice.current?.scrollIntoView({ block: 'nearest' });
  }, [target]);

  useEffect(() => {
    const element = canvas.current!;
    const size = element.clientWidth;
    const dense = Math.min(devicePixelRatio, 2);
    element.width = element.height = Math.round(size * dense);
    const g = element.getContext('2d')!;
    g.scale(dense, dense);
    const { fit, left, top, at } = view(size);
    g.drawImage(picture, left, top, picture.width * fit, picture.height * fit);
    g.lineWidth = 2;
    g.strokeStyle = '#0d1b36';
    const shape = (fill: string, trace: () => void) => {
      g.beginPath();
      trace();
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.stroke();
    };
    const way = waypoint.route;
    if (way.length) {
      g.beginPath();
      for (let i = 0; i < way.length; i += 2) g.lineTo(...at(way[i], way[i + 1]));
      g.strokeStyle = '#2fd4c4';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#0d1b36';
      g.lineWidth = 2;
    }
    for (const p of places) shape('#ffb100', () => g.arc(...at(p.x, p.z), 6, 0, Math.PI * 2));
    if (target) {
      const [x, y] = at(...target);
      shape('#2fd4c4', () => {
        g.moveTo(x, y - 11);
        g.lineTo(x + 11, y);
        g.lineTo(x, y + 11);
        g.lineTo(x - 11, y);
      });
    }
    g.translate(...at(car.x, car.z));
    g.rotate(Math.PI - car.yaw);
    g.strokeStyle = '#fff';
    shape('#b3213a', () => {
      g.moveTo(0, -10);
      g.lineTo(7, 9);
      g.lineTo(0, 4);
      g.lineTo(-7, 9);
    });
  });

  return (
    <Sheet title={t('map.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-map">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (places[0]) mark([places[0].x, places[0].z], places[0].reach);
          }}
        >
          <label className="uz-field">
            {t('map.search')}
            <input
              ref={input}
              className="uz-input"
              type="search"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </label>
        </form>
        {/* a keyboard chooses from the list below */}
        <canvas
          ref={canvas}
          role="img"
          aria-label={t('map.picture')}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const { left, top, k, at } = view(box.width);
            const [tapX, tapY] = [e.clientX - box.left, e.clientY - box.top];
            const off = (p: { x: number; z: number }) => Math.hypot(at(p.x, p.z)[0] - tapX, at(p.x, p.z)[1] - tapY);
            const near = places.toSorted((a, b) => off(a) - off(b))[0];
            if (near && off(near) < TAP) mark([near.x, near.z], near.reach);
            else mark([minX + (tapX - left) / k, minZ + (tapY - top) / k]);
          }}
        />
        {target && (
          <div className="uz-map__go" ref={choice}>
            <button type="button" className="uz-btn uz-btn--primary" onClick={onClose}>
              {t('map.go')}
            </button>
            <button type="button" className="uz-btn uz-btn--danger" onClick={() => mark(undefined)}>
              {t('map.clear')}
            </button>
            {fare && travel!.found.has(sight!.code) && (
              <button
                type="button"
                className="uz-btn"
                onClick={() => {
                  travel!.go(sight!.code);
                  onClose();
                }}
              >
                {t('map.travel', { fare })}
              </button>
            )}
          </div>
        )}
        <p role="status">
          {here
            ? t('map.here')
            : fare && !travel!.found.has(sight!.code)
              ? t('play.refused.not-found')
              : places.length
                ? ''
                : t('map.nothing')}
        </p>
        <ul>
          {places.map((p) => (
            <li key={p.code}>
              <button type="button" aria-pressed={chosen(p)} onClick={() => mark([p.x, p.z], p.reach)}>
                <span>{t(`place.${p.code}` as Key)}</span>
                <span>
                  {p.metres < 1000
                    ? t('map.metres', { n: Math.round(p.metres / 10) * 10 })
                    : t('map.km', { n: Math.round(p.metres / 100) / 10 })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}

export function openMap(props: Omit<Props, 'onClose'>): void {
  show((close) => <CityMap {...props} onClose={close} />);
}
