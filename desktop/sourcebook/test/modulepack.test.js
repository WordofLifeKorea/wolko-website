// 모듈 넣기 — 본부 모듈 묶음(폴더·zip)을 살펴 과마다 문서를 고르고, 책 한 권의 장으로 합치기
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MP = require('../src/lib/modulepack');

// Accelerate 묶음과 같은 꼴의 파일 목록
const ACCEL = [
  '3EN2402-00 - Accelerate-Art (1000x560).jpg', '3EN2402-00 - Accelerate-Art (2x3).jpg', '3EN2402-00 - Accelerate-Banner (1).jpg',
  '3EN2402-00 - Accelerate-Lessons.pdf', '3EN2402-00 - Accelerate-Poster.pdf',
  ...[['01', 'Accelerate Your Story'], ['02', 'Accelerate Gospel Conversations'], ['03', 'Accelerate Life-Change'], ['04', 'Accelerate Accountability']].flatMap(([n, t]) => [
    `${t}/3EN2402-${n}L - ${t}-Lesson.docx`, `${t}/3EN2402-${n}L - ${t}-Lesson.pdf`,
    `${t}/3EN2402-${n}LG - ${t}-Leaders Guide.docx`, `${t}/3EN2402-${n}LG - ${t}-Leaders Guide.pdf`,
    `${t}/3EN2402-${n}PC - ${t}-Parent Connection.docx`, `${t}/3EN2402-${n}PC - ${t}-Parent Connection.pdf`,
    `${t}/3EN2402-${n}PP - ${t}-PowerPoint.pptx`,
    `${t}/3EN2402-${n}SN - ${t}-Student Notes.docx`, `${t}/3EN2402-${n}SN - ${t}-Student Notes.pdf`,
  ]),
  '__MACOSX/._3EN2402-00 - Accelerate-Art (2x3).jpg', '.DS_Store',
].map(rel => ({ rel, abs: `/x/${rel}`, size: 1000 }));

test('파일 이름 코드로 쓰임·과 번호를 가린다', () => {
  const c = (n) => MP.classify(n);
  assert.deepStrictEqual([c('A/3EN2402-01L - A-Lesson.docx').role, c('A/3EN2402-01L - A-Lesson.docx').no], ['lesson', 1]);
  assert.strictEqual(c('3EN2402-03LG - X-Leaders Guide.pdf').role, 'leader');
  assert.strictEqual(c('3EN2402-03SN - X-Student Notes.docx').role, 'student');
  assert.strictEqual(c('3EN2402-03PC - X-Parent Connection.docx').role, 'parent');
  assert.strictEqual(c('3EN2402-03PP - X-PowerPoint.pptx').role, 'slides');
  assert.strictEqual(c('3EN2402-00 - Accelerate-Art (2x3).jpg').role, 'art');
  assert.strictEqual(c('3EN2402-00 - Accelerate-Poster.pdf').role, 'poster');
  assert.strictEqual(c('3EN2402-00 - Accelerate-Lessons.pdf').role, 'overview');
  // 코드가 없어도 낱말과 번호로
  assert.deepStrictEqual([c('Lesson 3/Leader Guide.docx').role, c('Lesson 3/Leader Guide.docx').no], ['leader', 3]);
  assert.deepStrictEqual([c('2과 말씀/학생.docx').no], [2]);
});

test('제목에서 코드와 쓰임 낱말을 뗀다', () => {
  assert.strictEqual(MP.cleanTitle('3EN2402-01LG - Accelerate Your Story-Leaders Guide'), 'Accelerate Your Story');
  assert.strictEqual(MP.cleanTitle('3EN2402-03L - Accelerate Life-Change-Lesson'), 'Accelerate Life-Change');
  assert.strictEqual(MP.cleanTitle('3EN2402-00 - Accelerate-Art (2x3)'), 'Accelerate');
  assert.strictEqual(MP.cleanTitle('3EN2402-00 - Accelerate-Lessons'), 'Accelerate');
});

