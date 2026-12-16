/**
 * 사역자 개인 뉴스레터 — 올린 호 목록 · 새로 올리기 · 지우기 (도움 함수: functions/lib/newsletterIssues.js)
 *
 * GET    /api/newsletter/issues?slug=          (로그인 없이) → { issues: [...] }  공개 소개 페이지 · 지난 뉴스레터 목록용(웹으로 볼 수 있는 호만)
 * GET    /api/newsletter/issues[?slug=]        (로그인한 연결 계정) → { slug, issues: [...], aiReady }  내 기록 (변환 중 · 실패한 호까지)
 * POST   /api/newsletter/issues[?slug=]        (로그인한 연결 계정) multipart: file(PDF · docx), images[](JPEG), imageMeta(JSON), docText(Word 글)
 *        → 원본 · 사진을 깃허브에 커밋 한 번으로 저장하고 호 기록을 만든다 { issue, url }. 이어서 /api/newsletter/convert 를 부른다.
 *        importFrom: '/reports/{slug}-newsletter-{올린 시각 ms}.pdf' (마스터만) — 이 기능 전에 소개 페이지 편집에서 올렸던 예전 뉴스레터 PDF 를
 *        지난 뉴스레터 기록으로 옮겨 올 때. 그 파일을 올린 날짜로 기록하고(최근 뉴스레터 순서가 바뀌지 않게), 직접 정해 둔 링크는 그대로 두며,
 *        같은 파일은 두 번 가져오지 않는다. 예전 파일(/reports/…)은 그대로 남는다.
 * PATCH  /api/newsletter/issues?id=[&slug=]    (로그인한 연결 계정 · 마스터) { title, trTitle? } 제목만 고친다. 본문은 건드리지 않는다.
 * DELETE /api/newsletter/issues?id=[&slug=]    (로그인한 연결 계정) 목록에서 지우고, 올린 원본 · 사진도 사이트에서 내린다 (커밋 한 번. 저장소 기록에는 남는다)
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { SLUG_RE, authorFor, isLinked, profileKey, err, ok, clip } from '../../lib/newsletter.js';
import {
  MAX_FILE, MAX_IMAGES, MAX_IMAGE_BYTES, MAX_DOC_TEXT, DAILY_UPLOADS, ID_RE,
  readIndex, saveIssue, removeIssue, takeQuota, effectiveStatus, effectiveTrStatus, newId, sniffType, isJpeg,
  cleanImageMeta, commitFiles, filesBase, srcKey, issueKey, viewPath,
} from '../../lib/newsletterIssues.js';

const importMarkKey = (slug, ms) => `nl:importing:${slug}:${ms}`;

/** 예전 뉴스레터 PDF 주소(/reports/{slug}-newsletter-{ms}.pdf) → 올린 시각(ms). 이 사람 파일이 아니거나 모양이 다르면 0 */
export function legacyTime(path, slug) {
  const m = /^\/reports\/([a-z0-9-]+)-newsletter-(\d{13})\.pdf$/.exec(String(path || ''));
  if (!m || m[1] !== slug) return 0;
  const ms = Number(m[2]);
  return ms > Date.UTC(2020, 0, 1) && ms <= Date.now() ? ms : 0;
}

async function who(env, request) {
  const s = await portalSession(request, env);
  if (!s) return { res: err('포탈 로그인이 필요합니다.', 401) };
  const a = await authorFor(env, s, new URL(request.url).searchParams.get('slug'));
  if (!a) return { res: err('본인 소개 페이지와 연결되어 있지 않아요.', 403) };
  return { s, a };
}

const withStatus = (x, now) => ({ ...x, status: effectiveStatus(x, now), trStatus: effectiveTrStatus(x, now), url: viewPath(x.slug, x.id) });

export async function onRequestGet({ env, request }) {
  const now = Date.now();
  if (!(request.headers.get('Authorization') || '')) {
    const slug = new URL(request.url).searchParams.get('slug') || '';
    if (!SLUG_RE.test(slug)) return err('slug 가 필요합니다.');
    const list = (await isLinked(env, slug)) ? await readIndex(env, slug) : [];
    // 공개 목록: 변환 중인 호는 빼고(곧 나온다), 실패한 호는 PDF 로 보이므로 넣는다
    const issues = list.map(x => withStatus(x, now)).filter(x => x.status !== 'converting')
      .map(({ id, slug: sl, title, subtitle, summary, dateLabel, createdAt, cover, url, srcType, original, lang, tr, trStatus }) => ({
        id, slug: sl, title, subtitle, summary, dateLabel, createdAt, cover, url, srcType, original,
        // 언어마다 제목을 보여 주도록: 원문 언어와 번역본(있으면) 제목 · 요약
        lang: lang === 'en' || lang === 'ko' ? lang : '', tr: trStatus === 'ready' && tr && tr.lang ? { lang: tr.lang, title: tr.title, summary: tr.summary, dateLabel: tr.dateLabel } : null,
      }));
    return Response.json({ issues }, { headers: { 'Cache-Control': 'public, max-age=60', 'Content-Type': 'application/json' } });
  }
  const w = await who(env, request); if (w.res) return w.res;
  const issues = (await readIndex(env, w.a.slug)).map(x => withStatus(x, now));
  return ok({ slug: w.a.slug, issues, aiReady: !!String(env.ANTHROPIC_API_KEY || '').trim() });
}

