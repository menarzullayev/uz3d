/**
 * How the teams' code meets without touching each other's files.
 * Every folder in src/ with an index.ts default-exports one Feature; it is found and started by itself, nobody has to add it
 * to a list. A feature shares objects through `provide` / `use` and tells news through `emit` / `on`.
 * A folder adds its own entries by declaration merging:
 *   declare module '../engine/feature.ts' { interface Services { fleet: Fleet } interface Events { 'car:changed': string } }
 */
import { createRegistry, type Registry } from '@uz3d/core';
import type { Stage } from './stage.ts';

// biome-ignore lint/suspicious/noEmptyInterface: filled by declaration merging
export interface Services {}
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
  start(ctx: Ctx): Promise<void> | void;
  /** Before every frame. dt in seconds, at most 0.1. */
  update?(dt: number, ctx: Ctx): void;
}

export function createCtx(stage: Stage, params: URLSearchParams): Ctx {
  const listeners = new Map<string, Set<(v: never) => void>>();
  return {
    ...createRegistry<Services>(),
    stage,
    params,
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
