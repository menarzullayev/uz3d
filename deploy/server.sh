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
#                            the public way in. Off unless turned on; `check` tries what it needs from the web server.
#                            Turned on, it comes back after an update and a restart, once it has been checked again
#   server.sh tunnel key <https://address>
#                            keeps the tunnel's credentials file, read from stdin, and the public address
#   server.sh adults on|off  whether the game server takes adults only, as it must while the tunnel is on
#   server.sh traffic <cars> how many cars drive in the city; kept over updates, `load` always measures with 500
#   server.sh now            who is in the city, the cars, the tick and the faults of the last ten minutes
#   server.sh wrong          what is not well, a line each; nothing when all is well
set -eu
base=${UZ3D_DIR:-$HOME/uz3d}
port=${UZ3D_PUBLISH_PORT:-8480}
# The address of this computer on its own network: the page is published there and nowhere else.
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
url="http://$ip:$port"
# Whom the containers that go out ask for names. Left to themselves they ask what this computer asks, and when that program
# got no answer for some minutes no name was found, though the line was up.
names="--dns 1.1.1.1 --dns 8.8.8.8"
# An empty address would publish on every interface there is.
case "${1:-}" in
up | back | rollback | restore | adults | traffic) [ -n "$ip" ] || { echo "this computer has no network address" >&2; exit 1; } ;;
esac
mkdir -p "$base/dumps" "$base/daily" "$base/aktivlar"
cd "$base"
chmod 700 dumps daily # they hold everything

read_tag() { cat "$base/$1" 2>/dev/null || true; }

# One run at a time: two restores, or an update in the middle of one, would leave half a database. `back` is part of
# an update and runs under its lock. The stand-ins of the tests on Windows have no flock.
# Closing the way in is the one thing that never waits for another run.
case "${1:-} ${2:-}" in
"tunnel off") ;;
up\ * | rollback\ * | restore\ * | drill\ * | backup\ * | down\ * | tunnel\ * | adults\ * | traffic\ *)
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$base/lock"
    flock -n 9 || { echo "another run is going on: try again when it has ended" >&2; exit 1; }
  fi
  ;;
esac

secrets() {
  umask 077
  [ -s secrets ] || first_secrets "$1"
}

random() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

