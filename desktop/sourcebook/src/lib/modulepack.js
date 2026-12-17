'use strict';
/**
 * 모듈 넣기 — Word of Life 본부에서 통째로 받은 모듈(폴더나 zip)을 살펴 책 한 권(프로젝트)으로 만든다.
 *
 * 본부 모듈 묶음은 보통 이렇게 온다 (예: Accelerate):
 *   3EN2402-00 - Accelerate-Art (2x3).jpg, …-Banner.jpg, …-Lessons.pdf(과 전체를 합친 PDF), …-Poster.pdf
 *   Accelerate Your Story/3EN2402-01L  - …-Lesson.docx / .pdf          교사용 대본
 *                         3EN2402-01LG - …-Leaders Guide.docx / .pdf   소그룹 인도 가이드 (질문과 예상 답변)
 *                         3EN2402-01SN - …-Student Notes.docx / .pdf   학생 노트 (빈칸)
 *                         3EN2402-01PC - …-Parent Connection.docx      부모님 편지
 *                         3EN2402-01PP - …-PowerPoint.pptx             화면용 (책에 넣지 않음)
 * 파일 이름의 코드(3EN2402-01LG = 모듈 3EN2402, 1과, 인도 가이드)를 먼저 보고, 코드가 없으면 이름 속 낱말과 폴더로 가린다.
 * 같은 문서가 Word 와 PDF 로 둘 다 있으면 Word 를 읽는다 (인쇄용 PDF 는 두 단·머리글이 섞여 깨지기 쉽다).
 */
const fs = require('fs');
const path = require('path');

const DOC_EXT = ['.docx', '.md', '.txt', '.pdf'];
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
/** 책에 넣는 문서의 쓰임 (이 차례로 책에 놓는다) */
const ROLES = ['lesson', 'leader', 'student', 'parent'];
const ROLE_LABEL = { lesson: '교사용 대본', leader: '소그룹 인도 가이드', student: '학생 노트', parent: '부모님 편지', slides: 'PPT', art: '그림', poster: '포스터', overview: '모듈 전체 PDF', other: '그 밖의 파일' };
const CODE_ROLE = { L: 'lesson', LG: 'leader', SN: 'student', PC: 'parent', PP: 'slides', WS: 'student' };
const CODE_RE = /(\d[A-Z]{2}\d{4})-(\d{2})([A-Z]{0,3})(?![A-Za-z])/;

const norm = (s) => String(s || '').normalize('NFC');
/** 맥에서 묶은 zip 의 덤 파일, 숨은 파일 */
const junk = (rel) => rel.split(/[\\/]/).some(p => p === '__MACOSX' || p.startsWith('._') || p === '.DS_Store' || p === 'Thumbs.db' || p.startsWith('~$'));

