"""The 4 x 4 km prototype scene of apps/web/src/world/prototype.ts from an OSM extract. The real tiles will replace it.

Usage: python prototype.py <pbf> <assets>/city/prototype/scene.json. Coordinates are decimetres from Amir Temur square, x east, z south.
"""
import json
import math
import sys
import time

import osmium

LON0, LAT0, HALF = 69.2797, 41.3113, 2000.0
MX, MZ = 111320 * math.cos(math.radians(LAT0)), 111070
ROADS = {"motorway": 16, "trunk": 16, "primary": 14, "secondary": 11, "tertiary": 9, "residential": 6, "living_street": 5, "unclassified": 6,
         "service": 4, "pedestrian": 5, "footway": 2, "motorway_link": 7, "trunk_link": 7, "primary_link": 7, "secondary_link": 6, "tertiary_link": 6}
GREEN = {("leisure", "park"), ("leisure", "garden"), ("landuse", "grass"), ("landuse", "forest"), ("natural", "wood"), ("leisure", "pitch"), ("landuse", "recreation_ground")}


def xz(lon, lat):
    return round((lon - LON0) * MX * 10), round((LAT0 - lat) * MZ * 10)


def inside(p):
    return abs(p[0]) <= HALF * 10 and abs(p[1]) <= HALF * 10


def number(v):
    try:
        return float((v or "").replace("m", "").split(";")[0].strip())
    except ValueError:
        return None


class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.buildings, self.roads, self.green, self.water, self.trees = [], [], [], [], []

    def node(self, n):
        if n.tags.get("natural") == "tree":
            p = xz(n.location.lon, n.location.lat)
            if inside(p):
                self.trees.append(p)

    def way(self, w):
        k = w.tags.get("highway")
        if k in ROADS and abs(w.nodes[0].lon - LON0) < 0.1 and abs(w.nodes[0].lat - LAT0) < 0.08 and w.tags.get("tunnel") != "yes" and w.tags.get("area") != "yes":
            pts = [xz(n.lon, n.lat) for n in w.nodes if n.location.valid()]
            pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
            if len(pts) > 1 and any(map(inside, pts)):
                lanes = number(w.tags.get("lanes"))
                self.roads.append([round((lanes * 3.4 if lanes and lanes >= 2 else ROADS[k]) * 10), k in ("footway", "pedestrian"), [c for p in pts for c in p]])

    def area(self, a):
        t = a.tags
        kind = "b" if "building" in t else "w" if t.get("natural") == "water" else "g" if any(t.get(k) == v for k, v in GREEN) else None
        if not kind:
            return
        for outer in a.outer_rings():
            first = outer[0]
            if abs(first.lon - LON0) > 0.05 or abs(first.lat - LAT0) > 0.04:  # far away: skip before copying the ring
                return
            ring = [xz(n.lon, n.lat) for n in outer][:-1]
            if len(ring) < 3:
                continue
            c = (sum(p[0] for p in ring) // len(ring), sum(p[1] for p in ring) // len(ring))
            if not inside(c):
                continue
            rings = [ring] + [r for r in ([xz(n.lon, n.lat) for n in inner][:-1] for inner in a.inner_rings(outer)) if len(r) > 2]
            flat = [[v for p in r for v in p] for r in rings]
            if kind == "b":
                h, lv = number(t.get("height")), number(t.get("building:levels"))
                self.buildings.append({"c": c, "h": h if h and 2 < h < 400 else lv * 3.2 if lv and 0 < lv < 90 else None, "r": flat,
                                       "a": abs(sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))) / 200})
            else:
                (self.water if kind == "w" else self.green).append(flat)


t0 = time.monotonic()
h = H()
h.apply_file(sys.argv[1], locations=True, filters=[osmium.filter.KeyFilter("building", "highway", "leisure", "landuse", "natural")])
known = [b for b in h.buildings if b["h"]]
grid = {}
for b in known:
    grid.setdefault((b["c"][0] // 1500, b["c"][1] // 1500), []).append(b)
filled = 0
for b in h.buildings:
    if b["h"]:
        continue
    gx, gz = b["c"][0] // 1500, b["c"][1] // 1500
    near = sorted(o["h"] for i in (-1, 0, 1) for j in (-1, 0, 1) for o in grid.get((gx + i, gz + j), []) if 0.6 < o["a"] / max(b["a"], 1) < 1.7 and math.dist(o["c"], b["c"]) < 1500)
    b["h"] = near[len(near) // 2] if near else 3.4 if b["a"] < 260 else 6.4 if b["a"] < 700 else 12.8
    filled += 1
out = {"source": "OpenStreetMap", "half": HALF, "buildings": [[round(b["h"] * 10), b["r"]] for b in h.buildings], "roads": h.roads, "green": h.green, "water": h.water, "trees": [c for p in h.trees for c in p]}
json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
print(f"bino {len(h.buildings)} (balandligi taxmin {filled}), yo'l {len(h.roads)}, yashil {len(h.green)}, suv {len(h.water)}, daraxt {len(h.trees)}, {time.monotonic() - t0:.0f} s")
