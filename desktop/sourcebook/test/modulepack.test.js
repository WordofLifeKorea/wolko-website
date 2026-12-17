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
  assert.match(MP.instructionFor(mod), /4과로 두고, 12과 기본보다 이 지시가 먼저/);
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
