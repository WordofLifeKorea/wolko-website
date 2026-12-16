'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { parseFile, parseText, pdfLines, pdfBlocks } = require('../src/lib/parse');
const { organize, classify, stats, isKoreanDoc, keepKorean } = require('../src/lib/organize');
const { batches, previousContext } = require('../src/lib/chunk');
const { buildBookletHtml, splitReference, inline } = require('../src/lib/booklet');
const { createStore } = require('../src/lib/store');
const { createApi } = require('../src/lib/api');
const sample = require('./sample-project');

test('Word 문서를 읽어 장·문단 종류로 정리한다', async () => {
  const { blocks } = await parseFile(path.join(__dirname, 'fixtures/sample.docx'));
  const { docTitle, sections } = organize(blocks, 'sample');
  assert.equal(docTitle, 'Dare to Share: Lesson Guide');
  assert.deepEqual(sections.map(s => s.title), ['Lesson 1: Why Share?', 'Lesson 2: The Message']);
  const typeOf = (start) => sections[0].blocks.find(b => b.src.startsWith(start)).type;
  assert.equal(typeOf('Lesson 1'), 'heading');
  assert.equal(typeOf('"For God'), 'scripture');
  assert.equal(typeOf('The Good News'), 'subheading');
  assert.equal(typeOf('God loves'), 'list');
  assert.equal(typeOf('Leader Note'), 'note');
  assert.equal(typeOf('Have you ever'), 'question');
  assert.match(sections[0].blocks[1].src, /\*\*Your story matters\*\*/);
});

test('PDF: 두 단 책자는 줄마다 섞지 않고 왼쪽 칸을 다 읽은 뒤 오른쪽 칸을, 쪽마다 되풀이되는 머리글·꼬리글은 뺀다', async () => {
  // test/fixtures/two-columns.pdf — Chrome 으로 뽑은 4×6배판 4쪽: 머리글 「놓치고 있는 한 조각 교사용」, 꼬리글 「1단원 부르심 n」, 초등·중고등 두 단
  const { blocks } = await parseFile(path.join(__dirname, 'fixtures/two-columns.pdf'));
  const texts = blocks.map(b => b.text);
  assert.ok(!texts.some(t => t.includes('교사용') || t.includes('1단원')), '머리글·꼬리글이 본문에 끼면 안 된다');
  assert.equal(blocks.filter(b => b.tag === 'h1').length, 4, '과마다 큰 제목은 남는다');
  const el = texts.findIndex(t => t.startsWith('예수님은 바닷가에서 물고기를'));
  const mh = texts.findIndex(t => t.startsWith('예수님은 바닷가에서 그물을'));
  assert.ok(el >= 0 && mh === el + 2 && texts[el + 1] === '중고등', '초등 칸 다음에 중고등 칸이 온다');
  assert.ok(texts[el].endsWith('잘 따라가면 돼요.') && !texts[el].includes('베드로'), '초등 칸에 중고등 글이 섞이지 않는다');
  assert.ok(texts.includes('외울 말씀 말씀하시되 나를 따라오라 내가 너희를 사람을 낚는 어부가 되게 하리라 하시니'), '좁은 이름 칸과 내용 칸은 한 줄로 둔다');
});

test('PDF: 띄어쓰기를 제어 문자(\\u0001)로 담은 PDF 도 띄어 읽는다', () => {
  const it = (str, x, y, size = 9) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size });
  const lines = pdfLines([{ height: 700, items: [it('놓치고\u0001있는\u0001한\u0001조각', 40, 600, 16), it('이\u0001책의\u0001구성', 40, 560), it('\u0001', 200, 560), it('본문\u0001둘째\u0001줄', 40, 548), it('본문\u0001셋째\u0001줄', 40, 536)] }]);
  assert.deepEqual(lines.map(l => l.text), ['놓치고 있는 한 조각', '이 책의 구성', '본문 둘째 줄', '본문 셋째 줄']);
  assert.deepEqual(pdfBlocks(lines).map(b => b.tag), ['h1', 'p']);
});

