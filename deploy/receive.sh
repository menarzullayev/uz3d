# Run on the server by `staging.mjs assets`, the upload (a tar with publish.py in it) on its input:
# sh -c "<this file>" receive <base> <upload folder>
# One at a time, from the first byte to the switched manifest: a second upload would remove the files of the first, and
# two publishes at once could remove the folder the other is about to name. No single quotes: it travels inside them.
set -eu
base=$1
new=$2
mkdir -p "$base"
exec 9>"$base/assets.lock"
flock -n 9 || { echo "another upload is running, or an update is packing the models: try again when it has ended" >&2; exit 1; }
# what a failed run left behind goes first: each try is about 2 GB
rm -rf "${base:?}"/incoming-*
mkdir -p "$new"
tar -x -C "$new"
mv "$new/publish.py" "$base/publish.py"
python3 "$base/publish.py" "$base" "$new"
