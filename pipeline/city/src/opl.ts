/** Reads OSM's "object per line" text, as `osmium cat -f opl,add_metadata=false` writes it. */

export type Tags = Record<string, string>;
export interface OsmWay {
  id: number;
  tags: Tags;
  nodes: number[];
}
export interface OsmRelation {
  id: number;
  tags: Tags;
  members: { type: 'n' | 'w' | 'r'; ref: number; role: string }[];
}
export interface Osm {
  /** Position of every node in degrees: lon, lat. */
  points: Map<number, [number, number]>;
  nodeTags: Map<number, Tags>;
  ways: OsmWay[];
  relations: OsmRelation[];
}

/** Characters that would break the format are written as %<hex code point>%. */
const text = (s: string) => s.replace(/%([0-9a-fA-F]+)%/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));

const tags = (field: string): Tags =>
  Object.fromEntries(
    field
      .split(',')
      .filter(Boolean)
      .map((pair) => {
        const eq = pair.indexOf('=');
        return [text(pair.slice(0, eq)), text(pair.slice(eq + 1))];
      }),
  );

export function parseOpl(source: string): Osm {
  const osm: Osm = { points: new Map(), nodeTags: new Map(), ways: [], relations: [] };
  for (const line of source.split('\n')) {
    if (!line) continue;
    const fields = line.trimEnd().split(' ');
    const id = Number(fields[0].slice(1));
    // Every later field starts with the letter that names it.
    const f: Record<string, string> = {};
    for (let i = 1; i < fields.length; i++) f[fields[i][0]] = fields[i].slice(1);
    const own = f.T ? tags(f.T) : {};
    if (fields[0][0] === 'n') {
      osm.points.set(id, [Number(f.x), Number(f.y)]);
      if (f.T) osm.nodeTags.set(id, own);
    } else if (fields[0][0] === 'w') {
      const nodes = f.N ? f.N.split(',').map((n) => Number(n.slice(1))) : [];
      osm.ways.push({ id, tags: own, nodes });
    } else if (fields[0][0] === 'r') {
      const members = (f.M ? f.M.split(',') : []).map((m) => {
        const at = m.indexOf('@');
        return { type: m[0] as 'n' | 'w' | 'r', ref: Number(m.slice(1, at)), role: text(m.slice(at + 1)) };
      });
      osm.relations.push({ id, tags: own, members });
    }
  }
  return osm;
}