export async function onRequestPost({ env, request }, fetchImpl = fetch) {
  const w = await who(env, request); if (w.res) return w.res;
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return err('파일 저장소가 설정되지 않았어요.', 503);
  let form; try { form = await request.formData(); } catch { return err('잘못된 요청입니다.'); }
  const file = form.get('file');
  if (!file || typeof file === 'string') return err('파일을 골라 주세요.');
  if (file.size > MAX_FILE) return err('파일이 너무 커요 (24MB 이하).', 413);
  const name = clip(file.name, 160) || 'newsletter';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const srcType = sniffType(bytes, name);
  if (!srcType) return err(/\.(hwp|hwpx)$/i.test(name) ? '한글(HWP) 파일은 PDF로 저장해서 올려 주세요.' : /\.doc$/i.test(name) ? '옛 Word(.doc) 파일은 .docx 나 PDF로 저장해서 올려 주세요.' : 'PDF 또는 Word(.docx) 파일만 올릴 수 있어요.');

  const imgs = form.getAll('images').filter(f => f && typeof f !== 'string').slice(0, MAX_IMAGES);
  const imgBytes = [];
  for (const f of imgs) {
    if (f.size > MAX_IMAGE_BYTES) return err('사진 하나가 너무 커요.', 413);
    const b = new Uint8Array(await f.arrayBuffer());
    if (!isJpeg(b)) return err('사진 형식이 올바르지 않아요.');
    imgBytes.push(b);
  }
  let metaRaw = []; try { metaRaw = JSON.parse(String(form.get('imageMeta') || '[]')); } catch { metaRaw = []; }
  const imageMeta = cleanImageMeta(metaRaw, imgBytes.length);
  // 폼으로 오면 줄바꿈이 \r\n 으로 바뀌므로 \n 으로 되돌린다
  const docText = srcType === 'docx' ? String(form.get('docText') || '').replace(/\r\n?/g, '\n').slice(0, MAX_DOC_TEXT) : '';
  if (srcType === 'docx' && !docText.trim()) return err('Word 파일에서 글을 읽지 못했어요. PDF로 저장해서 올려 주세요.');
  const pdfText = srcType === 'pdf' ? String(form.get('pdfText') || '').replace(/\r\n?/g, '\n').slice(0, MAX_DOC_TEXT) : '';

  const slug = w.a.slug;
  // 예전 뉴스레터 가져오기 (마스터만)
  const importFrom = String(form.get('importFrom') || '');
  let importedAt = 0;
  if (importFrom) {
    if (w.s.role !== 'master') return err('예전 뉴스레터 가져오기는 마스터만 할 수 있어요.', 403);
    importedAt = legacyTime(importFrom, slug);
    if (!importedAt || srcType !== 'pdf') return err('가져올 수 없는 파일이에요.');
    // 두 창에서 함께 가져와도 한 번만: 저장(깃허브 커밋)보다 먼저 표시를 남긴다
    if ((await env.CAMP_KV.get(importMarkKey(slug, importedAt))) || (await readIndex(env, slug)).some(x => x.importedFrom === importFrom)) return err('이미 가져온 뉴스레터예요.', 409);
  }
  if (!(await takeQuota(env, slug, 'upload', DAILY_UPLOADS))) return err(`하루에 ${DAILY_UPLOADS}번까지 올릴 수 있어요. 내일 다시 올려 주세요.`, 429);
  if (importedAt) await env.CAMP_KV.put(importMarkKey(slug, importedAt), '1', { expirationTtl: 3600 });

  const id = newId(importedAt || Date.now());
  const base = filesBase(slug, id);
  const originalPath = `${base}/original.${srcType}`;
  const images = imageMeta.map((m, i) => ({ ...m, src: `${base}/photo-${String(i + 1).padStart(2, '0')}.jpg` }));
  try {
    await commitFiles(env, [
      { path: 'public' + originalPath, bytes },
      ...images.map((im, i) => ({ path: 'public' + im.src, bytes: imgBytes[i] })),
    ], `newsletter: ${slug} ${id} (${srcType}, ${images.length} photos)`, fetchImpl);
  } catch (e) {
    console.error('newsletter upload commit failed', e?.message);
    if (importedAt) await env.CAMP_KV.delete(importMarkKey(slug, importedAt));
    return err('파일을 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.', 502);
  }

  const now = new Date().toISOString();
  const issue = {
    id, slug, title: name.replace(/\.[^.]+$/, ''), subtitle: '', summary: '', dateLabel: '', lang: 'ko',
    createdAt: importedAt ? new Date(importedAt).toISOString() : now, updatedAt: now, createdBy: w.s.email, status: 'converting', srcType,
    original: originalPath, originalName: name, size: bytes.length, images, cover: images[0]?.src || '', blocks: [],
    ...(importFrom ? { importedFrom: importFrom } : {}),
  };
  // Word 글(변환 원문) · PDF 안의 글(원문 그대로인지 맞춰 보는 기준)
  if (docText || pdfText) await env.CAMP_KV.put(srcKey(slug, id), docText || pdfText);
  await saveIssue(env, issue);
  // 새 호가 "최근 뉴스레터" 버튼을 차지하도록, 포탈에 직접 정해 둔 링크는 지운다 (기존 PDF 올리기와 같은 규칙)
  // 예전 뉴스레터를 가져올 때는 새 소식이 아니므로 그대로 둔다
  if (!importFrom) await env.CAMP_KV.delete(profileKey(slug));
  return ok({ issue: { ...issue, url: viewPath(slug, id) } });
}

