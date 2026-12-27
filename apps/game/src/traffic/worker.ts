// The traffic's own thread. The city's road graph keeps some 200 MB alive, and collecting garbage beside that stops a
// thread for up to a third of a second: here it holds up the traffic for a moment, not the whole city.
import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { readRoads } from '../../../../pipeline/city/src/roadfile.ts';
import { Roads } from './roads.ts';
import { type Model, type Obstacle, Traffic } from './traffic.ts';

/** What the server's thread asks for: one step of the traffic with what else is in the city. */
export interface Ask {
  dt: number;
  time: number;
  players: [x: number, z: number][];
  /** Where players have been put down since the last step. */
  put: [x: number, z: number][];
  others: Obstacle[];
}

/** Read in a function, so that what the traffic does not keep of the file can go. */
function roads(file: string) {
  // The same roads as typed arrays outside the heap, which the collector does not go through: twice as quick a pause.
  const packed = file.replace(/\.json$/, '.bin');
  const graph =
    packed !== file && fs.existsSync(packed)
      ? readRoads(fs.readFileSync(packed))
      : JSON.parse(fs.readFileSync(file, 'utf8'));
  return new Roads(graph.roads, graph.turns, graph.signals);
}

const { file, count, models } = workerData as { file: string; count: number; models: Model[] };
let players: Ask['players'] = [];
const traffic = new Traffic({ roads: roads(file), models, count, focus: () => players });

parentPort!.postMessage(null); // ready: the roads are read
parentPort!.on('message', (ask: Ask) => {
  players = ask.players;
  traffic.obstacles(ask.others);
  for (const [x, z] of ask.put) traffic.vacate(x, z);
  traffic.step(ask.dt, ask.time);
  const cars = traffic.snapshot();
  parentPort!.postMessage(cars, [cars.buffer]);
});
