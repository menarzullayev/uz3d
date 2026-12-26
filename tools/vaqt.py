"""Time log of the project: how long every task really took, with tokens read from the session journals.

  python tools/vaqt.py boshla <kod> "<nom>" --yonalish server --tur kod     start a task
  python tools/vaqt.py tugat <kod> --natija PASSED [--commit abc] [--izoh ..] [--agent <id>]
  python tools/vaqt.py qayta <kod> "<sabab>"                                 reopen a finished task (rework)
  python tools/vaqt.py jadval                                               rebuild VAQT.csv and vaqt.html
  python tools/vaqt.py --sinov                                              self-check

One session works on one task at a time. A task given to a subagent is started with --agentga and closed with --agent <id>.
Times are taken from the clock and the journals, never typed by hand.
"""
import argparse, csv, html, json, os, re, statistics, subprocess, sys, tempfile, time
from datetime import datetime, timedelta, timezone
from pathlib import Path

TUR = ['kod', 'sinov', 'model3d', 'malumot', 'matn', 'tovush', 'olchov', 'server', 'korik', 'reja']
NATIJA = ['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED']
FIELDS = ['kod', 'nom', 'yonalish', 'tur', 'model', 'boshlandi', 'tugadi', 'baho_daq', 'faol_daq', 'egasini_kutgan_daq', 'uzilish_daq', 'token_kirish', 'token_chiqish', 'token_kesh', 'urinish', 'natija', 'qayta_sabab', 'commit', 'izoh']
BREAK = timedelta(minutes=15)  # silence with nothing running: limit, network or power
ASKS = {'AskUserQuestion', 'mcp__ccd_session__start_session', 'mcp__ccd_directory__request_directory'}  # these wait for a person's click


def home():
    if os.environ.get('UZ3D_HOME'): return Path(os.environ['UZ3D_HOME'])
    common = subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], capture_output=True, text=True, cwd=Path(__file__).parent).stdout.strip()
    return Path(common).parent if common else Path(__file__).resolve().parent.parent  # every worktree writes to the main folder


def now(): return datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')
def when(s): return datetime.fromisoformat(s.replace('Z', '+00:00'))


def journals(session, root=None):
    root = root or Path.home() / '.claude' / 'projects'
    main = next(iter(root.glob(f'*/{session}.jsonl')), None)
    return (main, sorted((main.parent / session / 'subagents').rglob('*.jsonl'))) if main else (None, [])


def read(path, start, end):
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            if '"timestamp"' not in line or ('"assistant"' not in line and '"user"' not in line): continue
            try: d = json.loads(line)
            except ValueError: continue  # a line still being written
            if d.get('type') in ('assistant', 'user') and d.get('timestamp') and start <= when(d['timestamp']) <= end: out.append(d)
    return out


def tokens(rows):
    last = {}
    for d in rows:
        m = d.get('message') or {}
        if d['type'] == 'assistant' and m.get('usage'): last[m.get('id')] = (m.get('model', '?'), m['usage'])  # one answer is written in several lines
    total, by = [0, 0, 0], {}
    for model, u in last.values():
        total[0] += u.get('input_tokens', 0) + u.get('cache_creation_input_tokens', 0); total[1] += u.get('output_tokens', 0); total[2] += u.get('cache_read_input_tokens', 0); by[model] = by.get(model, 0) + u.get('output_tokens', 0)
    return total, by


def waits(rows, start, end):
    """Minutes spent waiting for the owner, and minutes lost to breaks."""
    owner = lost = timedelta(); prev, ended, pending = start, False, {}  # pending: tool call id -> it waits for a person
    for d in sorted(rows, key=lambda r: r['timestamp']):
        t, m = when(d['timestamp']), d.get('message') or {}; gap = t - prev; content = m.get('content')
        asked = bool(pending) and all(pending.values())  # another tool still running beside the question is work
        if asked or (ended and d['type'] == 'user' and (d.get('origin') or {}).get('kind') == 'human'): owner += gap
        elif gap > BREAK and not pending and not ended: lost += gap
        for b in content if isinstance(content, list) else []:  # one message is written in several lines, so calls are followed by their id
            if isinstance(b, dict) and b.get('type') == 'tool_use': pending[b.get('id')] = b.get('name') in ASKS
            elif isinstance(b, dict) and b.get('type') == 'tool_result': pending.pop(b.get('tool_use_id'), None)
        if d['type'] == 'assistant': ended = m.get('stop_reason') == 'end_turn'
        else:
            ended = False
            if (d.get('origin') or {}).get('kind') == 'human': pending.clear()  # an interrupted call never gets a result
        prev = t
    if ended or (pending and all(pending.values())): owner += end - prev
    return owner.total_seconds() / 60, lost.total_seconds() / 60


