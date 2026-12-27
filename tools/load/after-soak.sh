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
[ "$over" = 0 ] || { echo "the run is not over: the test server is left as it is" >&2; exit "$over"; }

git fetch -q origin main
# the city first: the new code reads the old city's list too, the old code not the new one, and it is replaced next
node deploy/staging.mjs assets
ssh "$UZ3D_STAGING" 'docker rm -f -v uz3d-soak >/dev/null'
node deploy/staging.mjs up origin/main
node deploy/staging.mjs cache
node deploy/staging.mjs tunnel check
node deploy/staging.mjs status
