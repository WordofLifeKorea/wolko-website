// 교재 내려받기(/resources/materials)는 공개로 열려 있고, 나머지 자료실 쪽은 계속 홈으로 보내는지 — public/_redirects 를 Cloudflare Pages 방식(위에서부터 처음 맞는 줄)으로 읽어 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
  .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [from, to, status] = l.split(/\s+/); return { from, to, status }; });

// '*' 는 그 뒤 아무 글자, ':이름' 은 한 마디
const toRegex = (from) => new RegExp('^' + from.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+') + '$');
const firstMatch = (path) => rules.find((r) => toRegex(r.from).test(path)) || null;

test('교재 내려받기 쪽은 어떤 넘김 규칙에도 걸리지 않는다', () => {
  for (const path of ['/resources/materials', '/resources/materials/']) {
    assert.equal(firstMatch(path), null, `${path} 가 ${JSON.stringify(firstMatch(path))} 에 걸린다`);
  }
});

test('닫아 둔 자료실 쪽은 계속 홈으로 보낸다', () => {
  for (const path of ['/resources', '/resources/', '/resources/qt-book', '/resources/qt-book/', '/resources/class-notes', '/resources/class-notes/', '/resources/etc', '/resources/etc/']) {
    const r = firstMatch(path);
    assert.ok(r && r.to === '/' && r.status === '302', `${path} 가 홈으로 가지 않는다`);
  }
});

// 자료실 폴더 아래에서 쪽이 되는 파일을 모두(하위 폴더 포함) 주소로 바꾼다 — foo.astro · foo/index.astro · foo.md 모두 /resources/foo
function pageRoutes(dir, base = '') {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { out.push(...pageRoutes(new URL(`${e.name}/`, dir), `${base}${e.name}/`)); continue; }
    const m = e.name.match(/^(.+)\.(astro|md|mdx|html)$/);
    if (!m) continue;
    const route = m[1] === 'index' ? base.replace(/\/$/, '') : `${base}${m[1]}`;
    if (route) out.push(route);
  }
  return out;
}

test('자료실 폴더의 모든 쪽이 닫히거나(넘김) 일부러 열려 있다(교재 내려받기)', () => {
  const routes = pageRoutes(new URL('../src/pages/resources/', import.meta.url));
  assert.ok(routes.includes('materials'));
  const open = new Set(['materials']);
  for (const r of routes) {
    for (const path of [`/resources/${r}`, `/resources/${r}/`]) {   // 빌드된 쪽은 끝에 / 가 붙은 주소로 열린다 — 두 모양 모두 확인
      assert.equal(!!firstMatch(path), !open.has(r), path);
    }
  }
});
