import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as Issues from '../functions/api/newsletter/issues.js';
import * as Convert from '../functions/api/newsletter/convert.js';
import * as Prof from '../functions/api/newsletter/profile.js';
import * as Links from '../functions/api/newsletter/links.js';
import * as View from '../functions/newsletter/[[path]].js';
import * as Files from '../functions/newsletter-files/[[path]].js';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { cleanContent, blocksFromDocText, buildConvertBody, effectiveStatus, newId, ID_RE, CONTENT_SCHEMA, STALE_MS, TR_SCHEMA, mergeTranslation, fidelity, isFaithful, referenceUsable, buildTranslateBody } from '../functions/lib/newsletterIssues.js';
import { renderIssue, renderArchive, renderBlocks } from '../functions/lib/newsletterView.js';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 10, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3]);
const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]);

function kv() {
  const values = new Map();
  return {
    values,
    async get(k, t) { const v = values.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); },
    async put(k, v) { values.set(k, v); },
    async delete(k) { values.delete(k); },
    async list({ prefix = '' } = {}) { return { keys: [...values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
}

/** 깃허브(커밋) · Anthropic 을 흉내 내는 fetch */
function fakeFetch({ claude } = {}) {
  const calls = [];
  const repo = new Map();
  const fn = async (url, init = {}) => {
    const u = String(url), method = init.method || 'GET';
    calls.push({ url: u, method, body: init.body });
    const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('api.anthropic.com')) return claude ? claude(JSON.parse(init.body)) : J({ error: { message: 'down' } }, 500);
    if (u.endsWith('/git/blobs')) { const b = JSON.parse(init.body); const sha = 'blob' + calls.length; repo.set(sha, b.content); return J({ sha }); }
    if (u.includes('/git/ref/heads/')) return J({ object: { sha: 'head1' } });
    if (u.includes('/git/commits/')) return J({ tree: { sha: 'tree0' } });
    if (u.endsWith('/git/trees')) { const b = JSON.parse(init.body); for (const t of b.tree) repo.set(t.path, repo.get(t.sha)); return J({ sha: 'tree1' }); }
    if (u.endsWith('/git/commits')) return J({ sha: 'commit1' });
    if (u.includes('/git/refs/heads/')) return J({ ref: 'x' });
    if (u.includes('/contents/')) {
      const path = decodeURIComponent(u.split('/contents/')[1].split('?')[0]);
      const b64 = repo.get(path);
      return b64 ? new Response(Buffer.from(b64, 'base64')) : new Response('nf', { status: 404 });
    }
    return new Response('?', { status: 404 });
  };
  return { fn, calls, repo };
}

async function setup() {
  const env = { ADMIN_PASSWORD: 'secret', CAMP_KV: kv(), GITHUB_TOKEN: 'gh', GITHUB_REPO: 'o/r', ANTHROPIC_API_KEY: 'k' };
  await putAccount(env, { email: 'aiden@wol.org', name: 'Aiden', role: 'counselor', status: 'approved' });
  await putAccount(env, { email: 'other@wol.org', name: 'Other', role: 'counselor', status: 'approved' });
  const t = e => createHubSessionToken(env.ADMIN_PASSWORD, e, 'counselor');
  const tk = { me: await t('aiden@wol.org'), other: await t('other@wol.org'), master: await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master') };
  const json = (mod, method, path, token, body) => mod['onRequest' + method[0] + method.slice(1).toLowerCase()]({
    env, request: new Request('https://wolko.org' + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }),
  });
  await json(Links, 'PUT', '/api/newsletter/links', tk.master, { email: 'aiden@wol.org', slug: 'aiden' });
  return { env, tk, json };
}

function upload(env, token, { file = PDF, name = 'letter.pdf', images = [JPG, JPG], meta = [{ page: 1, box: [0.1, 0.2, 0.6, 0.5], w: 800, h: 600 }, { page: 2, box: [0, 0, 1, 0.4], w: 900, h: 500 }], docText, pdfText, slug } = {}, fetchImpl) {
  const fd = new FormData();
  fd.append('file', new File([file], name));
  images.forEach((b, i) => fd.append('images', new File([b], `p${i}.jpg`, { type: 'image/jpeg' })));
  fd.append('imageMeta', JSON.stringify(meta));
  if (docText) fd.append('docText', docText);
  if (pdfText) fd.append('pdfText', pdfText);
  return Issues.onRequestPost({ env, request: new Request('https://wolko.org/api/newsletter/issues' + (slug ? `?slug=${slug}` : ''), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd }) }, fetchImpl);
}
function del(env, token, id, fetchImpl) {
  return Issues.onRequestDelete({ env, request: new Request(`https://wolko.org/api/newsletter/issues?id=${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }) }, fetchImpl);
}
async function convert(env, token, id, fetchImpl) {
  const res = await Convert.onRequestPost({ env, request: new Request('https://wolko.org/api/newsletter/convert', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }) }, fetchImpl);
  return { status: res.status, body: JSON.parse((await res.text()).trim()) };
}
const claudeAnswer = content => () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(content) }] }), { headers: { 'Content-Type': 'application/json' } });
const GOOD = {
  title: '2026 겨울 소식', subtitle: '', date_label: '2026년 12월', summary: '캠프 소식과 기도제목', lang: 'ko', cover_photo: 1,
  blocks: [
    { type: 'paragraph', text: '사랑하는 동역자 여러분께', cite: '', items: [], photos: [], caption: '' },
    { type: 'photo', text: '', cite: '', items: [], photos: [2], caption: '캠프' },
    { type: 'photo', text: '', cite: '', items: [], photos: [9], caption: '없는 사진' },
    { type: 'prayer', text: '기도제목', cite: '', items: ['건강', '사역'], photos: [], caption: '' },
  ],
};

test('연결된 계정은 PDF 를 올리면 원본 · 사진이 커밋 한 번으로 저장되고 호 기록이 생긴다. 직접 정한 링크는 지워진다', async () => {
  const { env, tk, json } = await setup();
  await json(Prof, 'PUT', '/api/newsletter/profile', tk.me, { url: 'https://mailchi.mp/old' });
  const gh = fakeFetch({ claude: claudeAnswer(GOOD) });
  const res = await upload(env, tk.me, {}, gh.fn);
  assert.equal(res.status, 200);
  const { issue } = await res.json();
  assert.match(issue.id, ID_RE);
  assert.equal(issue.status, 'converting');
  assert.equal(issue.url, `/newsletter/aiden/${issue.id}`);
  assert.equal(issue.original, `/newsletter-files/aiden/${issue.id}/original.pdf`);
  assert.equal(issue.images.length, 2);
  assert.equal(issue.images[0].src, `/newsletter-files/aiden/${issue.id}/photo-01.jpg`);
  assert.deepEqual(issue.images[0].box, [0.1, 0.2, 0.6, 0.5]);
  assert.equal(gh.calls.filter(c => c.url.endsWith('/git/commits') && c.method === 'POST').length, 1, '커밋은 한 번');
  assert.ok(gh.repo.has(`public/newsletter-files/aiden/${issue.id}/original.pdf`));
  assert.ok(gh.repo.has(`public/newsletter-files/aiden/${issue.id}/photo-02.jpg`));
  // 직접 정한 링크는 지워진다. 변환 중인 호는 아직 버튼을 차지하지 않는다
  assert.deepEqual(await (await json(Prof, 'GET', '/api/newsletter/profile?slug=aiden')).json(), { enabled: true, url: '' });
  // 변환이 끝나면 새 호의 웹뷰가 버튼이 된다
  await convert(env, tk.me, issue.id, gh.fn);
  const pub = await (await json(Prof, 'GET', '/api/newsletter/profile?slug=aiden')).json();
  assert.deepEqual(pub, { enabled: true, url: `/newsletter/aiden/${issue.id}` });
  const mine = await (await json(Prof, 'GET', '/api/newsletter/profile', tk.me)).json();
  assert.equal(mine.url, ''); assert.equal(mine.latestUrl, `/newsletter/aiden/${issue.id}`);
  // 직접 링크를 다시 넣으면 그것이 먼저
  await json(Prof, 'PUT', '/api/newsletter/profile', tk.me, { url: 'https://mailchi.mp/new' });
  assert.equal((await (await json(Prof, 'GET', '/api/newsletter/profile?slug=aiden')).json()).url, 'https://mailchi.mp/new');
});

test('올리기: 로그인 · 연결 · 파일 종류 · 크기 · 사진 형식을 확인한다', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch();
  assert.equal((await upload(env, tk.other, {}, gh.fn)).status, 403, '연결 안 된 계정');
  assert.equal((await upload(env, tk.other, { slug: 'aiden' }, gh.fn)).status, 403, '남의 페이지');
  assert.equal((await upload(env, tk.master, { slug: 'aiden' }, gh.fn)).status, 200, '마스터는 대신 올릴 수 있다');
  const bad = await upload(env, tk.me, { file: new Uint8Array([1, 2, 3]), name: 'x.hwp' }, gh.fn);
  assert.equal(bad.status, 400); assert.match((await bad.json()).error, /HWP/);
  assert.equal((await upload(env, tk.me, { file: new Uint8Array([1, 2, 3]), name: 'x.pdf' }, gh.fn)).status, 400, '이름만 pdf');
  assert.equal((await upload(env, tk.me, { images: [new Uint8Array([1, 2, 3])] }, gh.fn)).status, 400, 'JPEG 가 아닌 사진');
  assert.equal((await upload(env, tk.me, { file: ZIP, name: 'a.docx', images: [] }, gh.fn)).status, 400, 'Word 글이 없으면');
  const big = new Uint8Array(24 * 1024 * 1024 + 1); big.set(PDF);
  assert.equal((await upload(env, tk.me, { file: big }, gh.fn)).status, 413);
  const noRepo = { ...env, GITHUB_TOKEN: '' };
  assert.equal((await upload(noRepo, tk.me, {}, gh.fn)).status, 503);
});

test('변환: Claude 답을 정리해 웹뷰가 준비되고, 없는 사진 번호는 버린다', async () => {
  const { env, tk, json } = await setup();
  const gh = fakeFetch({ claude: claudeAnswer(GOOD) });
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const r = await convert(env, tk.me, issue.id, gh.fn);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true); assert.equal(r.body.status, 'ready'); assert.equal(r.body.url, `/newsletter/aiden/${issue.id}`);
  const req = JSON.parse(gh.calls.find(c => c.url.includes('anthropic')).body);
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.messages[0].content[0].type, 'document', 'PDF 원본을 문서로 보낸다(깃허브에서 읽어서)');
  assert.match(req.messages[0].content[1].text, /Photo 2: page 2/);
  const list = await (await json(Issues, 'GET', '/api/newsletter/issues', tk.me)).json();
  assert.equal(list.issues[0].status, 'ready'); assert.equal(list.issues[0].title, '2026 겨울 소식');
  const full = await env.CAMP_KV.get(`nl:issue:aiden:${issue.id}`, 'json');
  assert.equal(full.cover, issue.images[0].src);
  assert.deepEqual(full.blocks.map(b => b.type), ['paragraph', 'photo', 'prayer']);
  assert.deepEqual(full.blocks[2].items, ['건강', '사역']);
  // 다른 계정은 남의 호를 바꿀 수 없다
  assert.equal((await Convert.onRequestPost({ env, request: new Request('https://wolko.org/api/newsletter/convert', { method: 'POST', headers: { Authorization: `Bearer ${tk.other}` }, body: JSON.stringify({ id: issue.id }) }) }, gh.fn)).status, 403);
});

test('변환 실패: PDF 는 failed(웹뷰가 PDF 를 보여 줌), Word 는 뽑아 둔 글로 단순 웹뷰', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch();   // Anthropic 이 500
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const r = await convert(env, tk.me, issue.id, gh.fn);
  assert.equal(r.body.status, 'failed');
  const v = await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${issue.id}`), params: { path: ['aiden', issue.id] } });
  const html = await v.text();
  assert.match(html, /data-nlv-pdf="\/newsletter-files\/aiden\/[^"]+\/original\.pdf"/);

  const docText = '# 12월 소식\n\n안녕하세요 <b>여러분</b>\n\n[[PHOTO 1]]\n\n- 건강\n- 사역';
  const d = await (await upload(env, tk.me, { file: ZIP, name: 'letter.docx', images: [JPG], meta: [{ w: 640, h: 480 }], docText }, gh.fn)).json();
  assert.equal(d.issue.srcType, 'docx');
  const r2 = await convert(env, tk.me, d.issue.id, gh.fn);
  assert.equal(r2.body.status, 'ready'); assert.equal(r2.body.aiFailed, true);
  const full = await env.CAMP_KV.get(`nl:issue:aiden:${d.issue.id}`, 'json');
  assert.deepEqual(full.blocks.map(b => b.type), ['heading', 'paragraph', 'photo', 'list']);
  const html2 = await (await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${d.issue.id}`), params: { path: ['aiden', d.issue.id] } })).text();
  assert.match(html2, /안녕하세요 &lt;b&gt;여러분&lt;\/b&gt;/, '글은 이스케이프');
  assert.doesNotMatch(html2, /<b>여러분/);
});

test('공개 목록은 변환 중인 호를 빼고, 지우면 목록과 웹뷰에서 사라진다', async () => {
  const { env, tk, json } = await setup();
  const gh = fakeFetch({ claude: claudeAnswer(GOOD) });
  const a = (await (await upload(env, tk.me, {}, gh.fn)).json()).issue;
  await convert(env, tk.me, a.id, gh.fn);
  const b = (await (await upload(env, tk.me, {}, gh.fn)).json()).issue;   // 아직 변환 중
  const pub = await (await json(Issues, 'GET', '/api/newsletter/issues?slug=aiden')).json();
  assert.deepEqual(pub.issues.map(x => x.id), [a.id]);
  assert.equal(pub.issues[0].createdBy, undefined, '공개 목록에 올린 사람 이메일은 없다');
  assert.equal((await (await json(Issues, 'GET', '/api/newsletter/issues?slug=nobody')).json()).issues.length, 0);
  const mine = await (await json(Issues, 'GET', '/api/newsletter/issues', tk.me)).json();
  assert.deepEqual(mine.issues.map(x => x.id).sort(), [a.id, b.id].sort());
  assert.equal((await del(env, tk.other, a.id, gh.fn)).status, 403);
  assert.equal((await del(env, tk.me, a.id, gh.fn)).status, 200);
  // 올린 원본 · 사진도 커밋 한 번으로 사이트에서 내린다 (트리에 sha: null)
  const tree = JSON.parse(gh.calls.filter(c => c.url.endsWith('/git/trees')).at(-1).body).tree;
  assert.deepEqual(tree.map(t => [t.path, t.sha]), [
    [`public/newsletter-files/aiden/${a.id}/original.pdf`, null],
    [`public/newsletter-files/aiden/${a.id}/photo-01.jpg`, null],
    [`public/newsletter-files/aiden/${a.id}/photo-02.jpg`, null],
  ]);
  const v = await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${a.id}`), params: { path: ['aiden', a.id] } });
  assert.equal(v.status, 404);
  const arch = await View.onRequestGet({ env, request: new Request('https://wolko.org/newsletter/aiden/'), params: { path: ['aiden'] } });
  assert.equal(arch.status, 200);
  assert.equal((await View.onRequestGet({ env, request: new Request('https://wolko.org/newsletter/../x'), params: { path: ['..', 'x'] } })).status, 404);
  // 소개 페이지의 뉴스레터 창(모달) 안에서 열 때(?embed=1)는 html 에 nlv-embed 표시를 단다 — 사이트 머리 · 바닥을 숨긴다
  const emb = await (await View.onRequestGet({ env, request: new Request('https://wolko.org/newsletter/aiden/?embed=1'), params: { path: ['aiden'] } })).text();
  assert.match(emb, /<html lang="ko" class="nlv-embed">/);
  assert.doesNotMatch(await arch.text(), /nlv-embed/);
});