test('Accelerate 묶음 → 4과, 과마다 Word 문서 넷, 표지 그림은 세로 그림 먼저', () => {
  const mod = MP.analyzeModule(ACCEL, 'Accelerate');
  assert.strictEqual(mod.code, '3EN2402');
  assert.strictEqual(mod.title, 'Accelerate');
  assert.deepStrictEqual(mod.lessons.map(l => [l.no, l.title]), [[1, 'Accelerate Your Story'], [2, 'Accelerate Gospel Conversations'], [3, 'Accelerate Life-Change'], [4, 'Accelerate Accountability']]);
  for (const l of mod.lessons) {
    assert.deepStrictEqual(Object.keys(l.docs).sort(), ['leader', 'lesson', 'parent', 'student']);
    assert.ok(Object.values(l.docs).every(d => d.ext === '.docx'), 'PDF 보다 Word 를 고른다');
  }
  assert.strictEqual(mod.art[0].name, '3EN2402-00 - Accelerate-Art (2x3).jpg');
  assert.ok(!mod.art.some(a => a.rel.includes('__MACOSX')));
  assert.ok(mod.skipped.some(s => s.role === 'slides') && mod.skipped.some(s => s.role === 'overview'));
  assert.match(MP.summary(mod), /^Accelerate · 4과 · 문서 16개/);
  assert.match(MP.instructionFor(mod), /원문 4과를 공과 12과\(12주\)로 만든다/);
  assert.match(MP.instructionFor(mod), /- 공과 1~3과: 원문 1과 「[^」]+」 \(여는 이야기·본론 첫 대목/);
  assert.match(MP.instructionFor(mod), /- 공과 10~12과: 원문 4과/);
  assert.ok(MP.instructionFor(mod).length < 2000, '책 전체 지시 칸 한도 안');
});

test('과 문서가 PDF 뿐이면 PDF 를, 모듈 전체 PDF 하나뿐이면 그것을 한 과로', () => {
  const pdfOnly = MP.analyzeModule([{ rel: 'A/3EN9999-01L - A-Lesson.pdf', abs: '/a', size: 1 }], 'X');
  assert.strictEqual(pdfOnly.lessons[0].docs.lesson.ext, '.pdf');
  const whole = MP.analyzeModule([{ rel: '3EN9999-00 - Big-Lessons.pdf', abs: '/a', size: 1 }, { rel: '3EN9999-00 - Big-Art.jpg', abs: '/b', size: 1 }], 'Big.zip');
  assert.strictEqual(whole.lessons.length, 1);
  assert.strictEqual(whole.title, 'Big');
});

test('코드 없는 묶음은 폴더마다 한 과', () => {
  const mod = MP.analyzeModule([
    { rel: 'Week B/notes.docx', abs: '/1' }, { rel: 'Week A/notes.docx', abs: '/2' }, { rel: 'Week A/Leader guide.docx', abs: '/3' },
  ].map(f => ({ ...f, size: 1 })), 'Pack');
  assert.strictEqual(mod.lessons.length, 2);
  assert.strictEqual(mod.lessons[0].docs.leader.rel, 'Week A/Leader guide.docx');
});

test('부모 폴더 하나에 모듈 둘 → 따로 나눈다', () => {
  const files = [...ACCEL.map(f => ({ ...f, rel: `Accelerate/${f.rel}` })), { rel: 'Other/3EN2501-01L - Go-Lesson.docx', abs: '/o', size: 1 }];
  const groups = MP.groupModules(files, 'Downloads');
  assert.strictEqual(groups.length, 2);
  assert.deepStrictEqual(groups.map(g => g.name).sort(), ['Accelerate', 'Other']);
});

test('교사용 대본 첫 쪽 왼쪽 칸 이름을 붙인다 (차례가 틀과 맞을 때만)', () => {
  const b = (tag, text) => ({ tag, text });
  const front = MP.labelLessonFront([b('title', 'Accelerate Your Story'), b('p', 'Christian Basics – Testimony'), b('p', 'Students will learn.'), b('p', '**Sharing your story could change their story.**'), b('p', 'John 4:39'), b('li', 'A PowerPoint is available'), b('h2', 'HOOK')]);
  assert.deepStrictEqual(front.filter(x => x.tag === 'p').map(x => x.text), ['**Scope and Sequence:** Christian Basics – Testimony', '**Lesson Objective:** Students will learn.', '**Sticky Statement:** Sharing your story could change their story.', '**Key Verse:** John 4:39']);
  assert.ok(front.some(x => x.tag === 'h3' && /Checklist/.test(x.text)));
  const other = [b('p', 'a'), b('p', 'b'), b('p', 'c'), b('p', 'not a verse'), b('h2', 'X')];
  assert.deepStrictEqual(MP.labelLessonFront(other.map(x => ({ ...x }))), other);
});

test('읽은 문서를 장으로 합치고 과마다 원문을 두 판 나누기에 맞춘다', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modpack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [];
  for (const n of [1, 2]) {
    fs.mkdirSync(path.join(dir, `L${n}`));
    for (const [code, body] of [['L', `# HOOK\n\nWelcome to lesson ${n}.\n\n# LESSON CONTENT\n\nRead John ${n}.`], ['SN', `Your ______ matters.\n\nWhat is a testimony?`]]) {
      const rel = `L${n}/3EN7777-0${n}${code} - Talk ${n}-${code === 'L' ? 'Lesson' : 'Student Notes'}.md`;
      fs.writeFileSync(path.join(dir, rel), body);
      files.push({ rel, abs: path.join(dir, rel), size: body.length });
    }
  }
  const mod = MP.analyzeModule(files, 'Talk');
  const { sections, failed } = await MP.readModule(mod);
  assert.deepStrictEqual(failed, []);
  assert.deepStrictEqual(sections.map(s => s.title), ['1과 · 교사용 대본 · HOOK', '1과 · 교사용 대본 · LESSON CONTENT', '1과 · 학생 노트 · Talk 1', '2과 · 교사용 대본 · HOOK', '2과 · 교사용 대본 · LESSON CONTENT', '2과 · 학생 노트 · Talk 2']);
  const ids = sections.flatMap(s => s.blocks.map(b => b.id));
  assert.strictEqual(new Set(ids).size, ids.length, '문단 id 가 겹치지 않는다');
  const project = { sections, module: MP.moduleInfo(mod, 'Talk.zip') };
  const ed = { units: [{ plan: { block_ids: ['s1-b1'] } }, { plan: { block_ids: [] } }] };
  assert.strictEqual(MP.alignUnits(project, ed), true);
  assert.deepStrictEqual(ed.units[1].plan.block_ids, sections.filter(s => s.lesson === 2).flatMap(s => s.blocks.map(b => b.id)));
  // 과 수가 다르면 나누기를 그대로 둔다
  const three = { units: [1, 2, 3].map(() => ({ plan: { block_ids: ['x'] } })) };
  assert.strictEqual(MP.alignUnits(project, three), false);
  assert.deepStrictEqual(three.units[0].plan.block_ids, ['x']);
});

