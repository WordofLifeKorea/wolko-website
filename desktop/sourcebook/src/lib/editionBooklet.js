'use strict';
/**
 * 두 판 책자 HTML — 4×6배판(188×257mm). Electron(Chromium) printToPDF 로 PDF 가 된다.
 *   코어 트레이닝판: leader(강사용 지침서) · participant(참가자 노트)
 *   교회 공과판:     teacher(교사용) · student(학생용) · cards(친구 초대 카드, A4 한 장에 10장)
 * 같은 세션·과 내용에서 빈칸 [[낱말]] 은 강사용·교사용에 정답으로, 참가자·학생용에 빈칸으로 찍힌다.
 * editable 이면 고칠 수 있는 글마다 data-e="세션번호|경로" 를 붙여, 미리보기에서 눌러 고칠 수 있게 한다.
 */
const { inline } = require('./booklet');
const { LABEL, BOOKS, splitBlanks, stripBlanks, describePath, unitName } = require('./editions');
const D = require('./designs');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const two = (n) => String(n).padStart(2, '0');
const has = (s) => !!String(s || '').trim();

/**
 * 공과판 색은 책 테마를 따라 바뀐다. 트레이닝판은 월코 교사 교육 자료의 청록·노랑·크림.
 * 「디자인 만들기」로 고른 디자인(design)이 있으면 두 판 모두 그 색을 쓴다.
 */
