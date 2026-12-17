/**
 * 원고 틀을 돌리는 파이썬(Pyodide) 쪽 — 앱에서는 숨은 창(샌드박스, 인터넷 막힘) 안에서, 시험에서는 Node 에서 돈다.
 * 원고 틀은 NAS 에 있는 팀 파일이라, 앱 본체(파일·로그인)에는 닿지 못하는 곳에서만 돌린다.
 *   host.load(files)              원고 틀 파일들 [{ name, b64 }] 을 /src 에 넣는다 (바뀌었을 때만 부른다).
 *                                 글자 그대로(바이트)를 넘긴다 — 성경 저장본(bib/)은 UTF-8 이 아닌 것도 있다
 *   host.call(op, arg, lessons)   op: 'lessons' | 'html' (「12과 공과책」 꼴: content*.py 의 과 dict) — lessons 를 주면 원고 대신 그것으로 짠다
 *                                 op: 'kind' | 'units' | 'gbuild' | 'gapply' (모양이 정해지지 않은 틀: 문자열 토막을 고쳐 build.py 를 그대로 돌린다)
 *                                 결과는 JSON 글
 */
(function (root) {
  const ROOT = '/src';
  // 원고 모양이 정해지지 않은 틀(build.py 만 있는 것): 문자열 토막을 찾아 고치고, build.py 를 그대로 돌려 나온 HTML 을 모은다
  const GENERIC = String.raw`
import ast, re, io, runpy, contextlib
HANGUL = re.compile('[\uac00-\ud7a3]')
LATIN = re.compile('[A-Za-z]{2}')
CODEY = re.compile(r'[{};=<>()\[\]\\|$#@\x60]|https?:|\.(py|css|svg|png|html)\b')
TAG = re.compile(r'<[^>]*>')
ENT = re.compile(r'&[a-zA-Z#0-9]+;')
PREFIX = re.compile(r'([rRbBuUfF]{0,2})(\'\'\'|"""|\'|")')

def _char_offsets(src):
    # (줄, 바이트 칸) → 글자 위치
    lines = src.splitlines(keepends=True)
    starts, pos = [], 0
    for ln in lines:
        starts.append(pos); pos += len(ln)
    def off(lineno, col):
        ln = lines[lineno - 1] if lineno - 1 < len(lines) else ''
        return starts[lineno - 1] + len(ln.encode('utf-8')[:col].decode('utf-8', 'ignore'))
    return off

def _pieces(raw, base, is_f, is_raw):
    """따옴표 안 원본 글(raw)을 태그·{식}·이스케이프로 끊어 고칠 수 있는 토막 [(시작, 끝)]"""
    out, i, n, start = [], 0, len(raw), 0
    def cut(a, b):
        seg = raw[a:b]
        lead = len(seg) - len(seg.lstrip()); seg2 = seg.strip()
        if seg2: out.append((base + a + lead, base + a + lead + len(seg2)))
    while i < n:
        c = raw[i]
        if c == '<':
            j = raw.find('>', i)
            if j < 0: break
            cut(start, i); i = start = j + 1; continue
        if c == '&':
            m = ENT.match(raw, i)
            if m: cut(start, i); i = start = m.end(); continue
        if is_f and c in '{}':
            if raw[i:i+2] in ('{{', '}}'):
                cut(start, i); i = start = i + 2; continue
            if c == '{':
                depth, j = 1, i + 1
                while j < n and depth:
                    if raw[j] == '{': depth += 1
                    elif raw[j] == '}': depth -= 1
                    elif raw[j] in '\'"':
                        q = raw[j]; j += 1
                        while j < n and raw[j] != q: j += 1
                    j += 1
                cut(start, i); i = start = j; continue
        if c == '\\' and not is_raw:
            nx, k = raw[i+1:i+2], i + 2  # 이스케이프 하나를 통째로 (\xhh \uhhhh \Uhhhhhhhh \N{…} \ooo)
            if nx == 'x': k = i + 4
            elif nx == 'u': k = i + 6
            elif nx == 'U': k = i + 10
            elif nx == 'N':
                j = raw.find('}', i); k = n if j < 0 else j + 1
            elif nx and nx in '01234567':
                k = i + 1
                while k < n and k < i + 4 and raw[k] in '01234567': k += 1
            cut(start, i); i = start = min(k, n); continue
        if c == '\n':
            cut(start, i); i = start = i + 1; continue
        i += 1
    cut(start, n)
    return out

def _literals(src, a, b):
    """src[a:b] 안 문자열 조각들 (붙여 쓴 "a" "b" 도)"""
    res, i = [], a
    while i < b:
        if src[i] == '#':
            j = src.find('\n', i); i = b if j < 0 else j; continue
        m = PREFIX.match(src, i)
        if not m or (m.group(1) and src[i-1:i].isalnum()):
            i += 1; continue
        pre, q = m.group(1).lower(), m.group(2)
        body = m.end(); j = body
        while j < b:
            if src[j] == '\\': j += 2; continue  # r"…" 안에서도 \" 는 글을 끝내지 않는다
            if src.startswith(q, j): break
            j += 1
        if 'b' not in pre:
            res.append((body, j, 'f' in pre, 'r' in pre, q))
        i = j + len(q)
    return res

def _ok(text):
    if len(text) < 2: return False
    if HANGUL.search(text): return True
    return bool(LATIN.search(text)) and not CODEY.search(text) and len(text) <= 300 and ' ' in text

def scan(src, fname):
    tree = ast.parse(src)
    off = _char_offsets(src)
    skip = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.JoinedStr):
            for v in node.values:
                if isinstance(v, ast.Constant): skip.add(id(v))
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef)) and node.body:
            e = node.body[0]
            if isinstance(e, ast.Expr) and isinstance(e.value, ast.Constant) and isinstance(e.value.value, str): skip.add(id(e.value))
    units, seen = [], set()
    for node in ast.walk(tree):
        if id(node) in skip: continue
        if not ((isinstance(node, ast.Constant) and isinstance(node.value, str)) or isinstance(node, ast.JoinedStr)): continue
        a, b = off(node.lineno, node.col_offset), off(node.end_lineno, node.end_col_offset)
        for (s, e, is_f, is_raw, q) in _literals(src, a, b):
            if is_raw: continue  # r"…" 는 \ 를 그대로 둬서 고친 글을 안전하게 되돌려 쓸 수 없다
            for (x, y) in _pieces(src[s:e], s, is_f, is_raw):
                if (x, y) in seen: continue
                t = src[x:y]
                if _ok(t):
                    seen.add((x, y)); units.append({'f': fname, 's': x, 'e': y, 't': t, 'fs': bool(is_f), 'q': q})
    units.sort(key=lambda u: u['s'])
    return units

def escape(text, fs, q):
    t = ' '.join(str(text).split())
    t = t.replace('\\', '\\\\')
    t = t.replace(q[0], '\\' + q[0])  # 세 겹 따옴표도 따옴표 하나하나를 (글 끝의 " 가 닫는 따옴표와 붙지 않게)
    if fs: t = t.replace('{', '{{').replace('}', '}}')
    return t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def apply(src, fname, edits):
    """edits: [{f, s, o, t}] — 그 자리에 원래 글(o)이 그대로 있을 때만 바꾼다. (바뀐 src, 못 넣은 것들)"""
    units = {(u['s'], u['t']): u for u in scan(src, fname)}
    by_text = {}
    for u in units.values(): by_text.setdefault(u['t'], []).append(u)
    todo, miss = {}, []
    for ed in edits:
        if ed.get('f') != fname: continue
        u = units.get((ed['s'], ed['o']))
        if not u:
            c = by_text.get(ed['o'], [])
            u = c[0] if len(c) == 1 else None
        if not u: miss.append(ed); continue
        todo[u['s']] = (u, ed['t'])  # 한 토막에 여럿이면 나중 것
    for u, t in sorted(todo.values(), key=lambda x: -x[0]['s']):
        src = src[:u['s']] + escape(t, u['fs'], u['q']) + src[u['e']:]
    return src, miss

def _kind():
    _reset()
    if _contents():
        import build
        if hasattr(build, 'student') and hasattr(build, 'teacher'):
            return 'lessons'
    if os.path.exists(os.path.join(SRC, 'build.py')):
        return 'text'
    raise RuntimeError('원고 틀에 build.py 가 없어요.')
def _pyfiles():
    return sorted(n for n in os.listdir(SRC) if n.endswith('.py') and os.path.isfile(os.path.join(SRC, n)))
def _units():
    out = []
    for n in _pyfiles():
        s = open(os.path.join(SRC, n), encoding='utf-8').read()
        try:
            us = scan(s, n)
        except SyntaxError:
            continue
        for u in us:
            out.append([n, u['s'], u['e'], u['t'], s.count('\n', 0, u['s']) + 1])
    return out
def _gapply(arg):
    # 고친 토막을 얹은 원고 파일 글 {파일 이름: 글} (고친 것이 있는 파일만) — NAS 「앱 수정본」에 쓰려고
    edits = arg.get('edits') or []
    out = {}
    for n in _pyfiles():
        if not any(e.get('f') == n for e in edits): continue
        s = open(os.path.join(SRC, n), encoding='utf-8').read()
        s2, m = apply(s, n, edits)
        if s2 != s: out[n] = s2
    return out
def _gbuild(arg):
    edits = arg.get('edits') or []
    bleed = arg.get('bleed') or 0
    files = _pyfiles()
    orig, miss = {}, []
    hold = os.path.join('/tmp', '_held_html')
    import shutil
    shutil.rmtree(hold, ignore_errors=True); os.makedirs(hold)
    html = lambda n: n.lower().endswith(('.html', '.htm'))
    cwd, argv = os.getcwd(), sys.argv
    try:
        for n in files:
            if not any(e.get('f') == n for e in edits): continue
            p = os.path.join(SRC, n)
            s = open(p, encoding='utf-8').read()
            s2, m = apply(s, n, edits)
            miss += m
            orig[n] = s
            open(p, 'w', encoding='utf-8').write(s2)
        for n in os.listdir(SRC):  # 원고 폴더에 원래 있던 HTML 은 비켜 두고, 틀이 새로 쓴 것만 모은다
            if html(n): shutil.move(os.path.join(SRC, n), os.path.join(hold, n))
        for k, m in list(sys.modules.items()):  # 이 원고(다른 책 원고 포함 /src 아래)에서 읽은 모듈은 모두 새로
            f = getattr(m, '__file__', None) or ''
            if k in ('build', 'core', 'bib') or f.startswith(SRC + '/'):
                del sys.modules[k]
        if SRC not in sys.path:
            sys.path.insert(0, SRC)
        os.chdir(SRC)
        sys.argv = ['build.py'] + (['%g' % float(bleed)] if bleed else [])
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                runpy.run_path(os.path.join(SRC, 'build.py'), run_name='__main__')
            except SystemExit:
                pass
        out = []
        for n in sorted(os.listdir(SRC)):
            if not html(n): continue
            p = os.path.join(SRC, n)
            out.append({'name': n.rsplit('.', 1)[0], 'html': open(p, encoding='utf-8', errors='replace').read()})
            os.remove(p)
        if not out:
            raise RuntimeError('원고 틀이 HTML 을 하나도 만들지 않았어요.')
        return {'outputs': out, 'missed': [{'f': m.get('f'), 's': m.get('s'), 'o': m.get('o')} for m in miss]}
    finally:
        os.chdir(cwd); sys.argv = argv
        for n, s in orig.items():
            open(os.path.join(SRC, n), 'w', encoding='utf-8').write(s)
        for n in os.listdir(SRC):
            if html(n): os.remove(os.path.join(SRC, n))
        for n in os.listdir(hold):
            shutil.move(os.path.join(hold, n), os.path.join(SRC, n))
`;
  const NOPROC = String.raw`
# 원고 틀이 다른 프로그램을 부르는 곳(subprocess·os.system)은 이 안에서 돌 수 없다 (Pyodide 는 프로세스가 없다).
# - 성경 저장본에 없는 장을 curl 로 받으려 하면: 그 장을 적어 두고 빈 장을 잠깐 두어 끝까지 짠 뒤, 앱이 받아 와 다시 짠다
# - 그 밖(크롬으로 PDF 만들기 등)은 하지 않고 실패(돌려준 값 1)로 둔다 — 짜는 일(HTML)은 계속된다
import re as _re, subprocess as _sp
_BIBURL = _re.compile(r'^https?://www\.holybible\.or\.kr/B_GAE/cgi/bibleftxt\.php\?VR=GAE&VL=(\d{1,2})&CN=(\d{1,3})&CV=99$')
_FETCH, _PLACEHOLDERS = [], []
def _argv(cmd):
    return [str(x) for x in cmd] if isinstance(cmd, (list, tuple)) else str(cmd).split()
def _maybe_fetch(args):
    if not args or os.path.basename(args[0]) != 'curl' or '-o' not in args: return False
    i = args.index('-o')
    url = next((x for x in args if x.startswith('http')), '')
    out = os.path.realpath(args[i + 1]) if i + 1 < len(args) else ''
    m = _BIBURL.match(url)
    if not m or not out.startswith(SRC + '/'): return False
    vl, cn = int(m.group(1)), int(m.group(2))
    if not (1 <= vl <= 66 and 1 <= cn <= 150): return False
    _FETCH.append({'vl': vl, 'cn': cn, 'path': out[len(SRC) + 1:]})
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as f:  # 빈 장 (틀이 끝까지 짜도록) — _call 이 끝나면 지운다
        f.write(b''.join(b'<li><font class=tk4l></font></li>\n' for _ in range(200)))
    _PLACEHOLDERS.append(out)
    return True
def _fake_run(cmd, *a, **k):
    args = _argv(cmd)
    code = 0 if _maybe_fetch(args) else 1
    empty = '' if (k.get('text') or k.get('universal_newlines') or k.get('encoding')) else b''
    if k.get('check') and code: raise _sp.CalledProcessError(code, args)
    return _sp.CompletedProcess(args, code, stdout=empty, stderr=empty)
def _fake_call(cmd, *a, **k): return _fake_run(cmd).returncode
def _fake_check_call(cmd, *a, **k): return _fake_run(cmd, check=True).returncode
def _fake_check_output(cmd, *a, **k): return _fake_run(cmd, check=True, **{x: k[x] for x in ('text', 'universal_newlines', 'encoding') if x in k}).stdout
def _fake_system(cmd): return 0 if _maybe_fetch(_argv(cmd)) else 1
_sp.run, _sp.call, _sp.check_call, _sp.check_output, os.system = _fake_run, _fake_call, _fake_check_call, _fake_check_output, _fake_system
def _clear_placeholders():
    for f in _PLACEHOLDERS:
        try: os.remove(f)
        except OSError: pass
    _PLACEHOLDERS.clear()
`;
  const ADAPTER = `
import sys, os, json, traceback
SRC = '${ROOT}'
${NOPROC}
def _reset():
    for m in [k for k in list(sys.modules) if k in ('build', 'core', 'bib') or k.startswith('content')]:
        del sys.modules[m]
    if SRC not in sys.path:
        sys.path.insert(0, SRC)
def _contents():
    names = [n[:-3] for n in os.listdir(SRC) if n.startswith('content') and n.endswith('.py') and n[7:-3].isdigit()]
    return sorted(names, key=lambda n: int(n[7:]))
def _editions(build):
    if hasattr(build, 'student') and hasattr(build, 'teacher'):
        return {'mh': lambda: build.student(False), 'el': lambda: build.student(True), 't': build.teacher}
    raise RuntimeError('이 원고 틀은 앱이 아직 짤 줄 몰라요 (student·teacher 가 없음).')
${GENERIC}
def _run(op, arg):
    if op == 'kind':
        return _kind()
    if op == 'units':
        return json.dumps(_units(), ensure_ascii=False)
    if op == 'gbuild':
        return json.dumps(_gbuild(arg), ensure_ascii=False)
    if op == 'gapply':
        return json.dumps(_gapply(arg), ensure_ascii=False)
    _reset()
    if op == 'lessons':
        import importlib
        L = []
        for n in _contents():
            L += importlib.import_module(n).L
        import bib, build
        return json.dumps({'lessons': L, 'books': list(bib.BOOKS.keys()), 'bibNo': {k: v[0] for k, v in bib.BOOKS.items()},
                           'editions': list(_editions(build).keys())}, ensure_ascii=False)
    if op == 'html':
        import build
        eds = _editions(build)
        if arg['edition'] not in eds:
            raise RuntimeError('없는 판이에요: ' + str(arg['edition']))
        src = eds[arg['edition']]().html(bleed=arg.get('bleed', 0))
        return src.replace('<body>', '<body class="%s">' % arg['edition'], 1)
    raise RuntimeError('op?')
def _call(op, arg_json):
    _FETCH.clear()
    try:
        r = _run(op, json.loads(arg_json))
        if _FETCH:  # 빈 장으로 짠 결과는 쓰지 않는다 — 앱이 그 장들을 받아 와 다시 부른다
            return json.dumps({'fetch': list({(x['vl'], x['cn']): x for x in _FETCH}.values())}, ensure_ascii=False)
        return json.dumps({'ok': r}, ensure_ascii=False)
    except BaseException as e:
        if _FETCH:
            return json.dumps({'fetch': list({(x['vl'], x['cn']): x for x in _FETCH}.values())}, ensure_ascii=False)
        tb = traceback.format_exc().strip().splitlines()
        return json.dumps({'error': (tb[-1] if tb else repr(e))[:500]}, ensure_ascii=False)
    finally:
        _clear_placeholders()
`;
  const CONTENT = /^content\d+\.py$/;
  const bytesOf = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

  function createPyHost(loadPyodide, indexURL) {
    let ready = null;
    let originals = {}; // content*.py 원래 글 (고친 원고로 짠 뒤 되돌리려고)
    const py = () => {
      if (!ready) {
        ready = loadPyodide({ indexURL, stdout: () => {}, stderr: () => {} }).then((p) => { p.runPython(ADAPTER); return p; });
        ready.catch(() => { ready = null; });
      }
      return ready;
    };
    async function load(files) {
      const p = await py();
      p.runPython(`import shutil; shutil.rmtree('${ROOT}', ignore_errors=True)`);
      p.FS.mkdirTree(`${ROOT}/bib`);
      originals = {};
      for (const f of files) {
        const name = String(f.name);
        if (!/^[^/]+(\/[^/]+){0,2}$/.test(name) || name.split('/').some(x => x === '.' || x === '..')) continue;
        const bytes = bytesOf(String(f.b64 || ''));
        if (name.includes('/')) p.FS.mkdirTree(`${ROOT}/${name.slice(0, name.lastIndexOf('/'))}`);
        p.FS.writeFile(`${ROOT}/${name}`, bytes);
        if (CONTENT.test(name)) originals[name] = bytes;
      }
    }
    async function call(op, arg, lessons) {
      const p = await py();
      const names = Object.keys(originals).sort((a, b) => parseInt(a.slice(7), 10) - parseInt(b.slice(7), 10));
      if (lessons) {
        if (!names.length) return JSON.stringify({ error: '원고 파일(content*.py)이 없어요.' });
        // 고친 원고: 첫 content 자리에서 JSON 을 읽게 하고 나머지는 비운다
        p.FS.writeFile(`${ROOT}/_lessons.json`, JSON.stringify(lessons));
        names.forEach((n, i) => p.FS.writeFile(`${ROOT}/${n}`, i === 0 ? `import json\nL = json.loads(open('${ROOT}/_lessons.json', encoding='utf-8').read())\n` : 'L = []\n'));
      } else names.forEach(n => p.FS.writeFile(`${ROOT}/${n}`, originals[n]));
      const fn = p.globals.get('_call');
      try { return fn(op, JSON.stringify(arg || {})); } finally { fn.destroy(); }
    }
    return { load, call };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createPyHost, ROOT };
  else root.createPyHost = createPyHost;
})(typeof window !== 'undefined' ? window : globalThis);