test('zip 을 풀 때 덤 파일·밖으로 나가는 경로는 버리고, PPT 는 목록에만, zip 안 zip 도 푼다', async (t) => {
  const JSZip = require('jszip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modzip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const inner = new JSZip();
  inner.file('3EN2402-02L - B-Lesson.md', '# HOOK\n\nHi');
  const zip = new JSZip();
  zip.file('Accelerate/3EN2402-01L - A-Lesson.md', '# HOOK\n\nHello');
  zip.file('Accelerate/3EN2402-01PP - A-PowerPoint.pptx', 'ppt');
  zip.file('__MACOSX/Accelerate/._3EN2402-01L - A-Lesson.md', 'junk');
  zip.file('../evil.md', 'nope');
  zip.file('Accelerate/Lesson 2.zip', await inner.generateAsync({ type: 'nodebuffer' }));
  const zf = path.join(dir, 'Accelerate.zip');
  fs.writeFileSync(zf, await zip.generateAsync({ type: 'nodebuffer' }));
  const tmp = fs.mkdtempSync(path.join(dir, 'w-'));
  const groups = await MP.scanSource(zf, tmp);
  assert.strictEqual(groups.length, 1);
  assert.strictEqual(groups[0].name, 'Accelerate');
  // jszip 은 「../」를 떼어 읽는다 — 어떻든 푼 자리 밖에는 아무것도 생기지 않는다
  const rels = groups[0].files.map(f => f.rel).filter(r => r !== 'evil.md').sort();
  assert.deepStrictEqual(rels, ['Accelerate/3EN2402-01L - A-Lesson.md', 'Accelerate/3EN2402-01PP - A-PowerPoint.pptx', 'Accelerate/Lesson 2/3EN2402-02L - B-Lesson.md']);
  assert.strictEqual(groups[0].files.find(f => f.rel.endsWith('.pptx')).abs, '');
  assert.ok(!fs.existsSync(path.join(dir, 'evil.md')));
  const mod = MP.analyzeModule(groups[0].files, groups[0].name);
  assert.deepStrictEqual(mod.lessons.map(l => l.no), [1, 2]);
});

// ── 2인 검토 뒤 더한 시험 ─────────────────────────────────
const { parseFile, markTabBlanks } = require('../src/lib/parse');

test('탭 빈칸: 학생 노트는 낱말 사이 탭 모두, 다른 문서는 이어진 탭·문장부호 앞 탭만', () => {
  assert.strictEqual(markTabBlanks('<p>had \t. (John 4)</p>', 'all'), '<p>had ______ . (John 4)</p>');
  assert.strictEqual(markTabBlanks('<p>Your\tShould</p>', 'all'), '<p>Your ______ Should</p>');
  assert.strictEqual(markTabBlanks('<p>I was \t\t\t and \t\t\t. </p>', 'loose'), '<p>I was ______ and ______ . </p>');
  assert.strictEqual(markTabBlanks('<p>Opening Game\t(5 minutes)</p>', 'loose'), '<p>Opening Game (5 minutes)</p>');
  assert.strictEqual(markTabBlanks('<p>\tWhat would you do?</p>', 'all'), '<p>\tWhat would you do?</p>', '줄 처음 탭은 빈칸이 아니다');
  // 굵은 낱말 옆 빈칸, 굵게 칠한 탭 빈칸
  assert.strictEqual(markTabBlanks('<p>The <strong>gospel</strong>\t\t\tis good</p>', 'all'), '<p>The <strong>gospel</strong> ______ is good</p>');
  assert.strictEqual(markTabBlanks('<p>Jesus is the <strong>\t\t\t</strong>.</p>', 'all'), '<p>Jesus is the ______ .</p>');
  assert.strictEqual(markTabBlanks('<p>Say:\t"Welcome"</p>', 'loose'), '<p>Say: "Welcome"</p>', '곧은 따옴표 앞 탭 하나는 빈칸이 아니다');
});

/** 본부 서식을 쓴 작은 Word 파일 */
async function makeDocx(file, paras) {
  const JSZip = require('jszip');
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const styles = [['LessonTitle', 'Lesson Title'], ['Centerboxincolor', 'Center box in color'], ['TeachersNote', "Teacher's Note"]];
  z.file('word/styles.xml', `<?xml version="1.0"?><w:styles ${W}>${styles.map(([id, n]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${n.replace("'", '&apos;')}"/></w:style>`).join('')}</w:styles>`);
  const run = (t) => t.split('\t').map(x => `<w:r><w:t xml:space="preserve">${x}</w:t></w:r>`).join('<w:r><w:tab/></w:r>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${paras.map(([st, t]) => `<w:p>${st ? `<w:pPr><w:pStyle w:val="${st}"/></w:pPr>` : ''}${run(t)}</w:p>`).join('')}</w:body></w:document>`);
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer' }));
}

