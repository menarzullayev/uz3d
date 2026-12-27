// The big map: find a sight by name, or tap anywhere, and the way there shows on the small map. Loaded when opened.
import { PLACES, TRAVEL, travelFare } from '@uz3d/core/rules/explore';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import { findPlaces } from './places.ts';
import { boundsOf, type Street } from './roads.ts';
import { Sheet, show } from './sheet.tsx';
import { centred, firstView, type View, zoomed } from './view.ts';
import type { Spot, Waypoint } from './waypoint.ts';

/** A tap this close to a sight's dot, in screen pixels, means the sight. */
const TAP = 16;
/** A finger that moves more than this is dragging the map, not choosing a place on it. */
const DRAG = 8;

interface Props {
  lang: Lang;
  streets: readonly Street[];
  /** Where the car is and where it looks; the game goes on behind the window, but the player is not driving. */
  car: { x: number; z: number; yaw: number };
  waypoint: Waypoint;
  /** Undefined when nobody can be taken: off the line, or on foot. `found` are the places the player has been to. */
  travel: { found: ReadonlySet<string>; go(code: string): void } | undefined;
  onClose(): void;
}

function CityMap({ lang, streets, car, waypoint, travel, onClose }: Props) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const [typed, setTyped] = useState('');
  const [target, setTarget] = useState(waypoint.target);
  const [here, setHere] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const choice = useRef<HTMLDivElement>(null);
  // the car is always on the map, also when only the streets around the start are known
  const [box] = useState(() => boundsOf([...streets, { p: [car.x, car.z], width: 0 }]));
  const [view, setView] = useState(() => firstView(box, car));
  const press = useRef<{ x: number; y: number; view: View }>(undefined);
  const dragged = useRef(false);
  // only what is on this map: the small prototype city does not reach every sight
  const places = findPlaces(
    typed,
    car.x,
    car.z,
    (p) => p.x >= box.minX && p.x <= box.maxX && p.z >= box.minZ && p.z <= box.maxZ,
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
  // `at` gives the pixels of a place on a square of `size`, `k` is pixels for a metre
  const on = (size: number) => {
    const k = size / view.span;
    const at = (x: number, z: number): [number, number] => [size / 2 + (x - view.x) * k, size / 2 + (z - view.z) * k];
    return { k, at };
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
    const { k, at } = on(size);
    // streets of one width are drawn together: a whole city has thousands
    const widths = new Map<number, Path2D>();
    for (const { p, width } of streets) {
      const wide = Math.max(width > 20 ? 2 : 1, width * k);
      let path = widths.get(wide);
      if (!path) widths.set(wide, (path = new Path2D()));
      path.moveTo(...at(p[0], p[1]));
      for (let i = 2; i < p.length; i += 2) path.lineTo(...at(p[i], p[i + 1]));
    }
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = '#f6f8fb';
    for (const [wide, path] of widths) {
      g.lineWidth = wide;
      g.stroke(path);
    }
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

  // the wheel zooms the map, not the window around it
  useEffect(() => {
    const element = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // by how far it turned: a trackpad sends many small steps, and sideways ones that are no zoom
      if (e.deltaY) setView((v) => zoomed(v, Math.exp(e.deltaY * (e.deltaMode ? 0.14 : 0.004)), box));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [box]);

  return (
    <Sheet title={t('map.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-map">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!places[0]) return;
            mark([places[0].x, places[0].z], places[0].reach);
            setView(centred(view, places[0].x, places[0].z, box));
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
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return; // one finger or the left button drags
            press.current = { x: e.clientX, y: e.clientY, view };
            dragged.current = false;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const from = press.current;
            if (!from || !e.isPrimary) return;
            const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
            if (!dragged.current && Math.hypot(dx, dy) < DRAG) return;
            dragged.current = true;
            const k = e.currentTarget.clientWidth / from.view.span;
            setView(centred(from.view, from.view.x - dx / k, from.view.z - dy / k, box));
          }}
          onPointerUp={(e) => {
            if (e.isPrimary) press.current = undefined;
          }}
          onPointerCancel={(e) => {
            if (e.isPrimary) press.current = undefined;
          }}
          onClick={(e) => {
            if (dragged.current) return;
            const frame = e.currentTarget.getBoundingClientRect();
            const { k, at } = on(frame.width);
            const [tapX, tapY] = [e.clientX - frame.left, e.clientY - frame.top];
            const off = (p: { x: number; z: number }) => Math.hypot(at(p.x, p.z)[0] - tapX, at(p.x, p.z)[1] - tapY);
            const near = places.toSorted((a, b) => off(a) - off(b))[0];
            if (near && off(near) < TAP) mark([near.x, near.z], near.reach);
            else mark([view.x + (tapX - frame.width / 2) / k, view.z + (tapY - frame.width / 2) / k]);
          }}
        />
        <div className="uz-map__zoom">
          <button
            type="button"
            className="uz-btn"
            aria-label={t('map.zoom_in')}
            onClick={() => setView(zoomed(view, 0.5, box))}
          >
            +
          </button>
          <button
            type="button"
            className="uz-btn"
            aria-label={t('map.zoom_out')}
            onClick={() => setView(zoomed(view, 2, box))}
          >
            −
          </button>
        </div>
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
              <button
                type="button"
                aria-pressed={chosen(p)}
                onClick={() => {
                  mark([p.x, p.z], p.reach);
                  setView(centred(view, p.x, p.z, box));
                }}
              >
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
