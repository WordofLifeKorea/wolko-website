/**
 * 사역자 개인 뉴스레터 공개 주소
 *   /newsletter/{slug}/{id}  한 호 웹뷰 (공유 링크)
 *   /newsletter/{slug}/      그 사람의 지난 뉴스레터 목록
 * 사이트 머리 · 바닥이 있는 빌드된 틀(/newsletter-view/)을 읽어 제목 · 미리보기(og) 정보를 바꾸고 #nlv-root 안에 내용을 넣는다.
 * 틀을 못 읽으면(로컬 등) 간단한 HTML 로 보여 준다. 기록은 KV(functions/lib/newsletterIssues.js), 화면은 functions/lib/newsletterView.js.
 */
import { SLUG_RE } from '../lib/newsletter.js';
import { ID_RE, issueKey, srcKey, readIndex, effectiveStatus, blocksFromDocText } from '../lib/newsletterIssues.js';
import { renderIssue, renderArchive, esc } from '../lib/newsletterView.js';

async function authors(env, request) {
  try { const r = await env.ASSETS.fetch(new URL('/newsletter-authors.json', request.url)); return r.ok ? await r.json() : {}; } catch { return {}; }
}

function notFound() {
  return new Response('<!DOCTYPE html><meta charset="utf-8"><title>찾을 수 없어요</title><p>뉴스레터를 찾을 수 없어요. <a href="/">월코 홈</a></p>', { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function page(env, request, view) {
  const url = new URL(request.url);
  const abs = p => (p ? new URL(p, url.origin).toString() : '');
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-Robots-Tag': 'noindex' };
  let shell = null;
  try { shell = await env.ASSETS.fetch(new URL('/newsletter-view/', url)); if (!shell.ok) shell = null; } catch { shell = null; }
  // ?embed=1 — 소개 페이지의 뉴스레터 창(모달) 안에 넣어 보여 줄 때. 사이트 머리 · 바닥 없이 뉴스레터만 (newsletter-view.css 의 .nlv-embed)
  const embed = url.searchParams.get('embed') === '1';
  if (!shell) {
    return new Response(`<!DOCTYPE html><html lang="ko"${embed ? ' class="nlv-embed"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(view.title)}</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/newsletter-view.css"></head><body><div id="nlv-root">${view.html}</div></body></html>`, { headers });
  }
  const setContent = v => ({ element(el) { el.setAttribute('content', v); } });
  const rw = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(view.title); } })
    .on('meta[name="description"]', setContent(view.description))
    .on('meta[property="og:title"]', setContent(view.title))
    .on('meta[property="og:description"]', setContent(view.description))
    .on('meta[property="og:url"]', setContent(url.origin + url.pathname + (view.langParam ? `?lang=${view.lang}` : '')))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', url.origin + url.pathname + (view.langParam ? `?lang=${view.lang}` : '')); } })
    .on('#nlv-root', { element(el) { el.setInnerContent(view.html, { html: true }); } });
  // 링크 미리보기 언어는 보여 줄 글의 언어로. 문서 언어(html lang)는 공유 링크의 언어(?lang)로 열 때만 바꾼다
  // (그 밖에는 방문자가 고른 사이트 언어를 사이트 스크립트가 맞춘다)
  if (view.lang) rw.on('meta[property="og:locale"]', setContent(view.lang === 'en' ? 'en_US' : 'ko_KR'));
  if (view.langParam || embed) rw.on('html', { element(el) {
    if (view.langParam) el.setAttribute('lang', view.lang);
    if (embed) el.setAttribute('class', ((el.getAttribute('class') || '') + ' nlv-embed').trim());
  } });
  if (view.image) rw.on('meta[property="og:image"]', setContent(abs(view.image)))
    .on('meta[property="og:image:width"]', { element(el) { el.remove(); } })
    .on('meta[property="og:image:height"]', { element(el) { el.remove(); } });
  const res = rw.transform(shell);
  return new Response(res.body, { headers });
}

export async function onRequestGet({ env, request, params }) {
  const parts = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean);
  const [slug, id] = parts;
  if (!slug || !SLUG_RE.test(slug) || parts.length > 2) return notFound();
  const person = (await authors(env, request))[slug] || null;
  const list = await readIndex(env, slug);
  if (!id) {
    if (!list.length && !person) return notFound();
    return page(env, request, renderArchive(slug, person, list));
  }
  if (!ID_RE.test(id)) return notFound();
  let issue = await env.CAMP_KV.get(issueKey(slug, id), 'json');
  if (!issue) return notFound();
  // Word 인데 변환이 중간에 끊겨 블록이 없으면, 올릴 때 뽑아 둔 글로 단순한 웹뷰를 만든다
  if (issue.srcType === 'docx' && !(issue.blocks || []).length && effectiveStatus(issue) === 'failed') {
    const blocks = blocksFromDocText(await env.CAMP_KV.get(srcKey(slug, id)), (issue.images || []).length);
    if (blocks.length) issue = { ...issue, status: 'ready', aiFailed: true, blocks };
  }
  const want = new URL(request.url).searchParams.get('lang');
  return page(env, request, renderIssue(issue, person, list, want === 'en' || want === 'ko' ? want : ''));
}
