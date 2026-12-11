// 사역자 개인 뉴스레터 웹뷰(functions/newsletter/[[path]].js)가 머리에 보여 줄 이름 · 사진 — 빌드할 때 인원 소개(team) 콘텐츠에서 만든다(공개 정보).
import { getCollection } from 'astro:content';

export async function GET() {
  const out: Record<string, { ko: string; en: string; photo: string; support: string }> = {};
  for (const p of await getCollection('team')) {
    if (p.slug.startsWith('map-order')) continue;
    out[p.slug] = { ko: p.data.name_ko || '', en: p.data.name_en || '', photo: p.data.photo_url || '', support: p.data.support_url || p.data.support_url_en || '' };
  }
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