/** 파일 하나의 쓰임·과 번호·모듈 코드 */
function classify(rel) {
  rel = norm(rel);
  const name = path.basename(rel);
  const ext = path.extname(name).toLowerCase();
  const stem = name.slice(0, name.length - ext.length);
  const low = stem.toLowerCase();
  const m = CODE_RE.exec(stem);
  let role = null;
  let no = null;
  if (m) {
    no = +m[2] || 0;
    if (m[3] && CODE_ROLE[m[3]]) role = CODE_ROLE[m[3]];
  }
  if (IMAGE_EXT.includes(ext)) role = 'art';
  else if (ext === '.pptx' || ext === '.ppt' || ext === '.key') role = 'slides';
  else if (!role) {
    if (/poster/.test(low)) role = 'poster';
    else if (/leader'?s?\s*guide|leader/.test(low)) role = 'leader';
    else if (/student\s*notes?|student\s*sheet|worksheet/.test(low)) role = 'student';
    else if (/parent/.test(low)) role = 'parent';
    else if (/power\s*point|slides?/.test(low)) role = 'slides';
    else if (/lessons\b/.test(low) && no === 0) role = 'overview';
    else if (/lesson|teacher/.test(low)) role = 'lesson';
    else if (m && no === 0 && DOC_EXT.includes(ext)) role = /lessons/.test(low) ? 'overview' : 'other';
  }
  if (!role) role = DOC_EXT.includes(ext) ? 'lesson' : 'other';
  // 코드가 없으면 「Lesson 3」, 「3과」, 「03 - 」 같은 번호를 이름이나 폴더에서 찾는다
  if (no == null) {
    const hay = norm(rel).split(/[\\/]/).reverse();
    for (const part of hay) {
      const n = /(?:lesson|session|week|chapter)\s*(\d{1,2})\b/i.exec(part) || /(\d{1,2})\s*과/.exec(part) || /^(\d{1,2})(?:[\s._-]|$)/.exec(part);
      if (n) { no = +n[1]; break; }
    }
  }
  return { rel, name, ext, stem, role, no, code: m ? m[1] : '' };
}

/** 「3EN2402-01LG - Accelerate Your Story-Leaders Guide」 → 「Accelerate Your Story」 */
function cleanTitle(stem) {
  let t = norm(stem).replace(CODE_RE, '').replace(/^[\s\-–—_.]+/, '');
  t = t.replace(/[\s\-–—_]*(lesson|leaders?'?\s*guide|leader|student\s*notes?|parent\s*connection|power\s*point|lessons|art|banner|poster|worksheet)(\s*\([^)]*\))?(\s*\(\d+\))?\s*$/i, '');
  return t.replace(/[\s\-–—_]+$/, '').trim();
}

/** 두 이름의 앞부분에 같은 낱말들 (모듈 이름 찾기) */
function commonWords(titles) {
  if (!titles.length) return '';
  const split = titles.map(t => t.split(/\s+/));
  const out = [];
  for (let i = 0; i < split[0].length; i++) {
    const w = split[0][i];
    if (split.every(s => s[i] && s[i].toLowerCase() === w.toLowerCase())) out.push(w); else break;
  }
  return out.join(' ');
}

const RANK = { '.docx': 0, '.md': 1, '.txt': 1, '.pdf': 2 };
/**
 * 한 모듈의 파일 목록 → 과마다 쓸 문서
 * @param {{rel:string, abs:string, size?:number}[]} files
 * @param {string} fallbackName 폴더나 zip 이름
 */
function analyzeModule(files, fallbackName = '') {
  const items = files.filter(f => !junk(f.rel)).map(f => ({ ...classify(f.rel), abs: f.abs, size: f.size || 0 }));
  const code = (items.find(i => i.code) || {}).code || '';
  // 코드가 없는 과 문서는 폴더마다 한 과로 본다 (폴더 이름 차례대로)
  const docs = items.filter(i => i.abs && ROLES.includes(i.role) && DOC_EXT.includes(i.ext));
  const folderOf = (i) => path.dirname(i.rel);
  if (docs.some(d => d.no == null)) {
    const folders = [...new Set(docs.map(folderOf))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const many = folders.length > 1;
    for (const d of docs) if (d.no == null) d.no = many ? folders.indexOf(folderOf(d)) + 1 : 1;
  }
  const byNo = new Map();
  for (const d of docs) {
    if (!d.no) continue; // 00 번(모듈 전체) 문서는 과 문서가 없을 때만 쓴다
    if (!byNo.has(d.no)) byNo.set(d.no, { no: d.no, title: '', docs: {}, also: [] });
    const lesson = byNo.get(d.no);
    const cur = lesson.docs[d.role];
    if (!cur || RANK[d.ext] < RANK[cur.ext] || (RANK[d.ext] === RANK[cur.ext] && d.size > cur.size)) {
      if (cur) lesson.also.push(cur);
      lesson.docs[d.role] = d;
    } else lesson.also.push(d);
  }
  const lessons = [...byNo.values()].sort((a, b) => a.no - b.no);
  for (const l of lessons) {
    const from = l.docs.lesson || l.docs.leader || l.docs.student || l.docs.parent;
    const dir = path.basename(path.dirname(from.rel));
    l.title = cleanTitle(from.stem) || (dir && dir !== '.' ? dir : `${l.no}과`);
  }
  // 과 문서가 없으면 모듈 전체 PDF·문서 하나를 한 과로
  if (!lessons.length) {
    const whole = items.filter(i => i.abs && DOC_EXT.includes(i.ext) && (i.role === 'overview' || i.role === 'other' || ROLES.includes(i.role)))
      .sort((a, b) => RANK[a.ext] - RANK[b.ext] || b.size - a.size)[0];
    if (whole) lessons.push({ no: 1, title: cleanTitle(whole.stem) || fallbackName, docs: { lesson: whole }, also: [], whole: true });
  }
  const used = new Set(lessons.flatMap(l => Object.values(l.docs).map(d => d.rel)));
  const art = items.filter(i => i.role === 'art').sort((a, b) => artRank(a) - artRank(b) || b.size - a.size);
  const skipped = items.filter(i => !used.has(i.rel) && i.role !== 'art');
  // 모듈 이름: 00 번 파일 이름 → 과 제목들의 앞 낱말 → 폴더·zip 이름
  const zero = items.find(i => i.code && i.no === 0 && cleanTitle(i.stem));
  const shared = commonWords(lessons.map(l => l.title));
  const title = (zero && cleanTitle(zero.stem)) || (lessons.length > 1 && shared) || norm(fallbackName).replace(/\.zip$/i, '').trim() || (lessons[0] && lessons[0].title) || '모듈';
  return { code, title, lessons, art, skipped };
}
/** 표지에 쓸 그림 차례: 세로 그림(2x3) → 그림(Art) → 배너 */
const artRank = (i) => (/2\s*x\s*3/i.test(i.stem) ? 0 : /\bart\b/i.test(i.stem) ? 1 : /banner/i.test(i.stem) ? 3 : 2);

/** 한 번에 넣은 파일들을 모듈 코드로 나눈다 (부모 폴더 하나에 여러 모듈이 들어 있어도 따로 만든다) */
function groupModules(files, fallbackName = '') {
  const kept = files.filter(f => !junk(f.rel));
  const codes = new Map();
  for (const f of kept) {
    const c = classify(f.rel).code;
    if (c) { if (!codes.has(c)) codes.set(c, []); codes.get(c).push(f); }
  }
  if (codes.size <= 1) return [{ name: fallbackName, files: kept }];
  // 코드 없는 파일은 같은 폴더에 있는 코드의 모듈로
  const groups = [...codes].map(([c, fs_]) => ({ code: c, name: '', files: fs_ }));
  for (const f of kept) {
    if (classify(f.rel).code) continue;
    const dir = path.dirname(f.rel);
    const g = groups.find(x => x.files.some(o => path.dirname(o.rel) === dir));
    if (g) g.files.push(f);
  }
  for (const g of groups) {
    const tops = [...new Set(g.files.map(f => f.rel.split(/[\\/]/)[0]))];
    g.name = tops.length === 1 && g.files.some(f => f.rel.includes('/')) ? tops[0] : fallbackName;
  }
  return groups;
}

/** 폴더 안 파일 모두 (숨은 파일·덤 파일은 뺀다). 너무 많으면 멈춘다 */
function walkDir(root, limit = 3000) {
  const out = [];
  const go = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= limit) return;
      if (ent.name.startsWith('.')) continue;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) go(abs);
      else if (ent.isFile()) out.push({ rel: path.relative(root, abs).split(path.sep).join('/'), abs, size: fs.statSync(abs).size });
    }
  };
  go(root);
  return out;
}

