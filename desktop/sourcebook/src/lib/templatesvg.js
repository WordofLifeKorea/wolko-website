'use strict';
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

/**
 * 틀이 <img> 로 넣은 .svg 그림 글 (받아 둔 원고 폴더 안의 것만 — 바로가기(symlink)로 밖을 가리키는 것도 빼고, 2MB 까지).
 * 디자인 색으로 바꿔 넣으려고. 한 번 짜는 동안 같은 그림은 한 번만 읽는다
 */
function templateSvg(srcDir) {
  let root;
  try { root = fs.realpathSync(path.resolve(srcDir)); } catch { return () => null; }
  const seen = new Map();
  const read = (src) => {
    let f;
    try { f = /^file:/i.test(src) ? fileURLToPath(src) : path.resolve(root, decodeURIComponent(src.split(/[?#]/)[0])); } catch { return null; }
    if (!/\.svg$/i.test(f)) return null;
    try { f = fs.realpathSync(f); } catch { return null; }
    const rel = path.relative(root, f);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !/\.svg$/i.test(f)) return null;
    try { return fs.statSync(f).size <= 2 * 1024 * 1024 ? fs.readFileSync(f, 'utf8') : null; } catch { return null; }
  };
  return (src) => { if (!seen.has(src)) seen.set(src, read(src)); return seen.get(src); };
}

module.exports = { templateSvg };