test('본부 서식: Lesson Title → 문서 제목, Center box → 장 제목, Teacher\'s Note → 인도자 노트, 학생 노트 탭 → 빈칸', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moddocx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const l = path.join(dir, 'L', '3EN5555-01L - Run-Lesson.docx');
  const sn = path.join(dir, 'L', '3EN5555-01SN - Run-Student Notes.docx');
  fs.mkdirSync(path.dirname(l));
  await makeDocx(l, [['LessonTitle', 'Run Well'], ['', 'Christian Basics'], ['', 'Students will learn.'], ['', 'Keep going.'], ['', 'Hebrews 12:1'], ['Centerboxincolor', 'HOOK'], ['TeachersNote', 'Teacher’s Note: Keep the energy high.'], ['', 'Opening Game\t(5 minutes)']]);
  await makeDocx(sn, [['', 'Run Well'], ['', 'We run with\t.']]);
  const lesson = await parseFile(l, { blankTabs: 'loose' });
  assert.deepStrictEqual(lesson.blocks.map(b => b.tag), ['title', 'p', 'p', 'p', 'p', 'h2', 'note', 'p']);
  assert.strictEqual(lesson.blocks[7].text, 'Opening Game (5 minutes)');
  const mod = MP.analyzeModule([l, sn].map(f => ({ rel: path.relative(dir, f), abs: f, size: 1 })), 'Run');
  const { sections } = await MP.readModule(mod);
  assert.deepStrictEqual(sections.map(s => s.title), ['1과 · 교사용 대본 · Run', '1과 · 교사용 대본 · HOOK', '1과 · 학생 노트 · Run']);
  assert.match(sections[0].blocks[3].src, /^\*\*Key Verse:\*\* Hebrews 12:1/);
  assert.strictEqual(sections[1].blocks[1].type, 'note');
  assert.strictEqual(sections[2].blocks[1].src, 'We run with ______.');
});