// 책에 넣을 수 있는 파일만 zip 에서 꺼낸다 (PPT·영상처럼 큰 파일은 목록에만 둔다)
const EXTRACT_EXT = new Set([...DOC_EXT, ...IMAGE_EXT, '.zip']);
const MAX_ENTRY = 200 * 1024 * 1024;
const MAX_TOTAL = 800 * 1024 * 1024;
/**
 * zip 을 dest 에 풀고 [{ rel, abs, size }] 를 돌려준다. zip 안 zip 도 한 번 더 푼다.
 * 경로가 dest 밖으로 나가는 항목(../), 너무 큰 항목은 건너뛴다.
 */
const MAX_ZIP = 1900 * 1024 * 1024; // zip 은 통째로 읽어 푼다 (Node 가 한 번에 읽을 수 있는 2GB 안쪽)
async function unzipTo(zipFile, dest, { depth = 0, prefix = '', budget = { total: 0 } } = {}) {
  const JSZip = require('jszip');
  if (fs.statSync(zipFile).size > MAX_ZIP) throw new Error('zip 이 너무 커서(2GB 가까이) 바로 풀 수 없어요. zip 을 먼저 풀어 그 폴더를 넣어 주세요.');
  const zip = await JSZip.loadAsync(fs.readFileSync(zipFile));
  const out = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const rel = norm(entry.name).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || junk(rel)) continue;
    const ext = path.extname(rel).toLowerCase();
    const size = (entry._data && entry._data.uncompressedSize) || 0;
    const full = prefix + rel;
    if (!EXTRACT_EXT.has(ext) || size > MAX_ENTRY) { out.push({ rel: full, abs: '', size }); continue; }
    const abs = path.resolve(dest, prefix, rel);
    if (!abs.startsWith(path.resolve(dest) + path.sep)) continue;
    const data = await entry.async('nodebuffer');
    if (data.length > MAX_ENTRY) { out.push({ rel: full, abs: '', size: data.length }); continue; }
    budget.total += data.length;
    if (budget.total > MAX_TOTAL) throw new Error('zip 이 너무 커요 (책에 쓸 파일만 800MB 넘음). zip 을 먼저 풀어 필요한 폴더만 넣어 주세요.');
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, data);
    if (ext === '.zip') {
      if (depth < 1) out.push(...await unzipTo(abs, dest, { depth: depth + 1, prefix: `${prefix}${rel.replace(/\.zip$/i, '')}/`, budget }));
      continue;
    }
    out.push({ rel: full, abs, size: data.length });
  }
  return out;
}

