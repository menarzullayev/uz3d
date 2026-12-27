#!/bin/sh
# Runs on the test server. Everything it makes is named uz3d-* and stays in ~/uz3d.
#   server.sh up <tag>      build the source in ~/uz3d/src/<tag> and switch to it; back to the old one if it does not answer
#   server.sh rollback      back to the version before this one (the database keeps its newer tables)
#   server.sh status|down
#   server.sh load [seconds] 500 artificial players on the running version's code, on this computer
#   server.sh backup         dump the database into daily/ now; the container uz3d-backup does it every day
#   server.sh drill [file]   restore a dump, the newest by default, into a database thrown away afterwards
#   server.sh restore <file> [--no-safety]
#                            put the database back to a dump; what is there now is dumped first, unless it cannot be
#   server.sh tunnel check|on|off
#                            the public way in. Off unless turned on; `check` tries what it needs from the web server
set -eu
base=${UZ3D_DIR:-$HOME/uz3d}
port=${UZ3D_PUBLISH_PORT:-8480}
# The address of this computer on its own network: the page is published there and nowhere else.
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
url="http://$ip:$port"
# An empty address would publish on every interface there is.
case "${1:-}" in
up | back | rollback | restore) [ -n "$ip" ] || { echo "this computer has no network address" >&2; exit 1; } ;;
esac
mkdir -p "$base/dumps" "$base/daily" "$base/aktivlar"
cd "$base"

read_tag() { cat "$base/$1" 2>/dev/null || true; }

# One run at a time: two restores, or an update in the middle of one, would leave half a database. `back` is part of
# an update and runs under its lock. The stand-ins of the tests on Windows have no flock.
# Closing the way in is the one thing that never waits for another run.
case "${1:-} ${2:-}" in
"tunnel off") ;;
up\ * | rollback\ * | restore\ * | drill\ * | backup\ * | down\ * | tunnel\ *)
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$base/lock"
    flock -n 9 || { echo "another run is going on: try again when it has ended" >&2; exit 1; }
  fi
  ;;
esac

