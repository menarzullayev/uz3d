// The road graph as the traffic reads it: unlike the rest of the server it needs the closed roads too.
import fs from 'node:fs';
import path from 'node:path';
import { readRoads, type ServerGraph } from '@uz3d/core/roadfile';

/**
 * The graph with its closed roads: the lights stand where those meet the others too. roads.bin beside roads.json is a
 * third of the size and of the collector's pause; one written before it kept the closed roads is passed over.
 */
export function graphOf(file: string): ServerGraph {
  const compact = path.join(path.dirname(file), 'roads.bin');
  const written = (f: string) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs;
  const made = path.basename(file) === 'roads.json' ? written(compact) : undefined;
  if (made !== undefined && made >= (written(file) ?? 0)) {
    try {
      const graph = readRoads(fs.readFileSync(compact));
      if (graph.roads.some((r) => !r.drive)) return graph;
    } catch (e) {
      console.error('roads.bin cannot be read, the traffic reads roads.json:', e); // half written, say
    }
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