/** 넣은 경로 하나(폴더나 zip) → 모듈 묶음들 [{ name, files }] */
async function scanSource(src, tmpDir) {
  const base = norm(path.basename(src));
  const st = fs.statSync(src);
  let files;
  if (st.isDirectory()) files = walkDir(src);
  else if (path.extname(src).toLowerCase() === '.zip') {
    const dest = fs.mkdtempSync(path.join(tmpDir, 'zip-'));
    files = await unzipTo(src, dest);
  } else throw new Error('폴더나 zip 파일만 모듈로 넣을 수 있어요.');
  // zip 하나에 폴더 하나만 있으면 그 폴더 이름이 모듈 이름에 가깝다
  const tops = [...new Set(files.filter(f => !junk(f.rel)).map(f => f.rel.split('/')[0]))];
  const name = tops.length === 1 && files.every(f => f.rel.includes('/')) ? tops[0] : base.replace(/\.zip$/i, '');
  return groupModules(files, name);
}

// ── 책으로 합치기 ─────────────────────────────────────────
const REF_ONLY = /^(?:[1-3]\s?)?[A-Z][a-z]+\.?(?:\s(?:of\s)?[A-Z][a-z]+)?\s+\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?(?:,\s?\d{1,3}(?:[-–]\d{1,3})?)*\s*(?:\(?[A-Z]{2,5}\)?)?$/;
/**
 * 본부 교사용 대본 첫 쪽은 왼쪽 칸 이름(Scope and Sequence, Lesson Objective, Sticky Statement, Key Verse, Checklist)이
 * 그림 상자라 Word 글에 없다. 차례가 틀과 맞으면(넷째 문단이 장절만 있는 줄) 이름을 앞에 붙여 번역·엮기가 알아보게 한다.
 */
function labelLessonFront(blocks) {
  const first = blocks.findIndex(b => /^h[1-6]$/.test(b.tag));
  const front = (first < 0 ? blocks : blocks.slice(0, first));
  const ps = front.filter(b => b.tag === 'p');
  if (ps.length < 4 || !REF_ONLY.test(ps[3].text.replace(/\*+/g, '').trim())) return blocks;
  const labels = ['Scope and Sequence', 'Lesson Objective', 'Sticky Statement', 'Key Verse'];
  labels.forEach((l, i) => { ps[i].text = `**${l}:** ${ps[i].text.replace(/^\*\*(.*)\*\*$/, '$1')}`; });
  const li = front.findIndex(b => b.tag === 'li');
  if (li >= 0) blocks.splice(li, 0, { tag: 'h3', text: 'Checklist (준비물)' });
  return blocks;
}

/**
 * 과마다 읽은 문서를 책 한 권의 장으로 합친다.
 * @param {{ no, title, role, doc: { docTitle, sections } }[]} parts  organize() 결과를 과·쓰임 차례대로
 * 장 이름은 「1과 · 교사용 대본 · HOOK」 꼴, 문단 id 는 새로 매긴다.
 */
function mergeSections(parts) {
  const sections = [];
  for (const part of parts) {
    const head = `${part.no}과 · ${ROLE_LABEL[part.role] || part.role}`;
    part.doc.sections.forEach((s, i) => {
      const id = `s${sections.length + 1}`;
      // 첫 제목 앞 글(제목 없이 시작한 장)은 과 제목으로 부른다
      const untitled = i === 0 && !(s.blocks[0] && s.blocks[0].type === 'heading');
      const title = untitled || !s.title ? `${head} · ${part.title}` : `${head} · ${s.title}`;
      sections.push({ id, title, lesson: part.no, role: part.role, blocks: s.blocks.map((b, k) => ({ ...b, id: `${id}-b${k + 1}` })) });
    });
  }
  return sections;
}

/**
 * 모듈 하나를 읽어 책 본문 재료로 { sections, images, failed[] } — 과마다 교사용 대본 → 인도 가이드 → 학생 노트 → 부모님 편지 차례.
 * 읽지 못한 문서는 failed 에 적고 나머지로 만든다.
 */
async function readModule(mod) {
  const { parseFile } = require('./parse');
  const { organize } = require('./organize');
  const parts = [];
  const failed = [];
  let images = 0;
  for (const l of mod.lessons) {
    for (const role of ROLES) {
      const d = l.docs[role];
      if (!d) continue;
      try {
        const r = await parseFile(d.abs, { blankTabs: role === 'student' ? 'all' : 'loose' });
        if (r.scanned || !r.blocks.length) { failed.push(`${d.name}: 글자를 찾지 못함`); continue; }
        images += r.images || 0;
        const blocks = role === 'lesson' ? labelLessonFront(r.blocks) : r.blocks;
        parts.push({ no: l.no, title: l.title, role, doc: organize(blocks, l.title) });
      } catch (e) { failed.push(`${d.name}: ${e.message}`); }
    }
  }
  return { sections: mergeSections(parts), images, failed };
}

/**
 * 번역을 마친 책이 서버 한도(약 1.8MB)를 넘지 않도록, 원문 크기로 번역 뒤 크기를 어림해 넘칠 것 같으면
 * 덜 필요한 문서부터 뺀다: 부모님 편지 → 소그룹 인도 가이드(질문은 교사용 대본 끝에도 있다). 뺀 쓰임을 돌려준다.
 * 어림: 영어 원문 JSON 한 바이트에 한국어 번역·상태·두 판이 붙어 약 2.6배
 */
