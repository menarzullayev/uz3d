/** Puts features in an order where everybody starts after the ones named in `after`. Otherwise the given order stays. */
export function inOrder<T extends { name: string; after?: string[] }>(list: T[]): T[] {
  const byName = new Map(list.map((f) => [f.name, f]));
  if (byName.size !== list.length) throw new Error('two features have the same name');
  const out: T[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const visit = (f: T, path: string[]) => {
    if (state.get(f.name) === 'done') return;
    if (state.get(f.name) === 'open') throw new Error(`features wait for each other: ${[...path, f.name].join(' > ')}`);
    state.set(f.name, 'open');
    for (const n of f.after ?? []) {
      const before = byName.get(n);
      if (!before) throw new Error(`feature "${f.name}" needs "${n}", which does not exist`);
      visit(before, [...path, f.name]);
    }
    state.set(f.name, 'done');
    out.push(f);
  };
  for (const f of list) visit(f, []);
  return out;
}