first_secrets() {
  password=$(random)
  keys=$(docker run --rm --security-opt no-new-privileges "uz3d-app:$1" node -e "
    const { privateKey, publicKey } = require('node:crypto').generateKeyPairSync('ed25519');
    console.log(privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
    console.log(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));")
  {
    echo "password=$password"
    echo "private=$(echo "$keys" | sed -n 1p)"
    echo "public=$(echo "$keys" | sed -n 2p)"
  } > secrets
}

# New passwords for the database roles of the two servers (migration 0015) at every update: a role may change its own,
# so none is trusted for longer. Written to `secrets` only once the database has them.
logins() {
  api_password=$(random)
  game_password=$(random)
  # by stdin: every user of the computer can read the arguments of a command (printf is the shell's own)
  printf "alter role uz3d_%s login password '%s';\n" api "$api_password" game "$game_password" |
    docker exec -i uz3d-db psql -U postgres -d uz3d -q1v ON_ERROR_STOP=1 -f -
  (
    umask 077
    { grep -vE '^(api|game)_password=' secrets; printf '%s\n' "api_password=$api_password" "game_password=$game_password"; } \
      > secrets.new && mv secrets.new secrets
  )
}

# Neither server comes up as the superuser: a forgotten or mistyped line in `environment` shows at once. Asked with the
# very login the server will use, so a password the database does not take is found here too.
ordinary() {
  # not `file`: that is the dump `restore` still has to name when the servers are up
  for env in api.env game.env; do
    # the login reaches psql by its environment: every user of the computer can read the arguments of a process, and
    # reach the database's address. Name and password are hex or plain words: nothing to unescape.
    said=$(docker run --rm --network uz3d-int --env-file "$env" --security-opt no-new-privileges uz3d-pg:18 sh -c '
      login=${DATABASE_URL#*//}
      login=${login%@*}
      PGUSER=${login%%:*} PGPASSWORD=${login#*:} \
        psql -h uz3d-db -d uz3d -Atc "select rolsuper from pg_roles where rolname = current_user"') || said=
    [ "$said" = f ] || {
      echo "$env: the database login is a superuser's, or does not work: the servers are not started" >&2
      return 1
    }
  done
}

environment() {
  . "$base/secrets"
  # the public address, when there is one: a browser there posts from it, and the account server must know it
  site=$(read_tag public-url)
  # each server logs in as its own role, with no more than its work needs; the superuser is for migrations and dumps
  at=@uz3d-db:5432/uz3d
  umask 077
  adults=0
  [ ! -e adults-only ] || adults=1
  printf '%s\n' "DATABASE_URL=postgres://uz3d_game:$game_password$at" "GAME_ADULTS_ONLY=$adults" GAME_HOST=0.0.0.0 GAME_PORT=4500 GAME_ADDRESS_HEADER=x-forwarded-for GAME_WEATHER_URL=http://uz3d-weather:8080/ "TICKET_PUBLIC_KEY=$public" > game.env
  # the game's own number of cars unless one was set (`traffic`)
  [ ! -s traffic ] || echo "GAME_TRAFFIC=$(cat traffic)" >> game.env
  # A browser names the page it posts from, and the account service refuses one it does not know. On the house network
  # the load tools make 500 guests from one address, so the limit on new guests is raised; `tunnel on` sets its own.
  printf '%s\n' "DATABASE_URL=postgres://uz3d_api:$api_password$at" API_HOST=0.0.0.0 API_PORT=4600 "TICKET_PRIVATE_KEY=$private" "API_CORS_ORIGINS=$url${site:+,$site}" \
    "API_GUEST_LIMIT=${guests:-300}" API_TRUST_PROXY=uniquelocal > api.env
}

networks() {
  # Inside: no way out to anything. Front: the published port comes in, but nothing is masqueraded going out, so no
  # reply from another device can find its way back to the web container. Its packets can still leave: stopping them
  # would take a firewall rule of the computer itself.
  docker network inspect uz3d-int >/dev/null 2>&1 || docker network create --internal uz3d-int >/dev/null
  docker network inspect uz3d-front >/dev/null 2>&1 ||
    docker network create --opt com.docker.network.bridge.enable_ip_masquerade=false uz3d-front >/dev/null
}

# The game server has no way out, so the real weather is fetched for it: a container that asks one fixed address on a
# timer and shares a network of their own with the game alone, no way to the database (weather.mjs). The game goes by
# its own table without it, so an update never fails on its account.
weather() {
  # a version from before it, run again by a rollback, has no fetcher to start
  [ -f "$base/src/$1/deploy/weather.mjs" ] || return 0
  { docker network inspect uz3d-air >/dev/null 2>&1 || docker network create --internal uz3d-air >/dev/null; } &&
    { docker network inspect uz3d-out >/dev/null 2>&1 || docker network create uz3d-out >/dev/null; } &&
    docker create --name uz3d-weather --restart unless-stopped --network uz3d-out $names --memory 128m \
      --security-opt no-new-privileges --user "$(id -u):$(id -g)" --volume "$base/src/$1/deploy:/deploy:ro" \
      "uz3d-app:$1" node /deploy/weather.mjs >/dev/null &&
    docker network connect uz3d-air uz3d-weather &&
    docker start uz3d-weather >/dev/null &&
    docker network connect uz3d-air uz3d-game
}

# The accounts a dump must not lose: somebody who signed in, or a guest who has played. Guests who never played are
# swept away after a month (apps/api/src/privacy.ts), so a flood of them would raise the count and then halve it, and
# the daily dumps would stop.
kept="select count(*) from iam.account a left join game.player p on p.account_id = a.id
  where a.state <> 'guest' or p.last_position is not null"

# Of the testers' pictures the newest 2000 are kept, 200 MB of them at the most: every dump carries them all.
prune="update ops.support_message set picture = null where id in (select id from (select id,
    row_number() over newest as n, sum(octet_length(picture)) over newest as bytes
  from ops.support_message where picture is not null window newest as (order by created_at desc, id desc)) p
  where n > 2000 or bytes > 209715200)"

# The script before this one held everybody's number, in `daily/seen`. Once: a database that passes its rule leaves the
# number to keep; one that does not leaves the old number, so nothing is saved or removed.
kept_count_from_before() {
  [ -s daily/seen ] && [ ! -e daily/kept ] || return 0
  before=$(cat daily/seen)
  all=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc "select count(*) from iam.account") || all=0
  held=$before
  [ $((${all:-0} * 2)) -lt "$before" ] || held=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc "$kept") || held=$before
  echo "$held" > daily/kept && rm -f daily/seen
}

