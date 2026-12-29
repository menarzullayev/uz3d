// The traffic's own thread. The city's road graph keeps some 200 MB alive, and collecting garbage beside that stops a
// thread for up to a third of a second: here it holds up the traffic for a moment, not the whole city.
import { existsSync, readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { mainLines } from './buses.ts';
import { graphOf } from './graph.ts';
import { Roads } from './roads.ts';
import { realLines, type Transit } from './routes.ts';
import { type Calm, type Model, type Obstacle, Traffic, WIDTH } from './traffic.ts';
import { createWatch, type Driver, type Near } from './watch.ts';

/** What the server's thread asks for: one step of the traffic with what else is in the city. */
export interface Ask {
  dt: number;
  time: number;
  players: [x: number, z: number][];
  /** Where players have been put down since the last step, and how long their car is. */
  put: [x: number, z: number, length: number][];
  calm: Calm[];
  others: Obstacle[];
  /** Who drives by hand, to be watched for offences. */
  drivers: Driver[];
  /** The cars, by their place in the traffic, that should pull in for somebody aboard. */
  halt: number[];
}

/** Read in a function, so that what the traffic does not keep of the file can go. */
function roads(file: string) {
  const graph = graphOf(file);
  return new Roads(graph.roads, graph.turns, graph.signals);
}

const { file, transit, count, models, ...start } = workerData as {
  file: string;
  /** transit.json of the city; without it the buses drive made-up lines. */
  transit?: string;
  count: number;
  models: Model[];
  players: Ask['players'];
};
let players = start.players;
const city = roads(file);
/** The city's real bus routes, matched to its roads once, here. */
function busLines() {
  try {
    if (transit && existsSync(transit)) {
      const { lines, left } = realLines(city, JSON.parse(readFileSync(transit, 'utf8')) as Transit);
      console.log(
        `bus lines: ${lines.length} from ${transit}; left out: ${left.routes} routes, ${left.numbers} numbers, ${left.stops} stops`,
      );
      if (lines.length) return lines;
    }
  } catch (e) {
    // A broken file costs the city its real routes, not its traffic.
    console.error(`bus lines: ${transit}: ${(e as Error).message}`);
  }
  return mainLines(city);
}
const traffic = new Traffic({ roads: city, models, count, focus: () => players, lines: busLines() });

const watch = createWatch(city);
parentPort!.postMessage(null); // ready: the roads are read
parentPort!.on('message', (ask: Ask) => {
  players = ask.players;
  traffic.obstacles(ask.others);
  for (const [x, z, length] of ask.put) traffic.vacate(x, z, length);
  traffic.quiet(ask.calm);
  for (const i of ask.halt) traffic.pullIn(i);
  traffic.step(ask.dt, ask.time);
  const cars = traffic.snapshot();
  // What may have pushed a driver: the traffic's own cars and whatever else is in the city.
  const around: Near[] = [...ask.others];
  if (ask.drivers.length)
    for (let k = 0; k < cars.length; k += WIDTH) {
      const [, , m, x, y, z, yaw, speed] = cars.subarray(k, k + WIDTH);
      around.push({ x, y, z, yaw, speed, length: models[m].length, width: models[m].width });
    }
  const offences = watch(ask.drivers, ask.time, around);
  if (offences.length) parentPort!.postMessage(offences);
  parentPort!.postMessage(cars, [cars.buffer]);
});
