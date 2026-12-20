/**
 * 홈페이지 "월코와 함께 협력하는 교회" — CRS 교회 중 진행 단계를 1개 이상 마친 교회의 이름과, CRS 에 적어 둔 교회 홈페이지 주소만 공개한다.
 * 그 밖의 것(연락처·목사님·주소·방문 기록·단계 수 등)은 꺼내지 않는다.
 */
import { CRS_DATABASE, doneSteps } from './portalDashboard.js';
import { firebaseDatabaseToken } from './firebaseCrsDatabase.js';

// v2: 이름과 함께 홈페이지 주소(links)도 저장한다. 키를 바꿔서 이름만 저장된 예전 목록은 쓰지 않는다
export const PARTNER_CHURCH_KEY = 'public:partner-churches:v2';
export const PARTNER_CHURCH_SECONDS = 3600;

const cleanName = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);   // 영문 병기 이름(예: "…교회 (Global … Church)")이 중간에서 잘리지 않을 만큼

/** CRS 홈페이지 칸 → 공개해도 되는 주소(http/https, 점이 있는 도메인, 300자 이내)만. 아니면 '' (CRS 화면의 cleanWebsite 와 같은 규칙) */
export function cleanChurchWebsite(raw) {
  let v = String(raw ?? '').trim();
  if (!v || v.length > 300) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

/** CRS churches 레코드 → 이름 목록(진행 단계가 있는 교회만, 중복 없이, 가나다순 · 영문은 뒤) */
export function partnerChurchNames(records) {
  return partnerChurchList(records).names;
}

/** CRS churches 레코드 → { names, links } — links 는 { 교회 이름: 홈페이지 주소 } (홈페이지가 없는 교회는 빠진다) */
export function partnerChurchList(records) {
  const names = new Set(), links = {};
  for (const church of Object.values(records || {})) {
    const name = cleanName(church?.churchName);
    if (!name || doneSteps(church).length === 0) continue;
    names.add(name);
    const url = cleanChurchWebsite(church?.website);
    if (url && !links[name]) links[name] = url;   // 같은 이름이 둘이면 먼저 나온 주소
  }
  const latin = n => (/^[A-Za-z]/.test(n) ? 1 : 0);   // 한글 이름이 먼저, 영문 이름은 뒤 (실행 환경과 상관없이 같은 순서)
  return { names: [...names].sort((a, b) => latin(a) - latin(b) || a.localeCompare(b, 'ko')), links };
}

/** 저장해 둔 목록이 있으면 그것을, 없으면 CRS 에서 읽어 저장한다. CRS 연결이 없으면 null */
export async function loadPartnerChurchList(env) {
  const cached = await env.CAMP_KV.get(PARTNER_CHURCH_KEY, 'json');
  if (cached && Array.isArray(cached.names)) return { names: cached.names, links: cached.links && typeof cached.links === 'object' ? cached.links : {} };
  if (!env.FIREBASE_CRS_SERVICE_ACCOUNT) return null;
  const token = await firebaseDatabaseToken(env.FIREBASE_CRS_SERVICE_ACCOUNT);
  const res = await fetch(`${CRS_DATABASE}/churches.json`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`CRS ${res.status}`);
  const list = partnerChurchList(await res.json());
  await env.CAMP_KV.put(PARTNER_CHURCH_KEY, JSON.stringify(list), { expirationTtl: PARTNER_CHURCH_SECONDS });
  return list;
}

/** 이름만 필요한 곳용 — CRS 연결이 없으면 null */
export async function loadPartnerChurches(env) {
  const list = await loadPartnerChurchList(env);
  return list ? list.names : null;
}