test('책이 서버 한도를 넘을 것 같으면 부모님 편지 → 인도 가이드 차례로 뺀다', () => {
  const sec = (role, n) => ({ id: role, role, lesson: 1, blocks: [{ id: `${role}-b1`, src: 'x'.repeat(n) }] });
  const all = [sec('lesson', 1000), sec('leader', 1000), sec('student', 500), sec('parent', 1000)];
  assert.deepStrictEqual(MP.fitBook(all, 1e9).dropped, []);
  const size = (list) => Buffer.byteLength(JSON.stringify(list)) * 2.6;
  const r = MP.fitBook(all, size(all.filter(s => s.role !== 'parent')) + 1);
  assert.deepStrictEqual(r.dropped, ['parent']);
  const r2 = MP.fitBook(all, 10);
  assert.deepStrictEqual(r2.dropped, ['parent', 'leader']);
  assert.strictEqual(r2.tooBig, true);
});

test('과 표시가 없는 책은 두 판 나누기를 그대로 둔다', () => {
  const ed = { units: [{ plan: { block_ids: ['a'] } }] };
  assert.strictEqual(MP.alignUnits({ sections: [{ id: 's1', blocks: [{ id: 's1-b1' }] }], module: { lessons: [{ no: 1 }] } }, ed), false);
  assert.deepStrictEqual(ed.units[0].plan.block_ids, ['a']);
});

test('어떤 모듈이든 12과: 원문 과가 적으면 나누고, 많으면 묶는다', () => {
  const shape = (n) => MP.lessonMap(n).map(m => `${m.chapters.join('+')}:${m.part}/${m.parts}`);
  assert.deepStrictEqual(shape(4), ['0:1/3', '0:2/3', '0:3/3', '1:1/3', '1:2/3', '1:3/3', '2:1/3', '2:2/3', '2:3/3', '3:1/3', '3:2/3', '3:3/3']);
  assert.deepStrictEqual(shape(12), Array.from({ length: 12 }, (_, i) => `${i}:1/1`));
  assert.deepStrictEqual(shape(24).slice(0, 2), ['0+1:1/1', '2+3:1/1']);
  for (const n of [1, 2, 3, 5, 6, 7, 11, 13, 30]) {
    const m = MP.lessonMap(n);
    assert.strictEqual(m.length, 12, `${n}과 → 12과`);
    const covered = [...new Set(m.flatMap(x => x.chapters))];
    assert.deepStrictEqual(covered, Array.from({ length: n }, (_, i) => i), `${n}과 모두 한 번씩, 차례대로`);
  }
  const lessons = [{ no: 1, title: 'Your Story' }, { no: 2, title: 'Gospel Conversations' }];
  assert.match(MP.partHint(MP.lessonMap(4)[1], lessons), /원문 1과 「Your Story」을 3과로 나눈 2번째 과: 본론의 나머지 대목/);
  assert.match(MP.partHint({ chapters: [0, 1], part: 1, parts: 1 }, lessons), /원문 1~2과\(「Your Story」, 「Gospel Conversations」\)를 한 과로 묶는다/);
  // 원문 과가 아주 많아도 책 전체 지시 한도 안
  const big = { title: 'Big', lessons: Array.from({ length: 40 }, (_, i) => ({ no: i + 1, title: `A very long lesson title number ${i + 1}`, docs: { lesson: 'x' } })) };
  assert.ok(MP.instructionFor(big).length < 1500);
});

