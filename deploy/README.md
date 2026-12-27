# Test server

One computer on the home network with Docker. Plain `docker` commands, no compose plugin.

```bash
export UZ3D_STAGING=<ssh name>        # never written into the repository
node deploy/staging.mjs assets        # once, and after the heavy files change
node deploy/staging.mjs up            # the committed HEAD; if it does not answer, the version before comes back
node deploy/staging.mjs rollback
node deploy/staging.mjs status        # also: down
node deploy/staging.mjs cache         # what a cache in front of the site may keep (every night)
node deploy/staging.mjs load 600      # 500 artificial players on the running code, measured on that computer
node deploy/staging.mjs backup        # a dump now; one is also made every day
node deploy/staging.mjs drill         # restore the newest dump into a throw-away database (every night)
node deploy/staging.mjs restore daily/<name>.dump
```

The page is at `http://<the computer's address>:8480`, on the home network only.

- Containers `uz3d-db`, `uz3d-game`, `uz3d-api`, `uz3d-web`; volumes `uz3d-db`, `uz3d-saves`; everything else in `~/uz3d`.
- The database, game and account containers are on `uz3d-int`, which has no way out. The web container is also on
  `uz3d-front`, which publishes the port and masquerades nothing: replies from other devices cannot come back to it, but
  its packets can still leave, and it can reach the computer itself. A hard block needs a firewall rule of the computer.
  The image build has the network, as any build does.
- The port is bound to the address the computer has at the time of the update: give it a fixed address in the router.
- Old versions are removed after each update; Docker's build cache is not (`docker builder prune`, for the whole host).
- A restore is first tried in a throw-away database with no network, then what is there now is dumped, so it can be
  taken back. The dump goes into a database of another name, which takes the name only when it is whole: a restore that
  fails or is cut short leaves the old one. Accounts erased and sessions ended after the dump was made come back with
  it: erase them again.
- Only one of restore, drill, update, rollback, backup and down runs at a time.
- A drill fails on a dump with no account in it. The drill of the newest daily dump also fails when that one is older
  than 26 hours, or holds less than half of the accounts of the last one the daily loop made.
- One daily dump a day, and the dumps from before updates, are kept for 14 days. Nothing is saved or removed while the
  database has no account, or less than half of those of the last daily dump (`~/uz3d/daily/seen`): a lost database
  must not push the good dumps out. If the drop is right, remove that file. All dumps lie on the same disk as the
  database, so a dead disk takes both. A copy elsewhere needs a place to put it.
- Before every update the database is dumped to `~/uz3d/dumps`, then the migrations run. A rollback changes the code
  only: the newer tables stay, and `db/README.md` says how to undo a migration.
- Passwords and ticket keys are made on the server at the first update and stay in `~/uz3d/secrets`.
- Behind this proxy the account service sees one address for everybody, so its request limit is shared. The limit on new
  guests is raised to 300 in ten minutes for the same reason.

## A cache in front (Cloudflare), when there is an account

Nothing is switched on. `staging.mjs assets` gives the city's folder a name made from its content and switches the
manifest to it when everything has arrived, one upload at a time; a city that was replaced stays for a day, for the
tabs still open on it (about 2 GB each); the web server says `immutable` for those files and for the built
scripts, `no-cache` for every other one. The tunnel puts Cloudflare in front; by default it keeps only some file
types (not `.glb`, `.ktx2` or `.json`), so it needs one Cache Rule: path starts with `/assets/` or `/code/` →
eligible for cache, with the origin's `Cache-Control`. The models and sounds outside the city have fixed names and
are asked about each time; keeping those for a year needs the client to ask for them by content.