secrets() {
  [ -s secrets ] && return 0
  umask 077
  password=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  keys=$(docker run --rm "uz3d-app:$1" node -e "
    const { privateKey, publicKey } = require('node:crypto').generateKeyPairSync('ed25519');
    console.log(privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
    console.log(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));")
  {
    echo "password=$password"
    echo "private=$(echo "$keys" | sed -n 1p)"
    echo "public=$(echo "$keys" | sed -n 2p)"
  } > secrets
}

environment() {
  . "$base/secrets"
  # the public address, when there is one: a browser there posts from it, and the account server must know it
  site=$(read_tag public-url)
  db="DATABASE_URL=postgres://postgres:$password@uz3d-db:5432/uz3d"
  umask 077
  printf '%s\n' "$db" GAME_HOST=0.0.0.0 GAME_PORT=4500 GAME_ADDRESS_HEADER=x-forwarded-for "TICKET_PUBLIC_KEY=$public" > game.env
  # A browser names the page it posts from, and the account service refuses one it does not know. Behind the proxy
  # everybody is one address to it, so the limit on new guests per address is raised.
  printf '%s\n' "$db" API_HOST=0.0.0.0 API_PORT=4600 "TICKET_PRIVATE_KEY=$private" "API_CORS_ORIGINS=$url${site:+,$site}" \
    API_GUEST_LIMIT=300 API_TRUST_PROXY=uniquelocal > api.env
}

networks() {
  # Inside: no way out to anything. Front: the published port comes in, but nothing is masqueraded going out, so no
  # reply from another device can find its way back to the web container. Its packets can still leave: stopping them
  # would take a firewall rule of the computer itself.
  docker network inspect uz3d-int >/dev/null 2>&1 || docker network create --internal uz3d-int >/dev/null
  docker network inspect uz3d-front >/dev/null 2>&1 ||
    docker network create --opt com.docker.network.bridge.enable_ip_masquerade=false uz3d-front >/dev/null
}

database() {
  docker image inspect uz3d-pg:18 >/dev/null 2>&1 || docker build -q -t uz3d-pg:18 "src/$1/db"
  . "$base/secrets"
  # `container`: the volume has the same name
  docker container inspect uz3d-db >/dev/null 2>&1 ||
    docker run -d --name uz3d-db --restart unless-stopped --network uz3d-int --memory 2g \
      --env "POSTGRES_PASSWORD=$password" --env POSTGRES_DB=uz3d --volume uz3d-db:/var/lib/postgresql uz3d-pg:18 >/dev/null
  docker start uz3d-db >/dev/null
  ready uz3d-db uz3d
  # as the one who runs this, so that the files can be read and removed without being root; with its clock, so that
  # the names of all dumps say the same time
  # made anew each time: the one already there would keep the old loop, image and password for ever
  docker rm -f -v uz3d-backup >/dev/null 2>&1 || true
  docker run -d --name uz3d-backup --restart unless-stopped --network uz3d-int --memory 512m \
      --user "$(id -u):$(id -g)" --env "PGPASSWORD=$password" --volume "$base/daily:/daily" \
    --volume /etc/localtime:/etc/localtime:ro \
      --entrypoint sh uz3d-pg:18 -c "$daily" >/dev/null
}

# What the backup container does for ever: a dump when the newest is a day old, kept for 14 days. A failed one is tried
# again in ten minutes, and a restart of the container makes no second one.
daily='rm -f /daily/*.part
while :; do
  if [ -z "$(find /daily -name "*.dump" -mtime -1)" ]; then
    f=/daily/$(date +%Y%m%d-%H%M%S).dump
    if pg_dump -h uz3d-db -U postgres -Fc uz3d > "$f.part"; then
      mv "$f.part" "$f"
      find /daily -name "*.dump" -mtime +14 -delete
    else
      rm -f "$f.part"
    fi
  fi
  sleep 600
done'

# $1 container, $2 database. Over TCP: the server that only prepares a new database listens on its socket alone.
ready() {
  i=0
  until docker exec "$1" pg_isready -q -h 127.0.0.1 -U postgres -d "$2"; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || { echo "the database does not start" >&2; exit 1; }
    sleep 2
  done
}

# Whole or not at all: under another name until it is, so that half a dump never pushes a good one out.
dump() {
  docker exec uz3d-db pg_dump -U postgres -Fc uz3d > "$1.part" && mv "$1.part" "$1" || { rm -f "$1.part"; return 1; }
}

# Brings the tables in container $2 up to the code of version $1. After a rollback they are newer than the code, and
# stay so, as they did before.
upgrade() {
  said=$(python3 "src/$1/db/migrate.py" up -- docker exec -i "$2" psql -U postgres -d uz3d 2>&1) && return 0
  echo "$said" | grep -q "a migration this checkout does not know" && return 0
  echo "$said" >&2
  return 1
}

# Replaces the database with a dump and brings its tables up to the code of version $2. Chained: see `start`.
replace() {
  docker exec uz3d-db dropdb -U postgres --force --if-exists uz3d &&
    docker exec uz3d-db createdb -U postgres -T template0 uz3d &&
    docker exec -i uz3d-db pg_restore -U postgres -d uz3d --exit-on-error < "$1" &&
    upgrade "$2" uz3d-db
}

# The tunnel goes with them: what runs next has not been checked, `tunnel on` checks it and lets the public in again.
remove() { docker rm -f uz3d-tunnel uz3d-web uz3d-api uz3d-game >/dev/null 2>&1 || true; }

# Containers of one version. They hold nothing: what must last is in the volumes.
# Chained with &&: where it is called in a condition, `set -e` is off.
start() {
  environment &&
    remove &&
    docker run -d --name uz3d-game --restart unless-stopped --network uz3d-int --memory 2g \
      --security-opt no-new-privileges --env-file game.env --volume "$base/aktivlar:/aktivlar:ro" \
      --volume uz3d-saves:/saves "uz3d-app:$1" node apps/game/src/main.ts >/dev/null &&
    docker run -d --name uz3d-api --restart unless-stopped --network uz3d-int --memory 1g \
      --security-opt no-new-privileges --env-file api.env "uz3d-app:$1" node apps/api/dist/main.js >/dev/null &&
    docker create --name uz3d-web --restart unless-stopped --network uz3d-front --memory 512m \
      --publish "$ip:$port:80" --volume "$base/aktivlar:/heavy/assets:ro" --volume uz3d-reports:/reports \
      "uz3d-web:$1" >/dev/null &&
    docker network connect uz3d-int uz3d-web &&
    docker start uz3d-web >/dev/null
}

healthy() {
  i=0
  while [ "$i" -lt "${UZ3D_HEALTH_TRIES:-60}" ]; do
    if curl -fs -m 3 -o /dev/null "$url/" && curl -fs -m 3 -o /dev/null "$url/api/health" &&
      curl -fs -m 3 -o /dev/null "$url/assets/city/prototype/scene.json" &&
      curl -fs -m 3 "$url/health/game" | grep -q '"failures":0' &&
      # what a browser does first: "does it answer" is not "can a player get in"
      curl -fs -m 3 -o /dev/null -X POST -H "Origin: $url" "$url/api/auth/guest"; then
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

# Images and sources of versions that neither run nor could be gone back to.
tidy() {
  keep="^($(read_tag current)|$(read_tag previous))\$"
  for name in uz3d-app uz3d-web; do
    docker images "$name" --format '{{.Tag}}' | grep -Ev "$keep" | while read -r tag; do docker rmi "$name:$tag" >/dev/null; done || true
  done
  ls src | grep -Ev "$keep" | while read -r tag; do rm -rf "src/$tag"; done || true
  ls -t dumps | tail -n +11 | while read -r old; do rm -f "dumps/$old"; done
}

# Restores a dump into a database of its own and looks into it; ends the script when it cannot. $1 the dump, or the
# newest daily one, which must be young: an old one means that the daily backup has stopped. $2: a version whose
# migrations are tried on it as well.
drill() {
  file=$1
  if [ -z "$file" ]; then
    file=$(ls -t daily/*.dump 2>/dev/null | head -n 1)
    [ -n "$file" ] && [ -z "$(find "$file" -mtime -2)" ] &&
      { echo "the newest daily dump, $file, is older than two days: see the logs of uz3d-backup" >&2; exit 1; }
  fi
  [ -s "$file" ] || { echo "there is no dump to try" >&2; exit 1; }
  begun=$(date +%s)
  docker rm -f -v uz3d-drill >/dev/null 2>&1 || true
  trap 'docker rm -f -v uz3d-drill >/dev/null 2>&1 || true' EXIT
  # no network: it holds a copy of everything, and asks for no password
  docker run -d --name uz3d-drill --network none --memory 2g --tmpfs /var/lib/postgresql \
    --env POSTGRES_HOST_AUTH_METHOD=trust uz3d-pg:18 >/dev/null
  ready uz3d-drill postgres
  docker exec uz3d-drill createdb -U postgres -T template0 uz3d
  docker exec -i uz3d-drill pg_restore -U postgres -d uz3d --exit-on-error < "$file" ||
    { echo "$file does not restore" >&2; exit 1; }
  found=$(docker exec uz3d-drill psql -U postgres -d uz3d -v ON_ERROR_STOP=1 -Atc "select
    (select count(*) from public.schema_migration) || ' migrations, ' || (select count(*) from iam.account) ||
    ' accounts, ' || (select count(*) from game.player) || ' players'") ||
    { echo "$file restores, but the tables of the game are not in it" >&2; exit 1; }
  [ -z "${2:-}" ] || upgrade "$2" uz3d-drill ||
    { echo "$file restores, but the migrations of $2 do not apply to it" >&2; exit 1; }
  echo "$file restores: $found, $(($(date +%s) - begun)) s"
  docker rm -f -v uz3d-drill >/dev/null 2>&1 || true
}

addresses() {
  docker run --rm -i --network uz3d-int "uz3d-app:$1" node --input-type=module - < "src/$1/deploy/addresses.mjs"
}

# Everything that can be checked here is, before anything is reachable from outside; the rest is in deploy/README.md.
tunnel_on() {
  # whatever is open now closes first: a check that fails must leave nothing open
  docker rm -f -v uz3d-tunnel >/dev/null 2>&1 || true
  grep -q '^TUNNEL_TOKEN=.' tunnel.env 2>/dev/null || { echo "no TUNNEL_TOKEN=… in $base/tunnel.env" >&2; exit 1; }
  grep -q '^https://' public-url 2>/dev/null ||
    { echo "write the public address, https://…, into $base/public-url" >&2; exit 1; }
  current=$(read_tag current)
  grep -q API_TRUST_PROXY "src/$current/apps/api/src/app.ts" || {
    echo "the account server of $current does not read API_TRUST_PROXY: everybody would be one address to it" >&2
    exit 1
  }
  drill ""
  # the account server is made anew, to learn the public address
  { start "$current" && healthy; } || { echo "$current does not answer: the tunnel stays off" >&2; exit 1; }
  addresses "$current" || { echo "the tunnel stays off" >&2; exit 1; }
  # a way out for the tunnel alone: the web server has none and keeps none
  docker network inspect uz3d-out >/dev/null 2>&1 || docker network create uz3d-out >/dev/null
  # started only once it can reach the web server, so that a failure on the way leaves nothing running
  docker create --name uz3d-tunnel --restart unless-stopped --network uz3d-out --memory 256m --env-file tunnel.env \
    --security-opt no-new-privileges cloudflare/cloudflared:latest tunnel --no-autoupdate run >/dev/null
  docker network connect uz3d-int uz3d-tunnel
  docker start uz3d-tunnel >/dev/null
  echo "the tunnel is on: $(read_tag public-url)"
}

case "${1:-}" in
up)
  tag=$2
  current=$(read_tag current)
  docker build --target app -t "uz3d-app:$tag" -f "src/$tag/deploy/Dockerfile" "src/$tag"
  docker build --target web -t "uz3d-web:$tag" -f "src/$tag/deploy/Dockerfile" "src/$tag"
  secrets "$tag"
  networks
  database "$tag"
  dump "dumps/$(date +%Y%m%d-%H%M%S)-$tag.dump" || exit 1
  python3 "src/$tag/db/migrate.py" up -- docker exec -i uz3d-db psql -U postgres -d uz3d
  # inside a condition `set -e` is off, so a container that cannot be made still ends in the way back
  if ! { start "$tag" && healthy; }; then
    echo "version $tag does not answer:" >&2
    for c in uz3d-game uz3d-api uz3d-web; do echo "--- $c" >&2; docker logs --tail 20 "$c" >&2 || true; done
    if [ -n "$current" ]; then
      # with the script that came with that version: the new one may be what is wrong
      if sh "$base/server.sh" back "$current"; then echo "back on $current" >&2; else
        echo "and $current does not answer either" >&2
      fi
    else
      remove # nothing worked before, so nothing half working stays published
    fi
    tidy
    exit 1
  fi
  [ "$current" = "$tag" ] || echo "$current" > previous
  echo "$tag" > current
  cp "src/$tag/deploy/server.sh" server.sh
  tidy
  echo "running $tag at $url"
  ;;
back) # used by a failing update only
  start "$2" && healthy
  ;;
rollback)
  current=$(read_tag current)
  previous=$(read_tag previous)
  [ -n "$previous" ] || { echo "there is nothing to go back to" >&2; exit 1; }
  database "$previous" # `down`, or a restart of the computer after it, leaves it stopped
  if ! { start "$previous" && healthy; }; then
    echo "$previous does not answer, going back to $current" >&2
    start "$current" && healthy || echo "and $current does not answer either" >&2
    exit 1
  fi
  echo "$previous" > current
  echo "$current" > previous
  echo "running $previous at $url"
  ;;
load) # 500 artificial players against the running version's server, both in one container with no network
  current=$(read_tag current)
  result=0
  docker run --rm --name uz3d-load --network none --volume "$base/aktivlar:/aktivlar:ro" "uz3d-app:$current" \
    node tools/load/load.mjs --players 500 --seconds "${2:-600}" || result=$?
  # last, so that a report that keeps only the end of this says which code was measured
  echo "that was version $current"
  exit "$result"
  ;;
backup)
  file="daily/$(date +%Y%m%d-%H%M%S).dump"
  dump "$file" || exit 1
  echo "saved $file, $(wc -c < "$file") bytes"
  ;;
drill)
  drill "${2:-}"
  ;;
restore)
  file=${2:-}
  [ -s "$file" ] || { echo "use: server.sh restore <dump> [--no-safety], for example daily/<name>.dump" >&2; exit 2; }
  current=$(read_tag current)
  drill "$file" "$current"
  database "$current"
  safety="dumps/$(date +%Y%m%d-%H%M%S)-before-restore.dump"
  if [ "${3:-}" = --no-safety ]; then
    safety=
  else
    dump "$safety" || {
      echo "what is there cannot be saved; if it is broken and may be lost: restore $file --no-safety" >&2
      exit 1
    }
  fi
  # stopped, not killed: the game writes what it still holds, and nobody writes while the tables are replaced
  docker stop uz3d-web uz3d-api uz3d-game uz3d-backup >/dev/null 2>&1 || true
  failed=0
  if ! replace "$file" "$current"; then
    failed=1
    if [ -n "$safety" ] && replace "$safety" "$current"; then
      echo "$file could not be restored: what was there is back ($safety)" >&2
    else
      echo "$file could not be restored: the database needs a person" >&2
      # the daily backup stays stopped: it would save what is left as if it were the database
      exit 1
    fi
  fi
  docker start uz3d-backup >/dev/null
  { start "$current" && healthy; } || { echo "$current does not answer after the restore" >&2; exit 1; }
  [ "$failed" = 0 ] || exit 1
  echo "restored $file${safety:+; what was there before is in $safety}"
  ;;
tunnel)
  case "${2:-}" in
  on) tunnel_on ;;
  off)
    # no `|| true`: "off" is said only when it is (removing what is not there succeeds)
    docker rm -f -v uz3d-tunnel >/dev/null
    echo "the tunnel is off"
    ;;
  check) addresses "$(read_tag current)" ;;
  *) echo "use: server.sh tunnel check|on|off" >&2; exit 2 ;;
  esac
  ;;
status)
  echo "current $(read_tag current), before it $(read_tag previous), at $url"
  docker ps -a --filter name=uz3d- --format '{{.Names}}: {{.Status}} ({{.Image}})'
  curl -fs -m 3 "$url/health/game" || echo "the game server does not answer"
  echo
  ;;
down)
  docker rm -f -v uz3d-tunnel >/dev/null 2>&1 || true
  docker stop uz3d-web uz3d-api uz3d-game uz3d-backup uz3d-db >/dev/null
  echo "stopped; the database and the saves are kept"
  ;;
*)
  echo "use: server.sh up <tag> | rollback | status | down | load [seconds] | backup | drill [file] | restore <file> [--no-safety] | tunnel check|on|off" >&2
  exit 2
  ;;
esac
