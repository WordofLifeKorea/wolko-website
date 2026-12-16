/**
 * 원고 틀을 돌리는 파이썬(Pyodide) 쪽 — 앱에서는 숨은 창(샌드박스, 인터넷 막힘) 안에서, 시험에서는 Node 에서 돈다.
 * 원고 틀은 NAS 에 있는 팀 파일이라, 앱 본체(파일·로그인)에는 닿지 못하는 곳에서만 돌린다.
 *   host.load(files)              원고 틀 파일들 [{ name, b64 }] 을 /src 에 넣는다 (바뀌었을 때만 부른다).
 *                                 글자 그대로(바이트)를 넘긴다 — 성경 저장본(bib/)은 UTF-8 이 아닌 것도 있다
 *   host.call(op, arg, lessons)   op: 'lessons' | 'html'. lessons 를 주면 원고 대신 그것으로 짠다. 결과는 JSON 글
 */
(function (root) {
  const ROOT = '/src';
  const ADAPTER = `
import sys, os, json, traceback
SRC = '${ROOT}'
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
def _run(op, arg):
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
    try:
        return json.dumps({'ok': _run(op, json.loads(arg_json))}, ensure_ascii=False)
    except BaseException as e:
        tb = traceback.format_exc().strip().splitlines()
        return json.dumps({'error': (tb[-1] if tb else repr(e))[:500]}, ensure_ascii=False)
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
        if (!/^(bib\/)?[^/]+$/.test(name) || name.includes('..')) continue;
        const bytes = bytesOf(String(f.b64 || ''));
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
