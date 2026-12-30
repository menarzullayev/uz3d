// Where the player comes to stand is the server's to say, and it may be across the city from the middle. The loading
// screen stays, or comes back, until the ground there is drawn: nobody should see their car stand on bare earth.
import type { Ctx } from './feature.ts';

/** How long the server may take to say the place, and the ground to come, ms. Then the game goes on as it is. */
const [WORD, GROUND] = [4000, 12_000];
/** A step this long is an arrival, not a correction, metres. */
const FAR = 200;

export function createArrival(ctx: Ctx, wait: HTMLElement, pause = { word: WORD, ground: GROUND }) {
  let place: { x: number; z: number } | undefined;
  let told = () => {};
  let open = false;
  let turn = 0;
  const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  const drawn = (x: number, z: number) =>
    Promise.race([ctx.find('world')?.settled?.(x, z), after(pause.ground)]).catch(() => {}); // told by who failed

  ctx.provide('settleLater', true);
  // Heard before the car is put there: this listener is the first.
  ctx.on('net:place', ({ x, z }) => {
    place = { x, z };
    told();
    const from = ctx.find('player')?.position;
    if (!open || !from || Math.hypot(x - from.x, z - from.z) < FAR) return;
    // The first scene has its own way to hide a change of place (src/ui): no loading screen in the middle of it.
    if ((ctx.find('scene')?.phase ?? 'driving') !== 'driving') return;
    const mine = ++turn;
    wait.querySelector('progress')?.removeAttribute('value'); // how much is to come is not known here
    wait.hidden = false;
    void drawn(x, z).then(() => {
      if (mine === turn) wait.hidden = true;
    });
  });

  return {
    /** Resolves when the first picture has its ground: where the server says, or where the car stands without one. */
    async first() {
      const link = ctx.find('link');
      const late = performance.now() + pause.word;
      // Whoever has to say their age or sign in first is not kept waiting for a place: it comes after the door.
      while (!place && link?.state === 'connecting' && performance.now() < late)
        await Promise.race([new Promise<void>((done) => (told = done)), after(100)]);
      // A copy: the car's own place moves with it.
      let { x, z } = place ?? ctx.find('player')?.position ?? { x: 0, z: 0 };
      await drawn(x, z);
      // Told only now, while the ground of another place was coming.
      while (place && Math.hypot(place.x - x, place.z - z) >= FAR) {
        ({ x, z } = place);
        await drawn(x, z);
      }
      open = true;
    },
  };
}
