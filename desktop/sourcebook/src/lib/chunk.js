'use strict';
/** 번역 묶음 — 장을 넘지 않고, 묶음마다 글자 수·문단 수를 제한한다. 이미 번역된 문단은 건너뛴다. */
function batches(project, { maxChars = 6000, maxSegments = 30, pick = (b) => b.status === 'pending' || b.status === 'failed', size = (b) => b.src.length } = {}) {
  const out = [];
  for (const s of project.sections) {
    let cur = [];
    let chars = 0;
    for (const b of s.blocks) {
      if (!pick(b)) continue;
      if (cur.length && (chars + size(b) > maxChars || cur.length >= maxSegments)) { out.push({ sectionId: s.id, blocks: cur }); cur = []; chars = 0; }
      cur.push(b);
      chars += size(b);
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

/** 전체 지시로 다듬을 묶음 — 이미 번역된 문단만, 원문+번역 글자 수로 나눈다 */
const reviseBatches = (project) => batches(project, { maxChars: 9000, pick: (b) => !!(b.ko && b.ko.trim()), size: (b) => b.src.length + b.ko.length });

module.exports = { batches, reviseBatches, previousContext };
