// 불렛포인트 웹 편집: 화면 규칙(public/bulletpoint-model.js) — 앱 규칙 묶음(public/bulletpoint-core.js) 위에서 돈다
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const root = new URL('..', import.meta.url).pathname;
const ctx = createContext({ crypto: globalThis.crypto, console });
runInContext(readFileSync(root + 'public/bulletpoint-core.js', 'utf8'), ctx);
runInContext(readFileSync(root + 'public/bulletpoint-model.js', 'utf8'), ctx);
const C = ctx.BulletPointCore;
const M = ctx.BulletPointModel;
const plain = (x) => JSON.parse(JSON.stringify(x));

function song(title, text) {
  return M.newSongFromText(title, text);
}
function service(items = []) {
  return { ...C.newService(), name: '주일 예배', date: '2026-12-06', items };
}

test('새 곡: 붙여 넣은 가사를 앱 규칙으로 나눈다', () => {
  const s = song('주 은혜임을', '1절\n나 같은 죄인\n\n후렴\n주 은혜 놀라워');
  assert.equal(s.title.ko, '주 은혜임을');
  assert.equal(s.sections.length, 2);
  assert.equal(s.defaultOrder.length, 2);
});

test('가사 고치기: 글로 고쳐도 섹션 id가 남는다(예배 순서의 배치가 깨지지 않게)', () => {
  const s = song('곡', '1절\n첫 줄\n\n후렴\n후렴 줄');
  const text = M.songText(s).replace('첫 줄', '고친 줄');
  const next = M.editSongText(s, text);
  assert.deepEqual(plain(next.sections.map((x) => x.id)), plain(s.sections.map((x) => x.id)));
  assert.equal(next.sections[0].lines.ko[0], '고친 줄');
});

test('지난 예배 복사: 새 id(예배·항목·슬라이드), 이름에 (복사), 오늘 날짜, 원본은 그대로', () => {
  const slides = C.newSlidesItem('word', 'sermon');
  const src = service([C.newSongItem('song-1'), slides]);
  const copy = M.copyService(src, '2026-12-13');
  assert.notEqual(copy.id, src.id);
  assert.equal(copy.name, '주일 예배 (복사)');
  assert.equal(copy.date, '2026-12-13');
  assert.equal(copy.items.length, 2);
  assert.ok(copy.items.every((it, i) => it.id !== src.items[i].id));
  assert.notEqual(copy.items[1].slides[0].id, slides.slides[0].id);
  assert.equal(copy.items[0].songId, 'song-1');
  assert.equal(src.name, '주일 예배');
});

test('항목 옮기기: 같은 묶음 안에서만 위아래로, 묶음 끝에서는 그대로', () => {
  const a = { ...C.newSongItem('a'), id: 'A' };
  const b = { ...C.newSongItem('b'), id: 'B' };
  const w = { ...C.newSlidesItem('word', 'sermon'), id: 'W' };
  const svc = service([a, b, w]);
  assert.deepEqual(plain(M.moveItem(svc, 'B', -1).items.map((i) => i.id)), ['B', 'A', 'W']);
  assert.deepEqual(plain(M.moveItem(svc, 'B', 1).items.map((i) => i.id)), ['A', 'B', 'W']);
  assert.deepEqual(plain(M.moveItem(svc, 'A', -1).items.map((i) => i.id)), ['A', 'B', 'W']);
});

test('곡 넣기는 찬양 묶음 끝에, 섹션 순서 고르기와 기본 순서로 되돌리기', () => {
  const w = C.newSlidesItem('word', 'sermon');
  const s = song('곡', '1절\n가\n\n후렴\n나');
  let svc = M.addSong(service([w]), s.id);
  assert.equal(svc.items[0].kind, 'song');
  const item = svc.items[0];
  const [v1, ch] = s.sections.map((x) => x.id);
  svc = M.setItemOrder(svc, item.id, [v1, ch, ch]);
  assert.deepEqual(plain(svc.items[0].order), [v1, ch, ch]);
  svc = M.setItemOrder(svc, item.id, null);
  assert.equal(svc.items[0].order, null);
});

