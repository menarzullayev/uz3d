#!/bin/sh
# After the day's run: its picture, then the test server goes to main with the city the shared folder names now.
# From this computer, in an up to date checkout of main, with UZ3D_STAGING set. It stops at the first thing that fails,
# and changes nothing while the run is still going. The tunnel stays off.
#   sh tools/load/after-soak.sh report     only look
#   sh tools/load/after-soak.sh update     look, then update
set -eu
cd "$(dirname "$0")/../.."
: "${UZ3D_STAGING:?set UZ3D_STAGING to the ssh name of the test server}"
case "${1:-}" in report | update) ;; *) echo "use: after-soak.sh report|update" >&2; exit 2 ;; esac

over=0
ssh "$UZ3D_STAGING" 'cat "$(ls -t uz3d/soak/soak-*.csv | head -1)"' | node tools/load/soak-report.mjs || over=$?
[ "$1" = update ] || exit "$over"
[ "$over" = 0 ] || { echo "the run is not over, or ended badly: the test server is left as it is" >&2; exit "$over"; }

git fetch -q origin main
ssh "$UZ3D_STAGING" 'docker rm -f -v uz3d-soak >/dev/null'
# The code first, with the old city, which the new code reads: a failed update then goes back to a code and a city that
# fit. `assets` restarts the game server, and the old code cannot read the new city's list of tiles.
node deploy/staging.mjs up origin/main
node deploy/staging.mjs assets
# the restarted game server reads the city before it answers
ssh "$UZ3D_STAGING" 'url=$(sh uz3d/server.sh status | grep -o "http://[^ ]*" | head -1); i=0
  until curl -fs -m 3 -o /dev/null "$url/health/game"; do
    i=$((i + 1)); [ "$i" -lt 60 ] || { echo "the game server does not answer" >&2; exit 1; }; sleep 2
  done'
node deploy/staging.mjs cache
node deploy/staging.mjs tunnel check
node deploy/staging.mjs status
# The whole city with its traffic, the real bus routes and the check of heights, as the game server said since its last
# start: what it said before `assets` restarted it proves nothing.
ssh "$UZ3D_STAGING" 'docker logs --since "$(docker inspect -f "{{.State.StartedAt}}" uz3d-game)" uz3d-game 2>&1' |
  node deploy/roads.mjs
# a server from before the check says nothing about it either way
git grep -q 'claimed heights are not checked' origin/main -- apps/game/src ||
  { echo "main does not check claimed heights yet" >&2; exit 1; }
