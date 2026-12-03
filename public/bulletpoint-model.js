/*
 * 불렛포인트 웹 편집의 화면 규칙(순수 함수). 앱 규칙 묶음(bulletpoint-core.js, 전역 BulletPointCore) 위에서 돈다.
 * 화면(bulletpoint.js)은 여기 함수로 문서를 바꾸고, 저장·받기는 1.2.0 동기화 창구를 쓴다.
 * 가사 나누기·섹션 맞추기·예배 순서 합치기 같은 규칙은 앱의 것을 그대로 쓴다(여기서 다시 만들지 않는다).
 */
(function (root) {
  'use strict';
  var C = root.BulletPointCore;
  var HASH = /^[a-f0-9]{64}$/;
  var MEDIA_EXTS = ['mp4', 'm4v', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'gif'];

  function keyOf(kind, id) { return kind + ':' + id; }

  /** 붙여 넣은 가사로 새 곡 */
  function newSongFromText(title, text) {
    var parsed = C.toSongSections(C.parseLyrics(text || ''));
    var song = C.newSong();
    song.title = { ko: String(title || '').trim() || '새 곡' };
    song.sections = parsed.sections;
    song.defaultOrder = parsed.order;
    return song;
  }

  /** 곡을 편집용 글로 */
  function songText(song) { return C.songToText(song.sections, song.defaultOrder); }

  /** 글로 고친 가사를 곡에 넣는다. 섹션 id는 이름표·내용으로 이어 붙여 예배 순서의 배치가 남게 한다 */
  function editSongText(song, text) {
    var next = C.reconcileSections(song.sections, C.toSongSections(C.parseLyrics(text || '')));
    return C.touch(Object.assign({}, song, { sections: next.sections, defaultOrder: next.order }));
  }

  /** 지난 예배를 복사해 새 예배 순서로(예배·항목·슬라이드 id를 새로) */
  function copyService(src, date, suffix) {
    var meta = C.newMeta();
    var items = src.items.map(function (it) {
      var m = C.newMeta();
      var copy = Object.assign({}, it, { id: m.id, createdAt: m.createdAt, updatedAt: m.updatedAt, createdBy: null, updatedBy: null });
      if (it.kind === 'slides') {
        copy.slides = it.slides.map(function (sl) {
          var sm = C.newMeta();
          return Object.assign({}, sl, { id: sm.id, createdAt: sm.createdAt, updatedAt: sm.updatedAt, createdBy: null, updatedBy: null });
        });
      }
      return copy;
    });
    return Object.assign({}, src, { id: meta.id, createdAt: meta.createdAt, updatedAt: meta.updatedAt, createdBy: null, updatedBy: null, name: src.name + (suffix || ' (복사)'), date: date, items: items });
  }

  function withItems(svc, items) { return C.touch(Object.assign({}, svc, { items: items })); }

  /** 같은 묶음 안에서 한 칸 위(-1)·아래(+1)로. 묶음 끝이면 그대로 */
  function moveItem(svc, itemId, dir) {
    // 옛 앱이 묶음 순서를 어긋나게 저장했어도 앱 규칙(묶음 순서)대로 보고 옮긴다
    var items = C.sortByGroup(svc.items);
    var i = items.findIndex(function (x) { return x.id === itemId; });
    var j = i + dir;
    // 묶음은 활동(group 'word' + section 'activity')까지 앱 규칙으로 본다
    if (i < 0 || j < 0 || j >= items.length || C.effectiveGroup(items[i]) !== C.effectiveGroup(items[j])) return svc;
    var t = items[i]; items[i] = items[j]; items[j] = t;
    return withItems(svc, items);
  }

  function insertItem(svc, item) {
    var items = C.sortByGroup(svc.items);
    items.splice(C.insertIndexForGroup(items, C.effectiveGroup(item)), 0, item);
    return withItems(svc, items);
  }
  function addSong(svc, songId) { return insertItem(svc, C.newSongItem(songId)); }
  function addSlides(svc, group, mode) { return insertItem(svc, C.newSlidesItem(group, mode)); }
  function removeItem(svc, itemId) { return withItems(svc, svc.items.filter(function (x) { return x.id !== itemId; })); }
  function updateItem(svc, itemId, patch) {
    return withItems(svc, svc.items.map(function (x) { return x.id === itemId ? C.touch(Object.assign({}, x, patch)) : x; }));
  }
  /** 그 예배에서만 쓰는 섹션 순서. null이면 곡 기본 순서 */
  function setItemOrder(svc, itemId, order) { return updateItem(svc, itemId, { order: order && order.length ? order.slice() : null }); }

  /**
   * 겹친 수정 풀기(올렸더니 conflict). 예배 순서는 바탕이 있으면 앱 규칙으로 합치고, 그 밖에는 나중에 고친 쪽.
   * take: 'theirs'(서버 판을 쓴다) | 'local'(내 판을 다시 올린다) | 'merged'(합친 판을 올린다)
   */
  function resolveConflict(kind, base, theirs, local) {
    if (kind === 'service' && base) {
      var r = C.mergeService(base, theirs, local);
      var same = JSON.stringify(Object.assign({}, r.merged, { updatedAt: '' })) === JSON.stringify(Object.assign({}, theirs, { updatedAt: '' }));
      return { take: same ? 'theirs' : 'merged', body: same ? theirs : r.merged, droppedTheirs: r.droppedTheirs, droppedLocal: r.droppedLocal };
    }
    var winner = C.pickNewer(theirs, local);
    return winner === 'local' ? { take: 'local', body: local, droppedTheirs: true, droppedLocal: false } : { take: 'theirs', body: theirs, droppedTheirs: false, droppedLocal: true };
  }

  function safeMedia(b) {
    return !!b && typeof b.hash === 'string' && HASH.test(b.hash) && MEDIA_EXTS.indexOf(b.ext) >= 0;
  }

  /** 받은 변경을 넣는다. 고치는 중(dirty)인 문서는 그대로 둔다(올릴 때 겹침으로 푼다). 넣은 문서 수를 돌려준다 */
  function applyRemote(docs, serverDocs) {
    var n = 0;
    serverDocs.forEach(function (d) {
      if (d.deleted || (d.kind === 'media' && !safeMedia(d.body))) return;
      var k = keyOf(d.kind, d.id);
      var have = docs.get(k);
      if (have && have.dirty) return;
      // 같은 판이거나, 늦게 도착한 더 옛 판이면 그대로 둔다
      if (have && have.seq != null && d.seq <= have.seq) return;
      docs.set(k, { kind: d.kind, id: d.id, seq: d.seq, body: d.body, base: d.body, dirty: false, updatedByName: d.updatedByName || d.updatedBy || '' });
      n++;
    });
    return n;
  }

  /** 읽기 전용 미리 보기: 항목마다 묶음·제목·글 덩어리 */
  function previewOf(svc, songs) {
    return C.sortByGroup(svc.items).map(function (it) {
      var g = C.effectiveGroup(it);
      // 새 앱 버전의 모르는 묶음은 이름 그대로
      var group = C.GROUP_LABEL[g] || String(g || '');
      if (it.kind === 'song') {
        var song = songs.find(function (s) { return s.id === it.songId; });
        if (!song) return { group: group, title: '(지워진 곡)', blocks: [] };
        var order = it.order || song.defaultOrder;
        var blocks = [];
        order.forEach(function (id) {
          var sec = song.sections.find(function (s) { return s.id === id; });
          if (sec) blocks.push({ label: C.labelText(sec.label, 'ko'), lines: sec.lines.ko.concat(it.showTranslation ? sec.lines.en : []) });
        });
        return { group: group, title: song.title.ko || song.title.en || '제목 없는 곡', blocks: blocks };
      }
      return {
        group: group,
        title: it.title || '슬라이드',
        blocks: it.slides.map(function (sl) {
          if (sl.mode === 'sermon') {
            var lines = sl.points.slice();
            if (sl.verse) lines.push((sl.verse.ref + ' ' + ((sl.verse.text && (sl.verse.text.ko || sl.verse.text.en)) || '')).trim());
            return { label: sl.title || '', lines: lines };
          }
          if (sl.mode === 'announce') return { label: '', lines: sl.text ? sl.text.split('\n') : [] };
          return { label: '', lines: sl.lines.ko.concat(sl.lines.en) };
        }),
      };
    });
  }

  root.BulletPointModel = {
    keyOf: keyOf, newSongFromText: newSongFromText, songText: songText, editSongText: editSongText, copyService: copyService,
    moveItem: moveItem, addSong: addSong, addSlides: addSlides, removeItem: removeItem, updateItem: updateItem, setItemOrder: setItemOrder,
    resolveConflict: resolveConflict, applyRemote: applyRemote, previewOf: previewOf,
  };
})(typeof window !== 'undefined' ? window : globalThis);