test('모듈 책의 공과 나누기를 12과로 맞추고, 트레이닝판은 원문 과마다', () => {
  const sections = [1, 2, 3, 4].flatMap(no => [1, 2].map(k => ({ id: `s${no}${k}`, lesson: no, blocks: [{ id: `s${no}${k}-b1` }, { id: `s${no}${k}-b2` }] })));
  const module = { title: 'Accelerate', lessons: ['Your Story', 'Gospel Conversations', 'Life-Change', 'Accountability'].map((t, i) => ({ no: i + 1, title: t, docs: { lesson: 'a' } })) };
  const project = { sections, module };
  const unit = (t) => ({ plan: { title: t, block_ids: ['x'] }, body: null, status: 'planned' });
  // 나누기가 12과로 나눴으면 제목 등은 두고 근거 문단과 다룰 부분만
  const twelve = { units: Array.from({ length: 12 }, (_, i) => unit(`과 ${i + 1}`)), notes: [] };
  assert.strictEqual(MP.shapeUnits(project, 'lesson', twelve), 'aligned');
  assert.strictEqual(twelve.units[4].plan.title, '과 5');
  assert.deepStrictEqual(twelve.units[4].plan.block_ids, ['s21-b1', 's21-b2', 's22-b1', 's22-b2']);
  assert.match(twelve.units[4].plan.source_part, /원문 2과 「Gospel Conversations」을 3과로 나눈 2번째 과/);
  // 4과로 나눴으면(예전 지시) 원문에 맞춰 12과로 다시 짠다
  const four = { units: [1, 2, 3, 4].map(i => unit(`${i}`)), notes: ['원래 메모'] };
  assert.strictEqual(MP.shapeUnits(project, 'lesson', four), 'rebuilt');
  assert.strictEqual(four.units.length, 12);
  assert.deepStrictEqual(four.units.map(u => u.plan.title).slice(0, 4), ['Your Story (1/3)', 'Your Story (2/3)', 'Your Story (3/3)', 'Gospel Conversations (1/3)']);
  assert.ok(four.units.every(u => u.status === 'planned' && u.body === null && u.plan.block_ids.length === 4));
  assert.match(four.notes[1], /4과로 나눠서, 원문 4과에 맞춰 12과로/);
  // 트레이닝판: 세션 수가 원문 과 수와 같을 때만 과마다 맞춤
  const tr = { units: [1, 2, 3, 4].map(i => unit(`${i}`)) };
  assert.strictEqual(MP.shapeUnits(project, 'training', tr), 'aligned');
  assert.deepStrictEqual(tr.units[3].plan.block_ids, ['s41-b1', 's41-b2', 's42-b1', 's42-b2']);
  assert.strictEqual(MP.shapeUnits(project, 'training', twelve), '');
  assert.strictEqual(MP.shapeUnits({ sections }, 'lesson', four), '', '모듈 책이 아니면 그대로');
  assert.strictEqual(MP.shapeUnits(project, 'lecture', four), '');
});

test('0.2.10 모듈 책의 지시를 12과 지시로 바꾸고, 사람이 더한 줄은 남긴다', () => {
  const module = { title: 'Accelerate', lessons: [1, 2, 3, 4].map(no => ({ no, title: `L${no}`, docs: { lesson: 'a', leader: 'b' } })) };
  const old = [
    '이 책은 Word of Life 본부 모듈 「Accelerate」(4과)를 통째로 옮긴 것이다. 원문의 과 하나가 공과·트레이닝의 한 과(세션)다. 과 수와 차례는 원문대로 4과로 두고, 12과 기본보다 이 지시가 먼저다.',
    '원문은 과마다 교사용 대본, 소그룹 인도 가이드이(가) 있고, 장 이름 앞의 「n과 · 쓰임」으로 어느 과·어느 문서인지 알 수 있다.',
    '교사용 대본이 그 과의 중심이다.',
    '편집자가 더한 줄: 존댓말을 부드럽게.',
  ].join('\n');
  const next = MP.upgradeInstruction({ module, instruction: old });
  assert.match(next, /원문 4과를 공과 12과\(12주\)로/);
  assert.doesNotMatch(next, /12과 기본보다 이 지시가 먼저/);
  assert.match(next, /편집자가 더한 줄: 존댓말을 부드럽게\./);
  assert.strictEqual((next.match(/원문은 과마다/g) || []).length, 1);
  assert.ok(next.length <= 2000);
  assert.strictEqual(MP.upgradeInstruction({ module, instruction: next }), null, '이미 바꿨으면 그대로');
  assert.strictEqual(MP.upgradeInstruction({ instruction: old }), null, '모듈 책이 아니면 그대로');
});

