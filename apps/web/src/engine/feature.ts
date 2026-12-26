/**
 * How the teams' code meets without touching each other's files.
 * Every folder in src/ with an index.ts default-exports one Feature; it is found and started by itself, nobody has to add it
 * to a list. A feature shares objects through `provide` / `use` and tells news through `emit` / `on`.
 * A folder adds its own entries by declaration merging:
 *   declare module '../engine/feature.ts' { interface Services { fleet: Fleet } interface Events { 'car:changed': string } }
 */
import type { Stage } from './stage.ts';

// biome-ignore lint/suspicious/noEmptyInterface: filled by declaration merging
export interface Services {}
export interface Events {
  /** Everything has started and the first frame is about to be drawn. */
  ready: undefined;
}

export interface Ctx {
  stage: Stage;
  params: URLSearchParams;
  provide<K extends keyof Services>(name: K, value: Services[K]): void;
  /** The service, or an error that names the missing one. */
  use<K extends keyof Services>(name: K): Services[K];
  /** The service if its feature is switched on. */
  find<K extends keyof Services>(name: K): Services[K] | undefined;
  emit<K extends keyof Events>(name: K, value: Events[K]): void;
  /** Returns the function that stops listening. */
  on<K extends keyof Events>(name: K, f: (value: Events[K]) => void): () => void;
}

export interface Feature {
  name: string;
  /** Names of features that must start earlier. */
  after?: string[];
  start(ctx: Ctx): Promise<void> | void;
  /** Before every frame. dt in seconds, at most 0.1. */
  update?(dt: number, ctx: Ctx): void;
}

export function createCtx(stage: Stage, params: URLSearchParams): Ctx {
  const services = new Map<string, unknown>();
  const listeners = new Map<string, Set<(v: never) => void>>();
  return {
    stage,
    params,
    provide(name, value) {
      if (services.has(name as string)) throw new Error(`service "${String(name)}" is provided twice`);
      services.set(name as string, value);
    },
    use(name) {
      if (!services.has(name as string))
        throw new Error(`service "${String(name)}" is missing: is its feature started earlier?`);
      return services.get(name as string) as never;
    },
    find: (name) => services.get(name as string) as never,
    emit(name, value) {
      for (const f of listeners.get(name) ?? []) f(value as never);
    },
    on(name, f) {
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set.add(f as never));
      return () => void set.delete(f as never);
    },
  };
}
