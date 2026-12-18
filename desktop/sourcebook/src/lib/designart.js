/**
 * 디자인 표지 그림을 이 컴퓨터에 받아 둔다 (서버가 Gemini 로 그린 그림 → <앱 자료>/design-art/<디자인 id>.jpg 와 작은 .thumb.jpg).
 * 책자·두 판 책 PDF 와 미리보기는 받아 둔 파일(file:)을 표지에 깐다. 같은 책을 다른 사람이 열어도 디자인 id 로 서버에서 받는다.
 * 그림 바꾸기(줄이기·JPEG)는 메인 프로세스가 넘긴 convert(buffer) → { full, thumb } 로 한다 (Electron nativeImage).
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ID_RE = /^[a-z0-9-]{1,40}$/;
/** 없다고 들은 그림은 잠시 다시 묻지 않는다 (책을 열 때마다 서버를 부르지 않게) */
const MISS_MS = 10 * 60 * 1000;

function createDesignArt({ dir, fetchArt, convert, now = () => Date.now() }) {
  const miss = new Map(); // id → 없다고 들은 때
  const pending = new Map(); // id → 받는 중인 약속 (같은 그림을 한꺼번에 여러 번 받지 않게)
  const file = (id, thumb) => path.join(dir(), `${id}${thumb ? '.thumb' : ''}.jpg`);
  const url = (f) => pathToFileURL(f).href;

  function local(id) {
    if (!ID_RE.test(String(id || ''))) return null;
    // 다시 그리면 같은 파일 이름이라 화면이 예전 그림을 기억할 수 있다 → 고친 때를 주소 끝에 붙인다
    const v = (f) => { try { return `${url(f)}?v=${Math.round(fs.statSync(f).mtimeMs)}`; } catch { return null; } };
    const full = v(file(id));
    return full ? { url: full, thumb: v(file(id, true)) || full } : null;
  }

  async function save(id, buf) {
    const { full, thumb } = await convert(buf);
    fs.mkdirSync(dir(), { recursive: true });
    // 반쯤 쓴 파일을 표지에 쓰지 않게 다른 이름으로 쓰고 옮긴다
    const tmp = `${file(id)}.part`;
    fs.writeFileSync(file(id, true), thumb);
    fs.writeFileSync(tmp, full);
    fs.renameSync(tmp, file(id));
    miss.delete(id);
    return local(id);
  }

  /**
   * 그림 주소 { url, thumb } 또는 null.
   *   make: 서버에 없으면 그리게 한다(시안을 막 만들었을 때). again: 새로 그린다.
   *   그냥 부르면 받아 둔 것 → 없으면 서버에 있는지 한 번 묻는다(실패는 null, 오류를 던지지 않음).
   */
  async function get(id, { make = false, again = false } = {}) {
    if (!ID_RE.test(String(id || ''))) return null;
    if (!again) {
      const have = local(id);
      if (have) return have;
      if (!make && miss.has(id) && now() - miss.get(id) < MISS_MS) return null;
    }
    const key = `${id}:${again ? 'again' : make ? 'make' : 'get'}`;
    if (pending.has(key)) return pending.get(key);
    const job = (async () => {
      try {
        const buf = await fetchArt(id, { make, again });
        return await save(id, buf);
      } catch (e) {
        if (make || again) throw e;
        miss.set(id, now());
        return null;
      } finally { pending.delete(key); }
    })();
    pending.set(key, job);
    return job;
  }

  /** 표지에 쓸 주소 (책 디자인 사본 → file: 주소 또는 ''). 그림 설명이 없는 예전 디자인은 묻지 않는다 */
  async function coverPhoto(design) {
    if (!design || !design.id || !(design.art || design.artAt)) return '';
    try { const r = await get(design.id); return r ? r.url : ''; } catch { return ''; }
  }

  return { get, local, coverPhoto };
}

module.exports = { createDesignArt };