database() {
  docker image inspect uz3d-pg:18 >/dev/null 2>&1 || docker build -q -t uz3d-pg:18 "src/$1/db"
  . "$base/secrets"
  # in a file: every user of the computer can read the arguments of a running `docker run`
  (umask 077 && printf '%s\n' "POSTGRES_PASSWORD=$password" "PGPASSWORD=$password" > db.env)
  # One made before `no-new-privileges` is made again, once: its data is in the volume `uz3d-db`, which stays (`rm` with
  # no `-v`).
  if [ "$(docker inspect -f '{{.HostConfig.SecurityOpt}}' uz3d-db 2>/dev/null)" = '[]' ]; then
    docker stop -t 60 uz3d-db >/dev/null && docker rm uz3d-db >/dev/null
  fi
  # `container`: the volume has the same name
  docker container inspect uz3d-db >/dev/null 2>&1 ||
    docker run -d --name uz3d-db --restart unless-stopped --network uz3d-int --memory 2g \
      --security-opt no-new-privileges \
      --env-file db.env --env POSTGRES_DB=uz3d --volume uz3d-db:/var/lib/postgresql uz3d-pg:18 >/dev/null
  docker start uz3d-db >/dev/null
  ready uz3d-db uz3d
  kept_count_from_before
  # as the one who runs this, so that the files can be read and removed without being root; with its clock, so that
  # the names of all dumps say the same time
  # made anew each time: the one already there would keep the old loop, image and password for ever
  docker rm -f -v uz3d-backup >/dev/null 2>&1 || true
  docker run -d --name uz3d-backup --restart unless-stopped --network uz3d-int --memory 512m \
      --user "$(id -u):$(id -g)" --security-opt no-new-privileges --env-file db.env --env KEPT="$kept" --env PRUNE="$prune" \
    --volume "$base/daily:/daily" \
    --volume /etc/localtime:/etc/localtime:ro \
      --entrypoint sh uz3d-pg:18 -c "$daily" >/dev/null
}