test('PDF: 쪽마다 위에 오는 「Day 1」「Day 2」 같은 차례 이름은 머리글로 빼지 않는다 (쪽 번호 꼬리글은 뺀다)', () => {
  const it = (str, x, y, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5 });
  const pages = [];
  for (let d = 1; d <= 6; d++) pages.push({ height: 792, items: [
    it(`Day ${d}`, 72, 740),
    it(`Read John ${d}. This is the body text of the devotional for day ${d}.`, 72, 700),
    it('More body text continues on this line with enough words.', 72, 686),
    it(`Dare to Share | ${d + 10}`, 72, 40),
    it(`- ${d + 10} -`, 300, 20),
    it(`${d + 10}쪽`, 500, 20),
    it(`Page ${d + 10}`, 500, 760),
  ] });
  const texts = pdfLines(pages).map(l => l.text);
  for (let d = 1; d <= 6; d++) assert.ok(texts.includes(`Day ${d}`), `Day ${d} 가 남아야 한다`);
  assert.ok(!texts.some(t => t.startsWith('Dare to Share') || /^- \d+ -$|^\d+쪽$|^Page \d+$/.test(t)), texts.join(' / '));
});

test('텍스트 파일: 제목·목록·인용', () => {
  const { blocks } = parseText('# Title\n\nHello world.\n\n- one\n- two\n\n> quoted');
  assert.deepEqual(blocks.map(b => b.tag), ['h1', 'p', 'li', 'li', 'quote']);
});

test('제목이 없으면 파일 이름으로 한 장을 만든다', () => {
  const { sections } = organize([{ tag: 'p', text: 'Just text.' }], 'notes');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, 'notes');
});

test('classify 는 질문과 성경 인용을 알아본다', () => {
  assert.equal(classify({ tag: 'p', text: 'What do you think?' }), 'question');
  assert.equal(classify({ tag: 'quote', text: 'Love is patient (1 Corinthians 13:4)' }), 'scripture');
  assert.equal(classify({ tag: 'p', text: 'Plain paragraph.' }), 'paragraph');
});

test('번역 묶음은 장을 넘지 않고 끝난 문단을 건너뛴다', () => {
  const p = sample();
  p.sections[0].blocks.forEach((b, i) => { if (i > 2) b.status = 'pending'; });
  const bs = batches(p, { maxSegments: 4 });
  assert.ok(bs.every(b => b.blocks.length <= 4));
  assert.equal(bs.flatMap(b => b.blocks).length, p.sections[0].blocks.length - 3);
  assert.ok(previousContext(p, 's1-b4').includes('청소년'));
  assert.deepEqual(stats(p).total, 14);
});

test('책자 HTML: 표지·차례·장·질문 묶음, 이스케이프', () => {
  const p = sample();
  p.sections[1].blocks[1].ko = '<script>x</script> **굵게**';
  const html = buildBookletHtml(p, { css: '' });
  assert.match(html, /class="cover"/);
  assert.match(html, /<span class="num">02<\/span>/);
  assert.match(html, /함께 나누기/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(html, /<strong>굵게<\/strong>/);
  assert.match(html, /theme-wave/);
  assert.deepEqual(splitReference('"사랑은 오래 참고" (고전 13:4)'), { body: '"사랑은 오래 참고"', ref: '고전 13:4' });
  assert.equal(inline('"a"'), '“a”');
});

test('저장소: 저장·목록·불러오기', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-'));
  const s = createStore(dir);
  const p = { ...sample(), id: s.newId() };
  s.save(p);
  assert.equal(s.list()[0].title, p.title);
  assert.equal(s.load(p.id).sections.length, 2);
  assert.throws(() => s.load('../x'));
});

