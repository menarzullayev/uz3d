"""Sketchfab'dan model yuklash (kalit: asosiy papkadagi .env, SKETCHFAB_API_TOKEN=...).
python sketchfab.py --tekshir            kalit ishlayaptimi
python sketchfab.py <uid> <yangi papka>  <papka>/<papka nomi>.glb va manba.json
"""
import json, os, subprocess, sys, time, urllib.error, urllib.request
from pathlib import Path
API = 'https://api.sketchfab.com/v3'

def home():
    if os.environ.get('UZ3D_HOME'): return Path(os.environ['UZ3D_HOME'])
    return Path(subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], capture_output=True, text=True, check=True, cwd=Path(__file__).parent).stdout.strip()).parent


def token():
    for line in (home() / '.env').read_text(encoding='utf-8-sig').splitlines():
        if line.startswith('SKETCHFAB_API_TOKEN='): return line.split('=', 1)[1].strip()
    sys.exit('.env ichida SKETCHFAB_API_TOKEN yo\'q')

def get(path):
    r = urllib.request.Request(API + path, headers={'Authorization': 'Token ' + token(), 'User-Agent': 'asset-tool/1.0'})
    for wait in (5, 20, 60, 0):
        try:
            with urllib.request.urlopen(r, timeout=60) as f: return json.load(f)
        except urllib.error.HTTPError as e:
            if e.code != 429 or not wait: sys.exit(f'Sketchfab {e.code}: {path}')
            time.sleep(int(e.headers.get('Retry-After') or wait))  # so'rovlar chegarasi

def main(a):
    if a == ['--tekshir']: me = get('/me'); print('kalit ishlaydi, hisob turi:', me.get('account')); return
    if len(a) != 2: sys.exit(__doc__)
    uid, out = a[0], Path(a[1])
    if len(uid) != 32 or not all(c in '0123456789abcdef' for c in uid): sys.exit('uid 32 ta belgidan iborat bo\'ladi')
    if out.exists() and any(out.iterdir()): sys.exit(f'papka bo\'sh emas: {out}')
    m, d = get(f'/models/{uid}'), get(f'/models/{uid}/download')
    if 'glb' not in d: sys.exit(f'GLB yo\'q, borlari: {list(d)}')
    out.mkdir(parents=True, exist_ok=True); part = out / 'yuklanmoqda.tmp'; total = d['glb']['size']; got = 0; t0 = shown = time.monotonic()
    with urllib.request.urlopen(d['glb']['url'], timeout=120) as f, open(part, 'wb') as w:  # vaqtinchalik havola, kalit yuborilmaydi
        while b := f.read(1 << 20):
            w.write(b); got += len(b); now = time.monotonic()
            if now - shown > 2: shown = now; s = got / (now - t0); print(f'Progress: {got/1e6:.1f}/{total/1e6:.1f} MB ({100*got/total:.0f}%) {s/1e6:.1f} MB/s, ETA {(total-got)/s:.0f} s', flush=True)
    if got != total or open(part, 'rb').read(4) != b'glTF': part.unlink(); sys.exit(f'fayl buzuq: {got} / {total}')
    part.rename(out / f'{out.name}.glb')
    (out / 'manba.json').write_text(json.dumps({'uid': uid, 'nomi': m['name'], 'muallif': m['user']['displayName'], 'havola': m['viewerUrl'], 'uchburchak': m.get('faceCount'), 'litsenziya': 'egasi tekshiradi'}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'tayyor: {(out / (out.name + ".glb")).resolve()} {got/1e6:.1f} MB, {time.monotonic()-t0:.0f} s')
main(sys.argv[1:])