# What the backup container does for ever: the testers' old pictures are let go, and one dump a day is made, named by the
# day and kept for 14 days. One that is not made is tried again in ten minutes, and why is left in `daily/refused` for
# `status` and `staging.mjs daily` to say. `daily/kept` is how many accounts to keep the last one held. A database with none, or
# with less than half of them, is empty or lost and filling again (every update signs a guest in): nothing is saved, so
# nothing is pushed out. Nor is a dump begun on a disk that has no room for the database and 1 GB more: the database
# stands on the same disk.
daily='umask 077
rm -f /daily/*.part
# after a restart of the computer this container can be up before the database: ten minutes for it, then as ever
n=0
until pg_isready -h uz3d-db -U postgres -qt 1 || [ $n -ge 120 ]; do sleep 5; n=$((n + 1)); done
while :; do
  psql -h uz3d-db -U postgres -d uz3d -qc "$PRUNE"
  day=$(date +%Y%m%d)
  if [ -z "$(find /daily -name "$day*.dump")" ]; then
    n=$(psql -h uz3d-db -U postgres -d uz3d -Atc "$KEPT")
    seen=$(cat /daily/kept 2>/dev/null)
    size=$(psql -h uz3d-db -U postgres -d uz3d -Atc "select pg_database_size(current_database()) / 1024")
    free=$(df -Pk /daily | tail -n 1 | tr -s " " | cut -d " " -f 4)
    why=
    if [ "${n:-0}" -eq 0 ]; then
      why="the database has no account to keep, or does not answer"
    elif [ $((n * 2)) -lt "${seen:-0}" ]; then
      why="$n accounts, the last dump held $seen: nothing saved or removed; if that is right, remove daily/kept"
    elif [ "${free:-0}" -lt $((${size:-0} + 1048576)) ]; then
      why="the disk has $((${free:-0} / 1024)) MB free, too few for a dump"
    else
      f=/daily/$day.dump
      if pg_dump -h uz3d-db -U postgres -Fc uz3d > "$f.part"; then
        mv "$f.part" "$f"
        # whole or not at all: a count cut short (a full disk) reads as none, and a lost database would pass
        echo "$n" > /daily/kept.part && mv /daily/kept.part /daily/kept
        find /daily -name "*.dump" -mtime +14 -delete
        rm -f /daily/refused
      else
        rm -f "$f.part"
        why="pg_dump failed"
      fi
    fi
    [ -z "$why" ] || echo "$why" | tee /daily/refused
  fi
  sleep 600
done'

# said in capitals by `status` and `staging.mjs daily`: a dump that is not being made shows nowhere else until one is
# needed
dumps_said() {
  # there and empty: the disk was too full to write why
  [ ! -e daily/refused ] || echo "NO DAILY DUMP: $(cat daily/refused)"
  [ -n "$(find daily -name '*.dump' -mmin -1560 2>/dev/null)" ] || echo "NO DAILY DUMP IN THE LAST 26 HOURS"
}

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
  size=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc "select pg_database_size(current_database()) / 1024")
  free=$(df -Pk "$(dirname "$1")" | tail -n 1 | tr -s ' ' | cut -d ' ' -f 4)
  [ "${free:-0}" -ge $((${size:-0} + 1048576)) ] ||
    { echo "NO DUMP: the disk has $((${free:-0} / 1024)) MB free, too few for one" >&2; return 1; }
  (umask 077 && docker exec uz3d-db pg_dump -U postgres -Fc uz3d > "$1.part") && mv "$1.part" "$1" || { rm -f "$1.part"; return 1; }
}

# Brings the tables in container $2 up to the code of version $1. After a rollback they are newer than the code, and
# stay so, as they did before.
upgrade() {
  said=$(python3 "src/$1/db/migrate.py" up -- docker exec -i "$2" psql -U postgres -d "${3:-uz3d}" 2>&1) && return 0
  echo "$said" | grep -q "a migration this checkout does not know" && return 0
  echo "$said" >&2
  return 1
}

# Puts a dump in the place of the database, brought up to the code of version $2. It is restored under another name and
# takes the name when it is whole: both names change in one statement, so a restore that fails or is cut short leaves
# the old database. Chained: see `start`.
replace() {
  docker exec uz3d-db dropdb -U postgres --force --if-exists uz3d_new &&
    docker exec uz3d-db dropdb -U postgres --force --if-exists uz3d_old &&
    docker exec uz3d-db createdb -U postgres -T template0 uz3d_new &&
    docker exec -i uz3d-db pg_restore -U postgres -d uz3d_new --exit-on-error < "$1" &&
    # a database's own permissions are not in a dump of it
    docker exec uz3d-db psql -U postgres -v ON_ERROR_STOP=1 -qc 'revoke temporary on database uz3d_new from public' &&
    upgrade "$2" uz3d-db uz3d_new &&
    # there is none only when somebody has dropped it: an empty one, so that there is a name to move
    { docker exec uz3d-db createdb -U postgres uz3d >/dev/null 2>&1 || true; } &&
    docker exec uz3d-db psql -U postgres -v ON_ERROR_STOP=1 -q \
      -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'uz3d'" \
      -c "alter database uz3d rename to uz3d_old; alter database uz3d_new rename to uz3d" >/dev/null &&
    { docker exec uz3d-db dropdb -U postgres --force --if-exists uz3d_old || true; }
}

# The tunnel goes first and its removal is never hidden (removing what is not there succeeds): what runs next has not
# been checked, `tunnel on` checks it and lets the public in again.
remove() {
  docker rm -f -v uz3d-tunnel >/dev/null &&
    { docker rm -f uz3d-web uz3d-api uz3d-game uz3d-weather >/dev/null 2>&1 || true; }
}

# The whole city's road graph is read by the game server and again by the traffic's thread. In a container of 2 GB V8
# allows a thread about 1.1 GB and the traffic's ran out; with these both have room (deploy/README.md).
heap=--max-old-space-size=2560

# Containers of one version. They hold nothing: what must last is in the volumes.
# Chained with &&: where it is called in a condition, `set -e` is off.
start() {
  environment &&
    ordinary &&
    remove &&
    docker run -d --name uz3d-game --restart unless-stopped --network uz3d-int --memory 5g \
      --security-opt no-new-privileges --env-file game.env --volume "$base/aktivlar:/aktivlar:ro" \
      --volume uz3d-saves:/saves "uz3d-app:$1" node "$heap" apps/game/src/main.ts >/dev/null &&
    { weather "$1" || echo "no real weather: the game goes by its own" >&2; } &&
    docker run -d --name uz3d-api --restart unless-stopped --network uz3d-int --memory 1g \
      --security-opt no-new-privileges --env-file api.env "uz3d-app:$1" node apps/api/dist/main.js >/dev/null &&
    docker create --name uz3d-web --restart unless-stopped --network uz3d-front --memory 512m \
      --security-opt no-new-privileges \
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
  # by age, not by number, and by the rule of the daily loop: an empty or a lost database removes nothing
  n=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc "$kept" 2>/dev/null) || n=0
  seen=$(read_tag daily/kept)
  if [ "${n:-0}" -gt 0 ] && [ $((n * 2)) -ge "${seen:-0}" ]; then
    find dumps -name '*.dump' -mtime +14 -delete
  fi
}

# Restores a dump into a database of its own and looks into it; ends the script when it cannot. $1 the dump, or the
# newest daily one, which must be young: an old one means that the daily backup has stopped. $2: a version whose
# migrations are tried on it as well.
drill() {
  file=$1
  if [ -z "$file" ]; then
    file=$(ls -t daily/*.dump 2>/dev/null | head -n 1)
    [ -n "$file" ] && [ -z "$(find "$file" -mmin -1560)" ] &&
      { echo "the newest daily dump, $file, is older than 26 hours: see the logs of uz3d-backup" >&2; exit 1; }
  fi
  [ -s "$file" ] || { echo "there is no dump to try" >&2; exit 1; }
  begun=$(date +%s)
  docker rm -f -v uz3d-drill >/dev/null 2>&1 || true
  trap 'docker rm -f -v uz3d-drill >/dev/null 2>&1 || true' EXIT
  # no network: it holds a copy of everything, and asks for no password
  docker run -d --name uz3d-drill --network none --security-opt no-new-privileges --memory 2g --tmpfs /var/lib/postgresql \
    --env POSTGRES_HOST_AUTH_METHOD=trust uz3d-pg:18 >/dev/null
  ready uz3d-drill postgres
  docker exec uz3d-drill createdb -U postgres -T template0 uz3d
  # a dump of one database carries grants but not the roles they are given to
  docker exec uz3d-drill psql -U postgres -qc 'create role uz3d_api; create role uz3d_game;'
  docker exec -i uz3d-drill pg_restore -U postgres -d uz3d --exit-on-error < "$file" ||
    { echo "$file does not restore" >&2; exit 1; }
  found=$(docker exec uz3d-drill psql -U postgres -d uz3d -v ON_ERROR_STOP=1 -Atc "select
    (select count(*) from public.schema_migration) || ' migrations, ' || (select count(*) from iam.account) ||
    ' accounts, ' || ($kept) || ' kept, ' || (select count(*) from game.player) || ' players'") ||
    { echo "$file restores, but the tables of the game are not in it" >&2; exit 1; }
  accounts=$(echo "$found" | sed -n 's/.*, \([0-9][0-9]*\) accounts.*/\1/p')
  held=$(echo "$found" | sed -n 's/.*, \([0-9][0-9]*\) kept.*/\1/p')
  [ "${accounts:-0}" -gt 0 ] || { echo "$file restores, but nobody has an account in it" >&2; exit 1; }
  [ -z "${2:-}" ] || upgrade "$2" uz3d-drill ||
    { echo "$file restores, but the migrations of $2 do not apply to it" >&2; exit 1; }
  # the daily one is also held against what the last made by the loop held: a lost database is not empty for long
  seen=$(read_tag daily/kept)
  [ -n "$1" ] || [ $((held * 2)) -ge "${seen:-0}" ] || {
    echo "$file has $held accounts to keep, the last daily dump held $seen; if that is right, remove daily/kept" >&2
    exit 1
  }
  echo "$file restores: $found, $(($(date +%s) - begun)) s"
  docker rm -f -v uz3d-drill >/dev/null 2>&1 || true
}

