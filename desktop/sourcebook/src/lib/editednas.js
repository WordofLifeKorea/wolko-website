'use strict';
/**
 * NAS 「앱 수정본」 — 앱에서 고친 원고를 NAS 책 폴더 안 「앱 수정본」 폴더에 따로 쓴다 (NAS 원본은 그대로).
 * 리소스 개발 프로젝트가 그 폴더를 보고 고친 곳을 원고에 가져간다.
 *   앱 수정본/고친 곳.md          사람이 읽는 고친 곳 목록 (원래 → 고친)
 *   앱 수정본/source/<파일>.py    글 토막 꼴: 고친 것을 얹은 원고 파일 (고친 것이 있는 파일만)
 *   앱 수정본/source/고친 원고.json 12과 꼴(과마다 칸): 고친 원고 전체
 *   앱 수정본/고친 글.json        HTML 책(WOLKO 책 HTML 규약): { data-id: 고친 글(HTML 조각) }
 * 고친 것이 없으면(되돌림) 고친 곳.md 하나만 보내 지난 파일을 비운다.
 */
const M = require('./manuscript');
const { textOf } = require('./htmlbook');

const NOTE = '고친 곳.md';
const clip = (s, n = 400) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const quote = (s) => `「${clip(s)}」`;

function head(title, folder, when) {
  return [
    `# 앱에서 고친 곳 — ${title}`,
    '',
    `- 책 폴더: Translations/${folder}`,
    `- 쓴 때: ${when}`,
    '- WOLKO Publisher 에서 고친 것을 모았어요. NAS 원본(source/)은 그대로예요.',
    '- 원고를 새로 올릴 때 아래 고친 곳을 원고에 넣어 주세요. 넣은 뒤에는 앱에서도 그대로 보여요.',
    '',
  ];
}

/** 칸 값을 한 줄 글로 */
function valueText(v) {
  if (typeof v === 'string') return v;
  if (M.isRef(v)) return M.refText(v);
  if (Array.isArray(v)) return v.map(x => (Array.isArray(x) ? (M.isRef(x) ? M.refText(x) : x.join(' · ')) : String(x))).join(' / ');
  return JSON.stringify(v);
}

/**
 * 글 토막 꼴: units(지금 NAS 원고 토막) 에 edits 를 얹어 고친 곳 목록. applied = { 파일 이름: 고친 원고 글 }
 * @returns {{ name: string, text: string }[]}
 */
function textFiles({ title, folder, when, units, edits, applied }) {
  const { at, missed } = M.resolveEdits(units, edits || []);
  const rows = [...at.entries()].sort((a, b) => a[0] - b[0]).map(([i, e]) => ({ u: units[i], e })).filter(({ u, e }) => u.t !== e.t);
  const lines = head(title, folder, when);
  if (!rows.length && !missed.length) return [{ name: NOTE, text: [...lines, '고친 곳이 없어요 (NAS 원고 그대로).', ''].join('\n') }];
  lines.push(`## 고친 곳 ${rows.length}개`, '');
  for (const { u, e } of rows) lines.push(`- source/${u.f} ${u.line ? `${u.line}째 줄` : ''}`.trim(), `  - 원래: ${quote(u.t)}`, `  - 고침: ${quote(e.t)}`);
  if (missed.length) {
    lines.push('', `## 새 원고에서 자리를 못 찾은 고침 ${missed.length}개`, '', '원고가 바뀌어 앱이 얹지 못했어요. 필요하면 손으로 넣어 주세요.', '');
    for (const e of missed) lines.push(`- source/${e.f}`, `  - 원래: ${quote(e.o)}`, `  - 고침: ${quote(e.t)}`);
  }
  lines.push('', `고친 원고 파일은 이 폴더의 source/ 에 있어요(${Object.keys(applied || {}).join(', ') || '없음'}). NAS source/ 의 같은 파일과 바꿔 쓰면 돼요.`, '');
  const files = [{ name: NOTE, text: lines.join('\n') }];
  for (const [n, t] of Object.entries(applied || {})) files.push({ name: `source/${n}`, text: t });
  return files;
}

