"""Applies db/migrations in order, through any psql command.

  python db/migrate.py up [--to 0002] -- psql "$DATABASE_URL"
  python db/migrate.py down -- docker exec -i <container> psql -U postgres -d uz3d

`up` applies what is missing, each file in its own transaction. `down` reverts the last applied file with its
`.down.sql`. Applied files are never edited: their checksum is stored and checked. See db/README.md.
"""
import argparse
import hashlib
import re
import subprocess
import sys
from pathlib import Path

LOCK = "do $lock$ begin perform pg_advisory_lock(hashtextextended('uz3d.migrate', 0)); end $lock$;"
HEAD = f"""\\set ON_ERROR_STOP on
set client_min_messages = warning;
{LOCK}
create table if not exists public.schema_migration (
  version text primary key, checksum text not null, applied_at timestamptz not null default now());
"""
# shortcut: every file runs inside a transaction, so no `create index concurrently`; add a marker when a table gets big.


def files(folder):
    """(version, up sql, down sql or None), in order."""
    out = []
    for f in sorted(folder.glob("*.sql")):
        if f.name.endswith(".down.sql"):
            continue
        if not re.fullmatch(r"\d{4}_[a-z0-9_]+\.sql", f.name):
            sys.exit(f"migration name must be NNNN_words.sql: {f.name}")
        down = f.with_name(f.stem + ".down.sql")
        out.append((f.stem, read(f), read(down) if down.exists() else None))
    if len({v[:4] for v, _, _ in out}) != len(out):
        sys.exit("two migrations have the same number")
    return out


def read(path):
    return path.read_text(encoding="utf-8")  # universal newlines: a CRLF checkout has the same checksum


def refuse_if(condition, message):
    return f"do $check$ begin if {condition} then raise exception '{message}'; end if; end $check$;\n"


def guards(found):
    """Stops before any change when the database and this folder do not belong together."""
    known = ",".join(f"'{v}'" for v, _, _ in found)
    out = refuse_if(f"exists (select from public.schema_migration where version <> all (array[{known}]::text[]))",
                    "the database has a migration this checkout does not know")
    for version, up, _ in found:
        checksum = hashlib.sha256(up.encode()).hexdigest()
        out += refuse_if(f"exists (select from public.schema_migration where version = '{version}' and checksum <> '{checksum}')",
                         f"{version} was changed after it was applied")
    return out


def up_script(found, to=None):
    script = HEAD + guards(found)
    for number, (version, up, _) in enumerate(found, 1):
        if to and version[:4] > to:
            break
        checksum = hashlib.sha256(up.encode()).hexdigest()
        script += f"""select not exists (select from public.schema_migration where version = '{version}') as todo \\gset
\\if :todo
{refuse_if(f"exists (select from public.schema_migration where version > '{version}')", f"{version} is older than an applied migration")}begin;
{up}
;
insert into public.schema_migration (version, checksum) values ('{version}', '{checksum}');
commit;
\\echo Progress: {number}/{len(found)} applied {version}
\\endif
"""
    return script


def down_script(found):
    script = HEAD + guards(found)
    for version, _, down in found:  # ascending: after the last one is reverted nothing else can match
        script += f"""select coalesce(max(version) = '{version}', false) as last from public.schema_migration \\gset
\\if :last
"""
        if down is None:
            script += refuse_if("true", f"{version} cannot be reverted, restore the backup instead")
        else:
            script += f"""begin;
{down}
;
delete from public.schema_migration where version = '{version}';
commit;
\\echo reverted {version}
"""
        script += "\\endif\n"
    return script


def main(argv):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("action", choices=["up", "down"])
    p.add_argument("--to", help="stop after this number, for up")
    p.add_argument("--dir", type=Path, default=Path(__file__).resolve().parent / "migrations")
    if "--" not in argv:
        p.error("give the psql command after --")
    cut = argv.index("--")
    a, psql = p.parse_args(argv[:cut]), argv[cut + 1:]
    found = files(a.dir)
    if not found:
        sys.exit(f"no migrations in {a.dir}")
    if a.to and a.to not in {v[:4] for v, _, _ in found}:
        sys.exit(f"--to takes the four digit number of a migration, got {a.to}")
    script = up_script(found, a.to) if a.action == "up" else down_script(found)
    return subprocess.run([*psql, "-X", "-q", "-v", "ON_ERROR_STOP=1"], input=script.encode()).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