addresses() {
  docker run --rm -i --security-opt no-new-privileges --network uz3d-int "uz3d-app:$1" node --input-type=module - < "src/$1/deploy/addresses.mjs"
}

not_turned_off() {
  [ ! -e tunnel-off ] && return 0
  docker rm -f -v uz3d-tunnel >/dev/null
  docker rm -f -v uz3d-gate >/dev/null
  rm -f tunnel-wanted
  echo "turned off while it was being turned on: the tunnel is off" >&2
  exit 1
}

# What keeps the public way from working, and 1; nothing and 0 when it works. A tunnel program that runs is not yet one
# that Cloudflare sends anybody through.
way_fault() {
  said=$(docker exec uz3d-gate node /deploy/gate.mjs ask 2>/dev/null) || { echo "${said:-the gate does not run}"; return 1; }
  docker exec uz3d-tunnel cloudflared tunnel --metrics localhost:2000 ready >/dev/null 2>&1 ||
    { echo "the tunnel does not reach Cloudflare: see docker logs uz3d-tunnel"; return 1; }
}

# Everything that can be checked here is, before anything is reachable from outside; the rest is in deploy/README.md.
tunnel_on() {
  # whatever is open now closes first: a check that fails must leave nothing open
  docker rm -f -v uz3d-tunnel >/dev/null
  [ -e adults-only ] ||
    { echo "the address is open to anybody, so the server takes adults only: first \`adults on\`" >&2; exit 1; }
  id=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]*\)".*/\1/p' tunnel.json 2>/dev/null) || id=
  [ -n "$id" ] && grep -q '^https://' public-url 2>/dev/null ||
    { echo "no tunnel key and address on the server: \`tunnel key\` first" >&2; exit 1; }
  current=$(read_tag current)
  [ -s "src/$current/deploy/gate.mjs" ] || { echo "$current has no gate: the tunnel stays off" >&2; exit 1; }
  drill ""
  # the account server is made anew, to learn the public address and the limit for people told apart by address. Not
  # the service's own 30 in ten minutes: a mobile provider puts hundreds behind one address
  guests=200
  { start "$current" && healthy; } || { echo "$current does not answer: the tunnel stays off" >&2; exit 1; }
  addresses "$current" || { echo "the tunnel stays off" >&2; exit 1; }
  # a way out for the tunnel alone: the web server has none and keeps none
  docker network inspect uz3d-out >/dev/null 2>&1 || docker network create uz3d-out >/dev/null
  # and one network shared with the web server alone: from the tunnel there is no way to the database or past the proxy
  docker network inspect uz3d-edge >/dev/null 2>&1 || docker network create --internal uz3d-edge >/dev/null
  docker network connect uz3d-edge uz3d-web
  # The route is ours and nothing else: written here each time, so that nothing set elsewhere decides it
  (umask 077 && printf '%s\n' "tunnel: $id" "credentials-file: /etc/cloudflared/tunnel.json" "ingress:" \
    "  - hostname: $(sed 's|^https://||' public-url)" "    service: http://uz3d-web:81" "  - service: http_status:404" \
    > tunnel-config.yml)
  # What opens the way in, and keeps it shut while the servers are not well, after a restart too (gate.mjs)
  docker rm -f -v uz3d-gate >/dev/null
  docker run -d --name uz3d-gate --restart unless-stopped --network uz3d-int --memory 256m --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" --volume "$base/daily:/daily:ro" \
    --volume "$base/src/$current/deploy:/deploy:ro" "uz3d-app:$current" node /deploy/gate.mjs >/dev/null
  # started only once it can reach the web server, so that a failure on the way leaves nothing running. It comes back
  # by itself after a restart of the computer, to a web server that lets nothing of it in before the gate has looked
  # as the one who runs this: the key is readable by nobody else
  docker create --name uz3d-tunnel --restart unless-stopped --network uz3d-out $names --memory 256m \
    --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
    --volume "$base/tunnel-config.yml:/etc/cloudflared/config.yml:ro" \
    --volume "$base/tunnel.json:/etc/cloudflared/tunnel.json:ro" \
    cloudflare/cloudflared:2026.12.2@sha256:1984c699f48667554b8249e4f4953bf3d217ec20a9f6974a3770fb79712087e4 \
    tunnel --no-autoupdate --config /etc/cloudflared/config.yml --metrics localhost:2000 run >/dev/null
  docker network connect uz3d-edge uz3d-tunnel
  touch tunnel-wanted
  # `tunnel off` does not wait for this run, so it leaves a mark: looked for right before and right after the start
  not_turned_off
  docker start uz3d-tunnel >/dev/null
  not_turned_off
  i=0
  until why=$(way_fault); do
    not_turned_off
    i=$((i + 1))
    [ "$i" -lt "${UZ3D_HEALTH_TRIES:-90}" ] || {
      echo "the way in stays shut: $why" | tee tunnel-why >&2
      docker rm -f -v uz3d-tunnel >/dev/null
      exit 1
    }
    sleep 2
  done
  rm -f tunnel-why
  echo "the tunnel is on: $(read_tag public-url)"
}