const BOOK_BUDGET = 1_400_000;
function fitBook(sections, budget = BOOK_BUDGET) {
  const dropped = [];
  const est = (list) => Buffer.byteLength(JSON.stringify(list)) * 2.6;
  let list = sections;
  for (const role of ['parent', 'leader']) {
    if (est(list) <= budget) break;
    if (!list.some(s => s.role === role)) continue;
    list = list.filter(s => s.role !== role);
    dropped.push(role);
  }
  return { sections: list, dropped, tooBig: est(list) > budget };
}

/** 책 전체 지시 (번역과 두 판 엮기에 함께 간다 — 편집 화면 「책 전체 지시」 칸에서 고칠 수 있다) */
/** 모듈 하나로 만드는 교회 공과판의 과 수 (사용자 결정 2026-12-17: 어떤 모듈이든 12주) */
const LESSON_TARGET = 12;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
/**
 * 원문 과(장) n개 → 공과 12과. 과마다 { chapters: [원문 과 순번(0부터)], part, parts }.
 * 원문이 12과보다 적으면 원문 과 하나를 여러 과로 나누고(4과면 과마다 3과), 많으면 이웃한 원문 과를 묶는다.
 */
function lessonMap(n, total = LESSON_TARGET) {
  if (!n) return [];
  const out = [];
  for (let j = 0; j < total; j++) {
    if (n < total) out.push({ chapters: [Math.floor((j * n) / total)] });
    else out.push({ chapters: range(Math.floor((j * n) / total), Math.floor(((j + 1) * n) / total) - 1) });
  }
  for (const m of out) {
    const same = m.chapters.length === 1 ? out.filter(x => x.chapters.length === 1 && x.chapters[0] === m.chapters[0]) : [m];
    m.parts = same.length;
    m.part = same.indexOf(m) + 1;
  }
  return out;
}
const PART_TEXT = {
  2: ['여는 이야기와 본론(말씀·강의 내용)', '적용(삶에 잇기·결단·다음 걸음)과 소그룹 질문·학생 노트 활동'],
  3: ['여는 이야기(Hook)와 본론 첫 대목', '본론의 나머지 대목', '적용(Connection·Choice·Next Steps)과 소그룹 질문·학생 노트 활동'],
};
const lessonTitle = (lessons, c) => cleanTitle((lessons[c] && lessons[c].title) || '') || `${c + 1}과`;
/** 공과 한 과가 원문의 어디를 다루는지 (나누기·한 과 쓰기에 알린다) */
function partHint(m, lessons) {
  const c = m.chapters;
  if (c.length > 1) return `원문 ${c[0] + 1}~${c[c.length - 1] + 1}과(${c.map(x => `「${lessonTitle(lessons, x)}」`).join(', ')})를 한 과로 묶는다.`;
  const head = `원문 ${c[0] + 1}과 「${lessonTitle(lessons, c[0])}」`;
  if (m.parts === 1) return `${head} 전체를 한 과로.`;
  const what = (PART_TEXT[m.parts] || [])[m.part - 1] || `원문 차례를 ${m.parts}부분으로 나눈 ${m.part}번째 부분`;
  return `${head}을 ${m.parts}과로 나눈 ${m.part}번째 과: ${what}. 같은 원문 과의 다른 과와 내용이 겹치지 않게.`;
}
/** 나누기 지시에 넣을 12과 짜임 (원문 과마다 한 줄) */
function planLines(mod) {
  const lessons = mod.lessons || [];
  const map = lessonMap(lessons.length);
  const lines = [];
  for (let j = 0; j < map.length;) {
    const m = map[j];
    let k = j;
    while (k + 1 < map.length && m.chapters.length === 1 && map[k + 1].chapters.length === 1 && map[k + 1].chapters[0] === m.chapters[0]) k++;
    const span = k > j ? `${j + 1}~${k + 1}과` : `${j + 1}과`;
    const c = m.chapters;
    const from = c.length > 1 ? `원문 ${c[0] + 1}~${c[c.length - 1] + 1}과` : `원문 ${c[0] + 1}과 「${lessonTitle(lessons, c[0])}」`;
    const how = m.parts === 3 ? ' (여는 이야기·본론 첫 대목 / 본론 나머지 / 적용·결단·소그룹)' : m.parts === 2 ? ' (여는 이야기·본론 / 적용·결단·소그룹)' : m.parts > 3 ? ` (원문 차례대로 ${m.parts}부분)` : '';
    lines.push(`- 공과 ${span}: ${from}${how}`);
    j = k + 1;
  }
  return lines;
}

