// The traffic's own thread. The city's road graph keeps some 200 MB alive, and collecting garbage beside that stops a
// thread for up to a third of a second: here it holds up the traffic for a moment, not the whole city.
import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { Roads } from './roads.ts';
import { type Model, type Obstacle, Traffic } from './traffic.ts';

/** What the server's thread asks for: one step of the traffic with what else is in the city. */
export interface Ask {
  dt: number;
  time: number;
  players: [x: number, z: number][];
  /** Where players have been put down since the last step, and how long their car is. */
  put: [x: number, z: number, length: number][];
  others: Obstacle[];
}

/** Read in a function, so that what the traffic does not keep of the file can go. */
function roads(file: string) {
  // With the closed roads: the lights stand where they meet the others too. shortcut: roads.bin, a third of the size and
  // of the collector's pause, leaves them out; read it here once it keeps them.
  const graph = JSON.parse(fs.readFileSync(file, 'utf8'));
  return new Roads(graph.roads, graph.turns, graph.signals);
}

const { file, count, models, ...start } = workerData as {
  file: string;
  count: number;
  models: Model[];
  players: Ask['players'];
};
let players = start.players;
const traffic = new Traffic({ roads: roads(file), models, count, focus: () => players });

parentPort!.postMessage(null); // ready: the roads are read
parentPort!.on('message', (ask: Ask) => {
  players = ask.players;
  traffic.obstacles(ask.others);
  for (const [x, z, length] of ask.put) traffic.vacate(x, z, length);
  traffic.step(ask.dt, ask.time);
  const cars = traffic.snapshot();
  parentPort!.postMessage(cars, [cars.buffer]);
});