test('API: 너무 길면 반으로 나눠 다시, 429 는 기다렸다 다시', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body.segments.length);
    if (body.segments.length > 2) return new Response(JSON.stringify({ error: 'long', retrySmaller: true }), { status: 422 });
    return new Response(JSON.stringify({ segments: body.segments.map(s => ({ id: s.id, text: `ko-${s.id}` })), notes: [] }));
  };
  const api = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl });
  const segs = ['a', 'b', 'c', 'd'].map(id => ({ id, text: id }));
  const r = await api.translateBatch({ segments: segs });
  assert.deepEqual(r.segments.map(s => s.text), ['ko-a', 'ko-b', 'ko-c', 'ko-d']);
  assert.deepEqual(calls, [4, 2, 2]);

  let n = 0;
  const api2 = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async () => (++n === 1 ? new Response('{"error":"busy","retryAfter":0.01}', { status: 429 }) : new Response('{"segments":[],"notes":[]}')) });
  const waits = [];
  await api2.translateBatch({ segments: [{ id: 'a', text: 'a' }] }, { onWait: (ms) => waits.push(ms) });
  assert.equal(waits.length, 1);
  await assert.rejects(createApi({ getServer: () => '', getToken: () => '' }).getGlossary(), /로그인/);
});

test('이미 한국어인 문서는 알아보고 번역문 칸에 그대로 옮긴다', () => {
  const ko = organize([{ tag: 'h1', text: '놓치고 있는 한 조각' }, { tag: 'p', text: '예수님은 친구들을 보셨어요. (요한복음 3:16, NIV)' }, { tag: 'p', text: 'Dare to Share 모임에서 함께 나눠요.' }], '노트');
  assert.equal(isKoreanDoc(ko.sections), true);
  keepKorean(ko.sections);
  const blocks = ko.sections.flatMap(s => s.blocks);
  assert.ok(blocks.every(b => b.ko === b.src && b.status === 'translated'));
  assert.equal(stats({ sections: ko.sections }).translated, blocks.length);
  const en = organize([{ tag: 'h1', text: 'The Missing Piece' }, { tag: 'p', text: 'Jesus saw his friends. 예수님' }], 'notes');
  assert.equal(isKoreanDoc(en.sections), false);
  assert.equal(isKoreanDoc([{ blocks: [{ src: '1 2 3' }] }]), false);
  // 한국어 원고에 섞인 영어 문단은 번역하도록 남긴다 (숫자·기호뿐인 문단은 그대로)
  const mixed = [{ blocks: [
    { src: '예수님은 잃어버린 한 사람을 찾으셨어요. 우리도 친구를 찾아가요. 오늘은 우리 반 친구 가운데 아직 교회에 와 보지 않은 친구를 떠올리고, 그 친구를 위해 함께 기도하는 시간을 가져요. 다음 주에는 그 친구에게 초대 카드를 건네요.', status: 'pending' },
    { src: 'Read Luke 15:1-7 together and ask what the shepherd felt. 목자', status: 'pending' },
    { src: '요한복음 3:16 (NIV)', status: 'pending' },
    { src: '1.', status: 'pending' },
    { src: '**① 기도 (Prayer)**', status: 'pending' },
    { src: '**추천** Word of Life의 Quiet Time(QT)', status: 'pending' },
    { src: 'Dare to Share 모임에서 함께 나눠요.', status: 'pending' },
    { src: '(미번역) Go and make disciples of all nations.', status: 'pending' },
    { src: 'TIP 리더에게: Ask each student to share one thing they learned today.', status: 'pending' },
  ] }];
  assert.equal(isKoreanDoc(mixed), true);
  assert.deepEqual(keepKorean(mixed), { kept: 6, left: 3 });
  assert.deepEqual(mixed[0].blocks.map(b => b.status), ['translated', 'pending', 'translated', 'translated', 'translated', 'translated', 'translated', 'pending', 'pending']);
  assert.equal(mixed[0].blocks[1].ko, undefined);
  assert.equal(stats({ sections: mixed }).translated, 6);
});
