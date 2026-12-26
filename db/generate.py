"""Turns the compact model (model/*.er) into schema.sql.  python generate.py | python generate.py --check

DSL
  schema <name> | <Uzbek title>
  table <name> | <Uzbek description>
    <col> <type>[!] [uk] [ix] [=default] [| comment]              ! = NOT NULL
    <col> > schema.table        FK, NOT NULL        >? nullable        >! NOT NULL + unique (1:1)        >?! nullable + unique
    pk(a,b)  uk(a,b)  ck(<expr>)  ix(a,b)  part(<ts column>)
    pkfk > schema.table         primary key that is also the FK to a supertype table
    +prov  provenance columns     -time  no created_at / updated_at     -upd  append-only (no updated_at)
Every table gets `id uuid primary key default uuidv7()` unless pk(...) or pkfk is given.
"""
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
TYPES = {"text": "text", "int": "integer", "small": "smallint", "big": "bigint", "bool": "boolean", "ts": "timestamptz",
         "date": "date", "time": "time", "json": "jsonb", "uuid": "uuid", "bytes": "bytea", "real": "real", "double": "double precision",
         "interval": "interval", "inet": "inet", "tstzrange": "tstzrange", "i18n": "core.i18n", "tiyin": "bigint", "som": "bigint",
         "texts": "text[]", "ints": "integer[]", "point": "geometry(Point,4326)", "pointz": "geometry(PointZ,4326)",
         "line": "geometry(LineString,4326)", "linez": "geometry(LineStringZ,4326)", "area": "geometry(MultiPolygon,4326)",
         "geom": "geometry(Geometry,4326)", "geomz": "geometry(GeometryZ,4326)", "solid": "geometry(PolyhedralSurfaceZ,4326)",
         "conf": "real", "emb1024": "vector(1024)", "emb768": "vector(768)"}
GEOM = {"point", "pointz", "line", "linez", "area", "geom", "geomz", "solid"}
RESERVED = {"user", "order", "group", "table", "column", "check", "default", "end", "window", "references", "primary"}


class ModelError(Exception):
    pass


def parse():
    schemas, tables, errors = {}, {}, []
    schema = table = None
    for f in sorted((HERE / "model").glob("*.er")):
        for no, raw in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            line = raw.split("#", 1)[0].rstrip() if not raw.lstrip().startswith("ck(") else raw.rstrip()
            if not line.strip():
                continue
            where = f"{f.name}:{no}"
            head = line.strip()
            if head.startswith("schema "):
                name, title = [x.strip() for x in head[7:].split("|", 1)]
                schema = name
                schemas[name] = title
                continue
            if head.startswith("table "):
                parts = [x.strip() for x in head[6:].split("|")]
                if len(parts) != 2:
                    errors.append(f"{where}: table qatori 2 qismli bo'lsin: {head[:60]}")
                    parts = (parts + [""])[:2]
                key = f"{schema}.{parts[0]}"
                if key in tables:
                    errors.append(f"{where}: takror jadval {key}")
                table = tables[key] = {"schema": schema, "name": parts[0], "desc": parts[1], "cols": [],
                                       "pk": None, "uk": [], "ck": [], "ix": [], "part": None, "prov": False, "time": True, "upd": True, "where": where}
                continue
            if head in ("+prov", "-time", "-upd"):
                table["prov"] |= head == "+prov"
                if head == "-time":
                    table["time"] = False
                if head == "-upd":
                    table["upd"] = False
                continue
            m = re.match(r"^(pk|uk|ix|part)\((.*)\)$", head)
            if m:
                cols = [c.strip() for c in m.group(2).split(",")]
                if m.group(1) == "pk":
                    table["pk"] = cols
                elif m.group(1) == "part":
                    table["part"] = cols[0]
                else:
                    table[m.group(1)].append(cols)
                continue
            if head.startswith("ck("):
                table["ck"].append(head[3:-1])
                continue
            body, _, comment = head.partition(" | ")
            m = re.match(r"^(\w+)\s*(>\?!|>!|>\?|>)\s*([\w.]+)$", body.strip())
            if m:
                name, op, target = m.groups()
                if name == "pkfk":
                    name = "id"
                    table["pk"] = ["id"]
                    op = ">"
                    table["super"] = target
                table["cols"].append({"name": name, "type": "uuid", "null": "?" in op, "uk": "!" in op, "fk": target, "comment": comment.strip(), "where": where})
                continue
            m = re.match(r"^(\w+)\s+(enum\([^)]*\)|num\(\d+,\d+\)|vec\d+|\w+)(!?)((?:\s+(?:uk|ix))*)(?:\s*=(.+))?$", body.strip())
            if not m:
                errors.append(f"{where}: tushunarsiz qator: {head[:80]}")
                continue
            name, typ, nn, flags, default = m.groups()
            if not (typ.startswith(("enum(", "num(", "vec")) or typ in TYPES):
                errors.append(f"{where}: noma'lum tur {typ}")
            if name in RESERVED:
                errors.append(f"{where}: band so'z {name}")
            table["cols"].append({"name": name, "type": typ, "null": not nn, "uk": "uk" in flags, "ix": "ix" in flags,
                                  "default": default.strip() if default else None, "comment": comment.strip(), "where": where})
    return schemas, tables, errors


