#!/bin/sh
# Runs on the test server. Everything it makes is named uz3d-* and stays in ~/uz3d.
#   server.sh up <tag>      build the source in ~/uz3d/src/<tag> and switch to it; back to the old one if it does not answer
#   server.sh rollback      back to the version before this one (the database keeps its newer tables)
#   server.sh status|down
#   server.sh load [seconds] 500 artificial players on the running version's code, on this computer
set -eu
base=${UZ3D_DIR:-$HOME/uz3d}
port=${UZ3D_PUBLISH_PORT:-8480}
# The address of this computer on its own network: the page is published there and nowhere else.
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
url="http://$ip:$port"
# An empty address would publish on every interface there is.
case "${1:-}" in
up | back | rollback) [ -n "$ip" ] || { echo "this computer has no network address" >&2; exit 1; } ;;
esac
mkdir -p "$base/dumps" "$base/aktivlar"
cd "$base"

read_tag() { cat "$base/$1" 2>/dev/null || true; }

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
  db="DATABASE_URL=postgres://postgres:$password@uz3d-db:5432/uz3d"
  umask 077
  printf '%s\n' "$db" GAME_HOST=0.0.0.0 GAME_PORT=4500 GAME_ADDRESS_HEADER=x-forwarded-for "TICKET_PUBLIC_KEY=$public" > game.env
  # A browser names the page it posts from, and the account service refuses one it does not know. Behind the proxy
  # everybody is one address to it, so the limit on new guests per address is raised.
  printf '%s\n' "$db" API_HOST=0.0.0.0 API_PORT=4600 "TICKET_PRIVATE_KEY=$private" "API_CORS_ORIGINS=$url" \
    API_GUEST_LIMIT=300 > api.env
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
  i=0
  # over TCP: the server that only prepares a new database listens on its socket alone
  until docker exec uz3d-db pg_isready -q -h 127.0.0.1 -U postgres -d uz3d; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || { echo "the database does not start" >&2; exit 1; }
    sleep 2
  done
}

remove() { docker rm -f uz3d-web uz3d-api uz3d-game >/dev/null 2>&1 || true; }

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
      --publish "$ip:$port:80" --volume "$base/aktivlar:/heavy/assets:ro" "uz3d-web:$1" >/dev/null &&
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

case "${1:-}" in
up)
  tag=$2
  current=$(read_tag current)
  docker build --target app -t "uz3d-app:$tag" -f "src/$tag/deploy/Dockerfile" "src/$tag"
  docker build --target web -t "uz3d-web:$tag" -f "src/$tag/deploy/Dockerfile" "src/$tag"
  secrets "$tag"
  networks
  database "$tag"
  dump="dumps/$(date +%Y%m%d-%H%M%S)-$tag.dump"
  # under another name until it is whole: half a dump must not push a good one out
  docker exec uz3d-db pg_dump -U postgres -Fc uz3d > "$dump.part" || { rm -f "$dump.part"; exit 1; }
  mv "$dump.part" "$dump"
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
status)
  echo "current $(read_tag current), before it $(read_tag previous), at $url"
  docker ps -a --filter name=uz3d- --format '{{.Names}}: {{.Status}} ({{.Image}})'
  curl -fs -m 3 "$url/health/game" || echo "the game server does not answer"
  echo
  ;;
down)
  docker stop uz3d-web uz3d-api uz3d-game uz3d-db >/dev/null
  echo "stopped; the database and the saves are kept"
  ;;
*)
  echo "use: server.sh up <tag> | rollback | status | down | load [seconds]" >&2
  exit 2
  ;;
esac
