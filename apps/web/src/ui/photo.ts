// The photographer: the camera leaves the car, turns round it, and the player chooses the lens, what is sharp and the
// hour, then keeps the picture with the game's name on it. Nothing is sent anywhere. Loaded when first asked for.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import type { Ctx } from '../engine/feature.ts';

export interface Lens {
  /** Degrees round the car and above the ground, metres away. */
  round: number;
  above: number;
  far: number;
  /** The lens, degrees from top to bottom: a long one is small. */
  fov: number;
  /** How blurred what is not the car gets, 0 to 100. */
  blur: number;
  hour: number;
}

interface Place {
  x: number;
  y: number;
  z: number;
}

const RAD = Math.PI / 180;

/** Where the camera stands, looking at `at`. */
export function orbit(at: Place, { round, above, far }: Lens): Place {
  const flat = Math.cos(above * RAD) * far;
  return {
    x: at.x + Math.sin(round * RAD) * flat,
    y: at.y + Math.sin(above * RAD) * far,
    z: at.z + Math.cos(round * RAD) * flat,
  };
}

/** Metres that fit a car: an upright screen is narrow, so the camera stands farther. */
export const back = (aspect: number): number => Math.min(20, Math.max(7, 6 / aspect));

/** What is sharp: the car's near side rather than its middle, or the lens would blur the end it sees. */
export function focus(at: Place, from: Place): Place {
  const t = Math.min(1.2 / Math.hypot(from.x - at.x, from.y - at.y, from.z - at.z), 0.3);
  return { x: at.x + (from.x - at.x) * t, y: at.y + (from.y - at.y) * t, z: at.z + (from.z - at.z) * t };
}

/** Points spread evenly over a disk of radius 1 (a sunflower's): the places an open lens sees from. */
export const aperture = (n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const [r, a] = [Math.sqrt((i + 0.5) / n), i * 2.399963];
    return [Math.cos(a) * r, Math.sin(a) * r];
  });

/** Radius of the widest opening, metres. */
const OPEN = 0.09;
/** Pictures laid over one another for the blur: enough that no double edges show. */
const LOOKS = 32;
/** Milliseconds without a touch before the blur is worked out on the screen. */
const STILL = 350;

const SLIDERS: [keyof Lens, Key, number, number, number][] = [
  ['round', 'photo.round', -180, 180, 2],
  ['above', 'photo.above', 1, 70, 1],
  ['far', 'photo.far', 3, 30, 0.5],
  ['fov', 'photo.lens', 20, 75, 1],
  ['blur', 'photo.focus', 0, 100, 5],
  ['hour', 'photo.hour', 0, 23.75, 0.25],
];