def finish(tables, errors):
    for key, t in tables.items():
        if t["pk"] is None:
            t["cols"].insert(0, {"name": "id", "type": "uuid", "null": False, "default": "uuidv7()", "comment": "", "auto": True})
            t["pk"] = ["id"]
        elif "id" in t["pk"] and all(c["name"] != "id" for c in t["cols"]):  # pk(id,<partition column>)
            t["cols"].insert(0, {"name": "id", "type": "uuid", "null": False, "default": "uuidv7()", "comment": "", "auto": True})
        if t["prov"]:
            t["cols"] += [
                {"name": "source_id", "type": "uuid", "null": True, "fk": "pipe.data_source", "comment": "Ma'lumot manbasi", "auto": True},
                {"name": "source_ref", "type": "text", "null": True, "comment": "Manbadagi asl raqam, masalan OSM id", "auto": True},
                {"name": "confidence", "type": "conf", "null": True, "comment": "Ishonch darajasi, 0 dan 1 gacha", "auto": True},
                {"name": "valid_from", "type": "ts", "null": True, "comment": "", "auto": True},
                {"name": "valid_to", "type": "ts", "null": True, "comment": "", "auto": True}]
            t["ck"] += ["confidence between 0 and 1", "valid_to is null or valid_from is null or valid_to > valid_from"]
        if t["time"]:
            t["cols"].append({"name": "created_at", "type": "ts", "null": False, "default": "now()", "comment": "", "auto": True})
            if t["upd"]:
                t["cols"].append({"name": "updated_at", "type": "ts", "null": False, "default": "now()", "comment": "", "auto": True})
        names = [c["name"] for c in t["cols"]]
        errors += [f"{t['where']}: {key} da takror ustun {n}" for n, c in Counter(names).items() if c > 1]
        for group in [t["pk"], *t["uk"], *t["ix"]] + ([[t["part"]]] if t["part"] else []):
            errors += [f"{t['where']}: {key} da {c} ustuni yo'q" for c in group if c not in names]
        if t["part"] and t["part"] not in t["pk"]:
            t["pk"] = [*t["pk"], t["part"]]
        for c in t["cols"]:
            if c.get("fk"):
                target = tables.get(c["fk"])
                if target is None:
                    errors.append(f"{c.get('where', key)}: {key}.{c['name']} -> {c['fk']} jadvali yo'q")
                elif target["part"]:
                    errors.append(f"{c.get('where', key)}: {key}.{c['name']} bo'lingan jadvalga bog'lanmaydi: {c['fk']}")
                elif target["pk"] is not None and len(target["pk"]) > 1:
                    errors.append(f"{c.get('where', key)}: {key}.{c['name']} -> {c['fk']} ning kaliti murakkab")


def sql_type(c):
    t = c["type"]
    if t.startswith("enum("):
        return "text"
    if t.startswith("num("):
        return "numeric" + t[3:]
    if t.startswith("vec"):
        return "real[]"
    return TYPES[t]


def quote(s):
    return "'" + s.replace("'", "''") + "'"


