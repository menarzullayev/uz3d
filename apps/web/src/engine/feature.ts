/**
 * How the teams' code meets without touching each other's files.
 * Every folder in src/ with an index.ts default-exports one Feature; it is found and started by itself, nobody has to add it
 * to a list. A feature shares objects through `provide` / `use` and tells news through `emit` / `on`.
 * A folder adds its own entries by declaration merging:
 *   declare module '../engine/feature.ts' { interface Services { fleet: Fleet } interface Events { 'car:changed': string } }
 */
import { createRegistry, type Registry } from '@uz3d/core';
import type { Stage } from './stage.ts';

export interface Services {
  /** The server's clock in Unix ms, this device's as long as there is no line: what everybody has to see alike goes by it. */
  now: () => number;
}
export interface Events {
  /** Everything has started and the first frame is about to be drawn. */
  ready: undefined;
}

export interface Ctx extends Registry<Services> {
  stage: Stage;
  params: URLSearchParams;
  emit<K extends keyof Events>(name: K, value: Events[K]): void;
  /** Returns the function that stops listening. */
  on<K extends keyof Events>(name: K, f: (value: Events[K]) => void): () => void;
}

export interface Feature {
  name: string;
  /** Names of features that must start earlier. */
  after?: string[];
  /**
   * Fetches files, at once and beside everybody else's: nothing of the others is there yet. `start` runs when this is done
   * and the features named in `after` have started.
   */
  load?(ctx: Ctx): Promise<void>;
  start(ctx: Ctx): Promise<void> | void;
  /**
   * The first picture does not wait for it: not even its files are asked for before, for they would share the line with
   * what one needs to drive. The game goes on without it when it fails. Nobody may name it in `after`.
   */
  late?: boolean;
  /** Before every frame, once started. dt in seconds, at most 0.1. */
  update?(dt: number, ctx: Ctx): void;
}

/**
 * Starts everything as early as it can, side by side. Resolves when all that is not `late` has started; `running` fills up in
 * the order of `features`, which must be the one of `inOrder`. The late ones start with `late()`: once one can drive.
 */
export async function startAll(features: Feature[], ctx: Ctx): Promise<{ running: Feature[]; late(): void }> {
  const up = new Set<Feature>();
  const out = {
    running: [] as Feature[],
    late() {
      for (const f of features)
        if (f.late) begin(f).catch((e) => console.error(`${f.name} did not start, the game goes on without it:`, e));
    },
  };
  const started = new Map<string, Promise<void>>();
  const begin = (f: Feature) => {
    const own = f.load?.(ctx);
    own?.catch(() => {}); // told below, when its turn comes
    const run = Promise.all((f.after ?? []).map((n) => started.get(n)))
      .then(() => own)
      .then(() => f.start(ctx))
      .then(() => {
        up.add(f);
        out.running = features.filter((g) => up.has(g));
      });
    started.set(f.name, run);
    return run;
  };
  for (const f of features)
    for (const n of f.after ?? [])
      if (features.find((g) => g.name === n)?.late) throw new Error(`feature "${f.name}" waits for the late "${n}"`);
  await Promise.all(features.filter((f) => !f.late).map(begin));
  return out;
}

/** So many frames in a row a feature may fail before it is left out. */
const ENOUGH = 60;

/** Every feature's part of a frame. One that fails must not freeze the picture and the others with it. */
export function createFrames(tell: typeof console.error = console.error) {
  const failed = new Map<Feature, number>();
  const told = new Set<Feature>();
  return (features: readonly Feature[], dt: number, ctx: Ctx) => {
    for (const f of features) {
      const before = failed.get(f) ?? 0;
      if (!f.update || before === ENOUGH) continue;
      try {
        f.update(dt, ctx);
        if (before) failed.delete(f);
      } catch (e) {
        failed.set(f, before + 1);
        if (!told.has(f)) tell(`${f.name} failed in a frame:`, e);
        told.add(f);
        if (before + 1 === ENOUGH) tell(`${f.name} has failed ${ENOUGH} frames in a row and is left out:`, e);
      }
    }
  };
}

export function createCtx(stage: Stage, params: URLSearchParams): Ctx {
  const listeners = new Map<string, Set<(v: never) => void>>();
  return {
    ...createRegistry<Services>(),
    stage,
    params,
    emit(name, value) {
      for (const f of listeners.get(name) ?? []) {
        // the others still hear of it, and whoever says it goes on
        try {
          f(value as never);
        } catch (e) {
          console.error(`a listener to "${String(name)}" failed:`, e);
        }
      }
    },
    on(name, f) {
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set.add(f as never));
      return () => void set.delete(f as never);
    },
  };
}
