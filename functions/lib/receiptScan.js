/**
 * 경비 리포트 — 영수증(사진 · PDF)에서 날짜 · 최종 금액 · 통화 · 구매 품목 읽기 (Claude 이미지/문서 인식).
 * 결과는 "제안값"이다: 화면은 비어 있는 칸만 채우고, 자동으로 채운 항목은 사람이 "확인"을 눌러야 제출할 수 있다.
 * 카테고리(출금 계좌)는 고르지 않는다. 사진 한 장에 영수증이 여러 장이면 장마다 사진 속 자리(box)도 알려 준다 — 화면이 그 자리대로 잘라 각 항목에 붙인다.
 *
 * 환경변수: RECEIPT_SCAN_API_KEY(전용 키, 선택) → 없으면 ANTHROPIC_API_KEY · RECEIPT_SCAN_MODEL(선택)
 *           AI_GATEWAY_URL · CF_AIG_TOKEN · ANTHROPIC_WORKSPACE_ID — 다른 AI 기능과 같은 경로(anthropicRoute)
 */
import { anthropicRoute } from './anthropicRoute.js';
import { FOREIGN_CURRENCIES } from '../../src/lib/expense-config.js';

export const DEFAULT_RECEIPT_MODEL = 'claude-opus-5-5';
export const SCAN_CURRENCIES = ['KRW', ...Object.keys(FOREIGN_CURRENCIES)];
export const MAX_SCAN_AMOUNT = 1_000_000_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];   // HEIC 는 인식 서비스가 읽지 못한다 — 직접 입력

export const scanConfigured = env => !!String(env.RECEIPT_SCAN_API_KEY || env.ANTHROPIC_API_KEY || '').trim();
export const scannable = type => IMAGE_TYPES.includes(type) || type === 'application/pdf';

export const MAX_RECEIPTS_PER_FILE = 10;
const SYSTEM = `You read purchase receipts (a photo or a PDF) for an expense report.
The file may show ONE receipt or SEVERAL separate receipts (for example several paper receipts photographed together, or a PDF with one receipt per page).
Return one entry per separate receipt (at most ${MAX_RECEIPTS_PER_FILE}), in reading order (left to right, top to bottom, page by page).
A single receipt that lists several purchased items is still ONE entry with its final total. Skip anything that is not a receipt.
For each receipt report four fields:
- date: the purchase date as YYYY-MM-DD. Korean receipts often print 2026.11.17 or 26/11/17. Use "" if no date is printed.
- amount: the FINAL total actually paid (합계 / 결제금액 / 받을금액 / Total / Amount paid), including tax and after discounts. If several items are listed, give only this final total, never a single line item. Use 0 if no total is readable.
- currency: one of ${SCAN_CURRENCIES.join(', ')} (₩ or 원 = KRW, $ in the US = USD, C$ or CAD = CAD, ₫ or đ = VND). Use "" if unclear.
- item: a short description of what was bought, max 40 characters, in the receipt's own language: the store name plus the kind of purchase (e.g. "이마트 식료품", "GS칼텍스 주유", "Costco groceries"). For several items, describe the purchase as a whole; do not list them.
- box: for a photo, where this whole receipt is in the image, as left, top, right and bottom edges in thousandths of the image width and height (0 = left or top edge, 1000 = right or bottom edge), covering the entire paper of that receipt from its top edge to its bottom edge (never cut off the total); a loose box is better than a tight one. For a PDF, use 0 for all four.
If a field is unclear or not on the receipt, use the empty value above instead of guessing.`;

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    date: { type: 'string' },
    amount: { type: 'number' },
    currency: { type: 'string', enum: ['', ...SCAN_CURRENCIES] },
    item: { type: 'string' },
    box: {
      type: 'object',
      properties: { left: { type: 'number' }, top: { type: 'number' }, right: { type: 'number' }, bottom: { type: 'number' } },
      required: ['left', 'top', 'right', 'bottom'],
      additionalProperties: false,
    },
  },
  required: ['date', 'amount', 'currency', 'item', 'box'],
  additionalProperties: false,
};
const SCHEMA = {
  type: 'object',
  properties: { receipts: { type: 'array', items: RECEIPT_SCHEMA } },
  required: ['receipts'],
  additionalProperties: false,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const kstDay = (ms = Date.now()) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);

