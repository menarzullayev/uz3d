// The traffic's own thread. The city's road graph keeps some 200 MB alive, and collecting garbage beside that stops a
// thread for up to a third of a second: here it holds up the traffic for a moment, not the whole city.
import { parentPort, workerData } from 'node:worker_threads';
import { roadGraph } from '../roadgraph.ts';
import { type Edge, Roads } from './roads.ts';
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
  const graph = roadGraph(file); // the compact roads.bin where there is one: half the pause of the collector
  // Its lines are Float32Array where `Edge` says number[]; the traffic only reads them by index.
  return new Roads(graph.roads as unknown as Edge[], graph.turns, graph.signals);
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