class Log:
    def __init__(self, base): self.base = base; self.dir = base / 'vaqt'; self.dir.mkdir(exist_ok=True)
    def path(self, kod):
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{2,60}', kod): sys.exit(f'kod noto\'g\'ri: {kod}')
        return self.dir / f'{kod}.json'
    def get(self, kod):
        p = self.path(kod)
        if not p.exists(): sys.exit(f'bunday vazifa yo\'q: {kod}')
        return json.loads(p.read_text(encoding='utf-8'))
    def put(self, t): p = self.path(t['kod']); tmp = p.with_suffix(f'.{os.getpid()}.tmp'); tmp.write_text(json.dumps(t, ensure_ascii=False, indent=1), encoding='utf-8'); os.replace(tmp, p)
    def all(self): return sorted((json.loads(p.read_text(encoding='utf-8')) for p in self.dir.glob('*.json')), key=lambda t: t['davrlar'][0]['boshlandi'])

    def guess(self, tur):
        done = [sum(d['faol_daq'] for d in t['davrlar']) for t in self.all() if t['tur'] == tur and t['natija'] == 'PASSED']
        return round(statistics.median(done), 1) if len(done) >= 3 else None  # only from measured tasks of the same kind

    def start(self, a, session):
        if self.path(a.kod).exists(): sys.exit(f'{a.kod} bor. Qayta ishlash uchun: qayta {a.kod} "sabab"')
        self.one(session, a.agentga)
        t = dict(kod=a.kod, nom=a.nom, yonalish=a.yonalish, tur=a.tur, baho_daq=self.guess(a.tur), natija='', izoh='', davrlar=[dict(boshlandi=now(), sessiya=session, agentga=a.agentga, sabab='')]); self.put(t)
        print(f"boshlandi: {a.kod}, baho: {t['baho_daq'] or 'hali yo`q (shu turdan 3 ta tugagan vazifa kerak)'}")

    def one(self, session, agent):
        busy = [t['kod'] for t in self.all() if not agent for d in t['davrlar'][-1:] if d['sessiya'] == session and not d['agentga'] and 'tugadi' not in d]
        if busy: sys.exit(f'bu sessiyada ochiq vazifa bor: {busy[0]}')

    def redo(self, a, session):
        t = self.get(a.kod)
        if 'tugadi' not in t['davrlar'][-1]: sys.exit('vazifa hali ochiq')
        self.one(session, a.agentga); t['davrlar'].append(dict(boshlandi=now(), sessiya=session, agentga=a.agentga, sabab=a.sabab)); t['natija'] = ''; self.put(t); print(f"qayta ochildi: {a.kod}, urinish {len(t['davrlar'])}")

    def finish(self, a, root=None):
        t = self.get(a.kod); d = t['davrlar'][-1]
        if 'tugadi' in d: sys.exit('vazifa allaqachon tugagan')
        d['tugadi'] = now(); start, end = when(d['boshlandi']), when(d['tugadi']); main, subs = journals(d['sessiya'], root); claimed = {x.get('agent') for q in self.all() for x in q['davrlar']} - {None}
        if d['agentga']:
            mine = [p for p in subs if a.agent and a.agent in p.name]
            if not mine: sys.exit('--agent <id> kerak: vazifa subagentga berilgan')
            d['agent'] = a.agent; rows = read(mine[0], start, end); owner = 0
            if rows: T = [when(q['timestamp']) for q in rows]; start, end = min(T), max(T)  # an agent works only between its first and last line
            lost = waits(rows, start, end)[1]
        else:
            own = read(main, start, end) if main else []; owner, lost = waits(own, start, end); rows = own + [r for p in subs if p.stat().st_mtime >= start.timestamp() and not any(c in p.name for c in claimed) for r in read(p, start, end)]
        total, by = tokens(rows); wall = (end - start).total_seconds() / 60
        d.update(faol_daq=round(max(0, wall - owner - lost), 1), egasini_kutgan_daq=round(owner, 1), uzilish_daq=round(lost, 1), token_kirish=total[0], token_chiqish=total[1], token_kesh=total[2], modellar=by)
        t['natija'] = a.natija; t['izoh'] = a.izoh or t['izoh']; t['commit'] = a.commit or t.get('commit', ''); self.put(t); self.table()
        print(f"tugadi: {a.kod} {a.natija}, faol {d['faol_daq']} daq, egasini kutgan {d['egasini_kutgan_daq']}, uzilish {d['uzilish_daq']}, token chiqish {total[1]:,}")

    def rows(self):
        for t in self.all():
            D, by = t['davrlar'], {}; s = lambda k: round(sum(d.get(k, 0) for d in D), 1)
            for d in D:
                for m, n in d.get('modellar', {}).items(): by[m] = by.get(m, 0) + n
            all_out = sum(by.values()) or 1; model = ' + '.join(f"{m.replace('claude-', '')}" + (f' {100*n/all_out:.0f}%' if len(by) > 1 else '') for m, n in sorted(by.items(), key=lambda x: -x[1]) if n)
            yield dict(kod=t['kod'], nom=t['nom'], yonalish=t['yonalish'], tur=t['tur'], model=model, boshlandi=D[0]['boshlandi'], tugadi=D[-1].get('tugadi', ''), baho_daq=t['baho_daq'] or '', urinish=len(D), natija=t['natija'] or 'ochiq', qayta_sabab='; '.join(d['sabab'] for d in D if d['sabab']), commit=t.get('commit', ''), izoh=t['izoh'], **{k: s(k) if k.endswith('daq') else int(s(k)) for k in FIELDS[8:14]})

    def table(self):
        R = list(self.rows()); tmp = self.base / f'VAQT.{os.getpid()}.tmp'
        with open(tmp, 'w', encoding='utf-8-sig', newline='') as f: w = csv.DictWriter(f, FIELDS, delimiter=';'); w.writeheader(); w.writerows(R)
        for wait in range(20):
            try: os.replace(tmp, self.base / 'VAQT.csv'); break
            except PermissionError: time.sleep(.25)  # open in Excel or written by another session
        else: tmp.unlink(); print('VAQT.csv band, keyingi safar yangilanadi')
        (self.base / 'vaqt.html').write_text(page(R), encoding='utf-8')