/** 12과 꼴: 원래 원고(orig)와 고친 원고(now)를 칸마다 견준 고친 곳 목록 + 고친 원고 전체(json) */
function lessonFiles({ title, folder, when, orig, now, books }) {
  const lines = head(title, folder, when);
  const rows = [];
  (now || []).forEach((l, i) => {
    const before = new Map(M.lessonFields((orig || [])[i] || {}, books).map(f => [f.path.join('.'), f]));
    for (const f of M.lessonFields(l, books)) {
      const b = before.get(f.path.join('.'));
      if (b && JSON.stringify(b.value) === JSON.stringify(f.value)) continue;
      rows.push({ no: l.no != null ? l.no : i + 1, label: f.label, group: f.group, o: b ? valueText(b.value) : '(없던 칸)', t: valueText(f.value) });
    }
  });
  if (!rows.length) return [{ name: NOTE, text: [...lines, '고친 곳이 없어요 (NAS 원고 그대로).', ''].join('\n') }];
  lines.push(`## 고친 곳 ${rows.length}개`, '');
  for (const r of rows) lines.push(`- ${r.no}과 · ${r.label} (${r.group})`, `  - 원래: ${quote(r.o)}`, `  - 고침: ${quote(r.t)}`);
  lines.push('', '고친 원고 전체는 source/고친 원고.json 에 있어요 (content*.py 의 L 과 같은 차례).', '');
  return [{ name: NOTE, text: lines.join('\n') }, { name: 'source/고친 원고.json', text: JSON.stringify(now, null, 1) }];
}

/**
 * HTML 책: units(지금 NAS HTML 의 [data-id] 토막)과 ids({ id: 고친 조각 })로 고친 곳 목록 + 고친 글.json.
 * 고친 글.json 은 규약대로 { data-id: HTML 조각 } — 리소스 개발 쪽이 같은 id 의 글을 바꿔 넣으면 된다
 */
function htmlFiles({ title, folder, when, units, ids }) {
  const keys = Object.keys(ids || {});
  const lines = head(title, folder, when).map(l => l.replace('NAS 원본(source/)', 'NAS 원본(html/)').replace('원고를 새로 올릴 때', 'HTML 을 새로 올릴 때'));
  if (!keys.length) return [{ name: NOTE, text: [...lines, '고친 곳이 없어요 (NAS HTML 그대로).', ''].join('\n') }];
  const by = new Map((units || []).map(u => [u.key || u.id, u]));
  const found = keys.filter(k => by.has(k)), lost = keys.filter(k => !by.has(k));
  lines.push(`## 고친 곳 ${found.length}개`, '');
  for (const k of found) {
    const u = by.get(k);
    lines.push(`- data-id="${u.id}"${u.eds && u.eds.length ? ` (${u.eds.join(', ')})` : ''}`, `  - 원래: ${quote(u.t)}`, `  - 고침: ${quote(textOf(ids[k]))}`);
  }
  if (lost.length) {
    lines.push('', `## 새 HTML 에서 자리를 못 찾은 고침 ${lost.length}개`, '', '그 data-id 가 지금 HTML 에 없어 앱이 얹지 못했어요. 필요하면 손으로 넣어 주세요.', '');
    for (const k of lost) lines.push(`- data-id="${k}"`, `  - 고침: ${quote(textOf(ids[k]))}`);
  }
  lines.push('', '고친 글 전체는 이 폴더의 고친 글.json 에 있어요 ({ data-id: 고친 글(HTML 조각) }). 같은 data-id 의 글을 바꿔 넣으면 돼요.', '');
  const json = {};
  for (const k of keys) json[k] = ids[k];
  return [{ name: NOTE, text: lines.join('\n') }, { name: '고친 글.json', text: JSON.stringify(json, null, 1) }];
}

/** 고친 것이 없을 때 (되돌림) */
function emptyFiles({ title, folder, when }) {
  return [{ name: NOTE, text: [...head(title, folder, when), '고친 곳이 없어요 (NAS 원고 그대로).', ''].join('\n') }];
}

module.exports = { textFiles, lessonFiles, htmlFiles, emptyFiles, valueText, NOTE };
