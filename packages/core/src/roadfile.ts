/**
 * The drivable roads, and those closed to driving that have their lanes mapped (they count for the traffic lights), as one
 * binary file for the game server, `<assets>/build/city/roads.bin`: coordinates and numbers stay typed arrays over the
 * file's bytes, outside the JavaScript heap. `roads.json` stays for everything else.
 *
 * Layout, little endian: u32 magic, u32 length of the header, the header (JSON, padded with spaces to 4 bytes), then
 * f32 line[2 P], f32 y[P], u32 ends[N] (points before the end of each road), u32 a[N], u32 b[N], f32 width[N],
 * u8 speed[N], u8 forward[N], u8 back[N], u8 kind[N], u8 flags[N] (1 bridge, 2 tunnel,
 * 4 closed).
 */
/** What the server reads of one road: the same names as in roads.json. */
export interface ServerRoad {
  id: string;
  a: string;
  b: string;
  line: Float32Array;
  y: Float32Array;
  lanes: [number, number];
  width: number;
  speed: number;
  kind: string;
  /** False on a closed road: nobody drives on it. */
  drive: boolean;
  bridge: boolean;
  tunnel: boolean;
}
/** One road as the pipeline has it; paths, which have no lanes, are left out of the file. */
export type DrawnRoad = Omit<ServerRoad, 'line' | 'y' | 'drive'> & {
  line: ArrayLike<number>;
  y?: ArrayLike<number>;
  drive: boolean;
};
export interface ServerGraph {
  roads: ServerRoad[];
  turns: [from: string, via: string, to: string, kind: 'no' | 'only'][];
  signals: string[];
}
interface Header {
  roads: number;
  points: number;
  kinds: string[];
  /** Names of roads and of nodes, one a line. */
  ids: string;
  nodes: string;
  turns: ServerGraph['turns'];
  signals: string[];
}

const MAGIC = 0x315a5255; // "URZ1"

export function encodeRoads(graph: { roads: DrawnRoad[] } & Pick<ServerGraph, 'turns' | 'signals'>): Uint8Array {
  const roads = graph.roads.filter((r) => r.drive || r.lanes[0] + r.lanes[1] > 0);
  const points = roads.reduce((sum, r) => sum + r.line.length / 2, 0);
  const kinds = [...new Set(roads.map((r) => r.kind))];
  const nodes = new Map<string, number>();
  const node = (id: string) => nodes.get(id) ?? nodes.set(id, nodes.size).size - 1;
  const n = roads.length;
  const line = new Float32Array(points * 2);
  const y = new Float32Array(points);
  const [ends, a, b] = [new Uint32Array(n), new Uint32Array(n), new Uint32Array(n)];
  const width = new Float32Array(n);
  const [speed, forward, back] = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
  const [kind, flags] = [new Uint8Array(n), new Uint8Array(n)];
  let at = 0;
  roads.forEach((r, i) => {
    line.set(r.line, at * 2);
    if (r.y) y.set(r.y, at);
    at += r.line.length / 2;
    ends[i] = at;
    a[i] = node(r.a);
    b[i] = node(r.b);
    width[i] = r.width;
    speed[i] = r.speed;
    [forward[i], back[i]] = r.lanes;
    kind[i] = kinds.indexOf(r.kind);
    flags[i] = (r.bridge ? 1 : 0) | (r.tunnel ? 2 : 0) | (r.drive ? 0 : 4);
  });
  const header: Header = {
    roads: n,
    points,
    kinds,
    ids: roads.map((r) => r.id).join('\n'),
    nodes: [...nodes.keys()].join('\n'),
    turns: graph.turns,
    signals: graph.signals,
  };
  const text = JSON.stringify(header);
  const utf8 = new TextEncoder();
  const head = utf8.encode(text + ' '.repeat((4 - (utf8.encode(text).length % 4)) % 4));
  const start = new Uint32Array([MAGIC, head.length]);
  const parts = [start, head, line, y, ends, a, b, width, speed, forward, back, kind, flags];
  const file = new Uint8Array(parts.reduce((sum, p) => sum + p.byteLength, 0));
  let to = 0;
  for (const p of parts) {
    file.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), to);
    to += p.byteLength;
  }
  return file;
}

export function readRoads(file: Uint8Array): ServerGraph {
  // Typed arrays want their start on a multiple of four; a whole file read at once has it.
  const bytes = file.byteOffset % 4 ? new Uint8Array(file) : file;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new Error('not a road file');
  const length = view.getUint32(4, true);
  const header: Header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length)));
  const { roads: n, points, kinds } = header;
  if (bytes.byteLength !== 8 + length + points * 12 + n * 21) throw new Error('the road file is cut short');
  let at = bytes.byteOffset + 8 + length;
  const take = <T>(
    make: new (buffer: ArrayBufferLike, at: number, count: number) => T,
    count: number,
    size: number,
  ) => {
    const part = new make(bytes.buffer, at, count);
    at += count * size;
    return part;
  };
  const line = take(Float32Array, points * 2, 4);
  const y = take(Float32Array, points, 4);
  const [ends, a, b] = [take(Uint32Array, n, 4), take(Uint32Array, n, 4), take(Uint32Array, n, 4)];
  const width = take(Float32Array, n, 4);
  const [speed, forward, back] = [take(Uint8Array, n, 1), take(Uint8Array, n, 1), take(Uint8Array, n, 1)];
  const [kind, flags] = [take(Uint8Array, n, 1), take(Uint8Array, n, 1)];
  const ids = header.ids.split('\n');
  const nodes = header.nodes.split('\n');
  const roads = Array.from({ length: n }, (_, i): ServerRoad => {
    const from = i ? ends[i - 1] : 0;
    return {
      id: ids[i],
      a: nodes[a[i]],
      b: nodes[b[i]],
      line: line.subarray(from * 2, ends[i] * 2),
      y: y.subarray(from, ends[i]),
      lanes: [forward[i], back[i]],
      width: width[i],
      speed: speed[i],
      kind: kinds[kind[i]],
      drive: !(flags[i] & 4),
      bridge: !!(flags[i] & 1),
      tunnel: !!(flags[i] & 2),
    };
  });
  return { roads, turns: header.turns, signals: header.signals };
}