def page(R):
    e, n = html.escape, lambda v: f'{v:,.0f}'.replace(',', ' ')
    def group(key, name):
        G = {}
        for r in R:
            g = G.setdefault(r[key] or '-', [0, 0, 0, 0, 0]); g[0] += 1; g[1] += r['natija'] == 'PASSED'; g[2] += r['faol_daq']; g[3] += r['token_chiqish']; g[4] += r['urinish'] - 1
        return f'<h2>{name}</h2><div class="w"><table><tr><th>{name}<th class="n">Vazifa<th class="n">Tugagan<th class="n">Faol soat<th class="n">Token chiqish<th class="n">Qayta ishlash</tr>' + ''.join(f'<tr><td>{e(k)}<td class="n">{g[0]}<td class="n">{g[1]}<td class="n">{g[2]/60:.1f}<td class="n">{n(g[3])}<td class="n">{g[4]}</tr>' for k, g in sorted(G.items(), key=lambda x: -x[1][2])) + '</table></div>'
    span = (max(when(r['tugadi'] or r['boshlandi']) for r in R) - min(when(r['boshlandi']) for r in R)).total_seconds() / 86400 if R else 0; total = lambda k: sum(r[k] for r in R)
    cards = [('Taqvim vaqti', f'{span:.1f} kun'), ('Faol ish', f"{total('faol_daq')/60:.1f} soat"), ('Egasini kutgan', f"{total('egasini_kutgan_daq')/60:.1f} soat"), ('Uzilish', f"{total('uzilish_daq')/60:.1f} soat"), ('Tugagan vazifa', f"{sum(r['natija']=='PASSED' for r in R)} / {len(R)}"), ('Token chiqish', n(total('token_chiqish')))]
    rows = ''.join(f"<tr><td>{e(r['nom'])}<br><small>{e(r['kod'])}</small><td>{e(r['yonalish'])}<td>{e(r['model'])}<td>{r['boshlandi'][:16].replace('T',' ')}<td class='n'>{r['baho_daq']}<td class='n'>{r['faol_daq']}<td class='n'>{n(r['token_chiqish'])}<td class='n'>{r['urinish']}<td class='{r['natija']}'>{r['natija']}</tr>" for r in reversed(R))
    return f"""<!doctype html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Vaqt jadvali</title><style>
:root{{color-scheme:light dark;--b:#fff;--t:#1c2327;--m:#5d6a72;--l:#dde3e6;--a:#0f5f6b}}@media(prefers-color-scheme:dark){{:root{{--b:#14191c;--t:#e6ebee;--m:#9aa7af;--l:#2b343a;--a:#5fc3d1}}}}
body{{font:15px/1.5 system-ui,sans-serif;background:var(--b);color:var(--t);max-width:1180px;margin:0 auto;padding:24px 16px 60px}}h1{{font-size:24px;margin:0 0 16px}}h2{{font-size:17px;margin:32px 0 8px}}.c{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:20px}}.c div{{border-top:3px solid var(--a);padding-top:8px}}.c b{{display:block;font-size:21px;font-variant-numeric:tabular-nums}}small,.c span{{color:var(--m)}}.w{{overflow-x:auto}}table{{border-collapse:collapse;width:100%}}th,td{{text-align:left;padding:7px 10px 7px 0;border-bottom:1px solid var(--l);vertical-align:top}}th{{color:var(--m);font-weight:500}}.n{{text-align:right;font-variant-numeric:tabular-nums}}.FAILED,.BLOCKED{{color:#c0392b;font-weight:600}}.ochiq{{color:var(--a)}}
</style><h1>Vaqt jadvali</h1><div class="c">{''.join(f'<div><span>{a}</span><b>{b}</b></div>' for a, b in cards)}</div>{group('yonalish', "Yo'nalish")}{group('model', 'Model')}{group('tur', 'Vazifa turi')}
<h2>Hamma vazifa</h2><div class="w"><table><tr><th>Vazifa<th>Yo'nalish<th>Model<th>Boshlandi<th class="n">Baho, daq<th class="n">Faol, daq<th class="n">Token chiqish<th class="n">Urinish<th>Natija</tr>{rows}</table></div></html>"""


