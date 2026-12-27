# Test server

One computer on the home network with Docker. Plain `docker` commands, no compose plugin.

```bash
export UZ3D_STAGING=<ssh name>        # never written into the repository
node deploy/staging.mjs assets        # once, and after the heavy files change; the road graph goes when it differs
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
  than 26 hours, or holds less than half of the accounts to keep that the last one of the daily loop held.
- One daily dump a day, and the dumps from before updates, are kept for 14 days. Nothing is saved or removed while the
  database has no account to keep, or less than half of those of the last daily dump (`~/uz3d/daily/kept`): a lost
  database must not push the good dumps out. Kept are those who signed in and guests who have played; a guest who never
  played is swept away after a month and is not counted. If the drop is right, remove that file. All dumps lie on the same disk as the
  database, so a dead disk takes both. A copy elsewhere needs a place to put it.
- No dump is begun unless the disk has room for the whole database and 1 GB more. A daily dump that was not made says
  so in capitals (`NO DAILY DUMP`, with why) in `staging.mjs status` and `staging.mjs daily`, and is tried again in ten
  minutes.
- Of the testers' pictures the newest 2000 are kept, 200 MB at the most; older ones are let go by the daily loop. What
  was written with them stays.
- No container may gain rights (`no-new-privileges`). The tunnel's image is pinned by its digest: to move it, take the
  new release's digest with `docker buildx imagetools inspect cloudflare/cloudflared:<version>`.
- Before every update the database is dumped to `~/uz3d/dumps`, then the migrations run. A rollback changes the code
  only: the newer tables stay, and `db/README.md` says how to undo a migration.
- Passwords and ticket keys are made on the server at the first update and stay in `~/uz3d/secrets`.
- The account server and the game server log in to the database as their own roles (`uz3d_api`, `uz3d_game`), which an
  update gives new passwords each time; only migrations, dumps and the commands of this file use the superuser. Neither
  server is started when its login is a superuser's or does not work.
- The servers take each visitor's address from the proxy. On the house network the limit on new guests is raised to 300
  in ten minutes: the load tools make 500 guests from one address.

## A cache in front (Cloudflare), when there is an account

Nothing is switched on. `staging.mjs assets` gives the city's folder a name made from its content and switches the
manifest to it when everything has arrived, one upload at a time; a city that was replaced stays for a day, for the
tabs still open on it (about 3 GB each); the web server says `immutable` for those files and for the built
scripts, `no-cache` for every other one. The tunnel puts Cloudflare in front; by default it keeps only some file
types (not `.glb`, `.ktx2` or `.json`), so it needs one Cache Rule: path starts with `/assets/` or `/code/` →
eligible for cache, with the origin's `Cache-Control`. The models and sounds outside the city have fixed names and
are asked about each time; keeping those for a year needs the client to ask for them by content.

A model goes out packed: publishing leaves a `.gz` beside each `.glb` (an update does the same for those already there),
and the web server hands that out, so no visitor costs the server's processor. A tile shrinks to under 60 %. Send
assets only from a checkout that does this: an older one leaves the old `.gz` beside a new model until the next update.

## The tunnel (off until turned on)

`staging.mjs tunnel on` starts `cloudflared` on the server. It opens no port: the tunnel connects out, and reaches the
web server from inside at `http://uz3d-web:81`. The address is open to whoever knows it (nothing lists it: `noindex`),
so the game server takes adults only: `staging.mjs adults on` first. Before turning it on:

1. The security review is passed and the permission to use the network is written down (who, when).
2. The open security points (kept by the team, not in this repository) are read and accepted or closed.
3. In Cloudflare: one public hostname, its service `http://uz3d-web:81` and nothing else (not `:80`, no private
   network), "Always Use HTTPS" on, and the Cache Rule above. **No script can see what is set there.** Look in
   Cloudflare before every `on`: the route names port 81. Should it name `:80`, the proxy answers `404` to whatever
   carries Cloudflare's mark.
4. On the server: `TUNNEL_TOKEN=…` in `~/uz3d/tunnel.env`, the public address in `~/uz3d/public-url`.
5. `staging.mjs tunnel check` passes: both servers tell players apart through port 81 and believe no claimed address on port 80; and port 81
   has no `/panel/`, `/health/game`, `/api/mod/*` or `/api/staff/*` (moderators work from the house network).

6. The `cloudflared` container is on a network of its own with the web server (`uz3d-edge`): from it there is no way to
   the database, the game or the account server except through the proxy.
7. New guests: with the tunnel on one address may make 200 in ten minutes (the account service's own default is 30;
   without the tunnel it is 300 here), because a mobile provider puts hundreds of phones behind one address. The limit
   for everybody together (3000) is as it was.
8. After it is on, from outside: the answer carries `Strict-Transport-Security`, `Content-Security-Policy` and
   `X-Robots-Tag: noindex`, and `http://` goes to `https://`.

`tunnel on` itself refuses without adults only, the token and an https address, when the newest backup does not restore
or is old, or when step 5 fails. `tunnel off` stops it, also while something else runs, and it stays off.

Turned on, it comes back by itself, and only checked:

- **After an update, a rollback, a restore or `adults on`** it is closed first, and `tunnel on` is run again at the end.
  Should that fail, the tunnel is off and `status` says why; the next of these tries again.
- **After a restart of the server** the containers start by themselves, the tunnel too, but the web server answers `503`
  to everything from Cloudflare until `uz3d-gate` has seen that the servers answer, that a daily dump of the last
  26 hours is there and that the address check passes. `status` says `THE PUBLIC WAY IN IS SHUT` and why; the gate looks
  again every minute. (The gate has no way to Docker or out of the house: it only writes the file the web server looks
  for, in memory, so a restart takes it away.)

`down` stops everything; the next `up` brings the tunnel back.
The `cloudflared` container has a way out, so it can also reach devices in the house network; stopping that takes a
firewall rule on the server, which is not there.

## Checking a phone without a cable (iPhone)

Open `http://<server>:8480/check/` on the phone, held sideways. The page loads the game, drives for a minute as
`tools/phone/bench.mjs --drive` does and sends the numbers; `node deploy/staging.mjs iphone` prints what has arrived.

Faults on players' devices (the page sends them to `/api/faults`, kept 30 days): `node deploy/staging.mjs faults`
prints the thirty most frequent, with the place in the source for the build that is running now.
The page runs the game as a new guest each time and keeps nothing on the phone. It is for the house network only
(port 81 answers 404).

## While people play

The owner gives the address out. Whoever gets it gets `/sinov/` (deploy/sinov) beside the address of the game;
that page tells them what is kept about them and for how long.

Once a day, from this computer:

1. `node deploy/staging.mjs reports`: what testers wrote, BLOCKS first, 50 to a page (`reports 2`), with how many are open.
   A blocker goes to the owning team the same day. What is dealt with is closed: `reports close <number> <why>`.
2. `node deploy/staging.mjs faults`: what broke without anybody writing. A new one with many meetings is a blocker too.
3. `node deploy/staging.mjs status`: that the way in is open, the newest dump, the free disk; `NO DAILY DUMP` in capitals
   when the loop has made none.
4. `node deploy/staging.mjs daily`: players, how far newcomers got in ten minutes, frames by tier. The step where
   most stop is the next thing to make easier; a `low` tier under 25 frames goes to the performance queue.

Scale: blocks (cannot go on, or loses money or the account), hurts (something does not work), annoys (looks wrong).