# A tunnel that was turned on comes back after whatever started the servers anew, by all that `tunnel on` asks; if that
# fails it is off, and `status` says why. `tunnel off` by hand ends this.
reopen() {
  rm -f tunnel-off # before the mark is looked at: an `off` from here on is heard
  [ -e tunnel-wanted ] || return 0
  # not in a condition: there `set -e` would be off, and a step that failed would be passed over
  set +e
  (
    set -e
    tunnel_on
  ) >tunnel-said 2>&1
  code=$?
  set -e
  cat tunnel-said
  [ "$code" = 0 ] || {
    tail -n 3 tunnel-said >tunnel-why
    echo "THE TUNNEL IS OFF, though it was turned on" >&2
  }
  rm -f tunnel-said
}

way_in() {
  [ ! -e adults-only ] || echo "takes adults only"
  [ -e tunnel-wanted ] || return 0
  # `.State.Running` is true for a container that is started again and again
  if [ "$(docker inspect -f '{{.State.Status}}' uz3d-tunnel 2>/dev/null)" != running ]; then
    echo "THE TUNNEL IS OFF, though it was turned on. $(cat tunnel-why 2>/dev/null)"
  elif ! why=$(way_fault); then
    echo "THE PUBLIC WAY IN IS SHUT: $why"
  else
    echo "the tunnel is on: $(read_tag public-url)"
  fi
}

free_gb() { echo $(($(df -Pk . | tail -n 1 | tr -s ' ' | cut -d ' ' -f 4) / 1048576)); }

# The servers made anew with what was just set, then the way in as it was wanted.
again() {
  current=$(read_tag current)
  { start "$current" && healthy; } || { echo "$current does not answer" >&2; exit 1; }
  reopen
}

