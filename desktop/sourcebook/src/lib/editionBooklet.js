'use strict';
/**
 * 두 판 책자 HTML — 4×6배판(188×257mm). Electron(Chromium) printToPDF 로 PDF 가 된다.
 *   코어 트레이닝판: leader(강사용 지침서) · participant(참가자 노트)
 *   교회 공과판:     teacher(교사용) · elementary(초등용) · student(중고등용) · cards(친구 초대 카드, A4 한 장에 10장)
 *   4주 강의안:      leader(교사가 한 주 한 시간씩 진행하는 강의안, 모양은 트레이닝판 강사용과 같다)
 * 같은 세션·과 내용에서 빈칸 [[낱말]] 은 강사용·교사용에 정답으로, 참가자·학생용에 빈칸으로 찍힌다.
 * 초등용과 중고등용은 같은 짜임(같은 칸·같은 쓰는 줄 수)으로 찍어 한 반에서 함께 쓸 수 있게 한다. 초등용 글(body.el)이 없으면 중고등용 글을 쓴다.
 * editable 이면 고칠 수 있는 글마다 data-e="세션번호|경로" 를 붙여, 미리보기에서 눌러 고칠 수 있게 한다.
 */
const { inline } = require('./booklet');
const { LABEL, BOOKS, SESSION_LIKE, splitBlanks, stripBlanks, describePath, unitName } = require('./editions');
const D = require('./designs');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const two = (n) => String(n).padStart(2, '0');
const has = (s) => !!String(s || '').trim();

/**
 * 공과판 색은 책 테마를 따라 바뀐다. 트레이닝판은 월코 교사 교육 자료의 청록·노랑.
 * 「디자인 만들기」로 고른 디자인(design)이 있으면 두 판 모두 그 색을 쓴다.
 * 쪽 바탕이 크림(#F8F4EC, 새 책 작업 지시문)이라 상자 바탕(c3)은 크림에 주색을 조금 섞어 만든다 (디자인과 같은 계산).
 * 예전처럼 흰 종이용 옅은 색을 쓰면 크림 위에서 상자가 보이지 않는다.
 */
const PALETTES = {
  training: { c1: '#0F4C5C', c2: '#F2B134', ink: '#1d2b30' },
  wave: { c1: '#1E5AA8', c2: '#F5B83D', ink: '#1b2633' },
  dawn: { c1: '#86384A', c2: '#F2A65A', ink: '#2b1f22' },
  field: { c1: '#3D6838', c2: '#E3B43F', ink: '#1f2a1d' },
  ink: { c1: '#26333B', c2: '#D2463C', ink: '#1c2226' },
};
const BOX_TINT = 0.09;
function palette(kind, theme, design) {
  if (design) { const v = D.designVars(design); return { c1: v['--c1'], c2: v['--c2'], c3: v['--c3'], ink: v['--ink'] }; }
  const p = kind === 'training' ? PALETTES.training : (PALETTES[theme] && theme !== 'training' ? PALETTES[theme] : PALETTES.wave);
  return { ...p, c3: D.mix(D.PAPER, p.c1.toLowerCase(), BOX_TINT) };
}

/**
 * 글 한 토막: 빈칸은 정답(answers) 또는 빈칸으로, 줄바꿈은 <br>, **굵게** 는 굵게.
 * @param {'answer'|'blank'|'plain'} mode
 */
// **굵게** 가 여러 줄에 걸치면 줄마다 따로 감싼다 (inline 의 굵게는 한 줄 안에서만 맞는다)
const boldLines = (s) => String(s || '').replace(/\*\*([\s\S]+?)\*\*/g, (m, t) => t.includes('\n') ? t.split('\n').map(x => (x.trim() ? `**${x}**` : x)).join('\n') : m);
function rich(text, mode) {
  return splitBlanks(boldLines(text)).map(p => {
    if (!p.blank) return inline(p.text).replace(/\n/g, '<br>');
    if (mode === 'answer') return `<span class="ans">${inline(p.text)}</span>`;
    if (mode === 'blank') return `<span class="blank" style="--w:${Math.max(3.2, Math.min(14, p.text.length * 1.15 + 1.6)).toFixed(1)}em"></span>`;
    return inline(p.text);
  }).join('');
}
/** 책에 저장된 숫자는 누구나 고칠 수 있으니 찍기 전에 숫자로만 */
const num = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : 0; };
const lines = (n, cls = '') => `<div class="lines ${cls}">${'<span></span>'.repeat(n)}</div>`;

