'use strict';
/** 프로젝트 저장 — 사용자 폴더(userData)/projects/<id>.json. 쓰기는 임시 파일 → 이름 바꾸기로 안전하게. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function createStore(baseDir) {
  const dir = path.join(baseDir, 'projects');
  fs.mkdirSync(dir, { recursive: true });
  const file = (id) => {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('잘못된 프로젝트 id');
    return path.join(dir, `${id}.json`);
  };
  return {
    newId: () => `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    list() {
      return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
        try {
          const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
          let total = 0, translated = 0;
          for (const s of p.sections || []) for (const b of s.blocks || []) { total++; if (b.status === 'translated' || b.status === 'approved') translated++; }
          const bk = p.booklet || {};
          return { id: p.id, title: p.titleKo || p.title, sourceName: p.sourceName, updatedAt: p.updatedAt, stage: p.stage, theme: bk.theme || 'wave', series: bk.series || '', bookTitle: bk.title || '', total, translated };
        } catch { return null; }
      }).filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    },
    load: (id) => JSON.parse(fs.readFileSync(file(id), 'utf8')),
    save(project) {
      project.updatedAt = new Date().toISOString();
      const f = file(project.id);
      fs.writeFileSync(`${f}.tmp`, JSON.stringify(project));
      fs.renameSync(`${f}.tmp`, f);
      return project;
    },
    remove: (id) => fs.rmSync(file(id), { force: true }),
  };
}
module.exports = { createStore };