test('겹친 수정: 예배 순서는 합치고, 곡은 나중 쪽', () => {
  const a = { ...C.newSongItem('a'), id: 'A', updatedAt: '2026-12-01T00:00:00.000Z' };
  const b = { ...C.newSlidesItem('word', 'sermon'), id: 'B', title: '설교', updatedAt: '2026-12-01T00:00:00.000Z' };
  const base = { ...service([a, b]), updatedAt: '2026-12-01T00:00:00.000Z' };
  const theirs = { ...base, updatedAt: '2026-12-02T00:00:00.000Z', items: [{ ...a, showTitle: false, updatedAt: '2026-12-02T00:00:00.000Z' }, b] };
  const local = { ...base, updatedAt: '2026-12-03T00:00:00.000Z', items: [a, { ...b, title: '설교: 은혜', updatedAt: '2026-12-03T00:00:00.000Z' }] };
  const r = M.resolveConflict('service', base, theirs, local);
  assert.equal(r.take, 'merged');
  assert.equal(r.body.items[0].showTitle, false);
  assert.equal(r.body.items[1].title, '설교: 은혜');
  assert.equal(r.droppedLocal, false);
  const older = { id: 's', updatedAt: '2026-12-01T00:00:00.000Z' };
  const newer = { id: 's', updatedAt: '2026-12-02T00:00:00.000Z' };
  assert.equal(M.resolveConflict('song', null, newer, older).take, 'theirs');
  assert.equal(M.resolveConflict('song', null, older, newer).take, 'local');
});

test('받은 변경 넣기: 고치는 중인 문서는 덮지 않고, 지운 문서와 이상한 미디어는 건너뛴다', () => {
  const docs = new Map();
  docs.set('song:a', { kind: 'song', id: 'a', seq: 1, body: { id: 'a', title: { ko: '내 수정' } }, base: {}, dirty: true });
  docs.set('song:b', { kind: 'song', id: 'b', seq: 1, body: { id: 'b', title: { ko: '옛' } }, base: {}, dirty: false });
  const sd = (id, seq, o = {}) => ({ kind: 'song', id, seq, deleted: false, body: { id, title: { ko: '서버' } }, ...o });
  const n = M.applyRemote(docs, [sd('a', 5), sd('b', 6), sd('c', 7), sd('d', 8, { deleted: true })]);
  assert.equal(docs.get('song:a').body.title.ko, '내 수정');
  assert.equal(docs.get('song:b').body.title.ko, '서버');
  assert.equal(docs.get('song:b').seq, 6);
  assert.ok(docs.has('song:c'));
  assert.ok(!docs.has('song:d'));
  assert.equal(n, 2);
});

test('미리 보기: 곡은 그 예배의 섹션 순서대로, 설교는 제목·요점·구절', () => {
  const s = song('주 은혜임을', '1절\n첫 줄\n\n후렴\n후렴 줄');
  const [v1, ch] = s.sections.map((x) => x.id);
  const sermon = C.newSlidesItem('word', 'sermon');
  sermon.slides[0] = { ...sermon.slides[0], title: '은혜', points: ['하나', '둘'], verse: { ref: '요 3:16', text: { ko: '하나님이 세상을' } } };
  let svc = M.addSong(service([sermon]), s.id);
  svc = M.setItemOrder(svc, svc.items[0].id, [ch, v1, ch]);
  const view = plain(M.previewOf(svc, [s]));
  assert.equal(view[0].title, '주 은혜임을');
  assert.deepEqual(view[0].blocks.map((b) => b.label), ['후렴', '1절', '후렴']);
  assert.deepEqual(view[0].blocks[1].lines, ['첫 줄']);
  assert.equal(view[1].group, '말씀');
  assert.deepEqual(view[1].blocks[0].lines, ['하나', '둘', '요 3:16 하나님이 세상을']);
});

