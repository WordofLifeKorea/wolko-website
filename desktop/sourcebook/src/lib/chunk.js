'use strict';
/** 번역 묶음 — 장을 넘지 않고, 묶음마다 글자 수·문단 수를 제한한다. 이미 번역된 문단은 건너뛴다. */
function batches(project, { maxChars = 6000, maxSegments = 30 } = {}) {
  const out = [];
  for (const s of project.sections) {
    let cur = [];
    let chars = 0;
    for (const b of s.blocks) {
      if (b.status !== 'pending' && b.status !== 'failed') continue;
      if (cur.length && (chars + b.src.length > maxChars || cur.length >= maxSegments)) { out.push({ sectionId: s.id, blocks: cur }); cur = []; chars = 0; }
      cur.push(b);
      chars += b.src.length;
    }
    if (cur.length) out.push({ sectionId: s.id, blocks: cur });
  }
  return out;
}

/** 흐름을 맞추도록 이 묶음 바로 앞에서 번역된 문단 몇 개를 보낸다 */
function previousContext(project, firstBlockId, n = 4) {
  const all = project.sections.flatMap(s => s.blocks);
  const i = all.findIndex(b => b.id === firstBlockId);
  return all.slice(Math.max(0, i - n), i).filter(b => b.ko).map(b => b.ko).join('\n');
}

module.exports = { batches, previousContext };
