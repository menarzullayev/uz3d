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
- `uz3d-weather` asks one fixed address (the Open-Meteo forecast for the centre of Tashkent) every ten minutes and gives
  the answer to the game server over `uz3d-air`, a network of the two alone; a copy older than half an hour is not given.
  It is on `uz3d-out`, which has a way out as the tunnel's does, and on no network with the database. Without it the game
  goes by its own weather. The request says nothing about anybody.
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
- The game server needs about 2 GB while it starts and 1.4 GB after, on the whole city with 500 cars: the road graph
  (some 90 MB of JSON) is read by the server and again by the traffic's thread. `server.sh` gives the container 5 GB and
  each thread a heap of 2.5 GB (`--max-old-space-size`). Left to itself in a 2 GB container, V8 allows 1.1 GB, the
  traffic's thread runs out, and the update is taken back.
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

## A cache in front (Cloudflare)

`staging.mjs assets` gives the city's folder a name made from its content and switches the manifest to it when
everything has arrived, one upload at a time; a city that was replaced stays for a day, for the tabs still open on it
(about 3 GB each); the web server says `immutable` for those files and for the built scripts, `no-cache` for every
other one. The tunnel puts Cloudflare in front, which by default keeps only some file types (not `.glb`, `.ktx2` or
`.json`): every newcomer's megabytes then come from the house. One Cache Rule would change that (path starts with
`/assets/` or `/code/` → eligible for cache, with the origin's `Cache-Control`); nothing needs it to work. The models
and sounds outside the city have fixed names and are asked about each time; keeping those for a year needs the client
to ask for them by content.

A model goes out packed: publishing leaves a `.gz` beside each `.glb` (an update does the same for those already there),
and the web server hands that out, so no visitor costs the server's processor. A tile shrinks to under 60 %. Send
assets only from a checkout that does this: an older one leaves the old `.gz` beside a new model until the next update.

## The tunnel (off until turned on)

`staging.mjs tunnel on` starts `cloudflared` on the server. It opens no port: the tunnel connects out, and reaches the
web server from inside at `http://uz3d-web:81`. The address is open to whoever knows it (nothing lists it: `noindex`),
so the game server takes adults only: `staging.mjs adults on` first. Before turning it on:

1. The security review is passed and the permission to use the network is written down (who, when).
2. The open security points (kept by the team, not in this repository) are read and accepted or closed.
3. The tunnel is made on the owner's computer (`cloudflared tunnel create`, `tunnel route dns`, always with a
   `--config` of its own, or the owner's default tunnel takes the name). Its credentials file, and that one only, goes
   to the server: `staging.mjs tunnel key <file>.json https://<name>`. Nothing about the route is set at Cloudflare:
   `server.sh` writes it each time (`tunnel-config.yml`): that name to `http://uz3d-web:81`, and nothing else.
   In Cloudflare itself only "Always Use HTTPS" (on) and the Cache Rule above, if wanted, are left to look at.
   The address is also built into the page (the picture a shared link shows), from the version's `up`: when
   `public-url` is new, send the version again.
4. `staging.mjs tunnel check` passes: both servers tell players apart through port 81 and believe no claimed address on port 80; and port 81
   has no `/panel/`, `/health/game`, `/api/mod/*` or `/api/staff/*` (moderators work from the house network).
5. The `cloudflared` container is on a network of its own with the web server (`uz3d-edge`): from it there is no way to
   the database, the game or the account server except through the proxy.
6. New guests: with the tunnel on one address may make 200 in ten minutes (the account service's own default is 30;
   without the tunnel it is 300 here), because a mobile provider puts hundreds of phones behind one address. The limit
   for everybody together (3000) is as it was.
7. After it is on, from outside: the answer carries `Strict-Transport-Security`, `Content-Security-Policy` and
   `X-Robots-Tag: noindex`, and `http://` goes to `https://`.

`tunnel on` itself refuses without adults only, the key and the address, when the newest backup does not restore or is
old, when step 4 fails, or when the tunnel does not reach Cloudflare. `tunnel off` stops it, also while something else runs, and it stays off.

Turned on, it comes back by itself, and only checked:

- **After an update, a rollback, a restore, `adults` or `traffic`** it is closed first, and `tunnel on` is run again at
  the end. Should that fail, the tunnel is off and `status` says why; the next of these tries again.
- **Everything from Cloudflare asks the gate first** (`uz3d-gate`, `gate.mjs`). Before it opens, and so after every
  restart of the server, it wants the servers answering, a daily dump of the last 26 hours and the address check. Open,
  it looks every half a minute, and shuts when it has not seen the servers well for two minutes; a gate that is not
  there or hangs shuts too. Shut, a visitor reads that the city is being swept (`shut.html`), in Uzbek and Russian,
  and the page tries again by itself. `status` says `THE PUBLIC WAY IN IS SHUT` and why. The gate has no way to Docker
  or out of the house.
- **Should the web server not come up after a power cut** (Docker was quicker than the computer's address),
  `docker start uz3d-web` on the server mends it; until then `now` says `THE GAME SERVER DOES NOT ANSWER`.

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

How it goes, any time: `node deploy/staging.mjs now` — who is in the city, the cars, the tick, the faults of the last
ten minutes, the way in. The cars: `staging.mjs traffic <number>` (kept over updates; `load` always measures with 500,
so that its figures can be compared).

Once a day, from this computer, `node deploy/staging.mjs daily`: players, how far newcomers got in ten minutes, frames
by tier, and a last line that says `GOOD` or what is not. When it is not:

1. `reports`: what testers wrote, BLOCKS first, 50 to a page (`reports 2`), with how many are open. A blocker goes to
   the owning team the same day. What is dealt with is closed: `reports close <number> <why>`. Reports about players
   are decided in the panel.
2. `faults`: what broke without anybody writing. A new one with many meetings is a blocker too.
3. `status`: the containers, the way in, the newest dump, the free disk; `NO DAILY DUMP` in capitals when the loop has
   made none.

The step where most newcomers stop is the next thing to make easier; a `low` tier under 25 frames goes to the
performance queue.

Scale: blocks (cannot go on, or loses money or the account), hurts (something does not work), annoys (looks wrong).
