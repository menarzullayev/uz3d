# Puts an upload of `staging.mjs assets` into aktivlar/ on the server: python3 - <base> <upload folder> < publish.py
#
# The city's folder gets a name made from what is in it, so that a cache may keep its files for a year, and the
# manifest that names it is switched last, so that no player is sent to files that are still on their way.
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

base, new = Path(sys.argv[1]), Path(sys.argv[2])
live = base / 'aktivlar'
manifest = json.loads((new / 'city/manifest.json').read_text('utf-8'))
folder = new / 'city' / manifest['version']
if not folder.is_dir():
    sys.exit(f"the upload has no city/{manifest['version']}: nothing is changed")
# since format 2 the list of tiles is a file beside them: without it neither the game server nor a browser starts
if manifest.get('format') == 2 and not (folder / 'index.bin').is_file():
    sys.exit(f"city/{manifest['version']} has no index.bin, which its manifest needs: nothing is changed")

digest = hashlib.sha256()
for file in sorted(p for p in folder.rglob('*') if p.is_file()):
    digest.update(f'{file.relative_to(folder).as_posix()}\n'.encode())
    digest.update(hashlib.sha256(file.read_bytes()).digest())
name = f"{manifest['version']}-{digest.hexdigest()[:8]}"

try:
    before = json.loads((live / 'city/manifest.json').read_text('utf-8'))['version']
except FileNotFoundError:
    before = None
(live / 'city').mkdir(parents=True, exist_ok=True)
if not (live / 'city' / name).exists():
    folder.rename(live / 'city' / name)
shutil.rmtree(folder, ignore_errors=True)

# every other file: each one swapped in whole
for file in [p for p in new.rglob('*') if p.is_file() and p != new / 'city/manifest.json']:
    target = live / file.relative_to(new)
    target.parent.mkdir(parents=True, exist_ok=True)
    os.replace(file, target)
# stamped before the switch: a run cut off right after it must not leave the replaced city looking a day old
if before and before != name and (live / 'city' / before).is_dir():
    os.utime(live / 'city' / before)
manifest['version'] = name
(new / 'city/manifest.json').write_text(json.dumps(manifest, separators=(',', ':')), 'utf-8')
os.replace(new / 'city/manifest.json', live / 'city/manifest.json')
shutil.rmtree(new)

# An open tab goes on asking for the tiles of the city it started with, however many are published meanwhile: each one
# stays for a day after it stops being the named one, and its folder's time says when that was. After that it is renamed
# out of the way before it is removed: a removal cut off half way must never pass for that city again.
for old in list((live / 'city').glob('tas-*')):
    if old.name != name and time.time() - old.stat().st_mtime > 24 * 60 * 60:
        old.rename(old.with_name(f'dead-{time.time_ns()}-{old.name}'))
for dead in list((live / 'city').glob('dead-*')):
    shutil.rmtree(dead)
print(f'city {name}, before it {before}')
