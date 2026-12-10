import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import rehypeReportFigures from '../src/lib/rehypeReportFigures.mjs';

const root = new URL('..', import.meta.url).pathname;
const reportsDir = join(root, 'src/content/mission_report');
const articlesDir = join(root, 'src/content/report_articles');

const slugOf = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-q${Math.floor(d.getMonth() / 3) + 1}`;
};
const frontmatter = (path) => readFileSync(path, 'utf8').split(/^---$/m)[1] ?? '';

test('선교보고마다 한국어 · 영어 웹 기사가 짝으로 있다', () => {
  for (const f of readdirSync(reportsDir).filter((n) => n.endsWith('.json'))) {
    const r = JSON.parse(readFileSync(join(reportsDir, f), 'utf8'));
    const slug = slugOf(r.date);
    for (const lang of ['ko', 'en']) {
      assert.ok(existsSync(join(articlesDir, slug, `${lang}.md`)), `${f} → report_articles/${slug}/${lang}.md`);
    }
  }
});

test('PDF를 내린 호는 기사에도 PDF 단추가 없고, 남은 PDF는 실제 파일이 있다', () => {
  for (const f of readdirSync(reportsDir).filter((n) => n.endsWith('.json'))) {
    const r = JSON.parse(readFileSync(join(reportsDir, f), 'utf8'));
    const slug = slugOf(r.date);
    for (const lang of ['ko', 'en']) {
      const fm = frontmatter(join(articlesDir, slug, `${lang}.md`));
      const m = fm.match(/^pdf_url:\s*(\S+)/m);
      if (!r.pdf_url) assert.equal(m, null, `${slug}/${lang}.md 에 pdf_url 이 남아 있다`);
      if (m) assert.ok(existsSync(join(root, 'public', m[1].split('?')[0])), `${m[1]} 파일이 없다`);
    }
    if (r.pdf_url) assert.ok(existsSync(join(root, 'public', r.pdf_url.split('?')[0])), `${r.pdf_url} 파일이 없다`);
  }
});

// ── rehype 플러그인: 손으로 만든 hast 나무로 확인 ──
const img = (src, alt = '', title) => ({ type: 'element', tagName: 'img', properties: { src, alt, ...(title ? { title } : {}) }, children: [] });
const p = (...children) => ({ type: 'element', tagName: 'p', properties: {}, children });
const run = (children, path, fm = {}) => {
  const tree = { type: 'root', children };
  rehypeReportFigures()(tree, { path, data: { astro: { frontmatter: fm } } });
  return tree;
};
const cls = (n) => (n.properties?.className || []).join(' ');

test('기사 밖의 마크다운은 건드리지 않는다', () => {
  const tree = run([p(img('/a.jpg', 'a'))], '/x/src/content/notices/a.md');
  assert.equal(tree.children[0].tagName, 'p');
});

test('사진만 있는 문단: 한 장은 rf-single, 두 장은 나란히, portrait 는 세로 사진', () => {
  const path = '/x/src/content/report_articles/2026-q1/ko.md';
  const one = run([p(img('/a.jpg', '설명'))], path).children[0];
  assert.equal(one.tagName, 'figure');
  assert.match(cls(one), /rf-single/);
  const two = run([p(img('/a.jpg', 'a'), { type: 'text', value: '\n' }, img('/b.jpg', 'b', 'portrait'))], path).children[0];
  assert.match(cls(two), /rf-row rf-row-2/);
  assert.match(cls(two.children[1]), /rf-tall/);
});

test('<!-- stats --> 자리에 숫자 상자가 들어가고, 숫자가 없으면 지운다', () => {
  const path = '/x/src/content/report_articles/2026-q1/ko.md';
  const fm = { stats: [{ value: '116', label: '구원 결단' }] };
  const t = run([{ type: 'raw', value: '<!-- stats -->' }], path, fm);
  assert.match(cls(t.children[0]), /rf-stats/);
  assert.equal(fm.statsPlaced, true);
  assert.equal(run([{ type: 'comment', value: ' stats ' }], path, {}).children.length, 0);
});

test('영어판 제목 id 는 en- 로 시작해 한국어판과 겹치지 않는다', () => {
  const h = (t) => ({ type: 'element', tagName: 'h2', properties: {}, children: [{ type: 'text', value: t }] });
  const t = run([h('Student Fusion'), h('Student Fusion')], '/x/src/content/report_articles/2026-q3/en.md');
  assert.equal(t.children[0].properties.id, 'en-student-fusion');
  assert.equal(t.children[1].properties.id, 'en-student-fusion-1');
  const k = run([h('Student Fusion')], '/x/src/content/report_articles/2026-q3/ko.md');
  assert.equal(k.children[0].properties.id, undefined);
});

test('선교보고 보기 칸: 웹 기사가 기본, PDF 넘겨보기는 고를 때만 불러온다', () => {
  const src = readFileSync(join(root, 'src/pages/mission-report/index.astro'), 'utf8');
  assert.match(src, /id="tab-web" aria-controls="view-web" aria-selected="true"/);
  assert.match(src, /id="tab-pdf" aria-controls="view-pdf" aria-selected="false"/);
  assert.match(src, /<div id="view-pdf"[^>]*hidden=\{!!latestKo\}>/, 'PDF 칸은 처음에 숨긴다');
  assert.match(src, /<ReportArticle [^>]*embedded \/>/);
  // pdf.js 는 boot() 안에서만 불러오고, 처음에는 웹 기사 칸이 없을 때만 PDF 를 연다
  assert.equal((src.match(/loadScript\(PDFJS_SRC\)/g) || []).length, 1);
  assert.match(src, /booting = loadScript\(PDFJS_SRC\)/);
  assert.match(src, /if \(!paneWeb\) showView\('pdf'\);/);
});

test('기사 쪽 \'PDF로 보기\'는 목록 보기 칸에서 그 호 PDF 를 연다(PDF 를 내린 호는 없음)', () => {
  const comp = readFileSync(join(root, 'src/components/ReportArticle.astro'), 'utf8');
  assert.match(comp, /const pdfView = `\/mission-report\/\?view=pdf&r=\$\{slug\}#viewer`;/);
  assert.match(comp, /\{v\.d\.pdf_url && <a class="ra-tool" href=\{pdfView\}>/);
});

test('보기 탭 이름은 공용 단추 규칙(wolko-buttons.css)과 겹치지 않는다', () => {
  const css = readFileSync(join(root, 'public/wolko-buttons.css'), 'utf8');
  assert.doesNotMatch(css, /\.mr-view-tab/);
  const src = readFileSync(join(root, 'src/pages/mission-report/index.astro'), 'utf8');
  assert.doesNotMatch(src, /class="view-tab/, '공용 .view-tab 은 다른 화면 것');
  // PDF 칸이 숨어 있으면 쪽 넘김 키를 받지 않는다
  assert.match(src, /if \(panePdf && panePdf\.hidden\) return;/);
});
