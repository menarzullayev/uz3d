// The car's radio. It only says whether it plays: what is heard is the sound's (src/audio). The first scene's tune goes
// on in it once one drives; `.` or a [data-radio] button turns it off and on, and off is remembered. Without the scene it
// starts off.
import type { Ctx } from '../engine/feature.ts';
import type {} from '../scene/index.ts';
import { read, write } from '../ui/settings.ts';

declare module '../engine/feature.ts' {
  interface Services {
    radio: { readonly on: boolean; toggle(): void };
  }
  interface Events {
    'radio:change': boolean;
  }
}

/** '0' once the player has turned it off. */
const KEY = 'uz3d.radio';

export function carRadio(ctx: Ctx) {
  let on = false;
  const set = (next: boolean) => {
    if (on === next) return;
    on = next;
    ctx.emit('radio:change', on);
  };
  const toggle = () => {
    // before one drives there is nothing to turn: it comes on at `driving`
    if ((ctx.find('scene')?.phase ?? 'driving') !== 'driving' || ctx.find('player')?.onFoot) return;
    write(KEY, on ? '0' : '1');
    set(!on);
  };
  ctx.on('scene:phase', ({ phase }) => {
    if (phase === 'driving') set(read(KEY) !== '0');
  });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Period' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.target instanceof Element && e.target.closest('input, textarea'))) toggle();
  });
  addEventListener('click', (e) => {
    const button = e.target instanceof Element && e.target.closest<HTMLElement>('[data-radio]');
    if (!button) return;
    button.blur();
    toggle();
  });
  ctx.provide('radio', {
    get on() {
      return on;
    },
    toggle,
  });
}