/** 사진 속 영수증 자리 { left, top, right, bottom }(0~1000) → [왼, 위, 오른, 아래] 또는 null(없거나 너무 작거나 말이 안 되면 — 그때는 자르지 않는다) */
export function cleanBox(b) {
  if (!b || typeof b !== 'object') return null;
  const v = [b.left, b.top, b.right, b.bottom].map(Number);
  if (!v.every(Number.isFinite)) return null;
  if (v.some(n => n < -5 || n > 1005)) return null;   // 0~1000 밖이면 단위를 잘못 쓴 것(예: 픽셀) — 자르지 않는다
  const [l, t, r, btm] = v.map(n => Math.round(Math.min(1000, Math.max(0, n))));
  if (r - l < 40 || btm - t < 40) return null;   // 가로 · 세로 4% 미만은 잘못 짚은 것
  if (r - l >= 995 && btm - t >= 995) return null;   // 사진 전체 = 자를 것이 없다
  return [l, t, r, btm];
}

/** 모델 답을 정리한다 — 믿을 수 없는 값은 null(그 칸은 채우지 않는다) */
export function cleanScan(raw, now = Date.now()) {
  const d = String(raw?.date || '').trim();
  const date = DATE_RE.test(d) && Number.isFinite(Date.parse(d)) && d >= '2015-01-01' && d <= kstDay(now + 86400000) ? d : null;
  const n = Number(raw?.amount);
  const amount = Number.isFinite(n) && n > 0 && n <= MAX_SCAN_AMOUNT ? Math.round(n * 100) / 100 : null;
  const currency = SCAN_CURRENCIES.includes(raw?.currency) ? raw.currency : null;
  const item = String(raw?.item || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  return { date, amount, currency, item, box: cleanBox(raw?.box) };
}

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** 모델 답 { receipts: [...] } → 정리된 영수증 목록(읽을 수 있는 칸이 하나도 없는 것은 뺀다, 최대 10장) */
export function cleanScanList(raw, now = Date.now()) {
  const list = Array.isArray(raw?.receipts) ? raw.receipts : [];
  return list.slice(0, MAX_RECEIPTS_PER_FILE).map(r => cleanScan(r, now)).filter(r => r.date || r.amount || r.item);
}

/** 파일 하나(사진 · PDF) 읽기 → { receipts: [{ date, amount, currency, item }] } — 여러 장이 함께 찍혀 있으면 여러 개. 실패하면 code 가 붙은 오류 */
export async function scanReceipt(env, bytes, type, fetchImpl = fetch, now = Date.now()) {
  const key = String(env.RECEIPT_SCAN_API_KEY || env.ANTHROPIC_API_KEY || '').trim();
  if (!key) throw Object.assign(new Error('자동 인식이 설정되지 않았습니다.'), { code: 'not-configured' });
  if (!scannable(type)) throw Object.assign(new Error('이 형식은 자동으로 읽을 수 없어요. 직접 입력해 주세요.'), { code: 'unsupported' });
  const data = base64(bytes);
  const file = type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: type, data } };
  const { url, extraHeaders } = anthropicRoute(env);
  const res = await fetchImpl(url || 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      model: env.RECEIPT_SCAN_MODEL || DEFAULT_RECEIPT_MODEL,
      max_tokens: 4000,
      system: SYSTEM,
      // 간단한 읽기라 생각은 짧게(effort low), 답은 정해진 JSON 모양으로만
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [file, { type: 'text', text: `Read the receipt(s) in this file. Today is ${kstDay(now)} (Korea time).` }] }],
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw Object.assign(new Error('영수증 인식 서비스에 연결하지 못했어요.'), { code: 'upstream', status: res.status, detail: String(body?.error?.message || '').slice(0, 160) });
  }
  const out = await res.json();
  // 안전 분류로 거절되면(stop_reason: refusal) 내용을 믿지 않고 빈 결과 — 화면에서 직접 입력
  if (out.stop_reason === 'refusal' || out.stop_reason === 'max_tokens') return { receipts: [] };
  const text = (out.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let parsed = {};
  try { parsed = JSON.parse(text); } catch { parsed = {}; }
  const receipts = cleanScanList(parsed, now);
  // found: 모델이 찾은 영수증 수 — 읽을 수 없어 뺀 것이 있으면 화면은 사진을 자르지 않는다(뺀 영수증이 어느 항목에도 남지 않게 되므로)
  const found = Math.min(MAX_RECEIPTS_PER_FILE, Array.isArray(parsed?.receipts) ? parsed.receipts.length : 0);
  return { receipts, found };
}
