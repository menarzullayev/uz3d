// A picture together: whoever was spoken to comes to stand beside the player, both face the camera, and the picture is
// the player's to keep. Only on this screen: nothing is sent, and the others see nobody move.
import type { Key } from '@uz3d/i18n';
import type { Ctx } from '../engine/feature.ts';
import type { Person } from './crowd.ts';

/** Metres between the two, and from them to the camera. */
const GAP = 0.75;
const FAR = 2.8;

interface Flat {
  x: number;
  z: number;
}

/**
 * Where all stand for the picture: the camera on the side the game's one looks from, the other one beside the player on
 * the side they are on already, or on the other where there is no room. `free` says whether a place can be stood at.
 */
export function pose(me: Flat, other: Flat, camera: Flat, free: (x: number, z: number) => boolean) {
  const far = Math.hypot(camera.x - me.x, camera.z - me.z);
  const [dx, dz] = far > 0.01 ? [(camera.x - me.x) / far, (camera.z - me.z) / far] : [0, 1];
  const near = (other.x - me.x) * dz - (other.z - me.z) * dx >= 0 ? 1 : -1;
  const at = (side: number) => ({ x: me.x + dz * side * GAP, z: me.z - dx * side * GAP });
  const side = [near, -near].find((s) => free(at(s).x, at(s).z));
  if (side === undefined) return;
  const beside = at(side);
  // No further than the game's camera: there the way is clear.
  const reach = Math.max(1.6, Math.min(FAR, far));
  const middle = { x: (me.x + beside.x) / 2, z: (me.z + beside.z) / 2 };
  return { yaw: Math.atan2(dx, dz), beside, middle, eye: { x: middle.x + dx * reach, z: middle.z + dz * reach } };
}

/** Takes the picture and shows it, with a button that saves it. `me` is the player's body while on foot. */
export function startPhoto(
  ctx: Ctx,
  t: (key: Key) => string,
  me: () => { person: Person; free: (x: number, z: number) => boolean } | undefined,
) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '') => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  };
  const panel = make('dialog', 'uz-talk uz-photo');
  panel.style.cssText =
    'position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(34rem,calc(100% - 24px));height:fit-content;' +
    'max-height:calc(100dvh - 24px);overflow:auto;border:0;border-radius:14px;padding:12px;background:var(--uz-cotton);' +
    'color:var(--uz-ink);font-family:var(--uz-text);box-shadow:var(--uz-lift);z-index:5';
  const picture = make('img');
  picture.style.cssText = 'display:block;width:100%;max-height:70dvh;object-fit:contain;border-radius:8px';
  const row = make('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:8px';
  const keep = make('a', 'uz-btn');
  keep.download = 'toshkent.jpg';
  keep.style.textDecoration = 'none';
  const close = make('button', 'uz-btn');
  close.type = 'button';
  close.onclick = () => panel.close();
  row.append(keep, close);
  panel.append(picture, row);
  document.body.append(panel);

  addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'Escape' || !panel.open || document.querySelector('dialog[open]:not(.uz-talk)')) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // or the same press opens the menu
      panel.close();
    },
    true,
  );

  /** What the camera sees with the two posed; everything is put back before the next frame is drawn. */
  function shoot(other: Person) {
    const player = me();
    if (!player) return;
    const { person } = player;
    const camera = ctx.stage.camera;
    const posed = pose(person.position, other.position, camera.position, player.free);
    if (!posed) return;
    const was = [person, other].map((p) => ({ p, at: p.position.clone(), yaw: p.yaw, action: p.action }));
    const view = { at: camera.position.clone(), turned: camera.quaternion.clone() };
    other.position.set(posed.beside.x, person.position.y, posed.beside.z);
    person.yaw = other.yaw = posed.yaw;
    person.action = other.action = undefined;
    camera.position.set(posed.eye.x, person.position.y + 1.45, posed.eye.z);
    camera.lookAt(posed.middle.x, person.position.y + 1, posed.middle.z);
    ctx.find('people')?.update(0, camera.position);
    ctx.stage.render(); // the drawing is only readable right after it is made
    const source = ctx.stage.renderer.domElement;
    const copy = make('canvas');
    copy.width = Math.min(1280, source.width);
    copy.height = Math.round((copy.width * source.height) / source.width);
    copy.getContext('2d')!.drawImage(source, 0, 0, copy.width, copy.height);
    for (const { p, at, yaw, action } of was) {
      p.position.copy(at);
      p.yaw = yaw;
      p.action = action;
    }
    camera.position.copy(view.at);
    camera.quaternion.copy(view.turned);
    return copy.toDataURL('image/jpeg', 0.9);
  }

  return (other: Person) => {
    const taken = shoot(other);
    if (!taken) return;
    picture.src = keep.href = taken;
    picture.alt = t('photo.alt');
    panel.setAttribute('aria-label', t('photo.alt'));
    keep.textContent = t('photo.save');
    close.textContent = t('nard.close');
    panel.show();
    close.focus();
  };
}