test('오래 변환 중으로 남은 호는 실패로 본다', () => {
  const now = Date.now();
  assert.equal(effectiveStatus({ status: 'converting', createdAt: new Date(now - STALE_MS - 1000).toISOString() }, now), 'failed');
  assert.equal(effectiveStatus({ status: 'converting', createdAt: new Date(now - 1000).toISOString() }, now), 'converting');
  assert.match(newId(Date.UTC(2026, 11, 10, 20)), /^20261211-[a-z0-9]{4}$/, '날짜는 한국 시간');
});

test('cleanContent: 모르는 블록 · 빈 글 · 중복 사진을 걸러 내고, 글이 없으면 null', () => {
  const c = cleanContent({ ...GOOD, blocks: [
    { type: 'script', text: 'x' }, { type: 'paragraph', text: '  ' }, { type: 'heading', text: '제목' },
    { type: 'photos', photos: [1, 1, 2, 3, 4] }, { type: 'photo', photos: [2] }, { type: 'quote', text: '말', cite: '누구' },
    { type: 'prayer', text: '기도', items: [] },
  ] }, 3);
  assert.deepEqual(c.blocks, [
    { type: 'heading', text: '제목' }, { type: 'photos', photos: [1, 2, 3], caption: '' }, { type: 'quote', text: '말', cite: '누구' }, { type: 'paragraph', text: '기도' },
  ]);
  assert.equal(cleanContent({ ...GOOD, blocks: [{ type: 'photo', photos: [1] }] }, 2), null);
  assert.equal(cleanContent({ ...GOOD, cover_photo: 7 }, 2).cover, 0);
  assert.equal(cleanContent(null, 1), null);
  // 스키마: 모든 칸이 required + additionalProperties false (구조화 출력 조건)
  assert.equal(CONTENT_SCHEMA.additionalProperties, false);
  assert.deepEqual([...CONTENT_SCHEMA.required].sort(), Object.keys(CONTENT_SCHEMA.properties).sort());
  const body = buildConvertBody({ model: 'm', srcType: 'docx', docText: 'hi', images: [], fileName: 'a.docx' });
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.match(body.messages[0].content[0].text, /<document>\nhi\n<\/document>/);
  assert.deepEqual(blocksFromDocText('[[PHOTO 5]]\n\n문단', 2), [{ type: 'paragraph', text: '문단' }]);
});

