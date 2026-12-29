/**
 * The city: the tiles of pipeline/city, streamed around the camera. `?world=prototype` draws the small flat city instead,
 * for tests and the flight benchmark.
 */
import type { Feature } from '../engine/feature.ts';
import type { World } from './prototype.ts';
import { startPrototype } from './prototype-view.ts';
import { startStreaming } from './stream.ts';

declare module '../engine/feature.ts' {
  interface Services {
    world: World;
    /**
     * Provided before the start by whoever knows where the player will stand only later (the server says): the city then
     * fetches no tile until `world.settled(x, z)` is called. Without it the first picture is the middle of the city.
     */
    settleLater: true;
  }
}

let frame: ((dt: number) => void) | undefined;

export const world: Feature = {
  name: 'world',
  async start(ctx) {
    frame = await (ctx.params.get('world') === 'tiles' ? startStreaming(ctx) : startPrototype(ctx));
  },
  update(dt) {
    frame?.(dt);
  },
};
export default world;