test('책자 차례: 모듈 책은 12과, 문서·장은 과 안의 소제목', () => {
  const { buildBookletHtml } = require('../src/lib/booklet');
  const heads = [['lesson', 'Talk'], ['lesson', 'LESSON OVERVIEW'], ['lesson', 'HOOK'], ['lesson', 'LESSON CONTENT'], ['lesson', 'CONNECTION'], ['lesson', 'SMALL GROUP DISCUSSION QUESTIONS'], ['leader', 'Talk'], ['student', 'Talk'], ['parent', 'Talk']];
  const sections = [];
  for (const no of [1, 2, 3, 4]) for (const [role, h] of heads) {
    const id = `s${sections.length + 1}`;
    sections.push({ id, title: `${no}과 · ${role} · ${h}`, lesson: no, role, blocks: [{ id: `${id}-b1`, type: 'heading', src: h, ko: `${h} 번역` }, { id: `${id}-b2`, type: 'paragraph', src: 'x', ko: '글' }] });
  }
  const module = { title: 'Talk', lessons: [1, 2, 3, 4].map(no => ({ no, title: `Talk ${no}`, docs: { lesson: 'a' } })) };
  const project = { title: 'Talk', sections, module, booklet: {} };
  const g = MP.bookletGroups(project);
  assert.strictEqual(g.length, 12);
  assert.deepStrictEqual(g.slice(0, 3).map(x => x.title), ['Talk 1 (1/3)', 'Talk 1 (2/3)', 'Talk 1 (3/3)']);
  const heads1 = g.slice(0, 3).map(x => x.sections.map(s => s.title.split(' · ').slice(1).join(' · ')));
  assert.deepStrictEqual(heads1, [
    ['lesson · Talk', 'lesson · LESSON OVERVIEW', 'lesson · HOOK'],
    ['lesson · LESSON CONTENT', 'student · Talk'],
    ['lesson · CONNECTION', 'lesson · SMALL GROUP DISCUSSION QUESTIONS', 'leader · Talk', 'parent · Talk'],
  ]);
  assert.strictEqual(new Set(g.flatMap(x => x.sections)).size, sections.length, '모든 장이 꼭 한 번');
  let html = buildBookletHtml(project);
  assert.strictEqual((html.match(/<li><span class="num">/g) || []).length, 12, '차례 12개');
  assert.strictEqual((html.match(/class="chapter"/g) || []).length, 12);
  assert.strictEqual((html.match(/<h3 class="sec"/g) || []).length, 36);
  assert.match(html, /<h3 class="sec" data-b="s4-b1">교사용 대본 · LESSON CONTENT 번역<\/h3>/);
  // 교회 공과판을 12과로 나눴으면 차례에 그 제목을
  project.editions = { lesson: { units: Array.from({ length: 12 }, (_, i) => ({ plan: { title: `공과 [[${i + 1}]]과` }, body: null })) } };
  html = buildBookletHtml(project);
  assert.match(html, /<span class="t">공과 1과<\/span>/);
  // 짜임을 모르는 원문은 문단 수로 고르게, 모듈 책이 아니면 장마다 그대로
  const plain = [1, 2, 3].map(i => ({ id: `p${i}`, title: `Part ${i}`, blocks: [{ id: `p${i}-b1`, type: 'paragraph', src: 'x' }] }));
  assert.deepStrictEqual(MP.splitChapter(plain, 3).map(x => x.map(s => s.id)), [['p1'], ['p2'], ['p3']]);
  assert.strictEqual(MP.bookletGroups({ sections: plain }), null);
  assert.strictEqual((buildBookletHtml({ title: 'x', sections: plain, booklet: {} }).match(/<li><span class="num">/g) || []).length, 3);
});

