/**
 * POST /api/newsletter/convert[?slug=]  { id }   (로그인한 연결 계정)
 * 올려 둔 호를 웹페이지 블록으로 바꾼다 (Claude, functions/lib/newsletterIssues.js). 올린 직후와 "다시 바꾸기"에서 부른다.
 *  - PDF: 원본을 사이트(또는 아직 배포 전이면 깃허브)에서 읽어 Claude 에 보낸다. 실패하면 status: failed → 웹뷰 주소가 PDF 를 그대로 보여 준다.
 *  - Word: 올릴 때 뽑아 둔 글을 보낸다. AI 가 실패해도 그 글로 단순한 웹뷰를 만든다(aiFailed: true).
 * 변환이 되면 이어서 다른 언어로 번역한다(한국어 ↔ English, issue.tr). 번역이 실패해도 변환 결과는 그대로 남는다(trStatus: failed).
 * { id, action: 'translate' } 는 이미 바뀐 호를 번역만 다시 한다(포탈의 "번역하기").
 * 변환은 1~2분 걸릴 수 있어 답을 스트림으로 보낸다: 기다리는 동안 15초마다 빈칸을 보내고, 끝에 JSON 한 덩어리를 보낸다(앞뒤 빈칸은 무시하고 읽는다).
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { authorFor, err } from '../../lib/newsletter.js';
import {
  ID_RE, DAILY_CONVERTS, DAILY_TRANSLATES, issueKey, srcKey, saveIssue, takeQuota, convertWithClaude, translateWithClaude, blocksFromDocText,
  githubRaw, viewPath, effectiveStatus, effectiveTrStatus, fidelity, isFaithful,
} from '../../lib/newsletterIssues.js';

async function readOriginal(env, request, path, fetchImpl) {
  if (env.ASSETS) {
    try { const r = await env.ASSETS.fetch(new URL(path, request.url)); if (r.ok && !/text\/html/.test(r.headers.get('Content-Type') || '')) return new Uint8Array(await r.arrayBuffer()); } catch { /* 아직 배포 전 */ }
  }
  const r = await githubRaw(env, 'public' + path, fetchImpl);
  return r ? new Uint8Array(await r.arrayBuffer()) : null;
}

/** 바뀐 내용을 저장한다 — 그사이 지운 호는 되살리지 않는다 */
async function saveUnlessDeleted(env, next) {
  if (!(await env.CAMP_KV.get(issueKey(next.slug, next.id)))) return { ...next, deleted: true };
  await saveIssue(env, next); return next;
}

/** 번역 — 실패해도 원문은 그대로 두고 trStatus 만 failed 로 남긴다 */
export async function runTranslate(env, issue, fetchImpl = fetch) {
  let patch;
  try {
    const tr = await translateWithClaude(env, issue, fetchImpl);
    patch = { tr, trStatus: 'ready', trError: '', lang: tr.sourceLang };
  } catch (e) {
    console.error('newsletter translate failed', issue.slug, issue.id, e?.code, e?.status, e?.detail || e?.message);
    patch = { tr: null, trStatus: 'failed', trError: String(e?.message || '번역하지 못했어요.').slice(0, 200) };
  }
  // 번역하는 사이 지웠거나 다시 바꿨으면(updatedAt 이 달라짐) 이 번역은 새 글과 맞지 않으므로 저장하지 않는다
  const now = await env.CAMP_KV.get(issueKey(issue.slug, issue.id), 'json');
  if (!now) return { ...issue, deleted: true };
  if (now.updatedAt !== issue.updatedAt) return { ...now, stale: true };
  await saveIssue(env, { ...now, ...patch, trAt: new Date().toISOString() });
  return { ...now, ...patch };
}

/** 실제 변환(+ 번역) — 결과로 바뀐 호를 돌려준다 */
export async function runConvert(env, request, issue, fetchImpl = fetch) {
  const next = await runConvertOnly(env, request, issue, fetchImpl);
  // 웹페이지 글이 생겼으면 번역까지 (먼저 저장해 두었으므로 그사이에도 원문 웹뷰는 열린다)
  if (next.deleted || next.status !== 'ready' || !(next.blocks || []).length) return next;
  // 번역하는 동안 다른 창에도 "번역 중"으로 보이게 (updatedAt 은 그대로 둔다 — runTranslate 가 이것으로 새로 바뀌었는지 본다)
  const translating = { ...next, trStatus: 'translating', trAt: new Date().toISOString() };
  const saved = await saveUnlessDeleted(env, translating);
  if (saved.deleted) return saved;
  return runTranslate(env, translating, fetchImpl);
}