function makeTools(editable, kind, ed) {
  /** 고칠 수 있는 글 표시 (세션·과 번호|경로, 화면에 보일 이름) */
  const de = (i, path) => {
    if (!editable) return '';
    const u = ed.units[i];
    return ` data-e="${i}|${esc(path)}" data-l="${esc(`${unitName(kind, i, u)} · ${describePath(kind, u && u.body, path).label}`)}"`;
  };
  return { de };
}

// ── 공통: 표지 · 차례 ──────────────────────────────────────
function cover({ kind, book, title, meta, design, count, photo }) {
  const bookName = Object.fromEntries(BOOKS[kind])[book];
  const series = kind === 'training' ? 'WOLKO CORE TRAINING' : 'WOLKO 교회 공과';
  const learner = book === 'participant' || book === 'student' || book === 'elementary';
  return `<section class="cover ${learner ? 'cover-light' : 'cover-dark'}${design ? D.titleFit(title) : ''}">${design ? D.coverArt(count, photo) : ''}
  <div class="cv-top"><span class="cv-series">${esc(series)}</span><span class="cv-book">${esc(bookName)}</span></div>
  <div class="cv-main">
    <p class="cv-kind">${esc(LABEL[kind])}</p>
    <h1>${inline(title)}</h1>
    ${meta.subtitle ? `<p class="cv-sub">${inline(meta.subtitle)}</p>` : ''}
    <div class="cv-shape" aria-hidden="true"><span></span><span></span><span></span></div>
  </div>
  ${learner ? '<div class="cv-name"><span>이름</span><i></i></div>' : ''}
  <div class="cv-foot"><span>${esc(meta.team || '월코 미디어·소스 팀')}</span><span class="org">워드오브라이프 코리아</span></div>
</section>`;
}

function toc({ kind, ed, project, meta }) {
  const items = ed.units.map((u, i) => {
    const t = stripBlanks((u.body && u.body.title) || u.plan.title);
    if (SESSION_LIKE.has(kind)) { const m = num(u.body && u.body.minutes) || num(u.plan && u.plan.minutes); return `<li><span class="num">${unitNo(kind, i)}</span><span class="t">${inline(t)}${kind === 'lecture' && u.body && has(u.plan && u.plan.title) ? `<small>${inline(u.plan.title)}</small>` : ''}</span><span class="m">${m ? `${m}분` : ''}</span></li>`; }
    const step = (u.body && u.body.step_label) || u.plan.step_label;
    return `<li><span class="num">${i + 1}과</span><span class="t">${inline(t)}${has(step) ? `<small>${inline(step)}</small>` : ''}</span></li>`;
  }).join('');
  const year = new Date().getFullYear();
  return `<section class="front toc">
  <h2 class="toc-title">차례</h2>
  <ol>${items}</ol>
  <div class="colophon">
    <dl>
      <dt>원저작</dt><dd>${esc(meta.originalCredit || 'Word of Life Fellowship')}${project.sourceName ? ` · ${esc(project.sourceName)}` : ''}</dd>
      <dt>번역·편집</dt><dd>${esc(meta.team || '월코 미디어·소스 팀')}</dd>
      <dt>펴낸 곳</dt><dd>워드오브라이프 코리아 (월코)</dd>
      <dt>펴낸 해</dt><dd>${year}${meta.edition ? ` · ${esc(meta.edition)}` : ''}</dd>
    </dl>
    <p>이 책에 인용한 성경은 대한성서공회 『성경전서 개역개정판』을 따랐습니다.</p>
  </div>
</section>`;
}

const scripture = (s, i, base, de) => (has(s.text) || has(s.ref)
  ? `<blockquote class="scripture">${has(s.text) ? `<p${de(i, `${base}.text`)}>${rich(s.text, 'plain')}</p>` : ''}${has(s.ref) ? `<cite${de(i, `${base}.ref`)}>${esc(s.ref)}</cite>` : ''}</blockquote>`
  : '');

