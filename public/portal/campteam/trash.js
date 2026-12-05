(function () {
  CT.addDict({
    ko: { trTitle: '휴지통', trSub: '삭제한 항목은 여기에 남아 있어요. 복구하면 원래 자리로 돌아와요. (영구 삭제는 하지 않아요) 관리자는 모든 삭제 항목을, 그 밖의 사람은 내가 지운 항목만 볼 수 있어요.', trEmpty: '이 종류에는 삭제된 항목이 없어요.', restore: '복구', deletedAt: '삭제', by: '삭제한 사람', restored: '복구했어요', confirmRestore: '복구할까요?',
      tasks: '업무', announcements: '팀 공지', events: '일정', meetings: '회의', sections: '회의 구역', decisions: '결정', files: '파일', folders: '폴더', library: '보관함', camps: '캠프 행사', camp_types: '캠프 유형', templates: '체크리스트 템플릿', template_items: '템플릿 항목', notices: '공지', budget: '예산 항목', ledger: '장부 거래' },
    en: { trTitle: 'Trash', trSub: 'Deleted items stay here. Restoring puts them back where they were. (Nothing is permanently deleted.) Admins see everything; everyone else sees only the items they deleted.', trEmpty: 'No deleted items of this type.', restore: 'Restore', deletedAt: 'Deleted', by: 'Deleted by', restored: 'Restored', confirmRestore: 'Restore this?',
      tasks: 'Tasks', announcements: 'Team notices', events: 'Events', meetings: 'Meetings', sections: 'Meeting sections', decisions: 'Decisions', files: 'Files', folders: 'Folders', library: 'Library', camps: 'Camp events', camp_types: 'Camp types', templates: 'Checklist templates', template_items: 'Template items', notices: 'Announcements', budget: 'Budget lines', ledger: 'Ledger entries' }
  });
  // 탭 16개 대신: 지운 것 전부를 최근 지운 순으로 한 목록 + 「종류」 고르기 칸 하나(지운 게 있는 종류만)
  CT.addDict({ ko: { trAll: '전체', trKind: '종류', trNone: '휴지통이 비어 있어요.' }, en: { trAll: 'All', trKind: 'Type', trNone: 'The trash is empty.' } });
  var $ = function (id) { return document.getElementById(id); }, esc = CT.esc, kind = 'all', counts = {}; // 'all' = 모든 종류
  async function loadCounts() {
    counts = (await CT.api('/api/campteam/trash')).counts;
    var keys = Object.keys(counts).filter(function (k) { return counts[k] > 0; }), total = keys.reduce(function (a, k) { return a + counts[k]; }, 0);
    if (kind !== 'all' && keys.indexOf(kind) < 0) kind = 'all';
    $('trTabs').innerHTML = keys.length ? '<label class="tr-pick"><span>' + esc(CT.t('trKind')) + '</span><select id="trKind"><option value="all">' + esc(CT.t('trAll')) + ' (' + total + ')</option>' +
      keys.map(function (k) { return '<option value="' + k + '"' + (k === kind ? ' selected' : '') + '>' + esc(CT.t(k)) + ' (' + counts[k] + ')</option>'; }).join('') + '</select></label>' : '';
    return keys;
  }
  async function loadList(keys) {
    if (!keys.length) { $('trList').innerHTML = '<div class="empty">' + esc(CT.t('trNone')) + '</div>'; return; }
    var ks = kind !== 'all' ? [kind] : keys, lists = await Promise.all(ks.map(function (k) { return CT.api('/api/campteam/trash?kind=' + encodeURIComponent(k)).then(function (r) { return r.items.map(function (x) { return Object.assign({ _k: k }, x); }); }); }));
    var items = [].concat.apply([], lists).sort(function (a, b) { return (b.deletedAt || '') < (a.deletedAt || '') ? -1 : (b.deletedAt || '') > (a.deletedAt || '') ? 1 : 0; });
    $('trList').innerHTML = items.length ? items.map(function (x) { return '<div class="row"><div>' + (kind !== 'all' ? '' : '<span class="chip gray">' + esc(CT.t(x._k)) + '</span> ') + esc(x.label) + '<small>' + esc(x.sub || '') + ' · ' + esc(CT.t('deletedAt')) + ' ' + esc((x.deletedAt || '').slice(0, 16).replace('T', ' ')) + (x.deletedBy ? ' · ' + esc(CT.t('by')) + ' ' + esc(x.deletedBy) : '') + '</small></div><button class="btn sm pri" data-k="' + esc(x._k) + '" data-id="' + esc(x.id) + '">' + esc(CT.t('restore')) + '</button></div>'; }).join('') : '<div class="empty">' + esc(CT.t('trEmpty')) + '</div>';
  }
  async function reload() { await loadList(await loadCounts()); }
  CT.boot(async function () {
    try { await reload(); } catch (e) { if (e.status === 403) { CT.denied(); return; } $('main').insertAdjacentHTML('afterbegin', '<div class="err">' + esc(e.message) + '</div>'); return; }
    CT.applyI18n();
    $('trTabs').onchange = async function (e) { if (e.target.id !== 'trKind') return; kind = e.target.value; await reload(); };
    $('trList').onclick = async function (e) { var b = e.target.closest('[data-id]'); if (!b || !confirm(CT.t('confirmRestore'))) return; try { await CT.api('/api/campteam/trash', { method: 'POST', body: { kind: b.dataset.k, id: b.dataset.id } }); await reload(); } catch (err) { alert(err.message); } };
    document.addEventListener('ct-lang', function () { CT.applyI18n(); reload(); });
  });
})();