test('받은 변경 넣기: 더 옛 판(늦게 도착한 답)으로 되돌리지 않는다', () => {
  const docs = new Map();
  docs.set('song:a', { kind: 'song', id: 'a', seq: 9, body: { id: 'a', title: { ko: '새 판' } }, base: {}, dirty: false });
  M.applyRemote(docs, [{ kind: 'song', id: 'a', seq: 5, deleted: false, body: { id: 'a', title: { ko: '옛 판' } } }]);
  assert.equal(docs.get('song:a').body.title.ko, '새 판');
});

test('지난 예배 복사: 이름 꼬리를 화면 언어로 넘길 수 있다', () => {
  assert.equal(M.copyService(service(), '2026-12-13', ' (copy)').name, '주일 예배 (copy)');
});

test('포털 편집: 활동 묶음은 찬양과 말씀 사이', () => {
  assert.deepEqual(plain(C.DISPLAY_GROUPS), ['pre', 'worship', 'activity', 'word', 'announce', 'post']);
  let svc = service([C.newSongItem('song-1'), C.newSlidesItem('word', 'sermon')]);
  svc = M.addSlides(svc, 'activity', 'worship');
  // 옛 앱과 같은 모양: group 'word' + section 'activity'
  assert.equal(svc.items[1].group, 'word');
  assert.equal(svc.items[1].section, 'activity');
  assert.equal(C.effectiveGroup(svc.items[1]), 'activity');
  assert.deepEqual(plain(M.previewOf(svc, []).map((x) => x.group)), ['찬양', '활동', '말씀']);
});

test('포털 편집: 활동 항목은 말씀 항목과 자리를 바꾸지 않는다', () => {
  const act = C.newSlidesItem('activity', 'worship');
  const word = C.newSlidesItem('word', 'sermon');
  const svc = service([act, word]);
  assert.equal(M.moveItem(svc, act.id, 1), svc);
  assert.equal(M.moveItem(svc, word.id, -1), svc);
});

test('포털 편집: 슬라이드 글을 고쳐도 영상 칸이 남는다', () => {
  const item = C.newSlidesItem('announce', 'announce');
  const slide = { ...item.slides[0], mediaId: 'poster', video: { mediaId: 'vid' } };
  const svc = service([{ ...item, slides: [slide] }]);
  const next = M.updateItem(svc, item.id, { slides: [C.touch({ ...slide, text: '고친 글' })] });
  assert.deepEqual(plain(next.items[0].slides[0].video), { mediaId: 'vid' });
});

test('포털 편집: 옛 앱이 말씀 사이에 둔 활동 항목도 묶음 순서로 보이고 옮겨진다', () => {
  const w1 = C.newSlidesItem('word', 'sermon');
  const act = C.newSlidesItem('activity', 'worship');
  const w2 = C.newSlidesItem('word', 'sermon');
  const svc = service([w1, act, w2]);
  assert.deepEqual(plain(M.previewOf(svc, []).map((x) => x.group)), ['활동', '말씀', '말씀']);
  const added = M.addSlides(svc, 'activity', 'worship');
  assert.deepEqual(plain(added.items.map((x) => C.effectiveGroup(x))), ['activity', 'activity', 'word', 'word']);
  const moved = M.moveItem(svc, w2.id, -1);
  assert.deepEqual(plain(moved.items.map((x) => x.id)), [act.id, w2.id, w1.id]);
});

test('포털 편집: 모르는 묶음(새 앱 버전)의 항목도 미리 보기에 이름이 빈 칸으로 나오지 않는다', () => {
  const future = { ...C.newSlidesItem('pre', 'worship'), group: 'future' };
  const svc = service([C.newSlidesItem('word', 'sermon'), future]);
  assert.ok(M.previewOf(svc, []).every((x) => x.group !== ''));
});
