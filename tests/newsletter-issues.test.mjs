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
import { cleanContent, blocksFromDocText, buildConvertBody, effectiveStatus, newId, ID_RE, CONTENT_SCHEMA, STALE_MS } from '../functions/lib/newsletterIssues.js';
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

function upload(env, token, { file = PDF, name = 'letter.pdf', images = [JPG, JPG], meta = [{ page: 1, box: [0.1, 0.2, 0.6, 0.5], w: 800, h: 600 }, { page: 2, box: [0, 0, 1, 0.4], w: 900, h: 500 }], docText, slug } = {}, fetchImpl) {
  const fd = new FormData();
  fd.append('file', new File([file], name));
  images.forEach((b, i) => fd.append('images', new File([b], `p${i}.jpg`, { type: 'image/jpeg' })));
  fd.append('imageMeta', JSON.stringify(meta));
  if (docText) fd.append('docText', docText);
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
  assert.match(team, /id="tnlSection" hidden/);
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