test('웹뷰 HTML: 제목 · 블록을 이스케이프하고, 표지 사진은 본문에서 한 번만, 외부 주소는 넣지 않는다', () => {
  const images = [{ n: 1, src: '/newsletter-files/a/20261211-abcd/photo-01.jpg', w: 800, h: 600 }, { n: 2, src: '/newsletter-files/a/20261211-abcd/photo-02.jpg', w: 600, h: 900 }];
  const issue = { id: '20261211-abcd', slug: 'a', title: '<script>x</script>', status: 'ready', srcType: 'pdf', original: '/newsletter-files/a/20261211-abcd/original.pdf', images, cover: images[0].src, createdAt: '2026-12-11T01:00:00Z', lang: 'ko', summary: '요약',
    blocks: [{ type: 'photo', photos: [1] }, { type: 'photos', photos: [1, 2], caption: '둘' }, { type: 'paragraph', text: '줄1\n줄2' }, { type: 'closing', text: '김환규 드림' }] };
  const v = renderIssue(issue, { ko: '김환규', en: 'Hwankyu Kim', photo: 'https://evil.com/x.jpg', support: 'javascript:alert(1)' }, []);
  assert.match(v.html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(v.html, /<script>/);
  assert.equal((v.html.match(/photo-01\.jpg/g) || []).length, 1, '표지는 한 번만');
  assert.match(v.html, /nlv-single nlv-tall/, '세로 사진 한 장');
  assert.match(v.html, /줄1<br>줄2/);
  assert.doesNotMatch(v.html, /evil\.com|javascript:/);
  assert.equal(v.image, images[0].src);
  assert.equal(v.description, '요약');
  const a = renderArchive('a', null, [{ id: issue.id, slug: 'a', title: 'T', status: 'ready', createdAt: issue.createdAt, cover: images[0].src }]);
  assert.match(a.html, /href="\/newsletter\/a\/20261211-abcd"/);
  assert.equal(renderBlocks([{ type: 'unknown', text: 'x' }], []), '');
});

test('파일 주소: 아직 배포 전이면 깃허브에서 읽어 주고, 정해진 모양이 아닌 주소는 그대로 404', async () => {
  const gh = fakeFetch();
  gh.repo.set('public/newsletter-files/aiden/20261211-abcd/photo-01.jpg', Buffer.from(JPG).toString('base64'));
  const env = { GITHUB_TOKEN: 'gh', GITHUB_REPO: 'o/r' };
  const orig = globalThis.fetch; globalThis.fetch = gh.fn;
  try {
    const next = async () => new Response('nf', { status: 404 });
    const ok = await Files.onRequestGet({ env, next, request: new Request('https://wolko.org/newsletter-files/aiden/20261211-abcd/photo-01.jpg') });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
    const bad = await Files.onRequestGet({ env, next, request: new Request('https://wolko.org/newsletter-files/aiden/20261211-abcd/../../secret.txt') });
    assert.equal(bad.status, 404);
    const deployed = await Files.onRequestGet({ env, next: async () => new Response('static'), request: new Request('https://wolko.org/newsletter-files/aiden/20261211-abcd/photo-01.jpg') });
    assert.equal(await deployed.text(), 'static');
  } finally { globalThis.fetch = orig; }
});

test('포탈 내 페이지: 파일 고르기는 PDF · Word 를 받고 지난 뉴스레터 목록이 있다', () => {
  const src = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  assert.match(src, /accept="application\/pdf,\.pdf,\.docx/);
  assert.match(src, /\/newsletter-extract\.js\?v=\d+/);
  assert.match(src, /\/api\/newsletter\/convert/);
  assert.match(src, /histTitle/);
  const team = readFileSync(new URL('../src/pages/team/[slug].astro', import.meta.url), 'utf8');
  // 소개 페이지에는 따로 '지난 뉴스레터' 칸을 두지 않는다(사용자 요청 2026-12-16) — 지난 호는 '최근 사역보고' 창 안에서 본다
  assert.doesNotMatch(team, /tnlSection|tnl-item/);
});

test('변환하는 사이에 지운 호는 되살아나지 않고, 버튼도 그 호를 가리키지 않는다', async () => {
  const { env, tk, json } = await setup();
  let release; const wait = new Promise(r => { release = r; });
  const gh = fakeFetch({ claude: async body => { await wait; return claudeAnswer(GOOD)(body); } });
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const pending = convert(env, tk.me, issue.id, gh.fn);
  await new Promise(r => setTimeout(r, 20));
  assert.equal((await del(env, tk.me, issue.id, gh.fn)).status, 200);
  release();
  await pending;
  assert.equal(await env.CAMP_KV.get(`nl:issue:aiden:${issue.id}`), null);
  assert.deepEqual(JSON.parse(await env.CAMP_KV.get('nl:issues:aiden') || '[]'), []);
  assert.equal((await (await json(Prof, 'GET', '/api/newsletter/profile?slug=aiden')).json()).url, '');
});

test('Word 변환이 중간에 끊겨 오래 남으면, 웹뷰는 뽑아 둔 글로 단순한 페이지를 보여 준다', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch();
  const docText = '# 12월 소식\n\n안녕하세요 여러분';
  const { issue } = await (await upload(env, tk.me, { file: ZIP, name: 'letter.docx', images: [], meta: [], docText }, gh.fn)).json();
  const key = `nl:issue:aiden:${issue.id}`;
  const old = new Date(Date.now() - STALE_MS - 1000).toISOString();
  await env.CAMP_KV.put(key, JSON.stringify({ ...JSON.parse(await env.CAMP_KV.get(key)), createdAt: old, updatedAt: old }));
  const html = await (await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${issue.id}`), params: { path: ['aiden', issue.id] } })).text();
  assert.match(html, /안녕하세요 여러분/);
  assert.doesNotMatch(html, /data-nlv-pdf/);
});

test('PDF 를 그대로 보여 줄 때 pdf.js 의 글꼴 스크립트 실행을 끈다', () => {
  assert.match(readFileSync(new URL('../public/newsletter-view.js', import.meta.url), 'utf8'), /isEvalSupported:\s*false/);
  assert.match(readFileSync(new URL('../public/newsletter-extract.js', import.meta.url), 'utf8'), /isEvalSupported:\s*false/);
});

test('지울 때 파일 내리기가 실패해도 목록에서는 지워지고, 그 사실을 알려 준다', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch();
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const broken = async (url, init = {}) => (String(url).endsWith('/git/trees') ? new Response('bad', { status: 422 }) : gh.fn(url, init));
  const res = await del(env, tk.me, issue.id, broken);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).filesRemoved, false);
  assert.equal(await env.CAMP_KV.get(`nl:issue:aiden:${issue.id}`), null);
  const page = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  assert.match(page, /tDelKept/);
  assert.match(page, /body\.status \? body : \{ status: 'unknown'/, '결과 없이 끝난 변환은 아직 모름으로 본다');
});


/* ─────────── 번역 · 원문 그대로 확인 ─────────── */

const TRANS = {
  source_lang: 'ko', target_lang: 'en', title: 'Winter 2026 News', subtitle: '', date_label: 'December 2026', summary: 'Camp news and prayer requests',
  blocks: [
    { n: 1, text: 'Dear partners <script>', cite: '', items: [], caption: '' },
    { n: 2, text: '', cite: '', items: [], caption: 'Camp' },
    { n: 3, text: 'Prayer Requests', cite: '', items: ['Health', 'Ministry'], caption: '' },
  ],
};
/** 변환 요청에는 GOOD, 번역 요청에는 tr 로 답한다 */
const twoStep = (tr = TRANS) => body => (body.output_config.format.schema.properties.target_lang ? claudeAnswer(tr)() : claudeAnswer(GOOD)());

test('변환이 되면 같은 요청에서 영어로 번역하고, 웹뷰는 한국어 · English 를 둘 다 그려 사이트 한/영 토글로 바꾼다 (따로 단추 · 안내는 없다)', async () => {
  const { env, tk, json } = await setup();
  const gh = fakeFetch({ claude: twoStep() });
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const r = await convert(env, tk.me, issue.id, gh.fn);
  assert.equal(r.body.status, 'ready'); assert.equal(r.body.trStatus, 'ready'); assert.equal(r.body.lang, 'ko'); assert.equal(r.body.trLang, 'en');
  const calls = gh.calls.filter(c => c.url.includes('anthropic')).map(c => JSON.parse(c.body));
  assert.equal(calls.length, 2);
  assert.ok(!calls[1].messages[0].content.some(c => c.type === 'document'), '번역에는 PDF 를 다시 보내지 않는다');
  assert.match(calls[1].system, /never leave anything untranslated or out/);
  const full = await env.CAMP_KV.get(`nl:issue:aiden:${issue.id}`, 'json');
  assert.equal(full.tr.lang, 'en');
  assert.deepEqual(full.tr.blocks.map(b => b.type), ['paragraph', 'photo', 'prayer'], '블록 종류 · 사진은 원문 것');
  assert.deepEqual(full.tr.blocks[1].photos, full.blocks[1].photos);
  assert.deepEqual(full.tr.blocks[2].items, ['Health', 'Ministry']);

  const view = async q => (await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${issue.id}${q}`), params: { path: ['aiden', issue.id] } })).text();
  const html = await view('');
  assert.match(html, /class="nlv nlv-bi"/);
  assert.doesNotMatch(html, /data-nlv-lang|nlv-lang|nlv-trnote|AI translation|AI로 번역/, '글 위에 따로 전환 단추 · AI 번역 안내를 달지 않는다');
  assert.match(html, /<div class="nlv-v nlv-v-ko" lang="ko">[\s\S]*사랑하는 동역자 여러분께/);
  assert.match(html, /<div class="nlv-v nlv-v-en" lang="en">[\s\S]*Dear partners &lt;script&gt;/);
  assert.doesNotMatch(html, /Dear partners <script>/);
  // 공유 링크의 언어(?lang=en)는 링크 미리보기에도
  const v2 = renderIssue(full, null, [], 'en');
  assert.match(v2.title, /^Winter 2026 News — aiden \| WOLKO Newsletter$/); assert.equal(v2.description, 'Camp news and prayer requests'); assert.equal(v2.lang, 'en'); assert.equal(v2.langParam, true);
  const v0 = renderIssue(full, null, [], ''); assert.equal(v0.lang, 'ko'); assert.equal(v0.langParam, false, '?lang 없는 링크에는 ?lang 을 붙이지 않는다');
  // 목록: 언어별 제목 (언어 표시는 달지 않는다)
  const pub = await (await json(Issues, 'GET', '/api/newsletter/issues?slug=aiden')).json();
  assert.equal(pub.issues[0].lang, 'ko'); assert.equal(pub.issues[0].tr.title, 'Winter 2026 News');
  const arch = renderArchive('aiden', null, [{ ...full, tr: { lang: 'en', title: 'Winter 2026 News', summary: 'Camp news' } }]).html;
  assert.match(arch, /<span class="wl-ko">2026 겨울 소식<\/span><span class="wl-en">Winter 2026 News<\/span>/);
  assert.doesNotMatch(arch, /한국어 · English|nlv-item-lang/);
});

