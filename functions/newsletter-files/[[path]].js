/**
 * /newsletter-files/{slug}/{id}/{파일} — 뉴스레터 원본 · 사진.
 * 보통은 사이트에 배포된 파일을 그대로 준다. 막 올려서 아직 배포(1~2분)가 끝나지 않았으면 깃허브 저장소에서 바로 읽어 준다 —
 * 그래서 올린 직후 공유한 링크도 사진 · PDF 가 바로 보인다.
 */
import { githubRaw } from '../lib/newsletterIssues.js';

const FILE_RE = /^\/newsletter-files\/[a-z0-9][a-z0-9-]{0,60}\/\d{8}-[a-z0-9]{4}\/(original\.(pdf|docx)|photo-\d{2}\.jpg)$/;
const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpg: 'image/jpeg' };

export async function onRequestGet(context) {
  const res = await context.next();
  if (res.status !== 404) return res;
  const path = new URL(context.request.url).pathname;
  if (!FILE_RE.test(path)) return res;
  const raw = await githubRaw(context.env, 'public' + path).catch(() => null);
  if (!raw) return res;
  const ext = path.split('.').pop();
  return new Response(raw.body, { headers: {
    'Content-Type': TYPES[ext], 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff',
    ...(ext === 'docx' ? { 'Content-Disposition': 'attachment; filename="newsletter.docx"' } : {}),
  } });
}