def ddl(schemas, tables):
    out = ["-- Yaratilgan fayl: db/generate.py. Qo'lda o'zgartirilmaydi, manba: db/model/*.er",
           "create extension if not exists postgis;", "create extension if not exists pg_trgm;", "create extension if not exists btree_gist;", "create extension if not exists vector;",
           *[f"create schema {s};" for s in schemas],
           "create domain core.i18n as jsonb check (jsonb_typeof(value) = 'object' and value <> '{}'::jsonb and value - array['uz','uz_latn','uz_cyrl','kaa','ru','en'] = '{}'::jsonb);",
           "comment on domain core.i18n is 'Ko''p tilli matn: uz (yangi alifbo, asosiy), uz_latn va uz_cyrl (hosila), kaa, ru, en';"]
    fks, idx, notes = [], [], [f"comment on schema {s} is {quote(t)};" for s, t in schemas.items()]
    for key, t in tables.items():
        lines = []
        for c in t["cols"]:
            s = f"  {c['name']} {sql_type(c)}"
            if c.get("default"):
                s += f" default {c['default']}"
            if not c["null"]:
                s += " not null"
            lines.append(s)
            if c["type"].startswith("enum("):
                values = ", ".join(quote(v.strip()) for v in c["type"][5:-1].split(","))
                lines.append(f"  constraint {t['name']}_{c['name']}_ck check ({c['name']} in ({values}))")
            if c["type"].startswith("vec"):
                lines.append(f"  constraint {t['name']}_{c['name']}_ck check (cardinality({c['name']}) = {c['type'][3:]})")
            if c["type"] in ("tiyin", "som") and not c["name"].startswith(("delta", "balance")):
                lines.append(f"  constraint {t['name']}_{c['name']}_ck check ({c['name']} >= 0)")
        lines.append(f"  primary key ({', '.join(t['pk'])})")
        lines += [f"  unique ({', '.join(u)})" for u in t["uk"]]
        lines += [f"  unique ({c['name']}{', ' + t['part'] if t['part'] and c['name'] != t['part'] else ''})" for c in t["cols"] if c.get("uk")]
        lines += [f"  check ({c})" for c in t["ck"]]
        out.append(f"create table {key} (\n" + ",\n".join(lines) + "\n)" + (f" partition by range ({t['part']})" if t["part"] else "") + ";")
        if t["part"]:
            out.append(f"create table {key}_default partition of {key} default;")
        covered = {t["pk"][0]} | {u[0] for u in t["uk"]} | {i[0] for i in t["ix"]} | {c["name"] for c in t["cols"] if c.get("uk")}
        for c in t["cols"]:
            if c.get("fk"):
                action = " on delete cascade" if t.get("super") == c["fk"] and c["name"] == "id" else ""
                fks.append(f"alter table {key} add constraint {t['name']}_{c['name']}_fk foreign key ({c['name']}) references {c['fk']} (id){action};")
                if c["name"] not in covered:
                    idx.append(f"create index on {key} ({c['name']});")
            elif c["type"] in GEOM:
                idx.append(f"create index on {key} using gist ({c['name']});")
            elif c["type"].startswith("emb"):
                idx.append(f"create index on {key} using hnsw ({c['name']} vector_cosine_ops) with (m = 16, ef_construction = 200);")
            elif c.get("ix"):
                idx.append(f"create index on {key} ({c['name']});")
            if c.get("comment"):
                notes.append(f"comment on column {key}.{c['name']} is {quote(c['comment'])};")
        idx += [f"create index on {key} ({', '.join(i)});" for i in t["ix"]]
        notes.append(f"comment on table {key} is {quote(t['desc'])};")
    return "\n".join(out + fks + idx + notes) + "\n"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    schemas, tables, errors = parse()
    finish(tables, errors)
    if errors:
        print(f"{len(errors)} xato:")
        print("\n".join("  " + e for e in errors[:70]))
        sys.exit(1)
    target, text = HERE / "schema.sql", ddl(schemas, tables)
    if "--check" in sys.argv:
        if target.read_text(encoding="utf-8") != text:
            sys.exit("schema.sql eskirgan: python db/generate.py")
    else:
        target.write_text(text, encoding="utf-8", newline="\n")
    fk = sum(bool(c.get("fk")) for t in tables.values() for c in t["cols"])
    print(f"sxema {len(schemas)} | jadval {len(tables)} | ustun {sum(len(t['cols']) for t in tables.values())} | aloqa {fk}")


if __name__ == "__main__":
    main()