export async function onRequestDelete({ env, request }, fetchImpl = fetch) {
  const w = await who(env, request); if (w.res) return w.res;
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return err('id 가 필요합니다.');
  const slug = w.a.slug;
  const issue = await env.CAMP_KV.get(issueKey(slug, id), 'json');
  await removeIssue(env, slug, id);
  await env.CAMP_KV.delete(srcKey(slug, id));
  // 올린 원본 · 사진도 사이트에서 내린다 (커밋 한 번, 1~2분 뒤 반영). 실패해도 목록에서는 이미 지워졌다.
  const base = filesBase(slug, id) + '/';
  const paths = [issue?.original, ...(issue?.images || []).map(im => im.src)].filter(x => typeof x === 'string' && x.startsWith(base));
  let filesRemoved = !paths.length;
  if (paths.length && env.GITHUB_TOKEN && env.GITHUB_REPO) {
    try { await commitFiles(env, paths.map(x => ({ path: 'public' + x, remove: true })), `newsletter: remove ${slug} ${id}`, fetchImpl); filesRemoved = true; }
    catch (e) { console.error('newsletter remove commit failed', e?.message); }
  }
  return ok({ filesRemoved });
}

/** 제목 고치기 — 원문 제목(title)과, 번역본이 있으면 번역본 제목(trTitle)만 바꾼다. 본문 · 요약은 그대로 */
export async function onRequestPatch({ env, request }) {
  const w = await who(env, request); if (w.res) return w.res;
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return err('id 가 필요합니다.');
  let b; try { b = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const title = clip(b?.title, 120);
  if (!title) return err('제목을 적어 주세요.');
  const slug = w.a.slug;
  const issue = await env.CAMP_KV.get(issueKey(slug, id), 'json');
  if (!issue) return err('뉴스레터를 찾을 수 없어요.', 404);
  // 변환 · 번역 중에는 그 결과가 나중에 기록을 덮어써서 고친 제목이 사라진다 → 끝난 뒤에 고치게 한다
  if (effectiveStatus(issue) === 'converting' || effectiveTrStatus(issue) === 'translating') return err('웹페이지로 바꾸거나 번역하는 중이에요. 끝난 뒤에 고쳐 주세요.', 409);
  issue.title = title;
  if (b?.trTitle != null && issue.tr && typeof issue.tr === 'object') {
    const trTitle = clip(b.trTitle, 120);
    if (trTitle) issue.tr = { ...issue.tr, title: trTitle };
  }
  // 멈춘 채 남은 '변환 중 · 번역 중'은 지금 보이는 상태(실패)로 적어 둔다 — 고친 시각 때문에 다시 '변환 중'으로 보이지 않게
  issue.status = effectiveStatus(issue);
  if (issue.trStatus) issue.trStatus = effectiveTrStatus(issue);
  issue.updatedAt = new Date().toISOString();
  await saveIssue(env, issue);
  return ok({ id, title: issue.title, trTitle: issue.tr?.title || '' });
}
