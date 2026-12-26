// Driving with one thumb: holding the pad is gas, sliding steers, pulling down brakes. It speaks to the car the way
// a keyboard does, so the driving code knows nothing about it.

const CODE = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD' } as const;
type Held = keyof typeof CODE;

/** CSS px from where the thumb landed: small shakes steer nothing, and braking takes a clear pull. */
const DEAD = 18;
const PULL = 48;
const REACH = 46;

export function thumbKeys(dx: number, dy: number): Held[] {
  const keys: Held[] = [dy > PULL ? 's' : 'w'];
  if (dx < -DEAD) keys.push('a');
  if (dx > DEAD) keys.push('d');
  return keys;
}

/** `pad` catches the thumb; `ring` jumps to where it landed and `knob` follows it. */
export function bindStick(pad: HTMLElement, ring: HTMLElement, knob: HTMLElement): void {
  let thumb: { id: number; x: number; y: number } | undefined;
  let held: Held[] = [];
  const hold = (next: Held[]) => {
    for (const k of held) if (!next.includes(k)) dispatchEvent(new KeyboardEvent('keyup', { code: CODE[k] }));
    for (const k of next) if (!held.includes(k)) dispatchEvent(new KeyboardEvent('keydown', { code: CODE[k] }));
    held = next;
  };
  const release = () => {
    thumb = undefined;
    hold([]);
    ring.style.left = ring.style.top = knob.style.transform = '';
    pad.classList.remove('held');
  };
  pad.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press must not open a menu
  pad.addEventListener('pointerdown', (e) => {
    if (thumb) return; // a second finger does not move the first one's centre
    thumb = { id: e.pointerId, x: e.clientX, y: e.clientY };
    pad.setPointerCapture(e.pointerId);
    const box = pad.getBoundingClientRect();
    ring.style.left = `${e.clientX - box.left}px`;
    ring.style.top = `${e.clientY - box.top}px`;
    pad.classList.add('held', 'used');
    hold(thumbKeys(0, 0));
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== thumb?.id) return;
    const dx = e.clientX - thumb.x;
    const dy = e.clientY - thumb.y;
    const k = Math.min(1, REACH / (Math.hypot(dx, dy) || 1));
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    hold(thumbKeys(dx, dy));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    pad.addEventListener(type, (e) => {
      if (e.pointerId === thumb?.id) release();
    });
  addEventListener('blur', release);
}
