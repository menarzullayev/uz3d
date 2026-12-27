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
