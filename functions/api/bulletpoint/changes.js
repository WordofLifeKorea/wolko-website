/**
 * GET /api/bulletpoint/changes?since=<seq> — since 뒤에 저장된 불렛포인트 문서를 seq 순서로 500개까지.
 * 응답 { docs, next, more }
 */
import { bpJson, bpSession, unauthorized } from '../../lib/bulletpointAuth.js';
import { changesSince } from '../../lib/bulletpointSync.js';

export async function onRequestGet({ request, env }) {
  const session = await bpSession(request, env);
  if (!session) return unauthorized();
  const raw = new URL(request.url).searchParams.get('since') ?? '';
  const since = /^\d+$/.test(raw) ? Number(raw) : 0;
  return bpJson(await changesSince(env.DB, since));
}
