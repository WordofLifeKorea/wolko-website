'use strict';
/**
 * 완성본 — 이미 다 짠 한국어 책자 PDF 를 뜯어 읽지 않고 그대로 책장에 꽂는다.
 *
 * 책 한 권 = NAS 폴더 하나의 PDF 들(교사용·초등용·중고등용 …) + 그 폴더 바로 아래 이름에 「인쇄」가 든 폴더의 PDF(인쇄소용).
 * Translations 맨 위의 낱개 파일이면 그 파일 하나가 한 권이다.
 * 파일 목록은 책을 열 때마다 NAS 모듈 목록에서 다시 맞춘다 — 누가 NAS 파일을 바꾸거나 판을 더하면 앱도 그대로 따라간다.
 *
 * project.stage = 'finished', project.from = { module, path: ref }, project.finished = { ref, single, items, checkedAt }
 *   ref = 폴더 경로(single 이 아니면) 또는 파일 경로(single)
 *   items = [{ path, name, size, mtime, label, print }]
 */
const dirOf = (p) => String(p || '').split('/').slice(0, -1).join('/');
const baseOf = (p) => String(p || '').split('/').pop();
const stemOf = (name) => String(name).replace(/\.[^./]+$/, '');
const isPdf = (p) => /\.pdf$/i.test(String(p || ''));
const isPrintDir = (name) => /인쇄/.test(String(name || ''));
/** 판 이름에서 뺄 인쇄소용 표시 */
const PRINT_MARK = /\s*(\(\s*인쇄소용[^)]*\)|[-–·]\s*인쇄소용)\s*/g;

/** 완성본으로 꽂을 때의 기준: 맨 위 낱개 파일이면 그 파일, 아니면 파일이 든 폴더 */
function finishedRef(filePath, moduleIsFile) {
  return moduleIsFile || !dirOf(filePath) ? { ref: filePath, single: true } : { ref: dirOf(filePath), single: false };
}

/** 이 NAS 파일이 그 완성본에 드는지 */
function inFinished(filePath, ref, single) {
  if (!isPdf(filePath)) return false;
  if (single) return filePath === ref;
  const d = dirOf(filePath);
  return d === ref || (dirOf(d) === ref && isPrintDir(baseOf(d)));
}

/** 책장 목록(요약)만으로 이 파일이 이미 완성본으로 꽂혀 있는지 — fromPath 가 PDF 면 낱개, 아니면 폴더 */
function shelfHas(book, filePath) {
  if (!book || book.stage !== 'finished' || !book.fromPath) return false;
  return inFinished(filePath, book.fromPath, isPdf(book.fromPath));
}

