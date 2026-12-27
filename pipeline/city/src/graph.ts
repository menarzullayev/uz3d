/** The road network as a graph: ways cut at junctions and traffic lights, turn restrictions, and what reaches what. */
import { toWorld } from '@uz3d/core';
import { nameByAddresses } from './addresses.ts';
import { type Highway, highway } from './highway.ts';
import { mapped } from './names.ts';
import type { Osm, Tags } from './opl.ts';
import type { Zebra } from './street.ts';

export interface Edge extends Highway {
  /** OSM way id and the number of the piece. */
  id: string;
  /** OSM node ids of both ends: from a to b is "forward". */
  a: string;
  b: string;
  /** x, z pairs in world metres. */
  line: number[];
  bridge: boolean;
  tunnel: boolean;
  layer: number;
  /** Uzbek (as mapped), Russian, English. */
  name?: string;
  nameRu?: string;
  nameEn?: string;
}
/** Coming from a road, at a node, onto a road: forbidden, or the only way allowed. */
export type Turn = [from: string, via: string, to: string, kind: 'no' | 'only'];
export interface Graph {
  edges: Edge[];
  turns: Turn[];
  /** Nodes with a traffic light. */
  signals: string[];
  /** Zebra crossings over carriageways. */
  zebras: Zebra[];
  /** Restrictions that go over a whole way instead of a node; they are left out. */
  skippedTurns: number;
}

/** Where a carriageway passes a crossing with painted bars, with the direction and width of the road there. */
function zebras(osm: Osm, ways: { way: { tags: Tags }; kind: Highway; nodes: number[] }[]) {
  const out: Zebra[] = [];
  const done = new Set<number>();
  const at = (n: number) => toWorld(...osm.points.get(n)!);
  const off = (v?: string) => !v || v === 'no';
  // Bars are laid from the height of the ground, so not on a bridge or in a tunnel.
  for (const { kind, nodes } of ways.filter(({ way }) => off(way.tags.bridge) && off(way.tags.tunnel)))
    for (const [i, n] of nodes.entries()) {
      const tags = osm.nodeTags.get(n);
      if (!kind.drive || tags?.highway !== 'crossing' || done.has(n)) continue;
      if (tags.crossing === 'unmarked' || tags['crossing:markings'] === 'no') continue;
      const [a, b] = [at(nodes[i - 1] ?? n), at(nodes[i + 1] ?? n)];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (!length) continue;
      done.add(n);
      const { x, z } = at(n);
      const round = (v: number) => Math.round(v * 1000) / 1000;
      out.push([round(x), round(z), round((b.x - a.x) / length), round((b.z - a.z) / length), kind.width]);
    }
  return out;
}

export function buildGraph(osm: Osm): Graph {
  const ways = osm.ways.flatMap((way) => {
    const kind = highway(way.tags);
    const nodes = way.nodes.filter((n, i) => osm.points.has(n) && n !== way.nodes[i - 1]);
    return kind && nodes.length > 1 ? [{ way, kind, nodes }] : [];
  });
  // A node is cut where ways meet or end, and at a traffic light.
  const uses = new Map<number, number>();
  for (const { nodes } of ways)
    nodes.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === nodes.length - 1 ? 2 : 1)));
  const light = (n: number) => osm.nodeTags.get(n)?.highway === 'traffic_signals';

  const edges: Edge[] = [];
  const signals = new Set<string>();
  const ofWay = new Map<number, Edge[]>();
  for (const { way, kind, nodes } of ways) {
    const tags = way.tags;
    const layer = Number.parseInt(tags.layer ?? '', 10) || 0;
    const bridge = !!tags.bridge && tags.bridge !== 'no';
    const tunnel = !!tags.tunnel && tags.tunnel !== 'no' && tags.tunnel !== 'building_passage';
    const own: Edge[] = [];
    let from = 0;
    for (let i = 1; i < nodes.length; i++) {
      if (i < nodes.length - 1 && uses.get(nodes[i])! < 2 && !light(nodes[i])) continue;
      const line = nodes.slice(from, i + 1).flatMap((n) => {
        const { x, z } = toWorld(...osm.points.get(n)!);
        return [Math.round(x * 100) / 100, Math.round(z * 100) / 100];
      });
      for (const n of [nodes[from], nodes[i]]) if (light(n)) signals.add(`${n}`);
      own.push({
        ...kind,
        id: `${way.id}:${own.length}`,
        a: `${nodes[from]}`,
        b: `${nodes[i]}`,
        line,
        bridge,
        tunnel,
        // The map often leaves the level out where "bridge" or "tunnel" says enough.
        layer: layer || (bridge ? 1 : tunnel ? -1 : 0),
        name: mapped(tags),
        nameRu: tags['name:ru'],
        nameEn: tags['name:en'],
      });
      from = i;
    }
    edges.push(...own);
    ofWay.set(way.id, own);
  }

  const turns: Turn[] = [];
  let skippedTurns = 0;
  for (const r of osm.relations) {
    const rule = r.tags.restriction ?? r.tags['restriction:motorcar'];
    if (r.tags.type !== 'restriction' || !/^(no|only)_/.test(rule ?? '')) continue;
    if (/\b(motorcar|motor_vehicle)\b/.test(r.tags.except ?? '')) continue; // cars are excused
    const via = r.members.find((m) => m.role === 'via');
    if (via?.type !== 'n') {
      skippedTurns++;
      continue;
    }
    const at = `${via.ref}`;
    const touching = (role: string) =>
      r.members
        .filter((m) => m.role === role && m.type === 'w')
        .flatMap((m) => ofWay.get(m.ref) ?? [])
        .filter((e) => e.a === at || e.b === at);
    // A U-turn ban on a way that runs through the node must not forbid going straight on.
    const back = rule === 'no_u_turn';
    const way = (e: Edge) => e.id.split(':')[0];
    for (const f of touching('from'))
      for (const t of touching('to'))
        if (!back || way(f) !== way(t) || f.id === t.id)
          turns.push([f.id, at, t.id, rule.startsWith('no') ? 'no' : 'only']);
  }
  nameByAddresses(osm, edges);
  return { edges, turns, signals: [...signals], zebras: zebras(osm, ways), skippedTurns };
}

