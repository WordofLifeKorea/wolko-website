import { sessionFor, canWrite, canEditResources, text, readData, saveData, error, filesOf, foldersOf, annotationsOf, stagePercentsOf, progressFromStagePercents, reviewPercentOf, REVIEW_STAGE_INDEX, STAGE_COUNT } from '../../lib/portalResources.js';
import { deleteFileVersions } from '../../lib/portalResourceVersions.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
const MAX_THUMBNAIL_LENGTH = 1_500_000;

function thumbnail(value) {
  const data = String(value || '');
  return /^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(data) && data.length <= MAX_THUMBNAIL_LENGTH ? data : '';
}
function parseStagePercents(input, existing) {
  if (!Array.isArray(input) || input.length !== STAGE_COUNT) return stagePercentsOf(existing);
  return input.map(v => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n / 10) * 10)) : 0; });
}
// 첨부 파일 목록(files)/폴더(folders)/업로드 로그(uploadLog)는 이 항목 편집
// 폼에서 다루지 않는다 — resource-file.js/resource-folder.js가 별도로
// 갱신하므로, 여기서는 기존 값을 그대로 보존해서 제목/단계 등만 고쳐도
// 지워지지 않게 한다.
function normalize(input, existing = {}) {
  const stagePercents = parseStagePercents(input?.stagePercents, existing);
  stagePercents[REVIEW_STAGE_INDEX] = reviewPercentOf(existing);
  return {
    id: existing.id || crypto.randomUUID(),
    title: text(input?.title, 120) || existing.title || '',
    detail: text(input?.detail, 260),
    translation: text(input?.translation, 120),
    stagePercents,
    progress: progressFromStagePercents(stagePercents),
    thumbnailData: thumbnail(input?.thumbnailData),
    files: filesOf(existing),
    folders: foldersOf(existing),
    annotations: annotationsOf(existing),
    uploadLog: Array.isArray(existing.uploadLog) ? existing.uploadLog : [],
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function onRequestGet({ env, request }) {
  if (!env.CAMP_KV) return error('서버 설정이 필요합니다.', 500);
  const session = await sessionFor(request, env);
  if (!session) return error('포탈 로그인이 필요합니다.', 401);
  const data = await readData(env);
  const items = data.items.map(item => { const stagePercents = stagePercentsOf(item); return { ...item, files: filesOf(item), folders: foldersOf(item), annotations: annotationsOf(item), stagePercents, progress: progressFromStagePercents(stagePercents) }; });
  return Response.json({ items, canWrite: !!canWrite(session), canEdit: canEditResources(session), canUpload: !!session, updatedAt: data.updatedAt || '' }, { headers: CORS });
}

export async function onRequestPost({ env, request }) {
  if (!env.CAMP_KV) return error('서버 설정이 필요합니다.', 500);
  const session = await sessionFor(request, env);
  if (!session) return error('포탈 로그인이 필요합니다.', 401);
  if (!canEditResources(session)) return error('관리자 권한이 필요합니다.', 403);
  try {
    const item = normalize((await request.json()).item);
    if (!item.title) return error('작업 항목 이름을 입력해주세요.', 400);
    const data = await readData(env);
    data.items.unshift(item);
    const saved = await saveData(env, data.items);
    return Response.json({ items: saved.items, updatedAt: saved.updatedAt }, { headers: CORS });
  } catch { return error('작업 항목을 저장하지 못했습니다.', 500); }
}

export async function onRequestPut({ env, request }) {
  if (!env.CAMP_KV) return error('서버 설정이 필요합니다.', 500);
  const session = await sessionFor(request, env);
  if (!session) return error('포탈 로그인이 필요합니다.', 401);
  if (!canEditResources(session)) return error('관리자 권한이 필요합니다.', 403);
  try {
    const body = await request.json();
    const data = await readData(env);
    const index = data.items.findIndex(item => item.id === text(body.id, 80));
    if (index < 0) return error('작업 항목을 찾을 수 없습니다.', 404);
    const item = normalize(body.item, data.items[index]);
    if (!item.title) return error('작업 항목 이름을 입력해주세요.', 400);
    data.items[index] = item;
    const saved = await saveData(env, data.items);
    return Response.json({ items: saved.items, updatedAt: saved.updatedAt }, { headers: CORS });
  } catch { return error('작업 항목을 수정하지 못했습니다.', 500); }
}

export async function onRequestDelete({ env, request }) {
  if (!env.CAMP_KV) return error('서버 설정이 필요합니다.', 500);
  const session = await sessionFor(request, env);
  if (!session) return error('포탈 로그인이 필요합니다.', 401);
  if (!canEditResources(session)) return error('관리자 권한이 필요합니다.', 403);
  const id = new URL(request.url).searchParams.get('id') || '';
  const data = await readData(env);
  const target = data.items.find(item => item.id === id);
  if (!target) return error('작업 항목을 찾을 수 없습니다.', 404);
  const items = data.items.filter(item => item.id !== id);
  const saved = await saveData(env, items);
  try {
    await Promise.all(filesOf(target).map(async file => {
      await env.CAMP_KV.delete(`portal:resource-file:${id}:${file.id}`);
      await deleteFileVersions(env, id, file);
    }));
  } catch {}
  return Response.json({ items: saved.items, updatedAt: saved.updatedAt }, { headers: CORS });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