const PALETTES = {
  training: { c1: '#0F4C5C', c2: '#F2B134', c3: '#FBF6EA', ink: '#1d2b30' },
  wave: { c1: '#1E5AA8', c2: '#F5B83D', c3: '#EEF4FB', ink: '#1b2633' },
  dawn: { c1: '#86384A', c2: '#F2A65A', c3: '#FBF1EE', ink: '#2b1f22' },
  field: { c1: '#3D6838', c2: '#E3B43F', c3: '#F1F5EC', ink: '#1f2a1d' },
  ink: { c1: '#26333B', c2: '#D2463C', c3: '#F4F3EF', ink: '#1c2226' },
};
function palette(kind, theme, design) {
  if (design) { const c = design.colors; return { c1: c.main, c2: c.accent, c3: c.paper, ink: c.ink }; }
  if (kind === 'training') return PALETTES.training;
  return PALETTES[theme] && theme !== 'training' ? PALETTES[theme] : PALETTES.wave;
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
function cover({ kind, book, title, meta, design }) {
  const bookName = Object.fromEntries(BOOKS[kind])[book];
  const series = kind === 'training' ? 'WOLKO CORE TRAINING' : 'WOLKO 교회 공과';
  const learner = book === 'participant' || book === 'student';
  return `<section class="cover ${learner ? 'cover-light' : 'cover-dark'}">${design ? D.MOTIF_HTML : ''}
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
    if (kind === 'training') { const m = num(u.body && u.body.minutes) || num(u.plan && u.plan.minutes); return `<li><span class="num">SESSION ${two(i + 1)}</span><span class="t">${inline(t)}</span><span class="m">${m ? `${m}분` : ''}</span></li>`; }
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

const pending = (kind, i, u) => `<section class="unit unit-pending" data-u="${i}"><header class="u-head"><span class="u-no">${kind === 'training' ? `SESSION ${two(i + 1)}` : `${i + 1}과`}</span><h2>${inline(stripBlanks(u.plan.title))}</h2></header>
  <p class="pending-note">${u.status === 'failed' ? `엮지 못했어요: ${esc(u.error || '')}` : '아직 엮지 않았어요. 「엮기」를 누르면 Claude가 이 자리를 채워요.'}</p></section>`;

// ── 코어 트레이닝판 ────────────────────────────────────────
function trainingUnit(u, i, book, de) {
  const b = u.body;
  const leader = book === 'leader';
  const mode = leader ? 'answer' : 'blank';
  const out = [];
  out.push(`<header class="u-head"><span class="u-no">SESSION ${two(i + 1)}</span>${leader && num(b.minutes) ? `<span class="u-min">${num(b.minutes)}분</span>` : ''}<h2${de(i, 'title')}>${rich(b.title, 'plain')}</h2></header>`);
  if (leader && has(b.goal)) out.push(`<div class="goalbox"><span class="lb">세션 목표</span><p${de(i, 'goal')}>${rich(b.goal, 'plain')}</p></div>`);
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
      if (leader) out.push(`<div class="activity"><span class="lb">활동</span><p${de(i, path)}>${rich(p.text, 'plain')}</p>${has(p.participant) ? `<p class="pnote"><b>참가자 노트</b> <span${de(i, `parts.${k}.participant`)}>${rich(p.participant, 'answer')}</span></p>` : ''}</div>`);
      else if (has(p.participant)) out.push(`<div class="activity"><span class="lb">활동</span><p${de(i, `parts.${k}.participant`)}>${rich(p.participant, 'blank')}</p>${lines(3)}</div>`);
    } else if (p.kind === 'tip') { if (leader) out.push(`<aside class="tip"><span class="lb">강사 도움말</span><p${de(i, path)}>${rich(p.text, 'plain')}</p></aside>`); }
  });
  if (!leader) out.push(`<div class="memo-box"><span class="lb">메모</span>${lines(4)}</div>`);
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

// ── 교회 공과판 ────────────────────────────────────────────
const STEPS = [['open', '열기'], ['word', '말씀'], ['share', '나누기'], ['challenge', '도전'], ['close', '마무리']];
const DEFAULT_MIN = { open: 7, word: 15, share: 10, challenge: 8, close: 5 };
const stepHead = (n, name, min) => `<h3 class="step-h"><span class="n">${two(n)}</span>${name}${min ? `<span class="m">${min}분</span>` : ''}</h3>`;
const minOf = (b, k) => num(b[k] && b[k].minutes) || DEFAULT_MIN[k];

function lessonHead(b, i, de) {
  return `<header class="u-head"><span class="u-no">${i + 1}과</span>${has(b.step_label) ? `<span class="u-step"${de(i, 'step_label')}>${rich(b.step_label, 'plain')}</span>` : ''}<h2${de(i, 'title')}>${rich(b.title, 'plain')}</h2></header>`;
}

function teacherUnit(u, i, de) {
  const b = u.body;
  const out = [lessonHead(b, i, de)];
  const facts = [
    ['목표', has(b.goal) ? `<span${de(i, 'goal')}>${rich(b.goal, 'plain')}</span>` : ''],
    ['본문', has(b.passage.ref) ? `<span${de(i, 'passage.ref')}>${esc(b.passage.ref)}</span>` : ''],
    ['암송', has(b.memory.ref) ? `<span${de(i, 'memory.ref')}>${esc(b.memory.ref)}</span>` : ''],
    ['준비물', b.materials.length ? b.materials.map((m, k) => `<span${de(i, `materials.${k}`)}>${rich(m, 'plain')}</span>`).join(', ') : ''],
  ].filter(([, v]) => v);
  out.push(`<table class="facts">${facts.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`);
  if (has(b.devotion)) out.push(`<div class="devotion"><span class="lb">교사 묵상</span><p${de(i, 'devotion')}>${rich(b.devotion, 'plain')}</p></div>`);
  out.push(`<div class="flow">${STEPS.map(([k, name], n) => `<span><b>${two(n + 1)}</b>${name}<i>${minOf(b, k)}분</i></span>`).join('')}</div>`);
  // 01 열기
  out.push(`<div class="step">${stepHead(1, '열기', minOf(b, 'open'))}${has(b.open.student) ? `<div class="for-student"><span class="lb">학생용</span><p${de(i, 'open.student')}>${rich(b.open.student, 'answer')}</p></div>` : ''}${has(b.open.teacher) ? `<p class="guide"${de(i, 'open.teacher')}>${rich(b.open.teacher, 'plain')}</p>` : ''}</div>`);
  // 02 말씀
  out.push(`<div class="step">${stepHead(2, '말씀', minOf(b, 'word'))}${scripture(b.passage, i, 'passage', de)}${has(b.word.teacher) ? `<p class="guide"${de(i, 'word.teacher')}>${rich(b.word.teacher, 'plain')}</p>` : ''}
    <ol class="points">${b.word.points.map((p, k) => `<li><p${de(i, `word.points.${k}.text`)}>${rich(p.text, 'answer')}</p>${has(p.teacher_note) ? `<p class="tnote"${de(i, `word.points.${k}.teacher_note`)}>${rich(p.teacher_note, 'plain')}</p>` : ''}</li>`).join('')}</ol></div>`);
  // 03 나누기
  out.push(`<div class="step">${stepHead(3, '나누기', minOf(b, 'share'))}<ol class="qs">${b.share.questions.map((q, k) => `<li><p class="q"${de(i, `share.questions.${k}.q`)}>${rich(q.q, 'answer')}</p>${has(q.help) ? `<p class="tnote"${de(i, `share.questions.${k}.help`)}>${rich(q.help, 'plain')}</p>` : ''}</li>`).join('')}</ol></div>`);
  // 04 도전
  out.push(`<div class="step">${stepHead(4, '도전', minOf(b, 'challenge'))}${has(b.challenge.student) ? `<div class="for-student"><span class="lb">학생용</span><p${de(i, 'challenge.student')}>${rich(b.challenge.student, 'answer')}</p></div>` : ''}${has(b.challenge.teacher) ? `<p class="guide"${de(i, 'challenge.teacher')}>${rich(b.challenge.teacher, 'plain')}</p>` : ''}</div>`);
  // 05 마무리
  out.push(`<div class="step">${stepHead(5, '마무리', minOf(b, 'close'))}${has(b.close.commitment) ? `<div class="commit"${de(i, 'close.commitment')}>${rich(b.close.commitment, 'answer')}</div>` : ''}${has(b.close.teacher) ? `<p class="guide"${de(i, 'close.teacher')}>${rich(b.close.teacher, 'plain')}</p>` : ''}</div>`);
  if (has(b.momentum.teacher) || has(b.momentum.card_front)) {
    out.push(`<div class="momentum"><span class="lb">모멘텀으로 잇기</span>${has(b.momentum.teacher) ? `<p${de(i, 'momentum.teacher')}>${rich(b.momentum.teacher, 'plain')}</p>` : ''}${has(b.momentum.card_front) ? `<div class="mini-card"><small>초대 카드 앞면</small><b${de(i, 'momentum.card_front')}>${rich(b.momentum.card_front, 'plain')}</b></div>` : ''}</div>`);
  }
  if (has(b.short_version)) out.push(`<p class="short"><b>30분 반일 때</b> <span${de(i, 'short_version')}>${rich(b.short_version, 'plain')}</span></p>`);
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
function studentUnit(u, i, de) {
  const b = u.body;
  const out = [lessonHead(b, i, de)];
  if (has(b.memory.text) || has(b.memory.ref)) out.push(`<div class="memory"><span class="lb">이번 주 암송</span>${has(b.memory.text) ? `<p${de(i, 'memory.text')}>${rich(b.memory.text, 'plain')}</p>` : ''}${has(b.memory.ref) ? `<cite${de(i, 'memory.ref')}>${esc(b.memory.ref)}</cite>` : ''}</div>`);
  out.push(`<div class="step">${stepHead(1, '열기')}${has(b.open.student) ? `<p${de(i, 'open.student')}>${rich(b.open.student, 'blank')}</p>` : ''}${lines(3)}</div>`);
  out.push(`<div class="step">${stepHead(2, '말씀')}${scripture(b.passage, i, 'passage', de)}<ol class="points">${b.word.points.map((p, k) => `<li><p${de(i, `word.points.${k}.text`)}>${rich(p.text, 'blank')}</p></li>`).join('')}</ol></div>`);
  out.push(`<div class="step">${stepHead(3, '나누기')}<ol class="qs">${b.share.questions.map((q, k) => `<li><p class="q"${de(i, `share.questions.${k}.q`)}>${rich(q.q, 'blank')}</p>${lines(3)}</li>`).join('')}</ol></div>`);
  const row = `<tr><td></td>${DAYS.map(() => '<td></td>').join('')}</tr>`;
  const friends = `<table class="friends"><tr><th>친구 이름</th>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr>${row.repeat(3)}</table>`;
  out.push(`<div class="step">${stepHead(4, '도전')}${has(b.challenge.student) ? `<p${de(i, 'challenge.student')}>${rich(b.challenge.student, 'blank')}</p>` : ''}${b.challenge.kind === 'friends' ? friends : lines(4)}</div>`);
  out.push(`<div class="step">${stepHead(5, '마무리')}<div class="closing">${has(b.close.commitment) ? `<div class="commit"${de(i, 'close.commitment')}>${rich(b.close.commitment, 'blank')}</div>` : ''}<div class="sign"><span>이름</span><i></i><span>날짜</span><i></i></div></div></div>`);
  return `<section class="unit" data-u="${i}">${out.join('\n')}</section>`;
}

function teacherIntro() {
  return `<section class="front intro">
  <h2 class="toc-title">이 공과의 흐름</h2>
  <p>한 과는 주일 분반 45분에 맞췄습니다. 학생용에는 빈칸과 쓰는 칸이 있고, 교사용에는 같은 자리에 정답과 진행 방법이 있습니다.</p>
  <ol class="intro-steps">
    <li><b>01 열기</b><span>마음을 열고 오늘 주제로 들어갑니다.</span></li>
    <li><b>02 말씀</b><span>본문을 함께 읽고, 핵심 문장의 빈칸을 채웁니다.</span></li>
    <li><b>03 나누기</b><span>질문으로 자기 삶을 돌아보고 나눕니다.</span></li>
    <li><b>04 도전</b><span>이번 주에 할 한 가지를 정합니다.</span></li>
    <li><b>05 마무리</b><span>결단 문장을 함께 읽고 기도합니다.</span></li>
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
function buildEditionHtml(project, kind, book, { fontCss = [], css = '', editable = false, onlyBuilt = false } = {}) {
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
      if (kind === 'training') return trainingUnit(u, i, book, de);
      return book === 'teacher' ? teacherUnit(u, i, de) : studentUnit(u, i, de);
    }).join('\n');
    body = [cover({ kind, book, title, meta, design }), toc({ kind, ed, project, meta }), book === 'teacher' ? teacherIntro() : '', units].join('\n');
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
const bookFileLabel = (kind, book) => `${LABEL[kind]} ${Object.fromEntries(BOOKS[kind])[book]}`;

module.exports = { buildEditionHtml, bookFileLabel, palette, rich, PALETTES };