case "${1:-}" in
up)
  tag=$2
  current=$(read_tag current)
  # both get the same, so that the client is built once
  for target in app web; do
    docker build --target "$target" --build-arg UZ3D_RELEASE="$tag" --build-arg UZ3D_SITE="$(read_tag public-url)" \
      -t "uz3d-$target:$tag" -f "src/$tag/deploy/Dockerfile" "src/$tag"
  done
  secrets "$tag"
  networks
  database "$tag"
  dump "dumps/$(date +%Y%m%d-%H%M%S)-$tag.dump" || exit 1
  python3 "src/$tag/db/migrate.py" up -- docker exec -i uz3d-db psql -U postgres -d uz3d
  logins
  # inside a condition `set -e` is off, so a container that cannot be made still ends in the way back
  if ! { start "$tag" && healthy; }; then
    echo "version $tag does not answer:" >&2
    for c in uz3d-game uz3d-api uz3d-web; do echo "--- $c" >&2; docker logs --tail 20 "$c" >&2 || true; done
    # read now: what comes next makes the containers anew
    why=$(docker logs uz3d-game 2>&1 | grep failed | tail -n 1)
    if [ -n "$current" ]; then
      # with the script that came with that version: the new one may be what is wrong
      if sh "$base/server.sh" back "$current"; then
        echo "back on $current" >&2
        reopen
      else
        echo "and $current does not answer either" >&2
      fi
    else
      remove # nothing worked before, so nothing half working stays published
    fi
    tidy
    # the last line of all, so that nobody has to look for the reason
    echo "$tag did not go up: ${why:-the game server's log has no failure, see the logs above}" >&2
    exit 1
  fi
  [ "$current" = "$tag" ] || echo "$current" > previous
  echo "$tag" > current
  cp "src/$tag/deploy/server.sh" server.sh
  tidy
  echo "running $tag at $url"
  reopen
  # The models published before they were packed. The update is done: its lock goes, so that nothing waits for the
  # packing, and the uploads' lock is taken, so that no upload swaps a model meanwhile. `nice`: the game is running.
  # Not with a publish.py from before packing: it would take `--pack aktivlar` for an upload and empty the folder.
  exec 9>&-
  if grep -q -e --pack "src/$tag/deploy/publish.py"; then
    (
      if command -v flock >/dev/null 2>&1; then flock 8; fi
      nice -n 19 python3 "src/$tag/deploy/publish.py" --pack aktivlar
    ) 8>assets.lock || echo "the models are not all packed: those are served as they are" >&2
  fi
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
    if start "$current" && healthy; then reopen; else echo "and $current does not answer either" >&2; fi
    exit 1
  fi
  echo "$previous" > current
  echo "$current" > previous
  echo "running $previous at $url"
  reopen
  ;;
load) # 500 artificial players against the running version's server, both in one container with no network
  current=$(read_tag current)
  result=0
  # by NODE_OPTIONS: the game server is a process of its own that the players' process starts
  docker run --rm --name uz3d-load --network none --memory 5g --security-opt no-new-privileges \
    --env NODE_OPTIONS="$heap" --volume "$base/aktivlar:/aktivlar:ro" "uz3d-app:$current" \
    node tools/load/load.mjs --players 500 --seconds "${2:-600}" || result=$?
  # last, so that a report that keeps only the end of this says which code was measured
  echo "that was version $current"
  exit "$result"
  ;;
backup)
  # by the daily loop's rule: a database that is empty, or has lost most of its accounts, is saved aside. In daily/ it
  # would pass for the day's dump, and the loop would take none
  n=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc "$kept") || n=0
  seen=$(read_tag daily/kept)
  folder=daily
  [ "${n:-0}" -gt 0 ] && [ $((n * 2)) -ge "${seen:-0}" ] || folder=dumps
  file="$folder/$(date +%Y%m%d-%H%M%S).dump"
  dump "$file" || exit 1
  echo "saved $file, $(wc -c < "$file") bytes"
  [ "$folder" != daily ] || rm -f daily/refused
  [ "$folder" = daily ] ||
    echo "${n:-0} accounts, the last daily dump held ${seen:-0}: saved aside, not as a daily dump" >&2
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
  replace "$file" "$current" || failed=1
  # an older dump may hold far fewer accounts, and rightly so
  [ "$failed" = 1 ] || rm -f daily/kept
  docker start uz3d-backup >/dev/null
  { start "$current" && healthy; } || { echo "$current does not answer after the restore" >&2; exit 1; }
  reopen
  [ "$failed" = 0 ] || { echo "$file could not be restored: the database is as it was" >&2; exit 1; }
  echo "restored $file${safety:+; what was there before is in $safety}"
  ;;