async function runConvertOnly(env, request, issue, fetchImpl) {
  const images = issue.images || [];
  // 다시 바꾸면 예전 번역은 맞지 않으므로 지운다
  const done = patch => saveUnlessDeleted(env, { ...issue, tr: null, trStatus: '', trError: '', ...patch, updatedAt: new Date().toISOString() });
  try {
    let bytes = null, docText = '';
    if (issue.srcType === 'pdf') {
      bytes = await readOriginal(env, request, issue.original, fetchImpl);
      if (!bytes) throw Object.assign(new Error('원본 파일을 읽지 못했어요.'), { code: 'no-source' });
    } else {
      docText = (await env.CAMP_KV.get(srcKey(issue.slug, issue.id))) || '';
      if (!docText) throw Object.assign(new Error('Word 글을 찾지 못했어요. 파일을 다시 올려 주세요.'), { code: 'no-source' });
    }
    const c = await convertWithClaude(env, { srcType: issue.srcType, bytes, docText, images, fileName: issue.originalName }, fetchImpl);
    // 원문 그대로인지 확인: 원문 글(Word 글 · PDF 안의 글)과 맞춰 보고, 빠뜨리거나 바꿔 쓴 것 같으면 웹페이지 글을 쓰지 않는다
    const reference = issue.srcType === 'pdf' ? ((await env.CAMP_KV.get(srcKey(issue.slug, issue.id))) || '') : docText;
    const fid = fidelity(reference, c);
    if (!isFaithful(fid, issue.srcType)) {
      throw Object.assign(new Error('AI가 만든 글이 원문과 달라서 원문 그대로 보여 드려요.'), { code: 'unfaithful', detail: JSON.stringify(fid) });
    }
    return await done({
      fidelity: fid,
      status: 'ready', aiFailed: false, error: '', title: c.title || issue.title, subtitle: c.subtitle, dateLabel: c.dateLabel,
      summary: c.summary, lang: c.lang, blocks: c.blocks, cover: c.cover ? images[c.cover - 1].src : (images[0]?.src || ''),
    });
  } catch (e) {
    console.error('newsletter convert failed', issue.slug, issue.id, e?.code, e?.status, e?.detail || e?.message);
    const error = String(e?.message || '변환하지 못했어요.').slice(0, 200);
    if (issue.srcType === 'docx') {
      const docText = (await env.CAMP_KV.get(srcKey(issue.slug, issue.id))) || '';
      const blocks = blocksFromDocText(docText, images.length);
      if (blocks.length) return await done({ status: 'ready', aiFailed: true, error, blocks });
    }
    return await done({ status: 'failed', error });
  }
}

export async function onRequestPost(context, fetchImpl = fetch) {
  const { env, request } = context;
  const s = await portalSession(request, env);
  if (!s) return err('포탈 로그인이 필요합니다.', 401);
  const a = await authorFor(env, s, new URL(request.url).searchParams.get('slug'));
  if (!a) return err('본인 소개 페이지와 연결되어 있지 않아요.', 403);
  let b; try { b = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const id = String(b?.id || '');
  if (!ID_RE.test(id)) return err('id 가 필요합니다.');
  const issue = await env.CAMP_KV.get(issueKey(a.slug, id), 'json');
  if (!issue) return err('뉴스레터를 찾지 못했어요.', 404);
  const translateOnly = b?.action === 'translate';
  // 번역 중에는 다시 바꾸기 · 번역하기를 받지 않는다 (끝난 번역이 새 글을 덮지 않게)
  if (effectiveTrStatus(issue) === 'translating') return err('지금 번역하고 있어요. 잠시 뒤 목록을 새로 보고 다시 해 주세요.', 409);
  let job;
  if (translateOnly) {
    if (effectiveStatus(issue) !== 'ready' || !(issue.blocks || []).length) return err('웹페이지로 바뀐 뉴스레터만 번역할 수 있어요.', 409);
    if (!(await takeQuota(env, a.slug, 'translate', DAILY_TRANSLATES))) return err(`하루에 ${DAILY_TRANSLATES}번까지 번역할 수 있어요. 내일 다시 해 주세요.`, 429);
    await saveIssue(env, { ...issue, trStatus: 'translating', trAt: new Date().toISOString() });
    job = () => runTranslate(env, issue, fetchImpl);
  } else {
    if (!(await takeQuota(env, a.slug, 'convert', DAILY_CONVERTS))) return err(`하루에 ${DAILY_CONVERTS}번까지 바꿀 수 있어요. 내일 다시 해 주세요.`, 429);
    await saveIssue(env, { ...issue, status: 'converting', updatedAt: new Date().toISOString() });
    job = () => runConvert(env, request, issue, fetchImpl);
  }

  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const beat = setInterval(() => { writer.write(enc.encode(' ')).catch(() => {}); }, 15000);
  const work = job()
    .then(next => next.deleted ? { ok: false, error: '그사이 지운 뉴스레터예요.' } : next.stale ? { ok: false, error: '그사이 다시 바꿔서 이 번역은 쓰지 않았어요. 목록에서 확인해 주세요.' } : ({
      ok: true, status: next.status, aiFailed: !!next.aiFailed, error: next.error || '', title: next.title, url: viewPath(next.slug, next.id),
      lang: next.lang === 'en' ? 'en' : 'ko', trStatus: next.trStatus || '', trLang: next.tr?.lang || '', trError: next.trError || '',
    }))
    .catch(e => ({ ok: false, error: String(e?.message || '변환하지 못했어요.') }))
    .then(async result => { clearInterval(beat); try { await writer.write(enc.encode(JSON.stringify(result))); await writer.close(); } catch { /* 창을 닫았다 */ } });
  // 창을 닫아도 남은 일을 조금 더 이어 가게 한다 (그래도 끊기면 10분 뒤 실패로 보이고 "다시 바꾸기"를 누르면 된다)
  if (typeof context.waitUntil === 'function') context.waitUntil(work);
  return new Response(readable, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
