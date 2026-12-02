/**
 * 포탈 소속(캠퍼스) — 평택(월코, 'wolko') 또는 제주('jeju').
 * 가입할 때 고른 소속(account.campus)을 쓰고, 코드로 정해 둔 예외(CAMPUS_OVERRIDES)가 먼저다. 정보가 없으면 평택.
 * 포탈 첫 화면의 공지·일정·주방·차량·교회가 소속에 따라 다르게 보이는 데 쓴다 (배너·기도제목은 공용).
 */
import { CAMPUS_OVERRIDES } from '../../src/lib/expense-config.js';
import { getAccount } from './hubAccounts.js';

export const CAMPUSES = ['wolko', 'jeju'];
export const NOTICE_AUDIENCES = ['all', 'wolko', 'jeju'];
export const normalizeCampus = v => (v === 'jeju' ? 'jeju' : 'wolko');

/** 소속은 제주지만 잠시 평택에서 지내며 평택 일(주방 보조 · 차량 운행 등)을 함께하는 계정 — 포탈 메뉴 · 첫 화면 · 주방 · 차량 명단은 평택으로 본다.
 *  경비 리포트 · 복음 통계처럼 원래 소속을 쓰는 곳은 그대로 제주(CAMPUS_OVERRIDES · 가입 때 고른 소속을 읽는다). 제주로 내려가면 그 줄을 지운다. */
export const STAYING_IN_PYEONGTAEK = [
  'jkchapman@wolko.org',   // Joe Chapman — 제주 요리사(풀타임), 제주로 내려가기 전까지 평택(2026-12-02)
];
/** 포탈에서 일하는 곳(메뉴 · 첫 화면 · 주방 · 차량) — accountCampus 는 가입 때 고른 소속 */
export function workCampus(email, accountCampus) {
  const e = String(email || '').trim().toLowerCase();
  if (STAYING_IN_PYEONGTAEK.includes(e)) return 'wolko';
  return normalizeCampus(CAMPUS_OVERRIDES[e] || accountCampus || 'wolko');
}

export async function campusOf(env, session) {
  const email = String(session?.email || '').trim().toLowerCase();
  if (!email) return 'wolko';
  if (STAYING_IN_PYEONGTAEK.includes(email)) return 'wolko';
  if (CAMPUS_OVERRIDES[email]) return normalizeCampus(CAMPUS_OVERRIDES[email]);
  const account = await getAccount(env, email).catch(() => null);
  return normalizeCampus(account?.campus);
}