const B = /[\s\-–·_,(]/;
const SEP = /[\s\-–·_,(]+$/;
/** 글자 단위 공통 앞부분 — 낱말 가운데서 끊기지 않게 띄어쓰기·구분 기호까지로 물린다 */
function commonPrefix(list) {
  if (list.length < 2) return '';
  let n = 0;
  while (list.every(s => n < s.length && s[n] === list[0][n])) n++;
  const head = list[0].slice(0, n);
  if (SEP.test(head) || list.every(s => s.length === n || B.test(s[n]))) return head;
  const cut = head.search(/[\s\-–·_,(][^\s\-–·_,(]*$/);
  return cut < 0 ? '' : head.slice(0, cut + 1);
}
/** 공통 뒷부분 (「 (4x6배판)」 처럼 띄어쓰기·구분 기호로 시작하는 것만) */
function commonSuffix(list) {
  if (list.length < 2) return '';
  let n = 0;
  const at = (s, i) => s[s.length - 1 - i];
  while (list.every(s => n < s.length && at(s, n) === at(list[0], n))) n++;
  const tail = list[0].slice(list[0].length - n);
  const i = tail.search(B);
  return i < 0 ? '' : tail.slice(i);
}

const ORDER = [/교사|강사|인도자|발표자|지도자/, /초등/, /중고등|청소년/, /학생|참가자|청중/];
const rank = (label) => { const i = ORDER.findIndex(re => re.test(label)); return i < 0 ? ORDER.length : i; };
/** 기간으로 나뉜 판(「12주 교사용」「4주 초등용」)은 긴 기간부터: 12주 → 4주. 기간이 없으면 0 */
const period = (label) => { const m = String(label).match(/^(\d+)\s*(?:주|과|시간)\s/); return m ? Number(m[1]) : 0; };

/**
 * NAS 모듈 목록에서 이 완성본의 파일들. 판 이름(label)은 파일 이름의 공통 앞뒤를 뺀 나머지 (「교사용」, 「초등용」 …)
 * @returns {{ title: string, items: object[] }}
 */
function finishedItems(modules, ref, single) {
  const files = [];
  for (const m of modules || []) for (const f of m.files || []) if (inFinished(f.path, ref, single)) files.push(f);
  const main = single ? files : files.filter(f => dirOf(f.path) === ref);
  const print = files.filter(f => !main.includes(f));
  const label = (list) => {
    const stems = list.map(f => stemOf(f.name || baseOf(f.path)).replace(PRINT_MARK, ' ').replace(/\s+/g, ' ').trim());
    const pre = commonPrefix(stems);
    const suf = commonSuffix(stems.map(s => s.slice(pre.length)));
    return { pre, labels: stems.map(s => s.slice(pre.length, s.length - suf.length).replace(SEP, '').replace(/^[\s\-–·_,]+/, '').trim()) };
  };
  const a = label(main);
  const b = label(print);
  // 인쇄소용은 이름이 조금 달라도(「교사 교육 강사용 지침서 - 인쇄소용」) 같은 판 이름이 들어 있으면 그 이름으로
  const twin = (f, own) => {
    const st = stemOf(f.name || baseOf(f.path));
    const hit = a.labels.filter(l => l && st.includes(l)).sort((x, y) => y.length - x.length)[0];
    return hit || own;
  };
  const items = [
    ...main.map((f, i) => ({ f, label: a.labels[i], print: false })),
    ...print.map((f, i) => ({ f, label: twin(f, b.labels[i]), print: true })),
  ].map(({ f, label: l, print: pr }) => ({ path: f.path, name: f.name || baseOf(f.path), size: f.size || 0, mtime: f.mtime || '', label: l || '책자', print: pr }));
  items.sort((x, y) => (x.print - y.print) || (period(y.label) - period(x.label)) || (rank(x.label) - rank(y.label)) || x.label.localeCompare(y.label, 'ko'));
  const stem = (f) => stemOf(f.name || baseOf(f.path)).replace(PRINT_MARK, ' ').trim();
  const pre = a.pre.replace(SEP, '').trim();
  const title = main.length === 1 ? stem(main[0]) : pre.length >= 2 ? pre : (print.length === 1 && !main.length ? stem(print[0]) : baseOf(single ? stemOf(ref) : ref));
  return { title, items };
}

/** 지난번에 본 목록과 지금 NAS 목록이 다른지 (파일이 더해지거나 빠지거나, 고친 시각·크기가 바뀜) */
function itemsChanged(before, after) {
  const key = (list) => JSON.stringify((list || []).map(i => [i.path, i.mtime, i.size]).sort());
  return key(before) !== key(after);
}

/** 무엇이 바뀌었는지 한 줄로 (「새 판 1개, 바뀐 판 2개」) */
function describeChange(before, after) {
  const old = new Map((before || []).map(i => [i.path, i]));
  const now = new Set((after || []).map(i => i.path));
  const added = (after || []).filter(i => !old.has(i.path)).length;
  const changed = (after || []).filter(i => old.has(i.path) && (old.get(i.path).mtime !== i.mtime || old.get(i.path).size !== i.size)).length;
  const gone = [...old.keys()].filter(k => !now.has(k)).length;
  return [added && `새 판 ${added}개`, changed && `바뀐 판 ${changed}개`, gone && `빠진 판 ${gone}개`].filter(Boolean).join(', ');
}

module.exports = { period, finishedRef, inFinished, shelfHas, finishedItems, itemsChanged, describeChange, commonPrefix, isPdf, dirOf };