function instructionFor(mod) {
  const n = mod.lessons.length;
  const roles = ROLES.filter(r => mod.lessons.some(l => l.docs[r]));
  let map = planLines(mod);
  if (map.join('\n').length > 900) map = [...map.slice(0, 10), `- (나머지도 원문 차례대로 ${LESSON_TARGET}과에 고르게)`];
  const lines = [
    `이 책은 Word of Life 본부 모듈 「${mod.title}」(원문 ${n}과)를 통째로 옮긴 것이다. 장 이름 앞의 「n과 · 쓰임」은 원문의 과 번호와 문서다(이 책의 공과 번호와 다르다).`,
    `교회 공과판은 원문 ${n}과를 공과 ${LESSON_TARGET}과(12주)로 만든다. ${LESSON_TARGET}과보다 줄이지 말고, 원문 차례를 지켜 이렇게 나눈다:`,
    ...map,
    '나눈 과마다 그 부분을 중심으로 쓰고, 같은 원문 과의 다른 과와 겹치지 않게 한다. 코어 트레이닝판은 원문 과마다 세션 하나로 둔다.',
    `원문은 과마다 ${roles.map(r => ROLE_LABEL[r]).join(', ')}이(가) 있다.`,
  ];
  if (roles.includes('lesson')) lines.push('교사용 대본이 그 과의 중심이다. 대본 안 굵은 낱말은 학생 노트 빈칸의 정답이므로 [[빈칸]] 으로 살린다. 「Sticky Statement」는 그 과의 기억할 한 문장, 「Key Verse」는 암송 구절이다.');
  if (roles.includes('leader')) lines.push('소그룹 인도 가이드의 질문 뒤 괄호 설명은 질문별 예상 답변과 막힐 때 안내(help)로 살린다.');
  if (roles.includes('parent')) lines.push('부모님 편지는 가정과 잇는 참고 글이다. 책에 따로 넣지 않아도 되며, 과의 목표와 실천을 정할 때 참고한다.');
  lines.push('원문 성경은 NKJV 이므로 성경 인용은 개역개정으로 옮긴다. 미국 문화에만 있는 예(테마파크·음식·학교 행사 등)는 한국 학생에게 익숙한 예로 바꾼다. 원문의 PPT 화면 안내([Show the PowerPoint slide …])는 빼거나 「화면을 보여 준다」 정도로 줄인다.');
  return lines.join('\n');
}
/** 0.2.10 에 넣은 모듈 책의 지시(「과 수는 원문대로」)를 12과 지시로 바꾼다. 바꿨으면 새 지시, 아니면 null */
function upgradeInstruction(project) {
  const ins = String((project && project.instruction) || '');
  if (!project || !project.module || !Array.isArray(project.module.lessons) || !/12과 기본보다 이 지시가 먼저/.test(ins)) return null;
  const rest = ins.split('\n').filter(l => !/12과 기본보다 이 지시가 먼저|장 이름 앞의 「n과 · 쓰임」으로/.test(l));
  const fresh = instructionFor(project.module).split('\n');
  // 새 지시의 앞부분(모듈 소개·12과 짜임·원문 문서)으로 바꾸고, 그 뒤 원래 줄(사람이 더한 것 포함)은 그대로
  const head = fresh.slice(0, fresh.findIndex(l => l.startsWith('원문은 과마다')) + 1);
  const keep = rest.filter(l => !l.startsWith('원문은 과마다'));
  return [...head, ...keep].join('\n').slice(0, 2000);
}

/**
 * 모듈로 만든 책에서 원문 과(장)의 문단 id 들 (교사용 대본·인도 가이드·학생 노트·부모님 편지)
 */
function chapterBlocks(project, c) {
  const lessons = project.module.lessons;
  return (project.sections || []).filter(s => s.lesson === (lessons[c] && lessons[c].no)).flatMap(s => (s.blocks || []).map(b => b.id));
}
/**
 * 원문의 과가 곧 한 세션인 판(코어 트레이닝판): 나누기 결과의 세션 수가 모듈 과 수와 같으면,
 * 세션마다 근거 문단을 그 과 원문 전부로 맞춘다 (나누기가 문단 id 를 빠뜨리거나 다른 과 것을 섞어도 그 과 원문을 다 보게).
 * @returns {boolean} 맞췄는지
 */
function alignUnits(project, ed) {
  const lessons = project && project.module && Array.isArray(project.module.lessons) ? project.module.lessons : null;
  if (!lessons || !ed || !Array.isArray(ed.units) || ed.units.length !== lessons.length) return false;
  let hit = false;
  ed.units.forEach((u, i) => {
    const ids = chapterBlocks(project, i);
    if (ids.length) { u.plan.block_ids = ids; hit = true; }
  });
  return hit;
}
/**
 * 나누기 결과를 모듈 짜임에 맞춘다.
 *  - 교회 공과판: 늘 12과. 나누기가 12과로 나눴으면 과마다 근거 문단을 맡은 원문 과 전부로 두고 「다룰 부분」을 알리며,
 *    12과가 아니면 원문 과에 맞춰 12과를 새로 짠다(제목·본문 등은 한 과를 쓸 때 Claude 가 정한다).
 *  - 코어 트레이닝판: 원문 과마다 한 세션 (alignUnits).
 * @returns {'' | 'aligned' | 'rebuilt'} 무엇을 했는지
 */
