/**
 * 빠진 영수증 자동 맞추기 — 영수증에서 읽은 날짜·금액을 리포트 항목의 날짜·금액과 대조한다.
 *
 * - 대상 항목은 영수증이 하나도 없는 항목만이다. 이미 영수증이 있는 항목은 건드리지 않는다.
 * - 금액: 같은 통화면 같은 금액(원화는 1원, 외화는 0.01 차이까지)이다. 영수증이 원화이고 항목이 외화면 원화 환산액과 1% 안이면 같다고 본다.
 *   영수증 통화를 읽지 못했으면 항목 통화로 본다.
 * - 날짜: 같은 날 3점, 하루 차이 2점, 이레 안 1점이다. 영수증에 날짜가 없으면 1점, 이레보다 멀면 맞지 않는다.
 * - "확실" 은 금액이 같고 날짜가 하루 안이며, 그 영수증에 맞는 항목도 그 항목에 맞는 영수증도 하나뿐일 때다.
 *   확실한 짝을 빼고 다시 보는 것을 되풀이한다.
 * - 나머지는 "추천"(가장 잘 맞는 항목)으로만 보여 준다. 사람이 고르고 붙인다.
 * 파일 한 장에 영수증이 여러 장 찍혀 있으면 장마다 따로 대조한다. 같은 파일이 여러 항목에 붙을 수 있다.
 */
const DAY = 86400000;

export function amountMatches(reading, row) {
  const amt = Number(reading?.amount);
  if (!(amt > 0)) return false;
  const rowCur = row.currency || 'KRW';
  const cur = reading.currency || rowCur;
  if (cur === rowCur) return Math.abs(amt - Number(row.amount)) <= (cur === 'KRW' ? 1 : 0.01);
  if (cur === 'KRW' && Number(row.amountKrw) > 0) return Math.abs(amt - Number(row.amountKrw)) <= Number(row.amountKrw) * 0.01;
  return false;
}

export function dateScore(reading, row) {
  if (!reading?.date) return 1;
  const a = Date.parse(reading.date), b = Date.parse(row.when || '');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  const d = Math.round(Math.abs(a - b) / DAY);
  return d === 0 ? 3 : d === 1 ? 2 : d <= 7 ? 1 : 0;
}

/**
 * rows: 리포트 항목들(원래 순서) · files: [{ key, readings: [{ date, amount, currency, item }] }]
 * → { sure: [{ key, reading, row }], maybe: [{ key, reading, row }], unmatched: [{ key, reading }] }
 *   row 는 리포트 항목 번호(0부터)이다.
 */
export function matchReceipts(rows, files) {
  const open = new Set(rows.map((r, i) => (!(r.receipts || []).length ? i : -1)).filter(i => i >= 0));
  const readings = [];
  files.forEach(f => (f.readings || []).forEach((reading, n) => readings.push({ id: readings.length, key: f.key, n, reading })));
  const pairs = [];
  for (const r of readings) for (const i of open) {
    if (!amountMatches(r.reading, rows[i])) continue;
    const score = dateScore(r.reading, rows[i]);
    if (score > 0) pairs.push({ r: r.id, i, score });
  }
  const sure = [], usedR = new Set(), usedI = new Set();
  for (let changed = true; changed;) {
    changed = false;
    const live = pairs.filter(p => !usedR.has(p.r) && !usedI.has(p.i));
    for (const p of live) {
      if (p.score < 2 || usedR.has(p.r) || usedI.has(p.i)) continue;
      const rivals = live.filter(q => q !== p && (q.r === p.r || q.i === p.i) && !usedR.has(q.r) && !usedI.has(q.i));
      if (rivals.some(q => q.score >= p.score)) continue;   // 같은 점수(이상)의 다른 짝이 있으면 확실하지 않다
      sure.push(p); usedR.add(p.r); usedI.add(p.i); changed = true;
    }
  }
  const maybe = [], unmatched = [];
  for (const r of readings) {
    if (usedR.has(r.id)) continue;
    const best = pairs.filter(p => p.r === r.id && !usedI.has(p.i)).sort((a, b) => b.score - a.score || a.i - b.i)[0];
    if (best) maybe.push({ key: r.key, reading: r.reading, row: best.i });
    else unmatched.push({ key: r.key, reading: r.reading });
  }
  const out = p => ({ key: readings[p.r].key, reading: readings[p.r].reading, row: p.i });
  return { sure: sure.map(out).sort((a, b) => a.row - b.row), maybe, unmatched };
}