tunnel)
  case "${2:-}" in
  on)
    rm -f tunnel-off # from here on a `tunnel off` is heard
    tunnel_on
    ;;
  off)
    # the mark is for an `on` that is still going; that it cannot be written (a full disk) must not keep the tunnel up
    marked=yes
    touch tunnel-off || marked=no
    rm -f tunnel-wanted tunnel-why
    # no `|| true`: "off" is said only when it is (removing what is not there succeeds)
    docker rm -f -v uz3d-tunnel >/dev/null
    docker rm -f -v uz3d-gate >/dev/null
    [ "$marked" = yes ] || {
      echo "the tunnel was removed, but tunnel-off cannot be written: a \`tunnel on\` still going may open it again" >&2
      exit 1
    }
    echo "the tunnel is off"
    ;;
  check) addresses "$(read_tag current)" ;;
  key)
    site=${3:-}
    case "${site#https://}" in
    "$site" | "" | *[!a-z0-9.-]*) echo "use: server.sh tunnel key https://<name> < credentials.json" >&2; exit 2 ;;
    esac
    rm -f tunnel.json.new # a leftover would keep its own permissions
    (umask 077 && cat > tunnel.json.new) && grep -q '"TunnelSecret"' tunnel.json.new && mv tunnel.json.new tunnel.json ||
      { rm -f tunnel.json.new; echo "that is not a tunnel's credentials file" >&2; exit 1; }
    echo "$site" > public-url
    echo "the tunnel's key and the address $site are kept"
    ;;
  *) echo "use: server.sh tunnel check|on|off|key" >&2; exit 2 ;;
  esac
  ;;
status)
  echo "current $(read_tag current), before it $(read_tag previous), at $url"
  docker ps -a --filter name=uz3d- --format '{{.Names}}: {{.Status}} ({{.Image}})'
  curl -fs -m 3 "$url/health/game" || echo "the game server does not answer"
  echo
  way_in
  newest=$(ls -t daily/*.dump 2>/dev/null | head -n 1)
  [ -z "$newest" ] || echo "newest dump: $newest"
  echo "disk: $(free_gb) GB free"
  dumps_said
  ;;
now)
  said=$(curl -fs -m 3 "$url/health/game") || said=
  figure() { printf %s "$said" | sed -n "s/.*\"$1\":\([0-9.]*\).*/\1/p"; }
  # the game server's own word at its start
  cars=$(docker logs uz3d-game 2>&1 | sed -n 's/^traffic: \([0-9]*\) cars$/\1/p' | tail -n 1)
  faults=$(docker exec uz3d-db psql -U postgres -d uz3d -Atc \
    "select count(*) from ops.client_error where last_seen_at > now() - interval '10 minutes'") || faults="?"
  [ -n "$said" ] || echo "THE GAME SERVER DOES NOT ANSWER"
  echo "in the city: $(figure players) · cars: $cars · tick: $(figure tickMs) of 67 ms · faults from players' devices in 10 min: $faults kinds · server failures since its start: $(figure failures)"
  way_in
  ;;
wrong)
  said=$(curl -fs -m 3 "$url/health/game") || said=
  case "$said" in
  "") echo "the game server does not answer" ;;
  *'"failures":0'*) ;;
  *) echo "the game server reports failures" ;;
  esac
  curl -fs -m 3 -o /dev/null "$url/api/health" || echo "the account server does not answer"
  way_in | grep '^THE ' || true
  dumps_said
  [ "$(free_gb)" -ge 5 ] || echo "less than 5 GB free on the disk"
  ;;
traffic)
  case "${2:-}" in
  "" | *[!0-9]*) echo "use: server.sh traffic <cars>" >&2; exit 2 ;;
  esac
  echo "$2" > traffic
  again
  echo "cars in the city: $2"
  ;;
adults)
  case "${2:-}" in
  on) touch adults-only ;;
  off)
    [ ! -e tunnel-wanted ] ||
      { echo "the address is open to anybody, so the server takes adults only: first \`tunnel off\`" >&2; exit 1; }
    rm -f adults-only
    ;;
  *) echo "use: server.sh adults on|off" >&2; exit 2 ;;
  esac
  again
  echo "adults only: $2"
  ;;
down)
  docker rm -f -v uz3d-tunnel >/dev/null
  docker rm -f -v uz3d-gate >/dev/null
  docker stop uz3d-web uz3d-api uz3d-game uz3d-backup uz3d-db >/dev/null
  docker stop uz3d-weather >/dev/null 2>&1 || true
  echo "stopped; the database and the saves are kept"
  ;;
*)
  echo "use: server.sh up <tag> | rollback | status | down | load [seconds] | backup | drill [file] | restore <file> [--no-safety] | tunnel check|on|off|key | adults on|off | traffic <cars> | now | wrong" >&2
  exit 2
  ;;
esac