function shapeUnits(project, kind, ed) {
  const lessons = project && project.module && Array.isArray(project.module.lessons) ? project.module.lessons : null;
  if (!lessons || !lessons.length || !ed || !Array.isArray(ed.units)) return '';
  if (kind === 'training') return alignUnits(project, ed) ? 'aligned' : '';
  if (kind !== 'lesson') return '';
  const map = lessonMap(lessons.length);
  const idsOf = (m) => m.chapters.flatMap(c => chapterBlocks(project, c));
  if (!map.some(m => idsOf(m).length)) return '';
  if (ed.units.length === map.length) {
    ed.units.forEach((u, j) => {
      const ids = idsOf(map[j]);
      if (ids.length) u.plan.block_ids = ids;
      u.plan.source_part = partHint(map[j], lessons);
    });
    return 'aligned';
  }
  const had = ed.units.length;
  ed.units = map.map((m) => {
    const hint = partHint(m, lessons);
    const title = m.chapters.length > 1 ? m.chapters.map(c => lessonTitle(lessons, c)).join(' · ') : `${lessonTitle(lessons, m.chapters[0])}${m.parts > 1 ? ` (${m.part}/${m.parts})` : ''}`;
    return { plan: { title, step_label: '', goal: '', passage_ref: '', memory_ref: '', focus: hint, source_part: hint, block_ids: idsOf(m) }, body: null, status: 'planned', error: '', builtAt: '', history: [] };
  });
  ed.notes = [...(Array.isArray(ed.notes) ? ed.notes : []), `나누기가 ${had}과로 나눠서, 원문 ${lessons.length}과에 맞춰 ${map.length}과로 다시 나눴어요.`];
  return 'rebuilt';
}

// ── 책자(번역본 A5) 차례: 모듈 책은 공과와 같은 12과로, 세부(문서·장)는 과 안의 소제목으로 ─────────
// WOL 교사용 대본 짜임 → 원문 과를 셋으로 나눌 때 어느 쪽인지 (0 여는 이야기·본론 첫 대목, 1 본론, 2 적용·소그룹)
const PART_RULES = [
  [/CONNECTION|CHOICE|NEXT STEP|SMALL GROUP|DISCUSSION|RESPON|APPLICATION|CLOSING/i, 2],
  [/LESSON CONTENT|CONTENT|TEACHING|BIBLE STUDY|MAIN POINT/i, 1],
  [/OVERVIEW|GENERAL|INSTRUCTION|HOOK|INTRO|OPENING/i, 0],
];
/** 원문 과 하나의 장들을 k 부분으로 (대본 짜임을 알아보면 그대로, 아니면 문단 수로 고르게) */
function splitChapter(sections, k) {
  if (k <= 1 || !sections.length) return [sections];
  if (k === 2 || k === 3) {
    let cur = 0;
    let known = 0;
    const tags = sections.map((sec) => {
      if (sec.role === 'leader' || sec.role === 'parent') return 2;
      if (sec.role === 'student') return 1;
      const head = String(sec.title || '').split(' · ').pop();
      const rule = PART_RULES.find(([re]) => re.test(head));
      if (rule) { cur = rule[1]; known++; }
      return cur;
    });
    const three = [0, 1, 2].map(t => sections.filter((_x, i) => tags[i] === t));
    if (known && three.every(g => g.length)) return k === 3 ? three : [[...three[0], ...three[1]], three[2]];
  }
  const size = (sec) => Math.max(1, (sec.blocks || []).length);
  const total = sections.reduce((n, sec) => n + size(sec), 0);
  const out = Array.from({ length: k }, () => []);
  let before = 0;
  for (const sec of sections) {
    out[Math.min(k - 1, Math.floor(((before + size(sec) / 2) * k) / total))].push(sec);
    before += size(sec);
  }
  if (out.every(g => g.length)) return out;
  // 장이 나눌 몫보다 적으면 장 안의 문단을 나눠서라도 과마다 내용이 있게 (조각은 _of 로 원래 장을 가리킴)
  // 제목 블록은 세지 않고, 그 장의 첫 내용과 같은 조각 맨 앞에 (제목만 있는 과가 생기지 않게)
  const flat = sections.flatMap(sec => (sec.blocks || []).filter(b => b.type !== 'heading').map(b => ({ sec, b })));
  if (!flat.length) return out;
  const parts = Array.from({ length: k }, () => []);
  flat.forEach((x, i) => {
    const part = parts[Math.floor((i * k) / flat.length)];
    const last = part[part.length - 1];
    if (last && last._of === x.sec) { last.blocks.push(x.b); return; }
    const first = !parts.some(pp => pp.some(piece => piece._of === x.sec));
    const heads = first ? (x.sec.blocks || []).filter(b => b.type === 'heading') : [];
    part.push(Object.assign({}, x.sec, { blocks: [...heads, x.b], _of: x.sec }));
  });
  return parts;
}
/**
 * 모듈 책의 책자 차례 — 공과와 같은 12과. 과마다 { title, sections } (sections 는 그 과 안 소제목이 될 장들).
 * 원문 과를 여러 과로 나눴으면 대본 짜임대로 나누고, 묶었으면 여러 원문 과의 장을 이어 붙인다.
 * 과 제목은 교회 공과판에 엮은(나눈) 제목이 있으면 그것, 없으면 원문 과 제목. 모듈 책이 아니면 null
 */
