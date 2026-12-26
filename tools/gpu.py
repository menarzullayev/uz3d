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


def start(command, f):
    """If this process is killed, its job must not keep the card while the next one starts."""
    if os.name != 'nt': return subprocess.Popen(command, pass_fds=[f.fileno()])  # the job holds the same lock until it ends
    import ctypes
    from ctypes import wintypes as w
    k = ctypes.WinDLL('kernel32', use_last_error=True); k.CreateJobObjectW.restype = w.HANDLE; k.CreateJobObjectW.argtypes = [w.LPVOID, w.LPCWSTR]; k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, w.LPVOID, w.DWORD]; k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    info = (ctypes.c_byte * 144)(); ctypes.c_uint32.from_buffer(info, 16).value = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE in the extended limits
    job = k.CreateJobObjectW(None, None); p = subprocess.Popen(command)
    if not (job and k.SetInformationJobObject(job, 9, info, 144) and k.AssignProcessToJobObject(job, int(p._handle))): p.kill(); raise ctypes.WinError(ctypes.get_last_error())
    return p  # the job handle stays open on purpose: Windows closes it, and kills the job, when this process ends


def run(base, who, command):
    f = open(base / 'gpu.lock', 'a+b'); info = base / 'gpu.json'; t0 = said = time.monotonic(); waited = False
    while not lock(f):
        if not waited or time.monotonic() - said > 60: said = time.monotonic(); print(f'navbat: hozir {holder(info)}, kutildi {said - t0:.0f} s', flush=True); waited = True
        time.sleep(1)
    try:
        info.write_text(json.dumps(dict(kim=who, pid=os.getpid(), boshlandi=time.strftime('%Y-%m-%d %H:%M:%S'))), encoding='utf-8'); return start(command, f).wait()
    finally:
        try: info.unlink(missing_ok=True)
        except OSError: pass  # somebody is reading it
        f.close()


def holder(info):
    with open(info.with_name('gpu.lock'), 'a+b') as f:
        if lock(f): return 'hech kim'  # the file may be left from a killed job
    try: d = json.loads(info.read_text(encoding='utf-8')); return f"{d['kim']} ({d['boshlandi']} dan)"
    except (OSError, ValueError): return 'hech kim'


def check():
    with tempfile.TemporaryDirectory() as t:
        env = {**os.environ, 'UZ3D_HOME': t}; log = Path(t) / 'log'; job = f"import time;f=open(r'{log}','a');f.write('<');f.flush();time.sleep(.4);f.write('>')"
        P = [subprocess.Popen([sys.executable, __file__, f'ish {i}', '--', sys.executable, '-c', job], env=env, stdout=subprocess.DEVNULL) for i in range(4)]; [p.wait() for p in P]
        assert log.read_text() == '<>' * 4, log.read_text()  # never two at once
        assert subprocess.run([sys.executable, __file__, 'x', '--', sys.executable, '-c', 'raise SystemExit(7)'], env=env).returncode == 7
        log.write_text(''); slow = f"import time;f=open(r'{log}','a');f.write('<');f.flush();time.sleep(3);f.write('>')"; p = subprocess.Popen([sys.executable, __file__, 'qotgan', '--', sys.executable, '-c', slow], env=env); time.sleep(1.5); assert 'qotgan' in subprocess.run([sys.executable, __file__, '--kim'], env=env, capture_output=True, text=True).stdout; p.kill(); p.wait()
        assert subprocess.run([sys.executable, __file__, 'x', '--', sys.executable, '-c', job], env=env).returncode == 0; time.sleep(2.5)
        assert log.read_text() in ('<<>', '<><>'), log.read_text()  # Windows: the orphan is killed; Linux: it keeps its place until it ends
        assert 'hech kim' in subprocess.run([sys.executable, __file__, '--kim'], env=env, capture_output=True, text=True).stdout
    print("sinov: hammasi o'tdi")


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]
    if a == ['--sinov']: check()
    elif a == ['--kim']: print(holder(home() / 'gpu.json'))
    elif len(a) > 2 and a[1] == '--': sys.exit(run(home(), a[0], a[2:]))
    else: sys.exit(__doc__)
