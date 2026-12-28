#!/bin/sh
# On the test server, beside the running version: soak.mjs for a day in a container of its own, every minute's line with
# the memory of each container added. It stops early only when going on would tell nothing.
#   cd ~/uz3d/soak && setsid nohup sh soak.sh http://address:port [hours] [players] > monitor.log 2>&1 &
set -eu
base=$HOME/uz3d
cd "$base/soak"
url=$1
hours=${2:-24}
players=${3:-500}
tag=$(cat "$base/current")
out=soak-$(date +%Y%m%d-%H%M).csv
servers="uz3d-game uz3d-api uz3d-db uz3d-web"

# the bots are one address to the web server: the game takes theirs from a header, for this run only
docker rm -f -v uz3d-game >/dev/null
# the memory and the heap of server.sh: the whole city needs them at the start
docker run -d --name uz3d-game --restart unless-stopped --network uz3d-int --memory 5g \
  --security-opt no-new-privileges --env-file "$base/game.env" --env GAME_ADDRESS_HEADER=x-load-address \
  --volume "$base/aktivlar:/aktivlar:ro" --volume uz3d-saves:/saves "uz3d-app:$tag" \
  node --max-old-space-size=2560 apps/game/src/main.ts >/dev/null
until curl -fs -m 3 "$url/health/game" >/dev/null; do sleep 2; done
docker logs uz3d-game 2>&1 | head -12

docker rm -f -v uz3d-soak >/dev/null 2>&1 || true
docker run -d --name uz3d-soak --network uz3d-int --memory 2g \
  --volume "$base/soak/soak.mjs:/app/tools/load/soak.mjs:ro" "uz3d-app:$tag" \
  node tools/load/soak.mjs --site http://uz3d-web --origin "$url" --hours "$hours" --players "$players" >/dev/null

stop() {
  echo "# stopped by the monitor: $1" >> "$out"
  docker stop uz3d-soak >/dev/null
  docker logs --tail 7 uz3d-soak >> "$out" 2>&1
  for c in $servers; do echo "# --- $c"; docker logs --tail 20 "$c" 2>&1; done > "$out.logs"
  exit 1
}

slow=0 empty=0 silent=0 full=0
docker logs -f uz3d-soak 2>&1 | while IFS= read -r line; do
  case $line in
  time,*) echo "$line,game_mem,game_mem%,game_cpu%,api_mem,db_mem,web_mem,disk_free_gb" >> "$out"; continue ;;
  '# started'*) echo "$line" >> "$out"; full=1; continue ;;
  20*) ;;
  *) echo "$line" >> "$out"; continue ;;
  esac
  mem=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.MemPerc}} {{.CPUPerc}}' $servers)
  field() { echo "$mem" | awk -v c="$1" -v n="$2" '$1 == c { print $n }'; }
  disk=$(df -BG --output=avail "$base" | tail -1 | tr -dc 0-9)
  echo "$line,$(field uz3d-game 2),$(field uz3d-game 5),$(field uz3d-game 6),$(field uz3d-api 2),$(field uz3d-db 2),$(field uz3d-web 2),$disk" >> "$out"

  for c in $servers; do
    [ "$(docker inspect -f '{{.State.Running}} {{.State.OOMKilled}} {{.RestartCount}}' "$c")" = "true false 0" ] ||
      stop "$c restarted, ran out of memory or is not running"
  done
  [ "$disk" -ge 10 ] || stop "less than 10 GB of disk left"
  echo "$mem" | awk '{ sub(/%/, "", $5); if ($5 + 0 > 90) exit 1 }' || stop "a container holds over 90% of its memory limit"
  # ten minutes in a row, once the city is full; three without an answer of the game server
  IFS=, read -r _ _ in _ _ _ p95 rate tick _ <<EOF
$line
EOF
  [ -n "$tick" ] && silent=0 || silent=$((silent + 1))
  [ "$silent" -lt 3 ] || stop "the game server has not answered for three minutes"
  [ "$full" = 1 ] || continue
  if [ "$p95" -gt 200 ] || awk -v r="$rate" 'BEGIN { exit !(r < 13.5) }'; then slow=$((slow + 1)); else slow=0; fi
  [ "$slow" -lt 10 ] || stop "not keeping up for ten minutes: p95 $p95 ms, $rate snapshots a second"
  if [ "$in" -lt $((players * 9 / 10)) ]; then empty=$((empty + 1)); else empty=0; fi
  [ "$empty" -lt 10 ] || stop "fewer than nine in ten players in for ten minutes: $in"
done
echo "# the bots have ended: $(docker inspect -f 'exit {{.State.ExitCode}}' uz3d-soak)" >> "$out"
