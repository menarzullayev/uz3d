// The road graph of the whole city for everybody on the server who asks: read once.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { readRoads, type ServerGraph, type ServerRoad } from '@uz3d/core/roadfile';

let held: { file: string; graph: ServerGraph } | undefined;

const written = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs;

/**
 * Only the roads one drives on. `file` is `roads.json` of pipeline/city; the compact `roads.bin` beside it is read instead
 * when it is not older: a third of the size, and its numbers stay out of the JavaScript heap. Everybody asks while the
 * server starts, so the graph is let go a minute later.
 */
export function roadGraph(file: string): ServerGraph {
  if (held?.file !== file) {
    const compact = path.join(path.dirname(file), 'roads.bin');
    const made = path.basename(file) === 'roads.json' ? written(compact) : undefined;
    const graph: ServerGraph =
      made !== undefined && made >= (written(file) ?? 0)
        ? readRoads(readFileSync(compact))
        : JSON.parse(readFileSync(file, 'utf8'));
    // roads.json names the streets, which nobody on the server asks for; roads.bin carries no names.
    const roads = (graph.roads as (ServerRoad & { name?: string; nameRu?: string; nameEn?: string })[])
      .filter((r) => r.drive)
      .map(({ name, nameRu, nameEn, ...road }) => road);
    held = { file, graph: { ...graph, roads } };
    const kept = held;
    setTimeout(() => {
      if (held === kept) held = undefined;
    }, 60_000).unref();
    return kept.graph;
  }
  return held.graph;
}
