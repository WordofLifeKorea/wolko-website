/**
 * 캠프 관리자 「재정」 탭의 서버 쪽 — 경비 리포트에서 온 지출과 직접 입력한 내역.
 * (참가비 수입 · 장학금은 화면이 이미 받은 신청 목록으로 public/wolko-camp-finance.js 가 계산한다)
 *
 * 볼 수 있는 사람 : 모든 사람의 경비 리포트를 볼 수 있는 사람(경비 승인자 · 회계 담당)과 같다.
 * 고칠 수 있는 사람: 회계 담당(ACCOUNTANT_EMAILS)만.
 *
 * 경비 리포트(expense:report:*)와 영수증은 읽기만 한다. 어느 캠프 경비인지 나중에 정한 값은 리포트를 고치지 않고 따로 둔다.
 * 저장소(CAMP_KV) — 목록을 한 번만 불러도 되도록 필요한 값은 메타데이터(최대 1024바이트)에도 둔다:
 *  - campfinance:link:{reportId}:{줄 번호}  경비 한 줄 ↔ 캠프 연결 (campId 가 빈 값이면 '캠프에서 뺌')
 *  - campfinance:entry:{id}                 직접 입력한 지출 · 수입. 지워도 기록은 남기고 deleted 표시만 한다
 */
import { ACCOUNTANT_EMAILS, EXPENSE_ADMIN_EMAILS } from './expenses.js';
import { CAMP_ACCOUNTS, CAMP_WITHDRAWS } from '../../src/lib/expense-config.js';

export const LINK_PREFIX = 'campfinance:link:';
export const ENTRY_PREFIX = 'campfinance:entry:';
export const CAMP_ID = /^[A-Za-z0-9_-]{1,80}$/;
export const canEditCampFinance = email => ACCOUNTANT_EMAILS.includes(email);
export const canViewCampFinance = email => canEditCampFinance(email) || EXPENSE_ADMIN_EMAILS.includes(email);

/** 리포트에 캠프를 고르는 칸이 생기기 전에 낸 캠프 경비는 모두 2027 겨울 월코 영어 캠프로 센다(2026-12-30 결정).
 *  읽을 때만 붙이는 값이라 리포트는 그대로이고, 재정 탭에서 빼거나 다른 캠프에 넣은 연결이 늘 먼저다. */
export const EARLIER_CAMP = { campId: '2027-wolko-winter', until: '2026-12-30T05:36:26.000Z' };

/** 연결할 때의 내용. 리포트가 되돌아가 고쳐져 줄이 바뀌면 예전 연결을 다른 줄에 잘못 쓰지 않게 한다 */
export const rowPrint = row => [Math.round(Number(row?.amountKrw) || 0), row?.when || '', String(row?.item || '').slice(0, 30)].join('|');

/** 승인(송금 대기) · 송금 완료된 리포트의 항목만, 계좌번호 · 영수증 · 이메일 없이 */
export function expenseRows(reports, links) {
  const out = [];
  for (const rep of reports) {
    if (rep?.status !== 'approved' && rep?.status !== 'processed') continue;
    (rep.rows || []).forEach((row, i) => {
      const link = links.get(`${rep.id}:${i}`);
      const linked = link && link.p === rowPrint(row) ? link : null;
      const campExpense = CAMP_ACCOUNTS.includes(row.account) || CAMP_WITHDRAWS.includes(row.withdrawAccount);
      const earlier = campExpense && String(rep.submittedAt || '') <= EARLIER_CAMP.until ? EARLIER_CAMP.campId : '';
      out.push({
        reportId: rep.id, row: i, paid: rep.status === 'processed',
        campId: linked ? linked.c || '' : (campExpense && row.campId) || earlier,   // 회계가 다른 카테고리로 바꾼 항목에 남은 캠프는 쓰지 않는다
        campExpense,
        date: row.when || String(rep.submittedAt || '').slice(0, 10),
        item: row.item || '', purpose: row.ministryPurpose || '', source: row.source || '', account: row.account || '',
        title: row.project || rep.project || '', by: rep.submitterName || '', amount: Math.round(Number(row.amountKrw) || 0),
      });
    });
  }
  return out;
}

export async function listMeta(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.CAMP_KV.list({ prefix, ...(cursor ? { cursor } : {}), limit: 1000 });
    for (const k of page.keys) if (k.metadata) out.push([k.name.slice(prefix.length), k.metadata]);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

const metaOf = e => ({ c: e.campId, k: e.kind, d: e.date, t: e.title, a: e.amount, n: e.note, b: e.byName, u: e.updatedAt, ...(e.deletedAt ? { x: 1 } : {}) });
export const entryView = (id, m) => ({ id, campId: m.c, kind: m.k, date: m.d, title: m.t, amount: m.a, note: m.n || '', by: m.b || '', updatedAt: m.u, deleted: !!m.x });
export async function saveEntry(env, entry) {
  const meta = metaOf(entry);
  await env.CAMP_KV.put(ENTRY_PREFIX + entry.id, JSON.stringify(entry), { metadata: meta });
  return entryView(entry.id, meta);
}

const line = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
/** 직접 입력값 검사 → { value } 또는 { error } */
export function cleanEntry(body) {
  const kind = body?.kind === 'income' ? 'income' : 'expense';
  const title = line(body?.title, 50), note = line(body?.note, 80), date = String(body?.date || '');
  const amount = Number(body?.amount);
  if (!CAMP_ID.test(String(body?.campId || ''))) return { error: '캠프를 골라 주세요.' };
  const day = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return { error: '날짜를 확인해 주세요.' };
  if (!title) return { error: '내용을 적어 주세요.' };
  if (!Number.isInteger(amount) || amount <= 0 || amount > 1e10) return { error: '금액은 1원 이상의 숫자로 적어 주세요.' };
  return { value: { campId: body.campId, kind, date, title, amount, note } };
}
