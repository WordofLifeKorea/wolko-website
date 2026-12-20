/**
 * GET /api/partner-churches — 홈페이지에 보이는 "월코와 함께 협력하는 교회" 목록 (로그인 없이)
 * { churches: [이름…], links: { 이름: 홈페이지 주소 } } — 홈페이지 칸이 비어 있는 교회는 links 에 없다(글자만 보인다).
 * CRS 연결이 없거나 읽지 못하면 빈 목록을 돌려주고, 홈페이지는 그 경우 이 구역을 숨긴다.
 */
import { loadPartnerChurchList } from '../lib/partnerChurches.js';

export async function onRequestGet({ env }) {
  try {
    const list = await loadPartnerChurchList(env);
    const names = list ? list.names : [];
    return Response.json({ churches: names, links: (list && list.links) || {} }, { headers: { 'Cache-Control': names.length ? 'public, max-age=300' : 'no-store' } });
  } catch (error) {
    console.error('partner churches failed:', error.message);
    return Response.json({ churches: [], links: {} }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
