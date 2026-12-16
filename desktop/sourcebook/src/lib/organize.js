'use strict';
/**
 * 자동 정리 — 읽어 온 블록을 장(section)으로 나누고, 문단마다 종류를 붙인다.
 * 종류: heading(장 제목) subheading paragraph list quote scripture question note
 */
const BOOKS = 'Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Songs|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation';
const REF = new RegExp(`(?:[1-3]\\s?)?(?:${BOOKS})\\.?\\s+\\d{1,3}:\\d{1,3}(?:[-–]\\d{1,3})?`, 'i');
const REF_AT_END = new RegExp(`[(\\[—–-]\\s*${REF.source}(?:\\s*\\(?[A-Z]{2,5}\\)?)?\\s*[)\\]]?\\s*\\.?$`, 'i');
const NOTE_START = /^(\*\*)?(leader('s)? (note|tip)|note|tip|teacher('s)? note|for leaders?)\b[:.]?/i;

function classify(b) {
  const t = b.text;
  if (b.tag === 'li') return /\?\s*\**$/.test(t) ? 'question' : 'list';
  if (b.tag === 'quote') return REF_AT_END.test(t) || /^["“]/.test(t) && REF.test(t) ? 'scripture' : 'quote';
  if (NOTE_START.test(t)) return 'note';
  if (/^["“].{10,}["”]\s*/.test(t) && REF_AT_END.test(t)) return 'scripture';
  if (/\?\s*\**$/.test(t) && t.length < 400) return 'question';
  return 'paragraph';
}

/**
 * @param {{tag:string,text:string}[]} raw
 * @param {string} fallbackTitle 제목이 하나도 없을 때 쓸 장 이름(파일 이름)
 */
function organize(raw, fallbackTitle) {
  const titleBlock = raw.find(b => b.tag === 'title');
  raw = raw.filter(b => b.tag !== 'title');
  const headingTags = raw.filter(b => /^h[1-6]$/.test(b.tag)).map(b => +b.tag[1]);
  // 문서에서 가장 높은 단계의 제목(보통 h1, 없으면 h2)을 장 나눔 기준으로 쓴다. 그 단계가 한 번뿐이면(문서 제목) 다음 단계로 나눈다.
  let top = headingTags.length ? Math.min(...headingTags) : 0;
  let docTitle = titleBlock ? titleBlock.text : '';
  if (!docTitle && top && headingTags.filter(h => h === top).length === 1 && headingTags.some(h => h > top)) {
    docTitle = raw.find(b => b.tag === `h${top}`).text;
    top = Math.min(...headingTags.filter(h => h > top));
  }
  const sections = [];
  let cur = null;
  const start = (title) => { cur = { id: `s${sections.length + 1}`, title, blocks: [] }; sections.push(cur); };
  for (const b of raw) {
    if (docTitle && b.tag !== 'p' && b.text === docTitle && !cur) continue;
    const h = /^h([1-6])$/.exec(b.tag);
    if (h && +h[1] <= top) { start(b.text); cur.blocks.push(mk(cur, 'heading', b.text)); continue; }
    if (!cur) start(docTitle || fallbackTitle || '본문');
    cur.blocks.push(mk(cur, h ? 'subheading' : classify(b), b.text, b.ordered));
  }
  return { docTitle: docTitle || (sections[0] && sections[0].title) || fallbackTitle || '', sections };
}

function mk(section, type, text, ordered) {
  const b = { id: `${section.id}-b${section.blocks.length + 1}`, type, src: text, ko: '', status: 'pending' };
  if (ordered) b.ordered = true;
  return b;
}

function stats(project) {
  let total = 0, translated = 0, approved = 0, words = 0;
  for (const s of project.sections) for (const b of s.blocks) {
    total++;
    words += b.src.split(/\s+/).filter(Boolean).length;
    if (b.status !== 'pending' && b.status !== 'failed') translated++;
    if (b.status === 'approved') approved++;
  }
  return { total, translated, approved, words };
}

/**
 * 이미 한국어로 된 문서인지 (NAS 모듈에는 손으로 옮긴 한국어 원고가 많다). 글자 중 한글이 60% 를 넘으면 한국어로 본다.
 * 한국어 문서는 번역하지 않고 문단을 그대로 옮겨 「번역됨」으로 둔다 — 그러면 바로 두 판으로 엮을 수 있다.
 */
function isKoreanDoc(sections) {
  let hangul = 0, latin = 0;
  for (const s of sections) for (const b of s.blocks) {
    hangul += (b.src.match(/[\uAC00-\uD7A3\u3131-\u318E]/g) || []).length;
    latin += (b.src.match(/[A-Za-z]/g) || []).length;
  }
  return hangul + latin > 0 && hangul / (hangul + latin) > 0.6;
}
/** 한국어 문서의 문단을 번역문 칸에 그대로 옮긴다 (sections 를 바꾼다) */
function keepKorean(sections) {
  for (const s of sections) for (const b of s.blocks) { b.ko = b.src; b.status = 'translated'; }
  return sections;
}

module.exports = { organize, classify, stats, isKoreanDoc, keepKorean };
