"""Migration checks against a real PostgreSQL in a throw-away container. Called by test.sh with its name.

Proves: migrations build the same schema as the model, every step can be reverted, data survives, and the runner
refuses edited, unknown, out-of-order and broken files, also when two run at once or one is killed half way.
"""
import difflib
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = sys.argv[1]
STARTED = time.monotonic()
STEPS = 10
done = 0


def step(title):
    global done
    elapsed = time.monotonic() - STARTED
    eta = f"{elapsed / done * (STEPS - done):.0f}s" if done else "Calculating..."
    print(f"Progress: {done}/{STEPS} ({100 * done // STEPS}%) elapsed {elapsed:.0f}s ETA {eta}: {title}", flush=True)
    done += 1


def check(ok, what, detail=""):
    if not ok:
        sys.exit(f"FAILED {what}\n{detail}")


def psql(db):
    return ["docker", "exec", "-i", NAME, "psql", "-h", "127.0.0.1", "-U", "postgres", "-d", db]


def sql(db, text):
    r = subprocess.run([*psql(db), "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], input=text.encode(), capture_output=True)
    check(r.returncode == 0, f"sql on {db}", r.stderr.decode())
    return r.stdout.decode().strip()


def create(db):
    sql("postgres", f"create database {db}")


def migrate(db, action, *args):
    r = subprocess.run([sys.executable, str(HERE / "migrate.py"), action, *args, "--", *psql(db)], capture_output=True)
    return r.returncode, r.stdout.decode() + r.stderr.decode()


def ok(db, action, *args):
    code, out = migrate(db, action, *args)
    check(code == 0, f"migrate {action} on {db}", out)
    return out


def refused(db, action, why, *args):
    code, out = migrate(db, action, *args)
    check(code != 0 and why in out, f"migrate {action} should refuse with '{why}', got {code}", out)


def fingerprint(db):
    return sql(db, (HERE / "fingerprint.sql").read_text(encoding="utf-8"))


def same(a, b, what):
    check(a == b, what, "\n".join(list(difflib.unified_diff(a.splitlines(), b.splitlines(), lineterm="", n=0))[:60]))


def real_migrations():
    versions = [f.name[:4] for f in sorted((HERE / "migrations").glob("*.sql")) if not f.name.endswith(".down.sql")]
    step("model database")
    create("model")
    for f in ("schema.sql", "logic.sql"):
        sql("model", "set client_min_messages = warning;\n" + (HERE / f).read_text(encoding="utf-8"))
    model = fingerprint("model")
    check(len(model.splitlines()) > 5000, "the fingerprint sees the schema", str(len(model.splitlines())))
    for drift in (  # each must change the fingerprint, or the comparison below proves nothing
        "alter table core.language add column z int",
        "comment on table core.unit is 'x'",
        "alter domain core.i18n drop constraint i18n_check",
        "create or replace function core.search_key(value text) returns text language sql immutable as 'select value'",
        "alter table iam.audit disable trigger append_only",
        "drop index geo.street_search_key_idx",
        "grant select on core.language to public",
        "alter table core.unit alter column quantity drop not null",
        "alter table core.unit enable row level security",
        "create policy p on core.unit using (true)",
        "grant usage on schema core to public",
        "grant select (code) on core.unit to public",
        "alter table core.unit set (fillfactor = 70)",
    ):
        seen = sql("model", f"begin; {drift};\n{(HERE / 'fingerprint.sql').read_text(encoding='utf-8')}\nrollback;")
        check(seen != model, f"the fingerprint misses: {drift}")
    same(fingerprint("model"), model, "the drift checks were rolled back")

    step("migrate forward, one by one")
    create("uz3d")
    states = []
    for v in versions:
        ok("uz3d", "up", "--to", v)
        states.append(fingerprint("uz3d"))
        if len(states) == 1:  # data written before the later migrations must survive them
            sql("uz3d", """
                insert into core.code_list(code, name) values ('survivor', '{"uz":"x"}');
                insert into core.language(code, name, script) values ('old', '{"uz":"x"}', 'latin');
                insert into geo.admin_unit(level, name, soato) values ('city', '{"uz":"x"}', 'survivor');
                insert into geo.feature(class, centroid) values ('building', 'SRID=4326;POINT(69.24 41.31)');
                insert into geo.feature_name(feature_id, language_id, kind, value, search_key)
                  select f.id, l.id, 'official', 'Toşkent Çorsu', 'toşkent çorsu' from geo.feature f, core.language l;
                insert into geo.street(admin_unit_id, name, kind, search_key)
                  select id, '{"uz":"Şota"}', 'street', 'şota köçasi' from geo.admin_unit;
                insert into iam.account(public_code) values ('survivor');
                insert into game.player(account_id) select id from iam.account;
                insert into game.xp_rule(code, name, amount) values ('survivor', '{"uz":"x"}', 1);
                insert into game.xp_entry(player_id, rule_id, amount) select p.id, r.id, 1 from game.player p, game.xp_rule r;""")
    same(states[-1], model, "migrations and the model give different schemas")
    check("applied" not in ok("uz3d", "up"), "a second up does nothing")
    keys = "select (select search_key from geo.feature_name) || '|' || (select search_key from geo.street)"
    check(sql("uz3d", keys) == "toshkent chorsu|shota kochasi", "stored search keys follow the new alphabet", sql("uz3d", keys))
    refused("uz3d", "up", "four digit number", "--to", "2")
    check(sql("uz3d", "select idempotency_key = id::text from game.xp_entry") == "t", "old experience rows got a key")

    step("revert every step and apply again")
    for i in range(len(versions) - 1, 0, -1):
        ok("uz3d", "down")
        same(fingerprint("uz3d"), states[i - 1], f"down from {versions[i]} does not give the state before it")
    refused("uz3d", "down", "cannot be reverted")
    ok("uz3d", "up")
    same(fingerprint("uz3d"), model, "up after down")
    check(sql("uz3d", "select name->>'uz' from core.code_list where code = 'survivor'") == "x", "data survived")

    step("a revert that would lose data is refused")
    def refused_at(version, why):
        """Reverts down to `version`, which must then refuse and change nothing."""
        later = [v for v in versions if v > version]
        for _ in later:
            ok("uz3d", "down")
        refused("uz3d", "down", why)
        same(fingerprint("uz3d"), states[versions.index(version)], f"a refused down of {version} changes nothing")
        ok("uz3d", "up")

    sql("uz3d", "update game.xp_entry set idempotency_key = 'taxi:1'")
    refused_at("0003", "payout keys")
    sql("uz3d", "update game.xp_entry set idempotency_key = id::text")
    sql("uz3d", "insert into core.code_list(code, name) values ('latn', '{\"uz_latn\":\"o''zbek\"}')")
    refused_at("0002", "violate the new constraint")

    step("restore from a backup")  # the way back when a step cannot be reverted
    inside = lambda *a: subprocess.run(["docker", "exec", NAME, *a], capture_output=True)
    create("restored")
    for r in (inside("pg_dump", "-h", "127.0.0.1", "-U", "postgres", "-Fc", "-f", "/tmp/uz3d.dump", "uz3d"),
              inside("pg_restore", "-h", "127.0.0.1", "-U", "postgres", "--exit-on-error", "-d", "restored", "/tmp/uz3d.dump")):
        check(r.returncode == 0, "backup and restore", r.stderr.decode())
    same(fingerprint("restored"), model, "the restored database differs")
    check(sql("restored", "select count(*) from core.code_list where code in ('latn', 'survivor')") == "2", "data restored")
    sql("uz3d", "delete from core.code_list where code in ('latn', 'survivor')")


def runner():
    """Small files of its own, so every refusal is checked quickly."""
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        args = ("--dir", str(folder))
        put = lambda name, text: (folder / name).write_text(text, encoding="utf-8")
        put("0001_a.sql", "create table a(x int);")
        put("0001_a.down.sql", "drop table a;")
        put("0002_b.sql", "create table b(x text default 'Ö Ğ Ş Ç');\nselect pg_sleep(1);\n")
        tables = lambda db: sql(db, "select coalesce(string_agg(tablename, ',' order by tablename), '') from pg_tables "
                                    "where schemaname = 'public' and tablename <> 'schema_migration'")
        recorded = lambda db: sql(db, "select string_agg(version, ',' order by version) from public.schema_migration")

        step("two runners at once")
        create("runner")
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: migrate("runner", "up", *args), range(2)))
        check([c for c, _ in results] == [0, 0], "both runners succeed", str(results))
        check(sum(o.count("applied 0002_b") for _, o in results) == 1, "applied once", str(results))

        step("edited and unknown files")
        put("0001_a.sql", "create table a(x bigint);")
        refused("runner", "up", "0001_a was changed", *args)
        put("0001_a.sql", "create table a(x int);")
        unix = (folder / "0002_b.sql").read_bytes().replace(b"\r\n", b"\n")
        (folder / "0002_b.sql").write_bytes(unix.replace(b"\n", b"\r\n"))
        ok("runner", "up", *args)  # another line ending is not a change
        (folder / "0002_b.sql").write_bytes(unix + b"\n")
        refused("runner", "up", "0002_b was changed", *args)  # an added line is
        (folder / "0002_b.sql").write_bytes(unix)
        (folder / "0002_b.sql").rename(folder / "kept.txt")
        refused("runner", "up", "does not know", *args)
        refused("runner", "down", "does not know", *args)
        (folder / "kept.txt").rename(folder / "0002_b.sql")

        step("a broken file leaves no trace")
        put("0004_d.sql", "create table d(x int); select 1/0;")
        refused("runner", "up", "division by zero", *args)
        check((tables("runner"), recorded("runner")) == ("a,b", "0001_a,0002_b"), "half a migration stayed", tables("runner"))

        step("a killed migration leaves no trace")
        put("0004_d.sql", "create table d(x int); select pg_sleep(60);")
        with ThreadPoolExecutor(1) as pool:
            job = pool.submit(migrate, "runner", "up", *args)
            kill = ("select coalesce(bool_or(pg_terminate_backend(pid)), false) from pg_stat_activity "
                    "where datname = 'runner' and query like '%pg_sleep(60)%' and pid <> pg_backend_pid()")
            for _ in range(100):
                if sql("postgres", kill) == "t":
                    break
                time.sleep(0.2)
            code, out = job.result(timeout=30)
        check(code != 0, "a killed migration reports failure", out)
        check((tables("runner"), recorded("runner")) == ("a,b", "0001_a,0002_b"), "half a migration stayed", tables("runner"))
        put("0004_d.sql", "create table d(x int);")
        ok("runner", "up", *args)

        step("order and names")
        put("0003_c.sql", "create table c(x int);")
        refused("runner", "up", "0003_c is older", *args)
        (folder / "0003_c.sql").unlink()
        put("0004_again.sql", "select 1;")
        refused("runner", "up", "same number", *args)
        (folder / "0004_again.sql").unlink()
        shutil.copy(folder / "0004_d.sql", folder / "5_bad.sql")
        refused("runner", "up", "NNNN_words", *args)
        check(tables("runner") == "a,b,d", "refusals changed nothing", tables("runner"))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    real_migrations()
    runner()
    print(f"migrations: all checks passed in {time.monotonic() - STARTED:.0f}s", flush=True)
