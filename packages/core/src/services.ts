/** Objects that parts of the program share by name, typed by the interface `S` the parts extend. */
export interface Registry<S> {
  provide<K extends keyof S>(name: K, value: S[K]): void;
  /** The service, or an error that names the missing one. */
  use<K extends keyof S>(name: K): S[K];
  /** The service if its feature is there. */
  find<K extends keyof S>(name: K): S[K] | undefined;
}
export function createRegistry<S>(): Registry<S> {
  const services = new Map<keyof S, unknown>();
  return {
    provide(name, value) {
      if (services.has(name)) throw new Error(`service "${String(name)}" is provided twice`);
      services.set(name, value);
    },
    use(name) {
      if (!services.has(name)) throw new Error(`service "${String(name)}" is missing: name its feature in "after"`);
      return services.get(name) as never;
    },
    find: (name) => services.get(name) as never,
  };
}
