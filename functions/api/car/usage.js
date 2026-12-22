import { fileKV } from '../../lib/nasFileKV.js';
import { clearDraft } from './usage-draft.js';
import { costRates, personalCost, recalcCost, cleanToll, cleanSplitNote, cleanSplitCount, cleanTripDate, todayKst, tripDateOf, withGapCharges } from '../../lib/carCost.js';
import { isAccountant, isSettleTarget, readSettleRecords, settleStatusOf, settleView } from '../../lib/carSettle.js';
import { AFTER_SUFFIX, CHARGE_ACCOUNTS, ENTRY_PREFIX, PHOTO_PREFIX, TRASH_ENTRY_PREFIX, TRASH_PHOTO_PREFIX, fail, isChargeAccount, listEntries, usageSession, selectableVehicles } from '../../lib/carUsage.js';

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

export async function onRequestGet({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  const [entries, vehicles] = await Promise.all([listEntries(env), Promise.resolve(selectableVehicles())]);
  // 운행 거리가 없는 예전 기록은 앞뒤 기록의 계기판 숫자로 빠진 거리와 금액을 계산해 붙인다
  const shown = await withGapCharges(env, entries, entries.slice(0, 100));
  // 개인용 정산 상태: 기록한 본인과 회계 담당자에게만 붙인다(다른 사람의 정산 상태는 보이지 않게)
  const canSettle = isAccountant(session.email);
  const visible = e => isSettleTarget(e) && (canSettle || e.userEmail === session.email);
  // 읽지 못하면 상태를 붙이지 않는다(모두 '정산 대기'로 잘못 보이지 않게)
  const records = shown.some(visible) ? await readSettleRecords(env).catch(() => null) : new Map();
  const withSettle = records ? shown.map(e => (visible(e) ? { ...e, settle: settleView(e, records.get(e.id)) } : e)) : shown;
  // 운전자 정산 칸(car-log.js loadSettle)은 내 개인용 기록이 하나라도 있을 때만 정산 목록을 따로 받는다
  const settleMine = !canSettle && entries.some(e => e.useType === 'personal' && e.userEmail === session.email);
  return Response.json({ user: { ...session, canSettle, settleMine }, vehicles: [...vehicles].map(([id, name]) => ({ id, name })), chargeAccounts: CHARGE_ACCOUNTS, entries: withSettle }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

// 기록과 사진을 삭제 보관함 키로 옮긴다(백업) — 되돌릴 수 있게 지우지는 않는다.
async function moveToTrash(env, entry, session) {
  const photo = await fileKV(env).getWithMetadata(`${PHOTO_PREFIX}${entry.id}`, 'arrayBuffer');
  if (photo.value) await fileKV(env).put(`${TRASH_PHOTO_PREFIX}${entry.id}`, photo.value, { metadata: photo.metadata ?? undefined });
  await fileKV(env).put(`${TRASH_ENTRY_PREFIX}${entry.id}`, JSON.stringify({ ...entry, deletedAt: new Date().toISOString(), deletedBy: session.email }));
  await fileKV(env).delete(`${PHOTO_PREFIX}${entry.id}`);
  const after = await fileKV(env).getWithMetadata(`${PHOTO_PREFIX}${entry.id}${AFTER_SUFFIX}`, 'arrayBuffer');
  if (after.value) {
    await fileKV(env).put(`${TRASH_PHOTO_PREFIX}${entry.id}${AFTER_SUFFIX}`, after.value, { metadata: after.metadata ?? undefined });
    await fileKV(env).delete(`${PHOTO_PREFIX}${entry.id}${AFTER_SUFFIX}`);
  }
  await fileKV(env).delete(`${ENTRY_PREFIX}${entry.id}`);
}

export const MAX_BULK = 50;
export const MAX_EDIT_LOG = 50;

/* 수정 기록 — 누가 · 언제 · 무엇을(전 → 후) 고쳤는지 기록 안에 남긴다(지난 50번까지). 이름은 그때의 포탈 이름 */
export function logEdit(entry, session, changes) {
  if (!changes.length) return entry;
  const at = new Date().toISOString();
  entry.editLog = [...(Array.isArray(entry.editLog) ? entry.editLog : []), { at, by: session.email, name: session.name || session.email, changes }].slice(-MAX_EDIT_LOG);
  entry.editedBy = session.email; entry.editedAt = at;
  return entry;
}
const same = (a, b) => (a ?? '') === (b ?? '');
/** 고치기 전 · 후를 비교해 바뀐 항목만 [{ field, from, to }] 로 */
export function diffEntry(before, after, fields) {
  return fields.filter(f => !same(before[f], after[f])).map(f => ({ field: f, from: before[f] ?? null, to: after[f] ?? null }));
}
const EDIT_FIELDS = ['tripDate', 'vehicleId', 'useType', 'purpose', 'chargeAccount', 'splitNote', 'splitCount', 'tripKm', 'tollKrw'];
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const SETTLE_LOCKED = ['tripDate', 'vehicleId', 'useType', 'splitNote', 'splitCount', 'tripKm', 'tollKrw'];
const SETTLED_MSG = '정산 완료된 기록이라 금액 · 사용 목적 · 날짜를 고칠 수 없어요. 회계 담당자에게 정산 되돌리기를 부탁한 뒤 고쳐 주세요.';

/** 기록 한 건 고치기(지난 기록도) — 운행 날짜 · 차량 · 사용 목적 · 메모 · 계좌 · 나눠 내기 · 운행 거리 · 하이패스. 비용은 그 운행 날짜 기준으로 다시 계산한다 */
async function editEntry(env, entry, raw, session) {
  const labels = selectableVehicles();
  const next = { ...entry };
  // 운행 날짜가 없던 예전 기록: 화면이 채워 보낸 기본값(기록 날짜)과 같으면 바꾼 것으로 보지 않는다
  if (raw.tripDate !== undefined && !(entry.tripDate == null && String(raw.tripDate) === tripDateOf(entry))) {
    const d = String(raw.tripDate || '');
    const tomorrow = todayKst(Date.now() + 86400_000);
    if (!DATE_ONLY.test(d) || d < '2020-01-01' || d > tomorrow || !Number.isFinite(Date.parse(d))) return { error: '운행 날짜를 확인해 주세요.' };
    next.tripDate = d;
  }
  if (raw.vehicleId !== undefined) {
    const v = String(raw.vehicleId || '');
    if (!labels.has(v)) return { error: '차량을 확인해 주세요.' };
    next.vehicleId = v; next.vehicleName = labels.get(v);
  }
  if (raw.useType !== undefined) {
    if (!['ministry', 'personal'].includes(raw.useType)) return { error: '사역용 또는 개인용을 선택해 주세요.' };
    next.useType = raw.useType;
  }
  // 운행 거리가 없던 예전 기록(앞뒤 계기판으로 계산)은 빈칸이면 그대로 둔다
  if (raw.tripKm !== undefined && !(entry.tripKm == null && String(raw.tripKm).trim() === '')) {
    const trip = Math.round(Number(raw.tripKm) * 10) / 10;
    if (String(raw.tripKm).trim() === '' || !Number.isFinite(trip) || trip < 0 || trip > 5000) return { error: '총 운행 거리(km)를 0 이상의 숫자로 입력해 주세요.' };
    next.tripKm = trip;
  }
  if (raw.tollKrw !== undefined) {
    const toll = cleanToll(raw.tollKrw);
    if (toll === null) return { error: '하이패스 사용 금액을 0 이상의 숫자(원)로 입력해 주세요.' };
    if (toll) next.tollKrw = toll; else delete next.tollKrw;
  }
  // 사역용: 목적 메모 · 비용 계좌(꼭) / 개인용: 나눠 낼 사람 · 인원 — 반대쪽 항목은 지운다
  if (next.useType === 'ministry') {
    if (raw.purpose !== undefined) {
      const purpose = String(raw.purpose || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!purpose) return { error: '사역용 운행 목적을 간단히 적어 주세요.' };   // 새로 적을 때처럼 — 지우거나 사역용으로 바꿀 때 목적이 필요
      next.purpose = purpose;
    } else if (entry.useType !== 'ministry' && !next.purpose) return { error: '사역용 운행 목적을 간단히 적어 주세요.' };
    if (raw.chargeAccount !== undefined) next.chargeAccount = String(raw.chargeAccount || '');
    if (!isChargeAccount(next.chargeAccount)) return { error: '비용 처리 계좌를 골라 주세요.' };
    delete next.splitNote; delete next.splitCount;
  } else {
    if (raw.splitNote !== undefined) { const note = cleanSplitNote(raw.splitNote); if (note) next.splitNote = note; else delete next.splitNote; }
    if (raw.splitCount !== undefined || raw.splitNote !== undefined) { if (next.splitNote) next.splitCount = cleanSplitCount(raw.splitCount ?? next.splitCount); else delete next.splitCount; }
    delete next.purpose; delete next.chargeAccount;
  }
  const changes = diffEntry(entry, next, EDIT_FIELDS);
  if (!changes.length) return { error: '바뀐 내용이 없어요.' };
  // 정산 완료된 개인용 기록은 금액 · 사용 목적 · 날짜에 영향을 주는 항목을 고칠 수 없다(회계 담당자가 되돌린 뒤 고친다)
  if (changes.some(c => SETTLE_LOCKED.includes(c.field)) && entry.useType === 'personal' && await settleStatusOf(env, entry.id) === 'settled') return { error: SETTLED_MSG };
  // 비용: 금액에 영향을 주는 항목이 바뀔 때만 다시 계산한다. 운행 날짜가 그대로면 저장해 둔 기준값(기름값 · 환율)을 그대로 쓴다 —
  // 이미 정산한 달의 금액이 오늘 기준값으로 슬그머니 바뀌지 않게. 날짜가 바뀌었거나 비용이 없던 기록만 그 날짜 기준값을 새로 받는다.
  const costFields = ['tripDate', 'vehicleId', 'useType', 'splitCount', 'tripKm', 'tollKrw'];
  if (next.tripKm != null && changes.some(c => costFields.includes(c.field))) {
    const people = next.useType === 'personal' ? next.splitCount || 1 : 1;
    const dateChanged = changes.some(c => c.field === 'tripDate');
    const stored = next.cost ? { ...next.cost, kmPerLiter: undefined } : null;
    const rates = dateChanged || !stored ? await costRates(env, tripDateOf(next)).catch(() => null) : null;
    const base = rates || stored;
    if (base) next.cost = personalCost(base, next.vehicleId, next.tripKm, people, next.tollKrw);
    const before = entry.cost?.totalKrw ?? null, after = next.cost?.totalKrw ?? null;
    if (before !== after) changes.push({ field: 'cost', from: before, to: after });   // 금액이 바뀌면 그것도 수정 기록에
  }
  return { entry: logEdit(next, session, changes) };
}

// 삭제(마스터 전용): body.ids 로 고른 기록만 지우거나(한 번에 50건까지), 예전 방식(confirm: 'DELETE-ALL')으로 한 번에 몇 건씩 전부 비운다.
export async function onRequestDelete({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  if (session.role !== 'master') return fail('마스터 관리자만 삭제할 수 있습니다.', 403);
  let body;
  try { body = await request.json(); } catch { body = null; }
  if (Array.isArray(body?.ids)) {
    const ids = [...new Set(body.ids.map(String))].filter(Boolean);
    if (!ids.length) return fail('삭제할 기록을 골라 주세요.');
    if (ids.length > MAX_BULK) return fail(`한 번에 ${MAX_BULK}건까지 삭제할 수 있습니다.`);
    const removed = [];
    for (const id of ids) {
      const entry = await fileKV(env).get(`${ENTRY_PREFIX}${id}`, 'json');
      if (!entry) continue;
      await moveToTrash(env, entry, session);
      removed.push(id);
    }
    return Response.json({ ok: true, count: removed.length, removed }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (body?.confirm !== 'DELETE-ALL') return fail('확인 값이 필요합니다.');
  const entries = await listEntries(env);
  const batch = entries.slice(0, 5);
  for (const entry of batch) await moveToTrash(env, entry, session);
  return Response.json({ ok: true, count: batch.length, remaining: entries.length - batch.length }, { headers: { 'Cache-Control': 'no-store' } });
}

// 사용 후 마일리지(km) 입력: 기록한 본인(또는 마스터)만, 숫자만. 한 번 더 고치는 것도 허용한다.
export async function onRequestPatch({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  let body;
  try { body = await request.json(); } catch { return fail('잘못된 요청입니다.'); }
  // 고른 기록 여러 건의 차량 · 사용 목적을 한 번에 고친다 (마스터 전용)
  if (Array.isArray(body?.ids)) {
    if (session.role !== 'master') return fail('마스터 관리자만 수정할 수 있습니다.', 403);
    const ids = [...new Set(body.ids.map(String))].filter(Boolean);
    if (!ids.length) return fail('수정할 기록을 골라 주세요.');
    if (ids.length > MAX_BULK) return fail(`한 번에 ${MAX_BULK}건까지 수정할 수 있습니다.`);
    const labels = selectableVehicles();
    const vehicleId = body.vehicleId ? String(body.vehicleId) : '';
    const useType = body.useType ? String(body.useType) : '';
    const chargeAccount = body.chargeAccount ? String(body.chargeAccount) : '';
    if (vehicleId && !labels.has(vehicleId)) return fail('차량을 확인해 주세요.');
    if (useType && !['ministry', 'personal'].includes(useType)) return fail('사역용 또는 개인용을 선택해 주세요.');
    if (chargeAccount && !isChargeAccount(chargeAccount)) return fail('비용 처리 계좌를 확인해 주세요.');
    if (!vehicleId && !useType && !chargeAccount) return fail('바꿀 내용을 골라 주세요.');
    if (vehicleId || useType) {
      const locked = [];
      for (const id of ids) if (await settleStatusOf(env, id) === 'settled') locked.push(id);
      if (locked.length) return fail(`정산 완료된 기록 ${locked.length}건이 들어 있어요. ${SETTLED_MSG}`, 409);
    }
    const updated = [];
    for (const id of ids) {
      const entry = await fileKV(env).get(`${ENTRY_PREFIX}${id}`, 'json');
      if (!entry) continue;
      const before = { ...entry };
      if (vehicleId) { entry.vehicleId = vehicleId; entry.vehicleName = labels.get(vehicleId); }
      if (useType) entry.useType = useType;
      // 비용 처리 계좌는 사역용 기록에만, 나눠 내기는 개인용 기록에만 둔다
      if (entry.useType === 'ministry' && chargeAccount) entry.chargeAccount = chargeAccount;
      if (entry.useType === 'personal') delete entry.chargeAccount;
      else { delete entry.splitNote; delete entry.splitCount; }
      // 비용은 사역용 · 개인용 모두 — 있으면 다시 계산하고, 없으면 그 운행 날짜 기준값으로 새로 계산한다
      if (entry.cost) entry.cost = recalcCost(entry);
      else if (entry.tripKm != null) {
        entry.tripDate = entry.tripDate || todayKst(Date.parse(entry.photoTakenAt) || Date.now());
        const rates = await costRates(env, entry.tripDate).catch(() => null);
        if (rates) entry.cost = personalCost(rates, entry.vehicleId, entry.tripKm, entry.useType === 'personal' ? entry.splitCount || 1 : 1, entry.tollKrw);
      }
      logEdit(entry, session, diffEntry(before, entry, ['vehicleId', 'useType', 'chargeAccount', 'splitNote', 'splitCount']));   // 바뀐 게 있을 때만 누가 · 언제를 남긴다
      await fileKV(env).put(`${ENTRY_PREFIX}${id}`, JSON.stringify(entry));
      updated.push(entry);
    }
    return Response.json({ ok: true, count: updated.length, entries: updated }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const id = String(body?.id || '');
  const entry = id ? await fileKV(env).get(`${ENTRY_PREFIX}${id}`, 'json') : null;
  if (!entry) return fail('기록을 찾을 수 없습니다.', 404);
  if (entry.userEmail !== session.email && session.role !== 'master') return fail('본인이 기록한 일지만 수정할 수 있습니다.', 403);
  if (body?.edit && typeof body.edit === 'object') {
    const out = await editEntry(env, entry, body.edit, session);
    if (out.error) return fail(out.error);
    await fileKV(env).put(`${ENTRY_PREFIX}${id}`, JSON.stringify(out.entry));
    return Response.json({ entry: out.entry }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (body?.tripKm !== undefined || body?.tollKrw !== undefined) {
    if (entry.useType === 'personal' && await settleStatusOf(env, entry.id) === 'settled') return fail(SETTLED_MSG, 409);
    const before = { ...entry };
    if (body?.tripKm !== undefined) {
      const trip = Math.round(Number(body.tripKm) * 10) / 10;
      if (!Number.isFinite(trip) || trip < 0 || trip > 5000) return fail('총 운행 거리(km)를 0 이상의 숫자로 입력해 주세요.');
      entry.tripKm = trip;
    }
    // 하이패스 사용 금액: 나중에 고지서를 보고 적거나 고칠 수 있다. 0 이나 빈칸이면 지운다.
    if (body?.tollKrw !== undefined) {
      const toll = cleanToll(body.tollKrw);
      if (toll === null) return fail('하이패스 사용 금액을 0 이상의 숫자(원)로 입력해 주세요.');
      if (toll) entry.tollKrw = toll; else delete entry.tollKrw;
    }
    if (entry.cost && entry.tripKm != null) entry.cost = recalcCost(entry);
    else if (entry.tripKm != null) {   // 비용이 없던 기록(비워 두었던 개인용 · 예전 기록)은 그 운행 날짜 기준으로 새로 계산한다
      const rates = await costRates(env, tripDateOf(entry)).catch(() => null);
      if (rates) entry.cost = personalCost(rates, entry.vehicleId, entry.tripKm, entry.useType === 'personal' ? entry.splitCount || 1 : 1, entry.tollKrw);
    }
    const changes = diffEntry(before, entry, ['tripKm', 'tollKrw']);
    if (changes.length) logEdit(entry, session, changes);
    await fileKV(env).put(`${ENTRY_PREFIX}${id}`, JSON.stringify(entry));
    return Response.json({ entry }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const km = Number(body?.mileageAfter);
  if (!Number.isInteger(km) || km < 0 || km > 2_000_000) return fail('마일리지는 0 이상의 숫자(km)로 입력해 주세요.');
  // 처음 적는 것은 기록, 이미 있던 값을 바꾸는 것만 수정 기록에 남긴다
  if (entry.mileageAfter != null && entry.mileageAfter !== km) logEdit(entry, session, [{ field: 'mileageAfter', from: entry.mileageAfter, to: km }]);
  entry.mileageAfter = km;
  entry.mileageAfterAt = new Date().toISOString();
  await fileKV(env).put(`${ENTRY_PREFIX}${id}`, JSON.stringify(entry));
  return Response.json({ entry }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequestPost({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);

  let form;
  try { form = await request.formData(); } catch { return fail('사진을 읽지 못했습니다.'); }
  const vehicleId = String(form.get('vehicleId') || '');
  const useType = String(form.get('useType') || '');
  const labels = selectableVehicles();
  if (!labels.has(vehicleId)) return fail('차량을 선택해 주세요.');
  if (!['ministry', 'personal'].includes(useType)) return fail('사역용 또는 개인용을 선택해 주세요.');
  const purpose = useType === 'ministry' ? String(form.get('purpose') || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  // 사역용: 비용을 어느 계좌로 처리할지 꼭 고른다
  const chargeAccount = useType === 'ministry' ? String(form.get('chargeAccount') || '') : '';
  if (useType === 'ministry' && !isChargeAccount(chargeAccount)) return fail('비용 처리 계좌를 골라 주세요.');
  // 개인용: 함께 나눠 낼 사람 메모와 나눌 인원(본인 포함 — 화면이 메모에서 짐작하고 사용자가 고칠 수 있다)
  const splitNote = useType === 'personal' ? cleanSplitNote(form.get('splitNote')) : '';
  const splitCount = splitNote ? cleanSplitCount(form.get('splitCount')) : 1;
  const tripDate = cleanTripDate(form.get('tripDate'));
  // 총 운행 거리(km)는 사역용 · 개인용 모두 꼭 받는다(화면에서 운행 전 · 후 계기판 사진으로 채울 수 있다).
  // 사진(운행 전·후)은 있으면 받는 선택 항목이다.
  const tripKmRaw = String(form.get('tripKm') ?? '').trim();
  const tripKm = Math.round(Number(tripKmRaw) * 10) / 10;
  if (!tripKmRaw || !Number.isFinite(tripKm) || tripKm < 0 || tripKm > 5000) return fail('총 운행 거리(km)를 0 이상의 숫자로 입력해 주세요.');
  // 하이패스 사용 금액(원, 선택) — 운행 비용 합계에 그대로 더한다
  const tollKrw = cleanToll(form.get('tollKrw'));
  if (tollKrw === null) return fail('하이패스 사용 금액을 0 이상의 숫자(원)로 입력해 주세요.');

  // 계기판 숫자(자동 인식 후 사용자가 확인한 값, 선택): 정수 0~2,000,000 만 받는다. 운행 후 값은 '사용 후 마일리지'로도 쓴다.
  const odo = name => { const raw = String(form.get(name) ?? '').trim(); const n = Number(raw); return raw !== '' && Number.isInteger(n) && n >= 0 && n <= 2_000_000 ? n : null; };
  const odometerBefore = odo('odometerBefore'), odometerAfter = odo('odometerAfter');

  async function readJpeg(file) {
    if (!(file instanceof File) || file.size === 0) return { none: true };
    if (file.type !== 'image/jpeg' || file.size < 100 || file.size > MAX_PHOTO_BYTES) return { error: 'JPG 사진은 4MB 이하로 올려주세요.' };
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return { error: '올바른 JPG 사진이 아닙니다.' };
    return { bytes };
  }
  const before = await readJpeg(form.get('photo'));
  if (before.error) return fail(before.error);
  const afterPhoto = await readJpeg(form.get('photoAfter'));
  if (afterPhoto.error) return fail(afterPhoto.error);

  const recordedAt = new Date().toISOString();
  const candidate = new Date(String(form.get('photoTakenAt') || ''));
  const isRecentExif = !before.none && form.get('timeSource') === 'exif' && Number.isFinite(candidate.getTime())
    && candidate.getTime() <= Date.now() + 5 * 60_000
    && candidate.getTime() >= Date.now() - 72 * 60 * 60_000;
  // 운행 비용(기름값 + 정비비)을 사역용 · 개인용 모두 저장 시점 기준값으로 계산해 함께 남긴다. 기준값을 못 받아도 일지는 저장한다.
  const rates = await costRates(env, tripDate).catch(() => null);
  const cost = rates ? personalCost(rates, vehicleId, tripKm, splitCount, tollKrw) : null;
  const id = crypto.randomUUID();
  const entry = {
    id, vehicleId, vehicleName: labels.get(vehicleId), useType, ...(purpose ? { purpose } : {}), ...(chargeAccount ? { chargeAccount } : {}), ...(tripDate ? { tripDate } : {}), ...(splitNote ? { splitNote, splitCount } : {}), tripKm, ...(tollKrw ? { tollKrw } : {}), ...(cost ? { cost } : {}),
    ...(odometerBefore !== null ? { odometerBefore } : {}), ...(odometerAfter !== null ? { odometerAfter, mileageAfter: odometerAfter } : {}),
    hasPhoto: !before.none, hasPhotoAfter: !afterPhoto.none,
    photoTakenAt: isRecentExif ? candidate.toISOString() : recordedAt,
    timeSource: isRecentExif ? 'exif' : 'recorded',
    recordedAt, userEmail: session.email, userName: session.name,
  };

  try {
    const filename = suffix => `${entry.photoTakenAt.slice(0, 10)}_${entry.vehicleName}_${entry.userName}${suffix}.jpg`;
    if (!before.none) await fileKV(env).put(`${PHOTO_PREFIX}${id}`, before.bytes, { metadata: { type: 'image/jpeg', filename: filename('') } });
    if (!afterPhoto.none) await fileKV(env).put(`${PHOTO_PREFIX}${id}${AFTER_SUFFIX}`, afterPhoto.bytes, { metadata: { type: 'image/jpeg', filename: filename('_after') } });
    await fileKV(env).put(`${ENTRY_PREFIX}${id}`, JSON.stringify(entry));
  } catch (error) {
    await fileKV(env).delete(`${PHOTO_PREFIX}${id}`).catch(() => {});
    await fileKV(env).delete(`${PHOTO_PREFIX}${id}${AFTER_SUFFIX}`).catch(() => {});
    console.error('car usage save failed:', error);
    return fail('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 500);
  }
  // 정식으로 저장됐으니 임시 저장해 둔 내용과 사진은 지운다 (실패해도 저장 결과에는 영향 없음)
  await clearDraft(env, session.email).catch(() => {});
  return Response.json({ entry }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