def check():
    with tempfile.TemporaryDirectory() as tmp:
        base, root = Path(tmp) / 'uy', Path(tmp) / 'j'; base.mkdir(); (root / 'p' / 's1' / 'subagents').mkdir(parents=True); log = Log(base); t0 = datetime.now(timezone.utc) - timedelta(minutes=100)
        at = lambda m: (t0 + timedelta(minutes=m)).isoformat().replace('+00:00', 'Z'); use = lambda o: dict(input_tokens=1, cache_creation_input_tokens=9, cache_read_input_tokens=100, output_tokens=o)
        a = lambda m, i, o, stop='tool_use', tool='Bash', model='claude-haiku-5-5': dict(type='assistant', timestamp=at(m), message=dict(id=i, model=model, stop_reason=stop, usage=use(o), content=[dict(type='tool_use', name=tool, id=f'{tool}{m}')] if tool else [])); u = lambda m, kind=None, done=(): dict(type='user', timestamp=at(m), origin=dict(kind=kind) if kind else None, message=dict(content=[dict(type='tool_result', tool_use_id=i) for i in done]))
        J = [u(0, 'human'), a(1, 'a', 5), a(1, 'a', 7), u(21, done=['Bash1']), a(22, 'b', 10, tool='mcp__ccd_session__start_session'), u(32, done=['mcp__ccd_session__start_session22']), a(33, 'c', 3, 'end_turn', None), u(53, 'human'), a(54, 'd', 1, None, None), u(84), a(85, 'e', 4, 'end_turn', None), u(90, 'task')]
        (root / 'p' / 's1.jsonl').write_text('\n'.join(map(json.dumps, J)) + '\n{"timestamp" "assistant" buzuq', encoding='utf-8'); (root / 'p' / 's1' / 'subagents' / 'agent-x1.jsonl').write_text(json.dumps(a(5, 'z', 50, model='claude-sonnet-5-6')), encoding='utf-8')
        m = lambda *J: tuple(round(v) for v in waits(list(J), t0, t0 + timedelta(minutes=60)))
        assert m(a(0, 'a', 1, tool='AskUserQuestion'), a(0, 'a', 1), u(20, done=['Bash0']), u(50, done=['AskUserQuestion0']), a(51, 'b', 1, None, None)) == (30, 0)  # work beside a question counts as work until it is done
        assert m(a(0, 'a', 1, tool='AskUserQuestion'), u(40, 'human'), a(59, 'b', 1, None, None)) == (40, 19)  # an interrupted question does not hang for ever
        A = lambda **k: argparse.Namespace(**{**dict(agentga=False, agent=None, izoh='', commit='', natija='PASSED', yonalish='q', tur='kod', nom='n'), **k})
        def fails(f):
            try: f()
            except SystemExit: return True
            return False
        log.start(A(kod='T-1'), 's1'); assert fails(lambda: log.start(A(kod='T-1'), 's2')) and fails(lambda: log.start(A(kod='T-2'), 's1')) and fails(lambda: log.start(A(kod='../x'), 's3')) and fails(lambda: log.get('yoq-1'))
        t = log.get('T-1'); t['davrlar'][0]['boshlandi'] = at(0); log.put(t); log.finish(A(kod='T-1'), root); r = next(log.rows())
        assert (r['token_chiqish'], r['token_kirish'], r['token_kesh']) == (75, 60, 600), r  # the answer written twice counts once, the subagent is included
        assert 29.9 <= r['egasini_kutgan_daq'] <= 30.1 and 29.9 <= r['uzilish_daq'] <= 30.1, r  # question 10 + message 20; silence 30; the 20-minute command is work
        assert 39.8 <= r['faol_daq'] <= 40.3 and 'sonnet-5-6 67%' in r['model'], r
        assert fails(lambda: log.finish(A(kod='T-1'), root)); log.redo(A(kod='T-1', sabab='xato'), 's1'); assert fails(lambda: log.redo(A(kod='T-1', sabab='x'), 's1')); log.finish(A(kod='T-1', natija='FAILED'), root); assert next(log.rows())['urinish'] == 2
        log.start(A(kod='T-3', agentga=True), 's1'); assert fails(lambda: log.finish(A(kod='T-3'), root)); t = log.get('T-3'); t['davrlar'][0]['boshlandi'] = at(0); log.put(t); log.finish(A(kod='T-3', agent='x1'), root); assert [q['token_chiqish'] for q in log.rows() if q['kod'] == 'T-3'] == [50] and [q['faol_daq'] for q in log.rows() if q['kod'] == 'T-3'] == [0]
        assert log.guess('kod') is None; assert (base / 'VAQT.csv').read_text(encoding='utf-8-sig').count('\n') == 3 and 'T-3' in (base / 'vaqt.html').read_text(encoding='utf-8')
    print('sinov: hammasi o\'tdi')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if sys.argv[1:] == ['--sinov']: check(); sys.exit()
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); s = p.add_subparsers(dest='amal', required=True)
    q = s.add_parser('boshla'); q.add_argument('kod'); q.add_argument('nom'); q.add_argument('--yonalish', required=True); q.add_argument('--tur', required=True, choices=TUR); q.add_argument('--agentga', action='store_true')
    q = s.add_parser('tugat'); q.add_argument('kod'); q.add_argument('--natija', required=True, choices=NATIJA); q.add_argument('--commit', default=''); q.add_argument('--izoh', default=''); q.add_argument('--agent')
    q = s.add_parser('qayta'); q.add_argument('kod'); q.add_argument('sabab'); q.add_argument('--agentga', action='store_true'); s.add_parser('jadval')
    a = p.parse_args(); log, session = Log(home()), os.environ.get('CLAUDE_CODE_SESSION_ID', '')
    if a.amal in ('boshla', 'qayta') and not session: sys.exit('CLAUDE_CODE_SESSION_ID yo\'q: sessiya ichidan chaqiring')
    {'boshla': lambda: log.start(a, session), 'tugat': lambda: log.finish(a), 'qayta': lambda: log.redo(a, session), 'jadval': log.table}[a.amal]()