function bookletGroups(project, list) {
  const lessons = project && project.module && Array.isArray(project.module.lessons) ? project.module.lessons : null;
  if (!lessons || !lessons.length) return null;
  const secs = list || project.sections || [];
  const byChapter = lessons.map(l => secs.filter(sec => sec.lesson === l.no));
  if (!byChapter.some(g => g.length)) return null;
  const map = lessonMap(lessons.length);
  const split = new Map(); // 원문 과 → 나눈 부분들
  const groups = map.map((m, j) => {
    let sections;
    if (m.chapters.length > 1 || m.parts === 1) sections = m.chapters.flatMap(c => byChapter[c]);
    else {
      const c = m.chapters[0];
      if (!split.has(c)) split.set(c, splitChapter(byChapter[c], m.parts));
      sections = split.get(c)[m.part - 1] || [];
    }
    const les = project.editions && project.editions.lesson;
    const u = les && Array.isArray(les.units) && les.units.length === map.length ? les.units[j] : null;
    const edTitle = u ? String((u.body && u.body.title) || (u.plan && u.plan.title) || '').replace(/\[\[([^\]\n]{1,60})\]\]/g, '$1').trim() : '';
    const base = m.chapters.map(c => lessonTitle(lessons, c)).join(' · ');
    return { no: j + 1, title: edTitle || (m.parts > 1 ? `${base} (${m.part}/${m.parts})` : base), sections };
  });
  // 모듈 과에 들지 않은 장(있으면)은 번호 없이 원래 자리에 — 뒤따르는 첫 과 장이 든 과 앞, 없으면 끝
  const where = new Map();
  groups.forEach((g, j) => g.sections.forEach(sec => { const o = sec._of || sec; if (!where.has(o)) where.set(o, j); }));
  const before = groups.map(() => []);
  const tail = [];
  secs.forEach((sec, i) => {
    if (where.has(sec)) return;
    const next = secs.slice(i + 1).find(x => where.has(x));
    (next ? before[where.get(next)] : tail).push({ no: 0, title: '', sections: [sec], loose: true });
  });
  return [...groups.flatMap((g, j) => [...before[j], g]), ...tail];
}

/** 화면·작업 기록에 보일 한 줄 요약 */
function summary(mod) {
  const docs = mod.lessons.reduce((n, l) => n + Object.keys(l.docs).length, 0);
  const roles = ROLES.filter(r => mod.lessons.some(l => l.docs[r])).map(r => ROLE_LABEL[r]);
  const slides = mod.skipped.filter(s => s.role === 'slides').length;
  return [`${mod.title} · ${mod.lessons.length}과`, `문서 ${docs}개(${roles.join('·')})`, mod.art.length ? `그림 ${mod.art.length}개` : '', slides ? `PPT ${slides}개는 화면용이라 책에 넣지 않음` : ''].filter(Boolean).join(' · ');
}

/** 책 본문에 남겨 둘 모듈 구성 (경로는 넣은 컴퓨터 것이라 이름만) */
function moduleInfo(mod, source) {
  return {
    code: mod.code, title: mod.title, source: norm(source || ''),
    lessons: mod.lessons.map(l => ({ no: l.no, title: l.title, docs: Object.fromEntries(Object.entries(l.docs).map(([r, d]) => [r, d.name])) })),
    art: mod.art.map(a => a.name), skipped: mod.skipped.map(s => s.name).slice(0, 60),
  };
}

module.exports = {
  ROLES, ROLE_LABEL, classify, cleanTitle, analyzeModule, groupModules, walkDir, unzipTo, scanSource,
  labelLessonFront, mergeSections, readModule, alignUnits, shapeUnits, lessonMap, partHint, planLines, upgradeInstruction, LESSON_TARGET,
  bookletGroups, splitChapter, fitBook, instructionFor, summary, moduleInfo, junk,
};
