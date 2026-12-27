// The road graph of the whole city for everybody on the server who asks: read once.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { readRoads, type ServerGraph } from '@uz3d/core/roadfile';

let held: { file: string; graph: ServerGraph } | undefined;

/**
 * Only the roads one drives on. `file` is `roads.json` of pipeline/city; the compact `roads.bin` beside it is read instead
 * when it is there: a third of the size, and its numbers stay out of the JavaScript heap.
 */
export function roadGraph(file: string): ServerGraph {
  if (held?.file !== file) {
    const compact = path.join(path.dirname(file), 'roads.bin');
    const graph: ServerGraph = existsSync(compact)
      ? readRoads(readFileSync(compact))
      : JSON.parse(readFileSync(file, 'utf8'));
    held = { file, graph: { ...graph, roads: graph.roads.filter((r) => r.drive) } };
  }
  return held.graph;
}