test('책자 차례: 장이 모자라도 번호는 12과 그대로, 따로 든 장은 제자리', () => {
  const { buildBookletHtml } = require('../src/lib/booklet');
  const mk = (id, lesson, role, h, n) => ({ id, title: `${lesson}과 · ${role} · ${h}`, lesson, role, blocks: [{ id: `${id}-h`, type: 'heading', src: h, ko: h }, ...Array.from({ length: n }, (_, i) => ({ id: `${id}-p${i}`, type: 'paragraph', src: 'x', ko: `글${i}` }))] });
  // 원문 1과, 장 5개 → 12과 모두 내용이 있고 번호는 01~12
  const one = { title: 'One', booklet: {}, module: { lessons: [{ no: 1, title: 'Only', docs: {} }] },
    sections: [1, 2, 3, 4, 5].map(i => mk(`a${i}`, 1, 'lesson', `Part ${i}`, 6)) };
  const g1 = MP.bookletGroups(one);
  assert.strictEqual(g1.length, 12);
  assert.deepStrictEqual(g1.map(g => g.no), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.ok(g1.every(g => g.sections.length), '과마다 내용');
  const ids = g1.flatMap(g => g.sections.flatMap(s => s.blocks.map(b => b.id)));
  assert.strictEqual(ids.length, new Set(ids).size, '문단은 꼭 한 번');
  assert.strictEqual(ids.length, 5 * 7);
  let html = buildBookletHtml(one);
  assert.deepStrictEqual([...html.matchAll(/<span class="num">(\d*)<\/span>/g)].map(m => m[1]), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
  assert.match(html, /\(이어서\)/);
  // 문단이 과 수보다 적어도 제목만 있는 과는 없음 (빈 과는 안내 한 줄)
  const tiny = { title: 'Tiny', booklet: {}, module: { lessons: [{ no: 1, title: 'T', docs: {} }] }, sections: [mk('c1', 1, 'lesson', 'T', 11)] };
  const gt = MP.bookletGroups(tiny);
  assert.ok(gt.every(g => !g.sections.length || g.sections.some(s => s.blocks.some(b => b.type !== 'heading'))));
  assert.strictEqual(gt.filter(g => !g.sections.length).length, 1);
  assert.strictEqual((buildBookletHtml(tiny).match(/empty-unit/g) || []).length, 1);
  // 원문 4과 중 2과가 장 하나뿐이어도 5번은 3과 첫 부분 그대로
  const four = { title: 'Four', booklet: {}, module: { lessons: [1, 2, 3, 4].map(no => ({ no, title: `T${no}`, docs: {} })) }, sections: [] };
  for (const no of [1, 2, 3, 4]) {
    if (no === 2) four.sections.push(mk('b2', 2, 'lesson', 'T2', 9));
    else for (const h of ['HOOK', 'LESSON CONTENT', 'CONNECTION']) four.sections.push(mk(`b${no}${h[0]}`, no, 'lesson', h, 2));
  }
  const g4 = MP.bookletGroups(four);
  assert.strictEqual(g4.length, 12);
  assert.ok(g4.every(g => g.sections.length));
  assert.strictEqual(g4[6].title, 'T3 (1/3)');
  html = buildBookletHtml(four);
  assert.match(html, /<span class="num">07<\/span><span class="t">T3 \(1\/3\)<\/span>/);
  // 과 제목에 든 장 제목은 소제목에서 되풀이하지 않음
  assert.match(html, /<h3 class="sec" data-b="b2-h">교사용 대본<\/h3>/);
  // 모듈 과에 들지 않은 앞머리 장은 번호 없이 맨 앞
  four.sections.unshift({ id: 'intro', title: '모듈 소개', blocks: [{ id: 'intro-h', type: 'heading', src: 'Intro', ko: '모듈 소개' }, { id: 'intro-p', type: 'paragraph', src: 'x', ko: '소개' }] });
  const g5 = MP.bookletGroups(four);
  assert.strictEqual(g5.length, 13);
  assert.ok(g5[0].loose);
  html = buildBookletHtml(four);
  assert.deepStrictEqual([...html.matchAll(/<span class="num">(\d*)<\/span>/g)].map(m => m[1]).slice(0, 3), ['', '01', '02']);
});
