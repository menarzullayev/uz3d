"""One heavy graphics card or memory job at a time on this computer. Everybody else waits in line.

  python tools/gpu.py "<who and what>" -- blender -b scene.blend ...
  python tools/gpu.py --kim         who is working now
  python tools/gpu.py --sinov       self-check
"""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path


def home():
    if os.environ.get('UZ3D_HOME'): return Path(os.environ['UZ3D_HOME'])
    return Path(subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], capture_output=True, text=True, check=True, cwd=Path(__file__).parent).stdout.strip()).parent


def lock(f):
    """The operating system frees the lock when the process dies, so a crash never blocks the line."""
    f.seek(0)
    try:
        if os.name == 'nt': import msvcrt; msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else: import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError: return False


def run(base, who, command):
    f = open(base / 'gpu.lock', 'a+b'); info = base / 'gpu.json'; t0 = said = time.monotonic(); waited = False
    while not lock(f):
        if not waited or time.monotonic() - said > 60: said = time.monotonic(); print(f'navbat: hozir {holder(info)}, kutildi {said - t0:.0f} s', flush=True); waited = True
        time.sleep(1)
    try:
        info.write_text(json.dumps(dict(kim=who, pid=os.getpid(), boshlandi=time.strftime('%Y-%m-%d %H:%M:%S'))), encoding='utf-8'); return subprocess.run(command).returncode
    finally: info.unlink(missing_ok=True); f.close()


def holder(info):
    try: d = json.loads(info.read_text(encoding='utf-8')); return f"{d['kim']} ({d['boshlandi']} dan)"
    except (OSError, ValueError): return 'hech kim'


def check():
    with tempfile.TemporaryDirectory() as t:
        env = {**os.environ, 'UZ3D_HOME': t}; log = Path(t) / 'log'; job = f"import time;f=open(r'{log}','a');f.write('<');f.flush();time.sleep(.4);f.write('>')"
        P = [subprocess.Popen([sys.executable, __file__, f'ish {i}', '--', sys.executable, '-c', job], env=env, stdout=subprocess.DEVNULL) for i in range(4)]; [p.wait() for p in P]
        assert log.read_text() == '<>' * 4, log.read_text()  # never two at once
        assert subprocess.run([sys.executable, __file__, 'x', '--', sys.executable, '-c', 'raise SystemExit(7)'], env=env).returncode == 7
        p = subprocess.Popen([sys.executable, __file__, 'qotgan', '--', sys.executable, '-c', 'import time;time.sleep(3)'], env=env); time.sleep(1); p.kill(); p.wait(); t0 = time.monotonic()
        assert subprocess.run([sys.executable, __file__, 'x', '--', sys.executable, '-c', ''], env=env).returncode == 0 and time.monotonic() - t0 < 6; time.sleep(2.5)
    print("sinov: hammasi o'tdi")


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]
    if a == ['--sinov']: check()
    elif a == ['--kim']: print(holder(home() / 'gpu.json'))
    elif len(a) > 2 and a[1] == '--': sys.exit(run(home(), a[0], a[2:]))
    else: sys.exit(__doc__)