export const length = (line: number[]) => {
  let sum = 0;
  for (let i = 2; i < line.length; i += 2) sum += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
  return sum;
};

/**
 * Share of the drivable length (each direction counted) from which every other part of it can be reached and which
 * can be reached from everywhere: the largest strongly connected component. Turning round is allowed at dead ends only.
 */
export function connected({ edges, turns }: Graph): number {
  // State 2i drives edge i forward, 2i + 1 backward.
  const n = edges.length * 2;
  const open = (s: number) => edges[s >> 1].drive && edges[s >> 1].lanes[s & 1] > 0;
  const tail = (s: number) => (s & 1 ? edges[s >> 1].b : edges[s >> 1].a);
  const head = (s: number) => (s & 1 ? edges[s >> 1].a : edges[s >> 1].b);
  const from = new Map<string, number[]>();
  for (let s = 0; s < n; s++) {
    if (!open(s)) continue;
    const list = from.get(tail(s));
    if (list) list.push(s);
    else from.set(tail(s), [s]);
  }
  const no = new Set<string>();
  const only = new Map<string, Set<string>>();
  for (const [f, via, to, kind] of turns) {
    if (kind === 'no') no.add(`${f}|${via}|${to}`);
    else only.set(`${f}|${via}`, (only.get(`${f}|${via}`) ?? new Set()).add(to));
  }
  const next = (s: number) => {
    const node = head(s);
    const e = edges[s >> 1];
    const all = from.get(node) ?? [];
    const onward = all.filter((t) => t >> 1 !== s >> 1);
    const must = only.get(`${e.id}|${node}`);
    return (onward.length ? onward : all).filter((t) => {
      const to = edges[t >> 1].id;
      return !no.has(`${e.id}|${node}|${to}`) && (!must || must.has(to));
    });
  };

  // Tarjan without recursion.
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  const work: { s: number; to: number[]; i: number }[] = [];
  const lengths = edges.map((e) => length(e.line));
  let count = 0;
  let total = 0;
  let best = 0;
  const visit = (s: number) => {
    index[s] = low[s] = count++;
    stack.push(s);
    onStack[s] = 1;
    work.push({ s, to: next(s), i: 0 });
  };
  for (let start = 0; start < n; start++) {
    if (!open(start)) continue;
    total += lengths[start >> 1];
    if (index[start] >= 0) continue;
    visit(start);
    while (work.length) {
      const top = work[work.length - 1];
      if (top.i < top.to.length) {
        const t = top.to[top.i++];
        if (index[t] < 0) visit(t);
        else if (onStack[t]) low[top.s] = Math.min(low[top.s], index[t]);
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low[parent.s] = Math.min(low[parent.s], low[top.s]);
      if (low[top.s] !== index[top.s]) continue;
      let size = 0;
      let s: number;
      do {
        s = stack.pop()!;
        onStack[s] = 0;
        size += lengths[s >> 1];
      } while (s !== top.s);
      best = Math.max(best, size);
    }
  }
  return total ? best / total : 0;
}