test('번역이 실패해도 원문 웹뷰는 그대로이고, 포탈의 "번역하기"로 다시 번역한다', async () => {
  const { env, tk } = await setup();
  const bad = { ...TRANS, blocks: TRANS.blocks.slice(0, 2) };   // 블록 하나를 빠뜨린 번역
  let tr = bad;
  const gh = fakeFetch({ claude: body => twoStep(tr)(body) });
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const r = await convert(env, tk.me, issue.id, gh.fn);
  assert.equal(r.body.status, 'ready'); assert.equal(r.body.trStatus, 'failed');
  const html = await (await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${issue.id}?lang=en`), params: { path: ['aiden', issue.id] } })).text();
  assert.doesNotMatch(html, /nlv-bi|data-nlv-lang/, '번역이 없으면 전환 단추도 없다');
  assert.match(html, /사랑하는 동역자 여러분께/);

  const translate = async (id, token = tk.me) => {
    const res = await Convert.onRequestPost({ env, request: new Request('https://wolko.org/api/newsletter/convert', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action: 'translate' }) }) }, gh.fn);
    return { status: res.status, body: JSON.parse((await res.text()).trim()) };
  };
  tr = TRANS;
  const before = gh.calls.filter(c => c.url.includes('anthropic')).length;
  const t2 = await translate(issue.id);
  assert.equal(t2.body.trStatus, 'ready'); assert.equal(t2.body.status, 'ready');
  assert.equal(gh.calls.filter(c => c.url.includes('anthropic')).length, before + 1, '번역만 한 번 부른다');
  assert.equal((await translate(issue.id, tk.other)).status, 403);
  // 아직 웹페이지가 안 된 호는 번역할 수 없다
  const p = (await (await upload(env, tk.me, {}, gh.fn)).json()).issue;
  assert.equal((await translate(p.id)).status, 409);
});

test('mergeTranslation: 빈 칸 · 빠진 블록 · 항목 수가 다르거나 길이가 터무니없으면 번역본을 버린다(두 언어가 섞이지 않게)', () => {
  const issue = { title: '제목', blocks: [{ type: 'paragraph', text: '가'.repeat(300) }, { type: 'prayer', text: '기도', items: ['하나', '둘'] }] };
  const ok = { source_lang: 'ko', target_lang: 'en', title: 'T', subtitle: '', date_label: '', summary: '', blocks: [{ n: 1, text: 'a'.repeat(700), cite: '', items: [], caption: '' }, { n: 2, text: 'Prayer', cite: '', items: ['one', 'two'], caption: '' }] };
  assert.ok(mergeTranslation(issue, ok));
  assert.equal(mergeTranslation(issue, { ...ok, blocks: [ok.blocks[0], { ...ok.blocks[1], text: '' }] }), null, '빈 칸');
  assert.equal(mergeTranslation(issue, { ...ok, blocks: [ok.blocks[0]] }), null, '빠진 블록');
  assert.equal(mergeTranslation(issue, { ...ok, blocks: [ok.blocks[0], { ...ok.blocks[1], items: ['one'] }] }), null, '항목 수');
  assert.equal(mergeTranslation(issue, { ...ok, blocks: [{ ...ok.blocks[0], text: 'short' }, ok.blocks[1]] }), null, '지나치게 짧은 번역');
  assert.equal(mergeTranslation(issue, { ...ok, target_lang: 'ko' }), null, '같은 언어');
  assert.equal(mergeTranslation(issue, { ...ok, title: '' }), null, '제목 번역이 없으면 원문 제목으로 채우지 않는다');
  assert.equal(mergeTranslation({ ...issue, dateLabel: '2026년 겨울호' }, ok), null, '날짜 번역이 없으면 버린다');
  // 영어가 길어도 자르지 않는다 (내용이 빠지지 않게)
  const long = 'b'.repeat(9000);
  const big = mergeTranslation({ ...issue, blocks: [{ type: 'paragraph', text: '가'.repeat(3000) }, issue.blocks[1]] }, { ...ok, blocks: [{ ...ok.blocks[0], text: long }, ok.blocks[1]] });
  assert.equal(big.blocks[0].text, long);
  assert.equal(mergeTranslation(issue, { ...ok, blocks: [ok.blocks[0], { ...ok.blocks[1], items: ['one', 'x'.repeat(5000)] }] }), null, '터무니없이 긴 칸은 버린다');
  assert.deepEqual(TR_SCHEMA.required, ['source_lang', 'target_lang', 'title', 'subtitle', 'date_label', 'summary', 'blocks']);
  const body = buildTranslateBody({ model: 'm', issue: { title: '제목', blocks: [{ type: 'photo', photos: [1], caption: '' }, { type: 'paragraph', text: '본문' }] } });
  assert.match(body.messages[0].content[0].text, /"n":2,"type":"paragraph","text":"본문"/);
  assert.doesNotMatch(body.messages[0].content[0].text, /"n":1/, '글이 없는 사진 블록은 보내지 않는다');
});

const REF = '사랑하는 동역자 여러분께 문안드립니다. 이번 겨울 캠프에서 156명의 청소년들이 복음을 들었고, 그중 42명이 예수님을 영접했습니다. 제주 캠퍼스 데이에는 새 학기를 맞은 대학생 30명이 함께했습니다. 캠프 마지막 날 밤, 한 학생이 처음으로 기도하며 울었던 모습을 잊을 수 없습니다. 기도제목: 가족의 건강, 겨울 캠프 이후 학생들의 신앙 성장, 새 팀원들의 적응과 비자 문제를 위해 기도해 주세요. 하나님께서 이 땅의 다음 세대를 일으키실 것을 믿습니다. 늘 함께 기도해 주시고 후원해 주셔서 진심으로 감사드립니다. 김환규 · 김씬띠아 드림';

test('원문 그대로인지 확인: 빠뜨리거나 바꿔 쓴 글은 웹페이지로 쓰지 않는다', () => {
  assert.ok(referenceUsable(REF));
  assert.equal(referenceUsable('짧은 글'), false);
  assert.equal(referenceUsable('\u0001\u0002\u0003'.repeat(200) + REF.slice(0, 20)), false, '깨진 PDF 글은 비교하지 않는다');
  // 띄어쓰기 · 줄바꿈 · 문장부호가 달라도(자간이 벌어진 PDF 글) 같은 글로 본다
  const spaced = REF.split('').join(' ');
  const same = fidelity(spaced, { title: '', blocks: [{ type: 'paragraph', text: REF }] });
  assert.ok(isFaithful(same), JSON.stringify(same));
  const half = fidelity(REF, [{ type: 'paragraph', text: REF.slice(0, REF.length / 2) }]);
  assert.ok(!isFaithful(half), '절반을 빠뜨리면 걸린다 ' + JSON.stringify(half));
  const rewritten = fidelity(REF, [{ type: 'paragraph', text: REF }, { type: 'paragraph', text: '요약하자면 올해 사역은 아주 풍성했고 모두에게 감사를 전하며 다음 해에도 계속 함께해 주시기를 부탁드리는 마음입니다. 앞으로 더욱 열심히 섬기겠습니다. 특히 내년 여름에는 새로운 지역으로 사역을 넓히고 현지 교회와 협력하여 더 많은 청소년을 만나려고 계획하고 있으니 관심 가져 주세요.' }]);
  assert.ok(!isFaithful(rewritten), '덧붙이면 걸린다 ' + JSON.stringify(rewritten));
  // 그림 속 글(포스터 등)처럼 PDF 글에 없는 글이 조금 더해진 것은 통과 (원문은 다 있다)
  const withImageText = fidelity(REF, [{ type: 'paragraph', text: REF }, { type: 'photo', caption: '겨울 캠프 포스터: 함께 걷는 길' }]);
  assert.ok(isFaithful(withImageText, 'pdf'), JSON.stringify(withImageText));
  // 덧붙임 한도는 PDF 가 더 넉넉하다 (PDF 글에는 그림 속 글이 없다)
  assert.ok(isFaithful({ coverage: 0.9, extra: 0.28 }, 'pdf')); assert.ok(!isFaithful({ coverage: 0.9, extra: 0.28 }, 'docx'));
  assert.ok(!isFaithful(rewritten, 'pdf'), '크게 덧붙이면 PDF 도 걸린다 ' + JSON.stringify(rewritten));
  assert.ok(isFaithful(null), '비교할 원문이 없으면 막지 않는다');
});

test('변환 결과가 원문과 다르면 PDF 는 PDF 그대로, Word 는 원문 글로 보여 준다', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch({ claude: twoStep() });   // GOOD 은 REF 와 전혀 다른 글
  const p = (await (await upload(env, tk.me, { pdfText: REF }, gh.fn)).json()).issue;
  const r = await convert(env, tk.me, p.id, gh.fn);
  assert.equal(r.body.status, 'failed'); assert.match(r.body.error, /원문과 달라서/);
  const html = await (await View.onRequestGet({ env, request: new Request(`https://wolko.org/newsletter/aiden/${p.id}`), params: { path: ['aiden', p.id] } })).text();
  assert.match(html, /data-nlv-pdf=/);

  const d = (await (await upload(env, tk.me, { file: ZIP, name: 'l.docx', images: [], meta: [], docText: REF }, gh.fn)).json()).issue;
  const r2 = await convert(env, tk.me, d.id, gh.fn);
  assert.equal(r2.body.status, 'ready'); assert.equal(r2.body.aiFailed, true);
  const full = await env.CAMP_KV.get(`nl:issue:aiden:${d.id}`, 'json');
  assert.equal(full.blocks[0].text, REF, 'Word 원문 글 그대로');

  // 원문과 같은 글로 답하면 통과한다
  const faithful = { ...GOOD, title: '', blocks: [{ type: 'paragraph', text: REF, cite: '', items: [], caption: '' }] };
  const gh2 = fakeFetch({ claude: body => (body.output_config.format.schema.properties.target_lang ? claudeAnswer({ ...TRANS, blocks: [{ n: 1, text: 'x'.repeat(900), cite: '', items: [], caption: '' }] })() : claudeAnswer(faithful)()) });
  const p2 = (await (await upload(env, tk.me, { pdfText: REF.split('').join(' ') }, gh2.fn)).json()).issue;
  const r3 = await convert(env, tk.me, p2.id, gh2.fn);
  assert.equal(r3.body.status, 'ready');
  assert.ok((await env.CAMP_KV.get(`nl:issue:aiden:${p2.id}`, 'json')).fidelity.coverage >= 0.85);
});

test('웹뷰 스크립트 · 포탈: 언어 전환은 사이트 토글을 쓰고, 포탈은 언어를 표시하고 언어별 링크 · 번역하기를 준다', () => {
  const js = readFileSync(new URL('../public/newsletter-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /data-nlv-lang|toggleLang\(\)/, '언어는 사이트 머리 토글로만 바꾼다');
  assert.match(js, /lang-en/);
  assert.match(js, /searchParams\.set\('lang'/);
  const shell = readFileSync(new URL('../src/pages/newsletter-view.astro', import.meta.url), 'utf8');
  assert.match(shell, /localStorage\.setItem\('wolko-lang', l\)/);
  const page = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  for (const k of ['copyKo', 'copyEn', 'translate', 'lBoth', 'stTr', 'doneBi', 'doneTrFailed', 'trAll', 'trAllLead', 'stTrAll', 'trAllDone', 'trAllLost']) assert.equal((page.match(new RegExp(`\\b${k}:`, 'g')) || []).length, 2, k + ' 한/영');
  assert.match(page, /action: 'translate'|\{ id, action \}/);
  assert.match(page, /fd\.append\('pdfText'/);
  // 번역 안 된 예전 호를 한 번에 번역하는 단추 — 하나씩 차례로 번역하기를 부른다
  assert.match(page, /data-act="trall"/);
  assert.match(page, /async function translateAll\(\)[\s\S]*?convertIssue\(ids\[i\], 'translate', q\)/);
});

test('번역 안 된 호 모두 번역하기: 한 호의 문제는 건너뛰고, 하루 한도에서 멈추며 그 이유를 보여 준다', async () => {
  const page = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  const src = page.slice(page.indexOf('async function translateAll()'), page.indexOf('async function copyLink('));
  const run = async results => {
    const calls = [], toasts = [];
    const S = { busy: false, view: 'page', lastResult: 1 };
    const convertIssue = async (id, action, q) => {
      calls.push([id, action, q]);
      const r = results[calls.length - 1];
      if (r instanceof Error) throw r;
      return r;
    };
    const fn = new Function('S', 'untranslated', 'pageSlug', 'slugQ', 'setBusy', 't', 'toast', 'showPage', 'convertIssue',
      `${src}; return translateAll;`);
    const t = (k, ...a) => `${k}(${a.join(',')})`;
    const all = fn(S, () => ['a', 'b', 'c', 'd'].map(id => ({ id })), () => 'kim', () => '?slug=kim', () => {}, t,
      (m, e) => toasts.push([m, e]), () => 'shown', convertIssue);
    const shown = await all();
    return { calls, toasts, shown };
  };
  const http = (status, msg) => Object.assign(new Error(msg), { status });
  // 404(지운 호)는 건너뛰고 계속, 연결 끊김은 따로 센다
  let r = await run([{ trStatus: 'ready' }, http(404, '없음'), new TypeError('net'), { trStatus: 'ready' }]);
  assert.equal(r.calls.length, 4);
  assert.ok(r.calls.every(c => c[1] === 'translate' && c[2] === '?slug=kim'));
  assert.equal(r.toasts.at(-1)[0], 'trAllDone(2,1) trAllLost(1)');
  assert.equal(r.shown, 'shown');
  // 하루 한도(429)면 멈추고 서버가 준 이유를 함께 보여 준다
  r = await run([{ trStatus: 'ready' }, http(429, '하루 한도')]);
  assert.equal(r.calls.length, 2);
  assert.equal(r.toasts.at(-1)[0], 'trAllDone(1,3) 하루 한도');
  assert.equal(r.toasts.at(-1)[1], true);
  // 로그인이 끊기면(401) 멈춘다 — convertIssue 가 401 에 status 를 붙여 던진다
  assert.match(page, /throw Object\.assign\(new Error\(t\('errLogin'\)\), \{ status: 401 \}\)/);
  r = await run([http(401, '로그인')]);
  assert.equal(r.calls.length, 1);
});

test('번역하는 사이 다시 바꾸면 끝난 번역이 새 글을 덮지 않고, 번역 중에는 다시 바꾸기 · 번역하기를 받지 않는다', async () => {
  const { env, tk } = await setup();
  const gh = fakeFetch({ claude: twoStep() });
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  await convert(env, tk.me, issue.id, gh.fn);
  const key = `nl:issue:aiden:${issue.id}`;
  const cur = JSON.parse(await env.CAMP_KV.get(key));
  // 번역 중으로 표시된 호: 다시 바꾸기 · 번역하기 모두 409
  await env.CAMP_KV.put(key, JSON.stringify({ ...cur, trStatus: 'translating', trAt: new Date().toISOString() }));
  assert.equal((await convert(env, tk.me, issue.id, gh.fn)).status, 409);
  // 번역이 끝나기 전에 글이 바뀌었으면(updatedAt 이 다름) 번역을 저장하지 않는다
  const { runTranslate } = await import('../functions/api/newsletter/convert.js');
  const old = { ...cur, trStatus: 'translating' };
  await env.CAMP_KV.put(key, JSON.stringify({ ...cur, tr: null, trStatus: '', blocks: [{ type: 'paragraph', text: '새로 바꾼 글' }], updatedAt: '2099-01-01T00:00:00.000Z' }));
  const r = await runTranslate(env, old, gh.fn);
  assert.equal(r.stale, true);
  const after = JSON.parse(await env.CAMP_KV.get(key));
  assert.equal(after.blocks[0].text, '새로 바꾼 글'); assert.equal(after.tr, null);
});

test('예전 뉴스레터 가져오기: 마스터만, 이 사람 파일만, 올린 날짜로 기록하고 직접 정한 링크는 두며, 같은 파일은 한 번만', async () => {
  const { env, tk, json } = await setup();
  const gh = fakeFetch({ claude: claudeAnswer(GOOD) });
  const legacy = '/reports/aiden-newsletter-1778759761713.pdf';
  const up = (token, importFrom, slug = 'aiden') => {
    const fd = new FormData();
    fd.append('file', new File([PDF], 'aiden-newsletter-1778759761713.pdf'));
    fd.append('imageMeta', '[]');
    fd.append('importFrom', importFrom);
    return Issues.onRequestPost({ env, request: new Request(`https://wolko.org/api/newsletter/issues?slug=${slug}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd }) }, gh.fn);
  };
  // 새 호 하나 + 직접 정한 링크
  await upload(env, tk.me, {}, gh.fn);
  await json(Prof, 'PUT', '/api/newsletter/profile', tk.me, { url: 'https://mailchi.mp/manual' });
  assert.equal((await up(tk.me, legacy)).status, 403, '마스터가 아니면 안 된다');
  assert.equal((await up(tk.master, '/reports/other-newsletter-1778759761713.pdf')).status, 400, '다른 사람 파일은 안 된다');
  assert.equal((await up(tk.master, '/reports/aiden-newsletter-9999999999999.pdf')).status, 400, '앞날 시각은 안 된다');
  const res = await up(tk.master, legacy);
  assert.equal(res.status, 200);
  const { issue } = await res.json();
  assert.equal(issue.createdAt, new Date(1778759761713).toISOString());
  assert.match(issue.id, /^20260514-/);
  assert.equal(issue.importedFrom, legacy);
  const list = await env.CAMP_KV.get('nl:issues:aiden', 'json');
  assert.equal(list.length, 2);
  assert.equal(list[1].id, issue.id, '예전 호는 목록 뒤로 (최근 뉴스레터가 바뀌지 않는다)');
  assert.equal(list[1].importedFrom, legacy);
  assert.ok(await env.CAMP_KV.get('nl:profile:aiden'), '직접 정한 링크는 그대로');
  assert.equal((await up(tk.master, legacy)).status, 409, '같은 파일은 두 번 가져오지 않는다');
  // 바꾸고 번역해도 importedFrom 이 남아 있어야 다시 가져오지 않는다
  const cres = await Convert.onRequestPost({ env, request: new Request('https://wolko.org/api/newsletter/convert?slug=aiden', { method: 'POST', headers: { Authorization: `Bearer ${tk.master}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: issue.id }) }) }, gh.fn);
  assert.equal(JSON.parse((await cres.text()).trim()).status, 'ready');
  const after = await env.CAMP_KV.get(`nl:issue:aiden:${issue.id}`, 'json');
  assert.equal(after.importedFrom, legacy);
  assert.equal((await env.CAMP_KV.get('nl:issues:aiden', 'json')).find(x => x.id === issue.id).importedFrom, legacy);
});

test('내 페이지: 마스터용 예전 뉴스레터 정리는 예전 PDF 를 importFrom 으로 올리고 번역 없는 호를 번역한다', () => {
  const page = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  for (const k of ['bfTitle', 'bfLead', 'bfRun', 'bfImport', 'bfImported', 'bfTr', 'bfTrDone', 'bfDone', 'bfErr', 'bfFound', 'bfNoLegacy']) assert.equal((page.match(new RegExp(`\\b${k}:`, 'g')) || []).length, 2, k + ' 한/영');
  assert.match(page, /sendFile\(f, true, q, \{ importFrom: l\.path \}/);
  assert.match(page, /convertIssue\(x\.id, 'translate', q\)/);
  assert.match(page, /data-act="backfill"/);
});

test('소개 페이지: 예전 PDF 단추는 웹뷰 주소 확인을 기다렸다가, 웹뷰가 있으면 그리로 가고 없을 때만 PDF 창을 연다', () => {
  const page = readFileSync(new URL('../src/pages/team/[slug].astro', import.meta.url), 'utf8');
  assert.match(page, /window\.__wolkoNewsletter = fetch\('\/api\/newsletter\/profile\?slug='/);
  assert.match(page, /var pending = window\.__wolkoNewsletter;[\s\S]*?Promise\.race\(\[pending, late\]\)[\s\S]*?if \(!\(d && d\.enabled && d\.url\)\) return openModal\(\);[\s\S]*?if \(m && m\.canOpen\(to\)\) return m\.open\(to\);[\s\S]*?window\.open\(d\.url, '_blank'\);\s*if \(w\) w\.opener = null; else location\.href = d\.url;/);
  assert.match(page, /if \(openBtn\.tagName !== 'BUTTON'\) return;/);
  assert.ok(page.indexOf('window.__wolkoNewsletter = fetch') < page.indexOf('var pending = window.__wolkoNewsletter'), '확인 요청이 PDF 창 스크립트보다 먼저 시작된다');
});

test('소개 페이지: 최근 사역보고 · 최근 뉴스레터 단추는 웹뷰를 뉴스레터 창(모달) 안에 연다', async () => {
  const page = readFileSync(new URL('../src/pages/team/[slug].astro', import.meta.url), 'utf8');
  assert.match(page, /window\.wolkoNewsletterModal = \{ canOpen: canOpen, open: open, close: close, plainClick: plainClick \};/);
  assert.match(page, /u\.searchParams\.set\('embed', '1'\)/);
  assert.match(page, /u\.searchParams\.delete\('lang'\);/, '창 안의 웹뷰가 사이트 언어를 바꾸지 않는다');
  assert.match(page, /lastFocus !== document\.body/);
  // 창 위 한/영 토글(사이트 언어와 함께) · 지난 소식 보기 (사용자 요청 2026-12-16)
  assert.match(page, /class="lang-toggle tnl-modal-lang"[^']*hidden><span class="lang-slider"/, '사이트 머리 토글과 같은 모양');
  assert.match(page, /flags\/kr\.svg[\s\S]*?flags\/us\.svg/);
  assert.match(page, /if \(en\(\) !== toEn && window\.toggleLang\) window\.toggleLang\(\);/);
  assert.match(page, /querySelector\('\.nlv-bi, \.nlv-list-all'\)/, '번역본이 있을 때만 토글');
  assert.match(page, /class="tnl-modal-btn tnl-modal-past"[^>]* hidden>/);
  // 단추는 웹뷰가 있으면 최근 호가 아니라 목록을, 밖 링크면 그 링크를 연다
  const tsrc = page.match(/window\.wolkoNewsletterTarget = function \(slug, url\) \{[\s\S]*?\n  \};/)[0];
  const cOpen = page.match(/function canOpen\(url\) \{[\s\S]*?\n  \}/)[0];
  const target = new Function('location', 'window', cOpen + ';' + tsrc + '; return window.wolkoNewsletterTarget;')({ href: 'https://wolko.org/team/chae/', origin: 'https://wolko.org' }, {});
  assert.equal(target('chae', '/newsletter/chae/20261211-fnia'), '/newsletter/chae/');
  const mc = 'https://us6.campaign-archive.com/home/?u=3e8c5b6ead0327ca6e63027e1&id=94a43edcd2';
  assert.equal(target('kim', mc), mc);
  assert.equal(target('chae', '/newsletter/chae-kim/20261211-fnia'), '/newsletter/chae-kim/', '링크가 가리키는 사람의 목록');
  assert.match(page, /target = window\.wolkoNewsletterTarget\(slug, url\);/);
  // 한 번 확인된 단추는 기억해 두었다가 바로 띄우고(wolko-nl-btn:{slug}), 서버 답으로 고치거나 원래 단추로 되돌린다
  assert.match(page, /var KEY = 'wolko-nl-btn:' \+ slug;/);
  assert.match(page, /if \(saved && typeof saved\.url === 'string'[^\n]*\) show\(saved\.url\);/);
  assert.match(page, /else \{ hide\(\); try \{ localStorage\.removeItem\(KEY\); \} catch \(e\) \{\} \}/);
  assert.match(page, /var openBtn = window\.__wolkoReportOrig \|\| document\.getElementById\('openReportBtn'\);/);
  assert.match(page, /if \(m && m\.canOpen\(to\)\) return m\.open\(to\);/);
  assert.match(page, /frame\.contentWindow\.location\.replace\('\/newsletter\/' \+ m\[1\] \+ '\/\?embed=1'\)/);
  assert.match(page, /el\.innerHTML = orig \? orig\.innerHTML : /, "'최근 사역보고' 단추는 이름 그대로 웹뷰 창을 연다");
  assert.match(page, /role', 'dialog'\); box\.setAttribute\('aria-modal', 'true'\)/);
  assert.match(page, /data-wl-close/, '뒤로가기로 닫을 때 쓸 닫기 단추');
  assert.match(page, /if \(!m \|\| !m\.plainClick\(e\) \|\| !m\.canOpen\(target\)\) return;/);
  assert.ok(page.indexOf('window.wolkoNewsletterModal =') < page.indexOf('var m = window.wolkoNewsletterModal'), '창 스크립트가 먼저 정의된다');
  // canOpen: 이 사이트의 뉴스레터 웹뷰 · 목록만 (밖 링크 · 원본 파일은 아님)
  const src = page.match(/function canOpen\(url\) \{[\s\S]*?\n  \}/)[0];
  const canOpen = new Function('location', src + '; return canOpen;')({ href: 'https://wolko.org/team/chae/', origin: 'https://wolko.org' });
  assert.equal(canOpen('/newsletter/chae/20261211-fnia'), true);
  assert.equal(canOpen('/newsletter/chae/'), true);
  assert.equal(canOpen('https://us1.campaign-archive.com/?u=1'), false);
  assert.equal(canOpen('/newsletter-files/chae/x/original.pdf'), false);
  assert.equal(canOpen('//evil.example/newsletter/a/'), false);
  // 웹뷰 쪽: embed 일 때 css 가 사이트 머리 · 바닥을 숨기고, 스크립트는 다른 호를 기록 없이(location.replace) 바꾼다
  const css = readFileSync(new URL('../public/newsletter-view.css', import.meta.url), 'utf8');
  assert.match(css, /\.nlv-embed #mainNav[^{]*\.nlv-embed \.footer \{ display: none !important; \}/);
  const js = readFileSync(new URL('../public/newsletter-view.js', import.meta.url), 'utf8');
  assert.match(js, /u\.searchParams\.set\('embed', '1'\); location\.replace\(u\.href\)/);
  const shell = readFileSync(new URL('../src/pages/newsletter-view.astro', import.meta.url), 'utf8');
  assert.match(shell, /newsletter-view\.css\?v=5/);
  assert.match(shell, /newsletter-view\.js\?v=7/);
});

test('제목 고치기(PATCH): 원문 · 번역본 제목만 바꾸고 본문은 그대로, 변환 중에는 막는다', async () => {
  const { env, tk, json } = await setup();
  const gh = fakeFetch();
  const { issue } = await (await upload(env, tk.me, {}, gh.fn)).json();
  const path = `/api/newsletter/issues?id=${issue.id}`;
  assert.equal((await json(Issues, 'PATCH', path, tk.me, { title: '새 제목' })).status, 409, '변환 중');
  const key = `nl:issue:aiden:${issue.id}`;
  // 변환이 멈춘 채 오래된 호(보이기엔 실패)는 고칠 수 있고, 고친 뒤에도 다시 '변환 중'이 되지 않는다
  const stale = await env.CAMP_KV.get(key, 'json');
  await env.CAMP_KV.put(key, JSON.stringify({ ...stale, updatedAt: new Date(Date.now() - STALE_MS - 1000).toISOString() }));
  assert.equal((await json(Issues, 'PATCH', path, tk.me, { title: '멈춘 호' })).status, 200);
  assert.equal(effectiveStatus(await env.CAMP_KV.get(key, 'json')), 'failed');
  const cur = await env.CAMP_KV.get(key, 'json');
  const blocks = [{ type: 'paragraph', text: '본문 그대로' }];
  const { saveIssue } = await import('../functions/lib/newsletterIssues.js');
  await saveIssue(env, { ...cur, status: 'ready', lang: 'ko', blocks, trStatus: 'ready', tr: { lang: 'en', title: 'Old', blocks: [{ type: 'paragraph', text: 'same' }] } });
  assert.equal((await json(Issues, 'PATCH', path, tk.other, { title: 'x' })).status, 403, '남의 호');
  assert.equal((await json(Issues, 'PATCH', path, tk.me, { title: '   ' })).status, 400, '빈 제목');
  const r = await json(Issues, 'PATCH', path + '&slug=aiden', tk.master, { title: '채병국 선교사 가족 소식', trTitle: 'News from the Chae Family' });
  assert.equal(r.status, 200, '마스터는 대신 고친다');
  const after = await env.CAMP_KV.get(key, 'json');
  assert.equal(after.title, '채병국 선교사 가족 소식');
  assert.equal(after.tr.title, 'News from the Chae Family');
  assert.deepEqual(after.blocks, blocks, '본문은 그대로');
  assert.deepEqual(after.tr.blocks, [{ type: 'paragraph', text: 'same' }]);
  const pub = await (await json(Issues, 'GET', '/api/newsletter/issues?slug=aiden')).json();
  assert.equal(pub.issues[0].title, '채병국 선교사 가족 소식');
  assert.equal(pub.issues[0].tr.title, 'News from the Chae Family');
  // trTitle 을 빼면 번역본 제목은 그대로
  await json(Issues, 'PATCH', path, tk.me, { title: '다시' });
  assert.equal((await env.CAMP_KV.get(key, 'json')).tr.title, 'News from the Chae Family');
  const page = readFileSync(new URL('../src/pages/portal/mypage/index.astro', import.meta.url), 'utf8');
  for (const k of ['retitle', 'pTitle', 'pTrTitle', 'tRetitled']) assert.equal((page.match(new RegExp(`\\b${k}:`, 'g')) || []).length, 2, k + ' 한/영');
});

test('연결 확인(isLinked)은 메타데이터의 slug 로 거르고, 예전 기록에는 메타데이터를 달아 둔다', async () => {
  const { isLinked, putLink } = await import('../functions/lib/newsletter.js');
  const store = new Map(); let gets = 0;
  const env = { CAMP_KV: {
    async get(k, t) { gets++; const v = store.get(k); return v ? (t === 'json' ? JSON.parse(v.value) : v.value) : null; },
    async put(k, value, o = {}) { store.set(k, { value, metadata: o.metadata || null }); },
    async list({ prefix }) { return { keys: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, ...(v.metadata ? { metadata: v.metadata } : {}) })) }; },
  } };
  store.set('nl:link:old@x.org', { value: JSON.stringify({ slug: 'song' }), metadata: null });   // 메타데이터 없는 예전 기록
  await putLink(env, 'a@x.org', { slug: 'chae' });
  await putLink(env, 'b@x.org', { slug: 'min' });
  assert.equal(await isLinked(env, 'song'), true);
  assert.deepEqual(store.get('nl:link:old@x.org').metadata, { slug: 'song' }, '예전 기록에 메타데이터를 단다');
  assert.equal(JSON.parse(store.get('nl:link:old@x.org').value).slug, 'song', '값은 그대로');
  gets = 0;
  assert.equal(await isLinked(env, 'min'), true);
  assert.equal(gets, 1, '맞는 기록 하나만 읽는다');
  gets = 0;
  assert.equal(await isLinked(env, 'nobody'), false);
  assert.equal(gets, 0, '없는 페이지는 아무것도 읽지 않는다');
});
