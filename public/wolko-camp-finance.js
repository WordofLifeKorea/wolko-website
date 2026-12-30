/**
 * 캠프 관리자 「재정」 탭.
 *  - compute(): 신청 목록 · 경비 항목 · 직접 입력 내역으로 캠프 하나의 수입 · 지출 · 남은 금액을 계산한다(화면 없이도 쓸 수 있어 테스트가 읽는다)
 *  - mount():   화면
 *
 * 금액은 두 가지로 나눠 센다.
 *  - 지금까지(now) : 회계가 확인한 돈만. 최종 확정된 신청의 참가비 + 예약금 확인된 신청의 예약금, 송금 처리까지 끝난 경비, 직접 입력한 내역
 *  - 최종 합계(all): 지금 신청한 사람(예비 제외)이 모두 완납하고, 승인되어 송금을 기다리는 경비까지 나갔을 때
 * 참가비는 신청 기록의 금액(할인 전 · 할인 · 할인 후)을 쓴다. 캠프의 실제 참가비와 맞는지 알 수 없는 기록은 넣지 않고 몇 건인지 알린다
 * (참가비가 정해지지 않은 캠프도 신청서가 기본 금액을 적어 두기 때문이다).
 */
(function (root) {
  const num = v => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) && n >= 0 ? n : null; };
  const headsOf = r => r.registrationType === 'group'
    ? Math.max(parseInt(r.groupCount, 10) || 0, (r.participants || []).filter(p => p && String(p.name || '').trim()).length) : 1;
  const statusOf = r => r.status || (r.confirmed === true ? 'confirmed' : 'pending');

  /** 신청 한 건의 참가비 { heads, base, discount, total, parts } — 금액을 믿을 수 없으면 null */
  function feeOf(reg, camp, policies) {
    const heads = headsOf(reg);
    if (!heads) return null;
    const policy = policies[reg.scholarshipPolicyVersion];
    const fee = policy ? policy.fee : camp.fee;
    if (!fee) return null;
    let counts = reg.scholarshipDiscounts || {}, base = num(reg.campFeeBase) ?? (policy?.early ? 0 : fee * heads), discount = num(reg.scholarshipDiscountAmount) ?? 0;
    let amounts = policies.basic.discounts;
    if (policy?.early) { // 연합캠프: 미리 등록 할인 + 관리자가 준 장학금
      amounts = { ...amounts, early_registration: policy.early.amount };
      if (base !== fee * heads) { // 예전에 학생을 빼며 다른 캠프 금액으로 바뀐 기록은 접수 시각과 인원으로 다시 계산한다
        base = fee * heads;
        counts = { ...counts, early_registration: Date.parse(reg.registeredAt) <= Date.parse(policy.early.until) ? heads : 0 };
        discount = Object.entries(counts).reduce((n, [key, count]) => n + (parseInt(count, 10) || 0) * (amounts[key] || 0), 0);
      }
    } else if (policy) amounts = policy.discounts;
    if (base !== fee * heads) return null;
    discount = Math.min(base, discount);
    const parts = {};
    let left = discount;
    for (const [key, count] of Object.entries(counts)) {
      const n = parseInt(count, 10) || 0, amount = Math.min(left, n * (amounts[key] || 0));
      if (amount > 0) { parts[key] = { n, amount }; left -= amount; }
    }
    if (left > 0) parts.other = { n: heads, amount: left };
    return { heads, base, discount, total: base - discount, parts };
  }

  function compute(camp, { regs, expenses, entries, policies }) {
    const side = () => ({ base: 0, discount: 0, deposit: 0, fees: 0, other: 0, income: 0, report: 0, manual: 0, spent: 0, net: 0, heads: 0 });
    const now = side(), all = side();
    const parts = {}, notes = { unknownFee: 0, unknownDeposit: 0, waitDeposit: 0, onSite: 0, reward: 0 };
    const addParts = (which, fee) => Object.entries(fee.parts).forEach(([key, p]) => {
      const t = (parts[key] ||= { now: 0, all: 0, nowN: 0, allN: 0 });
      t[which] += p.amount; t[which + 'N'] += p.n;
    });
    let depositHeads = 0;
    for (const reg of regs) {
      if (reg.campId !== camp.id || reg.registrationType === 'staff') continue;
      const status = statusOf(reg), waiting = reg.isWaitlist === true && status !== 'confirmed';
      const fee = feeOf(reg, camp, policies);
      if (!fee) { notes.unknownFee++; continue; }
      if (!waiting) {
        all.base += fee.base; all.discount += fee.discount; all.heads += fee.heads; addParts('all', fee);
        notes.reward += num(reg.scholarshipDeferredReward) || 0;
      }
      if (status === 'confirmed') {
        now.base += fee.base; now.discount += fee.discount; now.heads += fee.heads; addParts('now', fee);
        if (reg.payOnSite) notes.onSite++;
      } else if (status === 'deposit') {
        const deposit = Math.min(fee.total, num(reg.depositAmount) || (camp.deposit || 0) * fee.heads);
        if (!deposit && fee.total) notes.unknownDeposit++;
        now.deposit += deposit; depositHeads += fee.heads;
        if (waiting) notes.waitDeposit += deposit;
      }
    }
    const mine = expenses.filter(x => x.campId === camp.id);
    for (const x of mine) { all.report += x.amount; if (x.paid) now.report += x.amount; }
    const own = entries.filter(e => e.campId === camp.id && !e.deleted);
    for (const e of own) for (const s of [now, all]) s[e.kind === 'income' ? 'other' : 'manual'] += e.amount;
    for (const s of [now, all]) {
      s.fees = s.base - s.discount + s.deposit;
      s.income = s.fees + s.other;
      s.spent = s.report + s.manual;
      s.net = s.income - s.spent;
    }
    return { now, all, parts, notes, depositHeads, expenses: mine, entries: own };
  }

  const api = { compute, feeOf };
  root.WolkoCampFinance = api;
  if (typeof document === 'undefined') return;

  const T = {
    ko: {
      title: '캠프 재정', season: '시즌', allSeasons: '전체 시즌', loading: '불러오는 중…', failed: '재정 자료를 불러오지 못했습니다.', retry: '다시 불러오기', none: '이 시즌에는 캠프가 없습니다.',
      income: '수입', spent: '지출', now: '지금까지', all: '최종 합계', camp: '캠프',
      basisAsk: '금액을 세는 기준', quiet: n => `아직 오간 돈이 없는 캠프 ${n}곳 보기`, quietHide: '오간 돈이 없는 캠프 접기',
      basis: '「수입」, 「지출」, 「남은 금액」은 회계가 입금을 확인한 돈과 이미 나간 돈만 센 지금까지의 금액입니다. 「최종 합계」는 지금 신청한 사람이 모두 완납하고 승인된 경비까지 나갔을 때입니다.',
      fees: '참가비 (할인 전)', confirmedN: n => `확정 ${n}명`, applied: n => `신청 ${n}명`, discount: '장학금 · 할인', deposit: '예약금', depositN: n => `잔금 전 ${n}명`, included: '참가비에 포함', other: '기타 수입', otherSub: '직접 입력',
      incomeSum: '수입 합계', report: '경비 리포트', reportSub: n => `송금 전 ${n}건`, manual: '직접 입력한 지출', spentSum: '지출 합계', netSum: '남은 금액',
      parts: { early_bird: '얼리버드', sibling: '친구 · 가족 함께 참여', excellent_camper: '베스트 캠퍼', wolbi_syme: '월비 · SYME', early_registration: '미리 등록 할인', other: '그 밖의 할인' }, people: n => `${n}명`,
      unknownFee: n => `신청 ${n}건은 참가비가 얼마인지 기록으로 알 수 없어 넣지 않았습니다. 받은 참가비를 「직접 입력」에 수입으로 적어 주세요.`,
      unknownShort: n => `참가비를 알 수 없는 신청 ${n}건 제외`,
      noRegs: '홈페이지로 들어온 참가비 기록이 없습니다. 다른 신청서로 받은 참가비는 「직접 입력」에 수입으로 적어 주세요.',
      unknownDeposit: n => `예약금 확인 ${n}건은 예약금이 얼마인지 기록이 없어 「지금까지」에 넣지 않았습니다.`,
      waitDeposit: m => `예약금에는 예비 신청자의 ${m}이 들어 있습니다. 「최종 합계」에는 넣지 않았습니다.`,
      onSite: n => `확정된 신청 가운데 ${n}건은 현장 결제입니다. 실제로 받았는지 확인해 주세요.`,
      reward: m => `성경 암송을 통과하면 돌려줄 장학금(최대 ${m})은 아직 빼지 않았습니다. 지급하면 「직접 입력」에 지출로 적어 주세요.`,
      reports: '경비 리포트에서 온 지출', reportsEmpty: '이 캠프로 정한 경비가 아직 없습니다.', paid: '송금 완료', unpaid: '송금 전', find: '경비 찾아 넣기', findClose: '닫기', take: '이 캠프에 넣기', drop: '빼기',
      findPh: '품목, 제목, 이름, 금액으로 찾기', findHint: '캠프 경비로 골랐지만 어느 캠프인지 정하지 않은 항목입니다. 다른 경비는 위에서 찾아 주세요.', findNone: '맞는 경비가 없습니다.', findMore: n => `${n}건이 더 있습니다. 찾는 말을 더 적어 주세요.`,
      orphan: (n, m) => `어느 캠프인지 정하지 않은 캠프 경비가 ${n}건(${m}) 있습니다. 아직 어느 캠프에서도 빼지 않았습니다.`,
      own: '직접 입력', ownEmpty: '직접 입력한 내역이 없습니다.', add: '내역 추가', edit: '고치기', remove: '지우기', restore: '되살리기', trash: n => `지운 내역 ${n}건`, trashHide: '지운 내역 숨기기',
      expense: '지출', kind: '종류', date: '날짜', what: '내용', whatPh: '예: 식재료', amount: '금액 (원)', note: '메모 (선택)', save: '저장', cancel: '취소', saved: '저장했습니다.', removed: '지웠습니다. 「지운 내역」에서 되살릴 수 있습니다.', restored: '되살렸습니다.', assigned: '이 캠프 지출에 넣었습니다.', dropped: '이 캠프에서 뺐습니다.', leave: '쓰던 내역이 저장되지 않았습니다. 버리고 넘어갈까요?', saveFail: '저장하지 못했습니다.', readOnly: '입력과 수정은 회계 담당자만 할 수 있습니다.',
      won: n => `${n.toLocaleString('ko-KR')}원`,
    },
    en: {
      title: 'Camp finances', season: 'Season', allSeasons: 'All seasons', loading: 'Loading…', failed: 'Could not load the finances.', retry: 'Try again', none: 'No camps this season.',
      income: 'Income', spent: 'Spent', now: 'So far', all: 'Final total', camp: 'Camp',
      basisAsk: 'How these are counted', quiet: n => `Show ${n} camps with no money yet`, quietHide: 'Hide camps with no money yet',
      basis: '“Income”, “Spent” and “Balance” count only money accounting has confirmed and money already paid out so far. “Final total” assumes every current applicant pays in full and all approved expenses go out.',
      fees: 'Camp fees (before discounts)', confirmedN: n => `${n} confirmed`, applied: n => `${n} applied`, discount: 'Scholarships and discounts', deposit: 'Deposits', depositN: n => `${n} with balance due`, included: 'Included above', other: 'Other income', otherSub: 'Entered by hand',
      incomeSum: 'Total income', report: 'Expense reports', reportSub: n => `${n} not paid yet`, manual: 'Expenses entered by hand', spentSum: 'Total spent', netSum: 'Balance',
      parts: { early_bird: 'Early Bird', sibling: 'With friend or family', excellent_camper: 'Best Camper', wolbi_syme: 'WOLBI / SYME', early_registration: 'Early registration', other: 'Other discounts' }, people: n => `${n}`,
      unknownFee: n => `${n} registration(s) are left out because the fee can't be confirmed from the record. Add the fees you received as income under “Entered by hand”.`,
      unknownShort: n => `${n} with unknown fee left out`,
      noRegs: 'No fees were recorded through the website. Add fees collected elsewhere as income under “Entered by hand”.',
      unknownDeposit: n => `${n} deposit(s) have no recorded amount and are left out of “So far”.`,
      waitDeposit: m => `Deposits include ${m} from the waitlist, which is not in “Final total”.`,
      onSite: n => `${n} confirmed registration(s) pay on site. Please check the money was received.`,
      reward: m => `Bible memory awards (up to ${m}) are not subtracted yet. When paid, add them as an expense under “Entered by hand”.`,
      reports: 'From expense reports', reportsEmpty: 'No expenses are assigned to this camp yet.', paid: 'Paid out', unpaid: 'Not paid yet', find: 'Find expenses', findClose: 'Close', take: 'Add to this camp', drop: 'Take out',
      findPh: 'Search item, title, name or amount', findHint: 'These were filed as camp expenses without saying which camp. Search above for any other expense.', findNone: 'No matching expenses.', findMore: n => `${n} more. Type more to narrow it down.`,
      orphan: (n, m) => `${n} camp expense(s) (${m}) have no camp chosen and are not subtracted from any camp yet.`,
      own: 'Entered by hand', ownEmpty: 'Nothing entered yet.', add: 'Add entry', edit: 'Edit', remove: 'Delete', restore: 'Restore', trash: n => `${n} deleted`, trashHide: 'Hide deleted',
      expense: 'Expense', kind: 'Type', date: 'Date', what: 'Description', whatPh: 'e.g. Groceries', amount: 'Amount (KRW)', note: 'Note (optional)', save: 'Save', cancel: 'Cancel', saved: 'Saved.', removed: 'Deleted. You can restore it from the deleted list.', restored: 'Restored.', assigned: 'Added to this camp.', dropped: 'Taken out of this camp.', leave: 'Your entry is not saved. Discard it?', saveFail: 'Could not save.', readOnly: 'Only accounting can add or change entries.',
      won: n => `₩${n.toLocaleString('en-US')}`,
    },
  };

  /**
   * ctx: { el, lang(), regs(), regsReady(), regsFailed(), reloadRegs(), seasons(), seasonName(season), campName(id), campDate(id), money: { [campId]: { fee, deposit } }, policies, startSeason(), startCamp(), headers(), toast(msg, type), onUnauthorized() }
   */
  api.mount = function (ctx) {
    const RECENT = 'wolko-camp-finance-recent', FIND_MAX = 30;
    const S = { data: null, failed: false, loading: false, season: null, camp: null, finding: false, query: '', form: null, dirty: false, trash: false, quiet: false, busy: false };
    const t = (key, ...a) => { const v = (T[ctx.lang()] || T.ko)[key]; return typeof v === 'function' ? v(...a) : v; };
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const won = n => t('won', n);
    const minus = n => (n ? '−' + won(n) : won(0));
    const signed = n => (n < 0 ? '−' : '') + won(Math.abs(n));
    // 흑자는 초록, 적자는 빨강(앞에 −)으로만 보여 준다. 글자로는 적지 않는다
    const tone = n => (n < 0 ? 'is-loss' : n > 0 ? 'is-profit' : '');
    const btn = (act, label, data = '', cls = 'btn-print') => `<button type="button" class="${cls}" data-fin="${act}" ${data}>${esc(label)}</button>`;
    const flat = v => String(v ?? '').toLowerCase().replace(/[\s,]+/g, '');

    // 방금 저장한 값: 저장소 목록에는 최대 1분쯤 늦게 보일 수 있어, 새로고침해도 사라져 보이지 않게 이 탭에 잠깐 기억한다
    const readRecent = () => { try { return JSON.parse(sessionStorage.getItem(RECENT) || '[]').filter(r => Date.now() - r.at < 180000); } catch (e) { return []; } };
    const remember = rec => { try { sessionStorage.setItem(RECENT, JSON.stringify([...readRecent(), { ...rec, at: Date.now() }])); } catch (e) {} };
    function apply(rec) {
      if (rec.entry) {
        const at = S.data.entries.findIndex(e => e.id === rec.entry.id);
        if (at < 0) S.data.entries.push(rec.entry); else if (S.data.entries[at].updatedAt <= rec.entry.updatedAt) S.data.entries[at] = rec.entry;
      } else { const x = S.data.expenses.find(e => e.reportId === rec.reportId && e.row === rec.row); if (x) x.campId = rec.campId; }
    }

    async function call(opts) {
      const res = await fetch('/api/admin/camp-finance', { ...opts, headers: ctx.headers() });
      if (res.status === 401) { ctx.onUnauthorized(); throw new Error('401'); }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status });
      return body;
    }
    async function load() {
      if (S.loading) return;
      S.loading = true; S.failed = false;
      if (!S.data) render();
      try { S.data = await call({}); readRecent().forEach(apply); }
      catch (e) { if (S.data) ctx.toast(t('failed'), 'error'); else S.failed = true; }
      S.loading = false;
      // 뒤에서 새로 받는 동안 글을 쓰고 있으면 화면을 갈아엎지 않는다(다음에 그릴 때 새 값이 보인다)
      if (!(ctx.el.contains(document.activeElement) && document.activeElement.matches('input'))) render();
    }
    async function save(payload, message) {
      if (S.busy) return false;
      S.busy = true; ctx.el.setAttribute('aria-busy', 'true');
      try {
        const out = await call({ method: 'POST', body: JSON.stringify(payload) });
        const rec = out.entry ? { entry: out.entry } : { reportId: out.reportId, row: out.row, campId: out.campId };
        remember(rec); apply(rec); ctx.toast(t(message), 'success');
        return true;
      } catch (e) {
        ctx.toast(e.message || t('saveFail'), 'error');
        // 다른 곳에서 바뀐 내역: 새 값을 받아 두고, 쓰던 글은 그대로 두어 확인한 뒤 다시 저장할 수 있게 한다
        if (e.status === 409) load().then(() => { if (S.form?.id) S.form.updatedAt = seen(S.form.id); });
        return false;
      }
      finally { S.busy = false; ctx.el.removeAttribute('aria-busy'); }
    }

    // 전체 시즌에는 일정이 없어진 캠프도 직접 입력 내역이 남아 있으면 함께 보여 준다(합계에서 조용히 빠지지 않게)
    const campsOf = season => [...new Set([
      ...(season === 'all' ? ctx.seasons() : ctx.seasons().filter(s => s.id === season)).flatMap(s => s.groups.flatMap(g => g.camps.map(c => c.id))),
      ...(season === 'all' ? S.data.entries.filter(e => !e.deleted).map(e => e.campId) : []),
    ])];
    const known = () => new Set(campsOf('all'));
    const numbers = id => compute({ id, ...(ctx.money[id] || {}) }, { regs: ctx.regs(), expenses: S.data.expenses, entries: S.data.entries, policies: ctx.policies });
    const loose = () => { const ids = known(); return S.data.expenses.filter(x => !ids.has(x.campId)); };
    function pickCamp() {
      if (S.season == null) { S.season = ctx.startSeason(); S.camp = ctx.startCamp(); }
      const ids = campsOf(S.season);
      if (ids.includes(S.camp)) return ids;
      const counts = new Map(ids.map(id => [id, 0]));
      ctx.regs().forEach(r => { if (counts.has(r.campId) && r.registrationType !== 'staff') counts.set(r.campId, counts.get(r.campId) + 1); });
      S.camp = ids.length ? ids.reduce((a, b) => (counts.get(b) > counts.get(a) ? b : a)) : null;
      return ids;
    }

    const cell = (value, cls = '') => `<td class="${cls}">${value}</td>`;
    function overview(ids) {
      const empty = c => !c.now.income && !c.now.spent && !c.all.income && !c.all.spent;
      const rows = ids.map(id => [id, numbers(id)]).sort((a, b) => empty(a[1]) - empty(b[1])); // 아직 오간 돈이 없는 캠프는 아래로
      const sum = (which, key) => rows.reduce((n, [, c]) => n + c[which][key], 0);
      const net = sum('now', 'net'), later = sum('all', 'net');
      // 오간 돈이 없는 캠프는 접어 두고 단추로 편다. 고른 캠프와, 금액을 몰라 빠진 신청이 있는 캠프는 늘 보인다
      const quiet = rows.filter(([id, c]) => empty(c) && id !== S.camp && !c.notes.unknownFee && !c.notes.unknownDeposit), folds = quiet.length > 1;
      const shown = folds && !S.quiet ? rows.filter(r => !quiet.includes(r)) : rows;
      return `<dl class="fin-totals">
          <div><dt>${t('income')}</dt><dd>${won(sum('now', 'income'))}</dd></div>
          <div><dt>${t('spent')}</dt><dd>${won(sum('now', 'spent'))}</dd></div>
          <div class="${tone(net)}"><dt>${t('netSum')}</dt><dd>${signed(net)}</dd></div>
          <div class="${tone(later)}"><dt>${t('all')}</dt><dd>${signed(later)}</dd></div>
        </dl>
        <table class="fin-camps">
          <thead><tr><th scope="col">${t('camp')}</th><th scope="col" class="fin-wide">${t('income')}</th><th scope="col" class="fin-wide">${t('spent')}</th><th scope="col">${t('netSum')}</th><th scope="col">${t('all')}</th></tr></thead>
          <tbody>${shown.map(([id, c]) => `<tr class="${id === S.camp ? 'is-on' : ''} ${empty(c) ? 'is-zero' : ''}">
            <th scope="row"><button type="button" data-fin="camp" data-id="${esc(id)}" aria-pressed="${id === S.camp}">${esc(ctx.campName(id))}</button>${c.notes.unknownFee ? `<small>${t('unknownShort', c.notes.unknownFee)}</small>` : ''}</th>
            ${cell(won(c.now.income), 'fin-wide')}${cell(won(c.now.spent), 'fin-wide')}
            ${cell(signed(c.now.net), tone(c.now.net))}${cell(signed(c.all.net), tone(c.all.net))}
          </tr>`).join('')}</tbody>
        </table>
        ${folds ? `<div class="fin-quiet">${btn('quiet', S.quiet ? t('quietHide') : t('quiet', quiet.length), `aria-expanded="${!!S.quiet}"`)}</div>` : ''}`;
    }

    function statement(c) {
      const row = (label, sub, now, all, cls = '') => `<tr class="${cls}"><th scope="row">${esc(label)}${sub ? ` <small>${esc(sub)}</small>` : ''}</th><td>${now}</td><td>${all}</td></tr>`;
      const unpaid = c.expenses.filter(x => !x.paid).length;
      const rows = [
        row(t('fees'), [c.now.heads ? t('confirmedN', c.now.heads) : '', c.all.heads ? t('applied', c.all.heads) : ''].filter(Boolean).join(', '), won(c.now.base), won(c.all.base)),
        row(t('discount'), '', minus(c.now.discount), minus(c.all.discount)),
        ...Object.entries(c.parts).map(([key, p]) => row(t('parts')[key] || key, t('people', Math.max(p.allN, p.nowN)), minus(p.now), minus(p.all), 'is-part')),
        c.now.deposit ? row(t('deposit'), t('depositN', c.depositHeads), won(c.now.deposit), `<span class="fin-in">${t('included')}</span>`) : '',
        c.now.other ? row(t('other'), t('otherSub'), won(c.now.other), won(c.all.other)) : '',
        row(t('incomeSum'), '', won(c.now.income), won(c.all.income), 'is-sum'),
        row(t('report'), unpaid ? t('reportSub', unpaid) : '', minus(c.now.report), minus(c.all.report)),
        row(t('manual'), '', minus(c.now.manual), minus(c.all.manual)),
        row(t('spentSum'), '', minus(c.now.spent), minus(c.all.spent), 'is-sum'),
        `<tr class="is-net"><th scope="row">${t('netSum')}</th>${[c.now.net, c.all.net].map(n => `<td class="${tone(n)}">${signed(n)}</td>`).join('')}</tr>`,
      ];
      const n = c.notes;
      const notes = [
        n.unknownFee ? t('unknownFee', n.unknownFee) : '', !n.unknownFee && !c.all.heads && !c.depositHeads ? t('noRegs') : '', n.unknownDeposit ? t('unknownDeposit', n.unknownDeposit) : '',
        n.waitDeposit ? t('waitDeposit', won(n.waitDeposit)) : '', n.onSite ? t('onSite', n.onSite) : '', n.reward ? t('reward', won(n.reward)) : '',
      ].filter(Boolean);
      return `<table class="fin-statement"><thead><tr><td></td><th scope="col">${t('now')}</th><th scope="col">${t('all')}</th></tr></thead><tbody>${rows.join('')}</tbody></table>
        ${notes.length ? `<ul class="fin-notes">${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
    }

    const expenseLine = (x, action) => `<li><div class="fin-line-main"><b>${esc(x.item || x.purpose || x.source)}</b><small>${esc([x.date, x.by, x.title, x.account].filter(Boolean).join(', '))}</small></div>
      <div class="fin-line-money"><b>${won(x.amount)}</b><small>${t(x.paid ? 'paid' : 'unpaid')}</small></div>${action || ''}</li>`;
    const byDate = (a, b) => String(b.date).localeCompare(String(a.date));
    const rowData = x => `data-report="${esc(x.reportId)}" data-row="${x.row}"`;

    function finder() {
      const q = flat(S.query);
      const hits = loose().filter(x => (q ? [x.item, x.purpose, x.source, x.title, x.by, x.account, x.amount].some(v => flat(v).includes(q)) : x.campExpense || x.campId)).sort(byDate);
      return `${q ? '' : `<p class="fin-hint">${t('findHint')}</p>`}
        ${hits.length ? `<ul class="fin-lines">${hits.slice(0, FIND_MAX).map(x => expenseLine(x, `<div class="fin-line-act">${btn('take', t('take'), rowData(x))}</div>`)).join('')}</ul>` : `<p class="fin-empty">${t('findNone')}</p>`}
        ${hits.length > FIND_MAX ? `<p class="fin-hint">${t('findMore', hits.length - FIND_MAX)}</p>` : ''}`;
    }
    function entryForm() {
      const f = S.form;
      return `<form class="fin-form" data-fin-form>
        <fieldset><legend>${t('kind')}</legend>${['expense', 'income'].map(k => `<label><input type="radio" name="kind" value="${k}" ${f.kind === k ? 'checked' : ''}><span>${t(k)}</span></label>`).join('')}</fieldset>
        <label class="fin-f-what"><span>${t('what')}</span><input name="title" maxlength="50" required value="${esc(f.title)}" placeholder="${esc(t('whatPh'))}"></label>
        <label><span>${t('amount')}</span><input name="amount" inputmode="numeric" autocomplete="off" required value="${f.amount ? Number(f.amount).toLocaleString('ko-KR') : ''}"></label>
        <label><span>${t('date')}</span><input name="date" type="date" required value="${esc(f.date)}"></label>
        <label class="fin-f-note"><span>${t('note')}</span><input name="note" maxlength="80" value="${esc(f.note)}"></label>
        <div class="fin-form-act">${btn('form-close', t('cancel'))}<button type="submit" class="btn-csv">${t('save')}</button></div>
      </form>`;
    }
    function detail(c) {
      const can = S.data.canEdit;
      const deleted = S.data.entries.filter(e => e.campId === S.camp && e.deleted).sort(byDate);
      const entryLine = e => `<li class="${e.deleted ? 'is-deleted' : ''}"><div class="fin-line-main"><b>${esc(e.title)}</b><small>${esc([e.date, e.by, e.note].filter(Boolean).join(', '))}</small></div>
        <div class="fin-line-money"><b>${e.kind === 'income' ? '+' : ''}${won(e.amount)}</b><small>${t(e.kind)}</small></div>
        ${can ? `<div class="fin-line-act">${e.deleted ? btn('restore', t('restore'), `data-id="${esc(e.id)}"`) : btn('edit', t('edit'), `data-id="${esc(e.id)}"`) + btn('remove', t('remove'), `data-id="${esc(e.id)}"`)}</div>` : ''}</li>`;
      return `<section class="fin-card fin-detail">
          <div class="fin-head"><div><h2>${esc(ctx.campName(S.camp))}</h2><p>${esc(ctx.campDate(S.camp))}</p></div></div>
          ${statement(c)}
        </section>
        <section class="fin-card">
          <div class="fin-head"><h3>${t('own')}</h3>${can && !S.form ? btn('form-open', t('add')) : ''}</div>
          ${S.form ? entryForm() : ''}
          ${c.entries.length ? `<ul class="fin-lines">${[...c.entries].sort(byDate).map(entryLine).join('')}</ul>` : `<p class="fin-empty">${t('ownEmpty')}</p>`}
          ${deleted.length ? `<div class="fin-trash">${btn('trash', S.trash ? t('trashHide') : t('trash', deleted.length), `aria-expanded="${S.trash}"`)}${S.trash ? `<ul class="fin-lines">${deleted.map(entryLine).join('')}</ul>` : ''}</div>` : ''}
          ${can ? '' : `<p class="fin-hint">${t('readOnly')}</p>`}
        </section>
        <section class="fin-card">
          <div class="fin-head"><h3>${t('reports')}</h3>${can ? btn('find', t(S.finding ? 'findClose' : 'find'), `aria-expanded="${S.finding}"`) : ''}</div>
          ${can && S.finding ? `<div class="fin-find"><input type="search" class="camp-search wl-tall" data-fin-query value="${esc(S.query)}" placeholder="${esc(t('findPh'))}" aria-label="${esc(t('findPh'))}"><div data-fin-hits>${finder()}</div></div>` : ''}
          ${c.expenses.length ? `<ul class="fin-lines">${[...c.expenses].sort(byDate).map(x => expenseLine(x, can ? `<div class="fin-line-act">${btn('drop', t('drop'), rowData(x))}</div>` : '')).join('')}</ul>` : `<p class="fin-empty">${t('reportsEmpty')}</p>`}
        </section>`;
    }

    function render() {
      if (ctx.el.hidden) return;
      const state = (body) => { ctx.el.innerHTML = `<section class="fin-card"><div class="fin-head"><h2>${t('title')}</h2></div><div class="fin-state">${body}</div></section>`; };
      if (S.failed || ctx.regsFailed()) return state(`<p>${t('failed')}</p>${btn('retry', t('retry'))}`);
      if (!S.data || !ctx.regsReady()) return state(`<p>${t('loading')}</p>`);
      const ids = pickCamp();
      const lost = loose().filter(x => x.campExpense || x.campId);
      const seasons = ctx.seasons().filter(s => !/(^|-)other$/.test(s.id));
      ctx.el.innerHTML = `<section class="fin-card">
          <div class="fin-head"><h2>${t('title')}</h2><select class="season-select" data-fin-season aria-label="${esc(t('season'))}"><option value="all">${t('allSeasons')}</option>${seasons.map(s => `<option value="${esc(s.id)}">${esc(ctx.seasonName(s))}</option>`).join('')}</select></div>
          ${ids.length ? overview(ids) : `<p class="fin-empty">${t('none')}</p>`}
          ${lost.length ? `<p class="fin-orphan">${esc(t('orphan', lost.length, won(lost.reduce((n, x) => n + x.amount, 0))))}</p>` : ''}
          <details class="fin-basis"><summary>${t('basisAsk')}</summary><p class="fin-hint">${t('basis')}</p></details>
        </section>${S.camp ? detail(numbers(S.camp)) : ''}`;
      ctx.el.querySelector('[data-fin-season]').value = S.season;
    }
    // 쓰던 직접 입력을 버리게 될 때만 물어본다
    const mayLeave = () => { if (S.form && S.dirty && !confirm(t('leave'))) return false; S.form = null; S.dirty = false; return true; };
    const focus = sel => ctx.el.querySelector(sel)?.focus({ preventScroll: true });
    const seen = id => S.data.entries.find(e => e.id === id)?.updatedAt;
    const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

    ctx.el.addEventListener('click', async e => {
      const b = e.target.closest('[data-fin]');
      if (!b || S.busy) return;
      const { fin, id, report } = b.dataset, line = () => ({ action: 'assign', reportId: report, row: Number(b.dataset.row) });
      if (fin === 'retry') { ctx.reloadRegs(); load(); }
      else if (fin === 'camp') { if (id !== S.camp) { if (!mayLeave()) return; S.camp = id; S.trash = false; } render(); focus(`[data-fin="camp"][data-id="${CSS.escape(id)}"]`); if (matchMedia('(max-width: 760px)').matches) ctx.el.querySelector('.fin-detail').scrollIntoView({ block: 'start' }); }
      else if (fin === 'quiet') { S.quiet = !S.quiet; render(); focus('[data-fin="quiet"]'); }
      else if (fin === 'form-open') { S.dirty = false; S.form = { id: '', campId: S.camp, kind: 'expense', title: '', amount: '', date: today(), note: '' }; render(); focus('[name="title"]'); }
      else if (fin === 'form-close') { S.form = null; S.dirty = false; render(); focus('[data-fin="form-open"]'); }
      else if (fin === 'edit') { const x = S.data.entries.find(v => v.id === id); if (x && mayLeave()) { S.form = { ...x }; render(); focus('[name="title"]'); ctx.el.querySelector('.fin-form').scrollIntoView({ block: 'nearest' }); } }
      else if (fin === 'remove') { if (await save({ action: 'remove', id, seen: seen(id) }, 'removed')) { if (S.form?.id === id) S.form = null; render(); focus('[data-fin="trash"]'); } }
      else if (fin === 'restore') { if (await save({ action: 'restore', id, seen: seen(id) }, 'restored')) { render(); focus('[data-fin="form-open"]'); } }
      else if (fin === 'trash') { S.trash = !S.trash; render(); focus('[data-fin="trash"]'); }
      else if (fin === 'find') { S.finding = !S.finding; S.query = ''; render(); focus(S.finding ? '[data-fin-query]' : '[data-fin="find"]'); }
      else if (fin === 'take') { if (await save({ ...line(), campId: S.camp }, 'assigned')) { render(); focus('[data-fin-query]'); } }
      else if (fin === 'drop') { if (await save({ ...line(), campId: '' }, 'dropped')) { render(); focus('[data-fin="find"]'); } }
    });
    ctx.el.addEventListener('change', e => {
      if (e.target.matches('[data-fin-season]')) { if (!mayLeave()) { e.target.value = S.season; return; } S.season = e.target.value; S.trash = false; render(); focus('[data-fin-season]'); }
    });
    ctx.el.addEventListener('input', e => {
      if (e.target.matches('[data-fin-query]')) { S.query = e.target.value; ctx.el.querySelector('[data-fin-hits]').innerHTML = finder(); return; }
      if (!S.form || !e.target.form) return;
      S.dirty = true;
      if (e.target.name === 'amount') { const digits = e.target.value.replace(/\D/g, '').slice(0, 11); e.target.value = digits ? Number(digits).toLocaleString('ko-KR') : ''; S.form.amount = Number(digits); }
      else S.form[e.target.name] = e.target.value;
    });
    ctx.el.addEventListener('submit', async e => {
      e.preventDefault();
      if (!S.form) return;
      const { id, updatedAt, campId, kind, title, amount, date, note } = S.form;
      if (await save({ action: id ? 'edit' : 'add', id, seen: updatedAt, campId, kind, title, amount: Number(amount), date, note }, 'saved')) { S.form = null; S.dirty = false; render(); focus('[data-fin="form-open"]'); }
    });
    return { render, open() { render(); load(); } };
  };
})(globalThis);