export function openPhoto(ctx: Ctx, lang: Lang): void {
  const director = ctx.find('director');
  const player = ctx.find('player');
  if (!director || !player || document.querySelector('.photo')) return;
  const t = (key: Key) => translate(lang, key);
  const { stage } = ctx;
  const { camera } = stage;
  const before = { fov: camera.fov, hour: stage.day.hour };
  // read each time: a car that was still rolling is followed
  const car = () => ({ x: player.position.x, y: player.position.y + (player.onFoot ? 1 : 0.5), z: player.position.z });
  const at = car();
  const lens: Lens = {
    round: Math.round(Math.atan2(camera.position.x - at.x, camera.position.z - at.z) / RAD),
    above: 12,
    far: back(camera.aspect),
    fov: 40,
    blur: 0,
    hour: Math.round(stage.day.hour * 4) / 4,
  };

  const dialog = document.body.appendChild(document.createElement('dialog'));
  // not `.film`: the opening film's styles would pin the buttons over each other; a dialog is never hidden anyway
  dialog.className = 'photo';
  dialog.setAttribute('aria-label', t('photo.title'));
  const shown = dialog.appendChild(document.createElement('canvas'));
  shown.setAttribute('aria-hidden', 'true');
  shown.hidden = true;
  const panel = dialog.appendChild(document.createElement('div'));
  panel.className = 'uz';

  let due: ReturnType<typeof setTimeout> | undefined;
  let open = true;
  const aim = () => {
    const at = car();
    const from = orbit(at, lens);
    camera.position.set(from.x, from.y, from.z);
    camera.lookAt(at.x, at.y, at.z);
    if (camera.fov !== lens.fov) {
      camera.fov = lens.fov;
      camera.updateProjectionMatrix();
    }
    stage.day.set(lens.hour, ctx.use('now')());
  };

  /** The picture as it is kept: with the lens open the views of many places in it are laid over one another. */
  const develop = (): void => {
    const { width, height } = stage.canvas;
    Object.assign(shown, { width, height });
    const g = shown.getContext('2d')!;
    const radius = (lens.blur / 100) * OPEN;
    const views = radius ? aperture(LOOKS) : [[0, 0] as const];
    for (const [i, [x, y]] of views.entries()) {
      aim();
      const sharp = focus(car(), camera.position);
      camera.translateX(x * radius);
      camera.translateY(y * radius);
      camera.lookAt(sharp.x, sharp.y, sharp.z); // what is looked at stays put, so it stays sharp
      stage.render();
      g.globalAlpha = 1 / (i + 1);
      g.drawImage(stage.canvas, 0, 0); // in the same task: the drawing is still there
    }
    g.globalAlpha = 1;
    aim();
  };

  const touched = () => {
    shown.hidden = true;
    clearTimeout(due);
    if (lens.blur)
      due = setTimeout(() => {
        develop();
        shown.hidden = false;
      }, STILL);
  };

  const inputs = new Map<keyof Lens, HTMLInputElement>();
  for (const [name, key, min, max, step] of SLIDERS) {
    const label = panel.appendChild(document.createElement('label'));
    label.appendChild(document.createElement('span')).textContent = t(key);
    const input = label.appendChild(document.createElement('input'));
    Object.assign(input, { type: 'range', className: 'uz-range', min: `${min}`, max: `${max}`, step: `${step}` });
    input.value = `${lens[name]}`;
    input.oninput = () => {
      lens[name] = Number(input.value);
      touched();
    };
    inputs.set(name, input);
  }
  const button = (key: Key, press: () => void, more = '') => {
    const b = panel.appendChild(document.createElement('button'));
    b.type = 'button';
    b.className = `uz-btn ${more}`;
    b.textContent = t(key);
    b.onclick = press;
    return b;
  };
  button(
    'photo.keep',
    () => {
      develop();
      sign(shown, t('app.name'));
      shown.toBlob((blob) => blob && void keep(blob), 'image/jpeg', 0.92);
      touched();
    },
    'uz-btn--primary',
  );
  button('ui.close', () => dialog.close());

  // dragging the city turns the camera, the wheel moves it nearer
  const turn = (name: 'round' | 'above' | 'far', by: number) => {
    const input = inputs.get(name)!;
    const [min, max] = [Number(input.min), Number(input.max)];
    const next = lens[name] + by;
    lens[name] = name === 'round' ? ((((next + 180) % 360) + 360) % 360) - 180 : Math.min(max, Math.max(min, next));
    input.value = `${lens[name]}`;
    touched();
  };
  dialog.onpointermove = (e) => {
    if (!e.buttons || (e.target as Element).closest('.uz')) return;
    turn('round', -e.movementX * 0.3);
    turn('above', e.movementY * 0.2);
  };
  dialog.onwheel = (e) => turn('far', Math.sign(e.deltaY));
  // keys pressed here are the photographer's: the car stays where it is
  dialog.onkeydown = (e) => e.stopPropagation();

  const end = director.take(
    () => {
      if (open) aim();
      return open;
    },
    () => dialog.open && dialog.close(), // another film took the camera
  );
  dialog.addEventListener('close', () => {
    open = false;
    clearTimeout(due);
    end();
    camera.fov = before.fov;
    camera.updateProjectionMatrix();
    stage.day.set(before.hour, ctx.use('now')()); // the clock would only do it two seconds later
    dialog.remove();
  });
  dialog.showModal();
}

/** The game's name in the corner, over its stripe. */
export function sign(canvas: HTMLCanvasElement, name: string): void {
  const g = canvas.getContext('2d')!;
  const size = Math.round(Math.min(canvas.width, canvas.height) * 0.06);
  const [x, y] = [canvas.width - size * 0.6, canvas.height - size * 0.8];
  g.save();
  g.font = `800 ${size}px "Onest Variable", system-ui, sans-serif`;
  g.textAlign = 'right';
  g.shadowColor = 'rgb(4 10 24 / 85%)';
  g.shadowBlur = size / 3;
  g.fillStyle = '#f2f6fc';
  g.fillText(name, x, y);
  const wide = g.measureText(name).width;
  for (const [i, colour] of ['#34d3c2', '#f2b63d', '#c62b47', '#3d6be0'].entries()) {
    g.fillStyle = colour;
    g.fillRect(x - wide + (i * wide) / 4, y + size * 0.18, wide / 4 - 2, size * 0.12);
  }
  g.restore();
}

/** The phone's share sheet where there is one, a file otherwise. */
export async function keep(blob: Blob, name = 'uzlife.jpg'): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      // shut without choosing is not an error; anything else (a slow picture outlived the tap) falls to the file
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