/** 세션·과·주 번호 */
const unitNo = (kind, i) => (kind === 'training' ? `SESSION ${two(i + 1)}` : kind === 'lecture' ? `${i + 1}주` : `${i + 1}과`);
const pending = (kind, i, u) => `<section class="unit unit-pending" data-u="${i}"><header class="u-head"><span class="u-no">${unitNo(kind, i)}</span><h2>${inline(stripBlanks(u.plan.title))}</h2></header>
  <p class="pending-note">${u.status === 'failed' ? `엮지 못했어요: ${esc(u.error || '')}` : '아직 엮지 않았어요. 「엮기」를 누르면 Claude가 이 자리를 채워요.'}</p></section>`;

// ── 코어 트레이닝판 ────────────────────────────────────────
function trainingUnit(u, i, book, de, kind = 'training') {
  const b = u.body;
  const leader = book === 'leader';
  const mode = leader ? 'answer' : 'blank';
  const lecture = kind === 'lecture';
  const out = [];
  out.push(`<header class="u-head"><span class="u-no">${unitNo(kind, i)}</span>${lecture && has(u.plan && u.plan.title) ? `<span class="u-step">${inline(u.plan.title)}</span>` : ''}${leader && num(b.minutes) ? `<span class="u-min">${num(b.minutes)}분</span>` : ''}<h2${de(i, 'title')}>${rich(b.title, 'plain')}</h2></header>`);
  if (leader && has(b.goal)) out.push(`<div class="goalbox"><span class="lb">${lecture ? '이번 주 목표' : '세션 목표'}</span><p${de(i, 'goal')}>${rich(b.goal, 'plain')}</p></div>`);
  if (leader && b.timeline.length) {
    out.push(`<table class="timeline"><caption>진행</caption>${b.timeline.map((t, k) => `<tr><td class="tm">${num(t.minutes)}분</td><td${de(i, `timeline.${k}.what`)}>${rich(t.what, 'plain')}</td></tr>`).join('')}</table>`);
  }
  out.push(scripture(b.passage, i, 'passage', de));
  b.parts.forEach((p, k) => {
    const path = `parts.${k}.text`;
    if (p.kind === 'subheading') out.push(`<h3 class="sub"${de(i, path)}>${rich(p.text, 'plain')}</h3>`);
    else if (p.kind === 'say') out.push(`<p class="say"${de(i, path)}>${rich(p.text, mode)}</p>`);
    else if (p.kind === 'cue') { if (leader) out.push(`<p class="cue"${de(i, path)}><span class="mk">▸</span>${rich(p.text, 'plain')}</p>`); }
    else if (p.kind === 'scripture') out.push(scripture({ text: p.text, ref: p.ref }, i, `parts.${k}`, de));
    else if (p.kind === 'discuss') out.push(`<div class="discuss"><span class="lb">생각 나눔</span><p${de(i, path)}>${rich(p.text, mode)}</p>${leader ? '' : lines(3)}</div>`);
    else if (p.kind === 'activity') {
      if (leader) out.push(`<div class="activity"><span class="lb">활동</span><p${de(i, path)}>${rich(p.text, 'plain')}</p>${has(p.participant) ? `<p class="pnote"><b>${lecture ? '학생 안내' : '참가자 노트'}</b> <span${de(i, `parts.${k}.participant`)}>${rich(p.participant, 'answer')}</span></p>` : ''}</div>`);
      else if (has(p.participant)) out.push(`<div class="activity"><span class="lb">활동</span><p${de(i, `parts.${k}.participant`)}>${rich(p.participant, 'blank')}</p>${lines(3)}</div>`);
    } else if (p.kind === 'tip') { if (leader) out.push(`<aside class="tip"><span class="lb">${lecture ? '교사 도움말' : '강사 도움말'}</span><p${de(i, path)}>${rich(p.text, 'plain')}</p></aside>`); }
  });
  if (!leader) out.push(`<div class="memo-box"><span class="lb">메모</span>${lines(4)}</div>`);
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

// ── 교회 공과판 ────────────────────────────────────────────
// 새 책 작업 지시문(2026-12-17): 매 과 열기 → 말씀 → 함께 이야기하기 → 다음 걸음(실천·주간 실천 달력·암송). 인쇄물에 시간 표기 없음
const STEPS = [['open', '열기'], ['word', '말씀'], ['share', '함께 이야기하기'], ['next', '다음 걸음']];
const stepHead = (n, name) => `<h3 class="step-h"><span class="n">${two(n)}</span>${name}</h3>`;

function lessonHead(b, i, de) {
  return `<header class="u-head"><span class="u-no">${i + 1}과</span>${has(b.step_label) ? `<span class="u-step"${de(i, 'step_label')}>${rich(b.step_label, 'plain')}</span>` : ''}<h2${de(i, 'title')}>${rich(b.title, 'plain')}</h2></header>`;
}
function memoryBox(b, i, de) {
  if (!has(b.memory.text) && !has(b.memory.ref)) return '';
  return `<div class="memory"><span class="lb">이번 주 암송</span>${has(b.memory.text) ? `<p${de(i, 'memory.text')}>${rich(b.memory.text, 'plain')}</p>` : ''}${has(b.memory.ref) ? `<cite${de(i, 'memory.ref')}>${esc(b.memory.ref)}</cite>` : ''}</div>`;
}

function teacherUnit(u, i, de) {
  const b = u.body;
  const out = [lessonHead(b, i, de)];
  const facts = [
    ['목표', has(b.goal) ? `<span${de(i, 'goal')}>${rich(b.goal, 'plain')}</span>` : ''],
    ['본문', has(b.passage.ref) ? `<span${de(i, 'passage.ref')}>${esc(b.passage.ref)}</span>` : ''],
    ['준비물', b.materials.length ? b.materials.map((m, k) => `<span${de(i, `materials.${k}`)}>${rich(m, 'plain')}</span>`).join(', ') : ''],
  ].filter(([, v]) => v);
  out.push(`<table class="facts">${facts.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`);
  if (has(b.devotion)) out.push(`<div class="devotion"><span class="lb">교사 묵상</span><p${de(i, 'devotion')}>${rich(b.devotion, 'plain')}</p></div>`);
  out.push(`<div class="flow">${STEPS.map(([, name], n) => `<span><b>${two(n + 1)}</b>${name}</span>`).join('')}</div>`);
  const el = elOf(b);
  // 초등용 글이 중고등용과 다를 때만 그 아래 작게 (같은 자리, 정답 보임)
  const elLine = (text, path, cls = 'elv') => (has(text) ? `<p class="${cls}"><b>초등</b> <span${de(i, path)}>${rich(text, 'answer')}</span></p>` : '');
  // 01 열기
  out.push(`<div class="step">${stepHead(1, '열기')}${has(b.open.student) ? `<div class="for-student"><span class="lb">학생용</span><p${de(i, 'open.student')}>${rich(b.open.student, 'answer')}</p>${el.open !== b.open.student ? elLine(el.open, 'el.open') : ''}</div>` : ''}${has(b.open.teacher) ? `<p class="guide"${de(i, 'open.teacher')}>${rich(b.open.teacher, 'plain')}</p>` : ''}</div>`);
  // 02 말씀
  out.push(`<div class="step">${stepHead(2, '말씀')}${scripture(b.passage, i, 'passage', de)}${has(b.word.teacher) ? `<p class="guide"${de(i, 'word.teacher')}>${rich(b.word.teacher, 'plain')}</p>` : ''}
    <ol class="points">${b.word.points.map((p, k) => `<li><p${de(i, `word.points.${k}.text`)}>${rich(p.text, 'answer')}</p>${el.points[k] && el.points[k].text !== p.text ? elLine(el.points[k].text, `el.points.${k}.text`) : ''}${has(p.teacher_note) ? `<p class="tnote"${de(i, `word.points.${k}.teacher_note`)}>${rich(p.teacher_note, 'plain')}</p>` : ''}</li>`).join('')}</ol></div>`);
  // 03 함께 이야기하기 — 질문마다 예상 답변·막힐 때 안내
  out.push(`<div class="step">${stepHead(3, '함께 이야기하기')}<ol class="qs">${b.share.questions.map((q, k) => {
    const e = el.questions[k];
    const elq = e && e.q !== q.q ? `${elLine(e.q, `el.questions.${k}.q`)}${has(e.help) && e.help !== q.help ? `<p class="tnote elv"${de(i, `el.questions.${k}.help`)}><b>초등 예상 답변·안내</b> ${rich(e.help, 'plain')}</p>` : ''}` : '';
    return `<li><p class="q"${de(i, `share.questions.${k}.q`)}>${rich(q.q, 'answer')}</p>${has(q.help) ? `<p class="tnote"${de(i, `share.questions.${k}.help`)}><b>예상 답변·안내</b> ${rich(q.help, 'plain')}</p>` : ''}${elq}</li>`;
  }).join('')}</ol></div>`);
  // 04 다음 걸음 — 실천·주간 실천 달력·암송·결단
  out.push(`<div class="step">${stepHead(4, '다음 걸음')}${has(b.challenge.student) ? `<div class="for-student"><span class="lb">이번 주 실천</span><p${de(i, 'challenge.student')}>${rich(b.challenge.student, 'answer')}</p>${el.challenge !== b.challenge.student ? elLine(el.challenge, 'el.challenge') : ''}</div>` : ''}${has(b.challenge.teacher) ? `<p class="guide"${de(i, 'challenge.teacher')}>${rich(b.challenge.teacher, 'plain')}</p>` : ''}${memoryBox(b, i, de)}${has(b.close.commitment) ? `<div class="commit"${de(i, 'close.commitment')}>${rich(b.close.commitment, 'answer')}</div>${el.commitment !== b.close.commitment ? elLine(el.commitment, 'el.commitment') : ''}` : ''}${has(b.close.teacher) ? `<p class="guide"${de(i, 'close.teacher')}>${rich(b.close.teacher, 'plain')}</p>` : ''}</div>`);
  if (has(b.momentum.teacher) || has(b.momentum.card_front)) {
    out.push(`<div class="momentum"><span class="lb">모멘텀으로 잇기</span>${has(b.momentum.teacher) ? `<p${de(i, 'momentum.teacher')}>${rich(b.momentum.teacher, 'plain')}</p>` : ''}${has(b.momentum.card_front) ? `<div class="mini-card"><small>초대 카드 앞면</small><b${de(i, 'momentum.card_front')}>${rich(b.momentum.card_front, 'plain')}</b></div>` : ''}</div>`);
  }
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
/**
 * 초등용 글 — 같은 자리의 초등용(body.el)이 있으면 그것, 없으면 중고등용 글.
 * 개수는 중고등용 칸을 따른다 (두 책이 같은 짜임이어야 쪽이 맞는다).
 */
function elOf(b) {
  const e = b.el || {};
  const pts = Array.isArray(e.points) ? e.points : [];
  const qs = Array.isArray(e.questions) ? e.questions : [];
  return {
    open: has(e.open) ? e.open : b.open.student,
    points: b.word.points.map((p, k) => (pts[k] && has(pts[k].text) ? { text: pts[k].text, own: true } : { text: p.text })),
    questions: b.share.questions.map((q, k) => (qs[k] && has(qs[k].q) ? { q: qs[k].q, help: qs[k].help || '', own: true } : { q: q.q, help: q.help })),
    challenge: has(e.challenge) ? e.challenge : b.challenge.student,
    commitment: has(e.commitment) ? e.commitment : b.close.commitment,
    ownOpen: has(e.open), ownChallenge: has(e.challenge), ownCommitment: has(e.commitment),
  };
}
/** 학생 책 한 과 — 중고등용(student) 또는 초등용(elementary). 짜임은 같고 글만 다르다 */
function studentUnit(u, i, de, elementary = false) {
  const b = u.body;
  const e = elementary ? elOf(b) : null;
  // 초등용 글이 있으면 그 자리(el.…)를, 없으면 중고등용 자리를 고친다
  const t = elementary ? {
    open: [e.open, e.ownOpen ? 'el.open' : 'open.student'],
    point: (k) => [e.points[k].text, e.points[k].own ? `el.points.${k}.text` : `word.points.${k}.text`],
    q: (k) => [e.questions[k].q, e.questions[k].own ? `el.questions.${k}.q` : `share.questions.${k}.q`],
    challenge: [e.challenge, e.ownChallenge ? 'el.challenge' : 'challenge.student'],
    commitment: [e.commitment, e.ownCommitment ? 'el.commitment' : 'close.commitment'],
  } : {
    open: [b.open.student, 'open.student'],
    point: (k) => [b.word.points[k].text, `word.points.${k}.text`],
    q: (k) => [b.share.questions[k].q, `share.questions.${k}.q`],
    challenge: [b.challenge.student, 'challenge.student'],
    commitment: [b.close.commitment, 'close.commitment'],
  };
  const out = [lessonHead(b, i, de)];
  out.push(`<div class="step">${stepHead(1, '열기')}${has(t.open[0]) ? `<p${de(i, t.open[1])}>${rich(t.open[0], 'blank')}</p>` : ''}${lines(4)}</div>`);
  out.push(`<div class="step">${stepHead(2, '말씀')}${scripture(b.passage, i, 'passage', de)}<ol class="points">${b.word.points.map((_p, k) => { const [x, path] = t.point(k); return `<li><p${de(i, path)}>${rich(x, 'blank')}</p></li>`; }).join('')}</ol></div>`);
  out.push(`<div class="step">${stepHead(3, '함께 이야기하기')}<ol class="qs">${b.share.questions.map((_q, k) => { const [x, path] = t.q(k); return `<li><p class="q"${de(i, path)}>${rich(x, 'blank')}</p>${lines(5)}</li>`; }).join('')}</ol></div>`);
  // 주간 실천 달력: 친구 이름을 적는 실천이면 친구마다 한 줄, 아니면 이번 주 실천 한 줄
  const head = `<tr><th>${b.challenge.kind === 'friends' ? '친구 이름' : '이번 주 실천'}</th>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr>`;
  const row = `<tr><td></td>${DAYS.map(() => '<td></td>').join('')}</tr>`;
  const week = `<table class="friends week">${head}${row.repeat(b.challenge.kind === 'friends' ? 3 : 1)}</table>`;
  out.push(`<div class="step">${stepHead(4, '다음 걸음')}${has(t.challenge[0]) ? `<p${de(i, t.challenge[1])}>${rich(t.challenge[0], 'blank')}</p>` : ''}${b.challenge.kind === 'friends' ? '' : lines(4)}${week}${memoryBox(b, i, de)}<div class="closing">${has(t.commitment[0]) ? `<div class="commit"${de(i, t.commitment[1])}>${rich(t.commitment[0], 'blank')}</div>` : ''}<div class="sign"><span>이름</span><i></i><span>날짜</span><i></i></div></div></div>`);
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

function lectureIntro() {
  return `<section class="front intro">
  <h2 class="toc-title">4주 강의안 쓰는 법</h2>
  <p>12주 공과를 한 주 한 시간씩, 4주(한 달)에 마치도록 묶은 강의안입니다. 특별 수업, 수련회, 짧은 학기처럼 시간이 적을 때 씁니다. 한 주에 묶인 공과의 과는 차례와 주마다 머리에 적혀 있습니다. 진행표의 시간은 처음 정해 본 것이니 반에 맞게 바꿔 쓰세요.</p>
  <p>학생들에게는 공과의 초등용·중고등용 책을 함께 나눠 주면, 강의에서 채운 빈칸과 실천을 그대로 이어 쓸 수 있습니다.</p>
</section>`;
}

function teacherIntro() {
  return `<section class="front intro">
  <h2 class="toc-title">이 공과의 흐름</h2>
  <p>예배 후 공과와 특별 수업 어디서나 쓸 수 있게 만들었습니다. 학생 책은 초등용과 중고등용 두 권이고, 짜임과 쪽이 같아 한 반에서 함께 쓸 수 있습니다. 학생 책에는 빈칸과 쓰는 칸이 있고, 교사용에는 같은 자리에 정답과 진행할 말, 질문마다 예상 답변이 있습니다. 초등용 글이 다른 곳은 「초등」 표시와 함께 적었습니다. 처음 가르치는 분도 교사용을 그대로 읽으며 진행할 수 있습니다.</p>
  <ol class="intro-steps">
    <li><b>01 열기</b><span>마음을 열고 오늘 주제로 들어갑니다.</span></li>
    <li><b>02 말씀</b><span>본문을 함께 읽고, 핵심 문장의 빈칸을 채웁니다.</span></li>
    <li><b>03 함께 이야기하기</b><span>질문으로 자기 삶을 돌아보고 나눕니다.</span></li>
    <li><b>04 다음 걸음</b><span>이번 주에 할 한 가지를 정해 실천 달력에 표시하고, 암송 구절을 외우고, 결단 문장을 함께 읽고 기도합니다.</span></li>
  </ol>
  <p>과마다 끝에 있는 「모멘텀으로 잇기」는 그 과에서 배운 것을 친구 초대로 잇는 안내입니다. 친구 초대 카드는 따로 인쇄해 학생들에게 나눠 주세요.</p>
</section>`;
}

// ── 친구 초대 카드 (A4 한 장에 90×55mm 10장, 앞면 · 뒷면) ───────────
function cardsPages(ed, de) {
  const built = ed.units.map((u, i) => ({ u, i })).filter(x => x.u.body && has(x.u.body.momentum.card_front));
  if (!built.length) return '<section class="sheet empty"><p>아직 엮은 초대 카드가 없어요.</p></section>';
  return built.map(({ u, i }) => {
    const b = u.body;
    const front = `<div class="card front-c"><span class="c-top">${i + 1}과 · ${inline(stripBlanks(b.title))}</span><b${de(i, 'momentum.card_front')}>${rich(b.momentum.card_front, 'plain')}</b><span class="c-foot">WOLKO</span></div>`;
    const back = `<div class="card back-c"><b>같이 갈래요?</b><dl><dt>모임</dt><dd></dd><dt>날짜</dt><dd></dd><dt>곳</dt><dd></dd><dt>초대한 친구</dt><dd></dd></dl><span class="c-foot">워드오브라이프 코리아</span></div>`;
    return `<section class="sheet">${front.repeat(10)}</section><section class="sheet">${back.repeat(10)}</section>`;
  }).join('\n');
}

/**
 * @param {object} project 책
 * @param {'training'|'lesson'} kind
 * @param {string} book leader|participant|teacher|student|cards
 * @param {{ fontCss?: string[], css?: string, editable?: boolean, onlyBuilt?: boolean }} opts
 */
function buildEditionHtml(project, kind, book, { fontCss = [], css = '', editable = false, onlyBuilt = false, coverPhoto = '' } = {}) {
  const ed = project.editions && project.editions[kind];
  if (!ed || !BOOKS[kind].some(([k]) => k === book)) throw new Error('엮은 판이 없어요.');
  const meta = Object.assign({ subtitle: '', originalCredit: 'Word of Life Fellowship', team: '월코 미디어·소스 팀', edition: '' }, project.booklet || {});
  const title = ed.title || meta.title || project.titleKo || project.title;
  const design = D.bookDesign(meta);
  const pal = palette(kind, meta.theme, design);
  const { de } = makeTools(editable, kind, ed);
  let body;
  if (book === 'cards') body = cardsPages(ed, de);
  else {
    const units = ed.units.map((u, i) => {
      if (!u.body) return onlyBuilt ? '' : pending(kind, i, u);
      if (SESSION_LIKE.has(kind)) return trainingUnit(u, i, book, de, kind);
      return book === 'teacher' ? teacherUnit(u, i, de) : studentUnit(u, i, de, book === 'elementary');
    }).join('\n');
    const intro = kind === 'lecture' ? lectureIntro() : kind === 'lesson' && book === 'teacher' ? teacherIntro() : '';
    body = [cover({ kind, book, title, meta, design, count: ed.units.length, photo: coverPhoto }), toc({ kind, ed, project, meta }), intro, units].join('\n');
  }
  const vars = design ? D.designRootCss(design) : `:root{--c1:${pal.c1};--c2:${pal.c2};--c3:${pal.c3};--ink:${pal.ink}}`;
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(stripBlanks(title))} · ${esc(LABEL[kind])}</title>
${fontCss.map(h => `<link rel="stylesheet" href="${esc(h)}">`).join('\n')}
<style>${vars}\n${css}</style></head>
<body class="ed ed-${kind} book-${book}${design ? ` ${D.designClasses(design)}` : ''}">
${body}
</body></html>`;
}

/** 저장할 파일 이름 뒤에 붙일 말 */
const bookFileLabel = (kind, book) => { const name = Object.fromEntries(BOOKS[kind])[book]; return name === LABEL[kind] ? name : `${LABEL[kind]} ${name}`; };

module.exports = { buildEditionHtml, bookFileLabel, palette, rich, PALETTES };
