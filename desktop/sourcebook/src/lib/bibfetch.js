'use strict';
/**
 * 원고 틀이 성경 저장본(bib/)에 없는 장을 받으려 할 때(원래 틀은 curl 로 대한성서공회 성경 사이트에서 받는다),
 * 숨은 창 대신 앱 본체가 그 장들을 받아 받아 둔 원고의 bib/ 에 넣는다. fetch 는 밖에서 넘긴다 (앱은 electron net.fetch, 시험은 가짜)
 */
const fs = require('fs');
const path = require('path');

const BIB_PATH = /^bib\/(\d{1,2})_(\d{1,3})\.html$/;
const MAX = 40;
const urlOf = (proto, x) => `${proto}://www.holybible.or.kr/B_GAE/cgi/bibleftxt.php?VR=GAE&VL=${x.vl}&CN=${x.cn}&CV=99`;
const good = (buf) => buf && buf.length >= 2000 && buf.includes('tk4l');

/** 받을 장 [{vl, cn, path}] 이 맞는 꼴인지 — 아니면 Error */
function check(srcDir, need) {
  if (!Array.isArray(need) || !need.length) throw new Error('받을 장이 없어요');
  if (need.length > MAX) throw new Error(`성경 장이 너무 많이 빠져 있어요 (${need.length}장)`);
  return need.map((x) => {
    const m = BIB_PATH.exec(String(x && x.path));
    if (!m || +m[1] !== x.vl || +m[2] !== x.cn || x.vl < 1 || x.vl > 66 || x.cn < 1 || x.cn > 150) throw new Error('알 수 없는 저장 자리예요');
    const abs = path.join(srcDir, 'bib', `${x.vl}_${x.cn}.html`);
    if (!abs.startsWith(srcDir + path.sep)) throw new Error('알 수 없는 저장 자리예요');
    return { ...x, abs };
  });
}

/** 장 하나: https 다음 http, 한 번에 timeoutMs 까지. 본문이 아니면(오류 쪽·로그인 쪽) 다음 길로 */
async function one(fetch, x, timeoutMs) {
  let why = '연결 안 됨';
  for (const proto of ['https', 'http']) {
    try {
      const res = await fetch(urlOf(proto, x), { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) { why = `HTTP ${res.status}`; continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      if (good(buf)) return buf;
      why = '성경 본문이 아닌 쪽';
    } catch (e) { why = e && e.name === 'TimeoutError' ? '시간 초과' : '연결 안 됨'; }
  }
  throw new Error(`${x.vl}_${x.cn}: ${why}`);
}

/**
 * @param {(url: string, init?: object) => Promise<Response>} fetch
 * @returns {(srcDir: string, need: {vl:number, cn:number, path:string}[]) => Promise<void>}
 */
function createFetcher(fetch, { timeoutMs = 20000, parallel = 4 } = {}) {
  return async (srcDir, need) => {
    const list = check(srcDir, need);
    let next = 0;
    let failed = null;
    const worker = async () => {
      while (!failed && next < list.length) {
        const x = list[next++];
        try {
          const buf = await one(fetch, x, timeoutMs);
          fs.mkdirSync(path.dirname(x.abs), { recursive: true });
          fs.writeFileSync(x.abs + '.part', buf);
          fs.renameSync(x.abs + '.part', x.abs);
        } catch (e) { failed = failed || e; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, list.length) }, worker));
    if (failed) throw failed;
  };
}

module.exports = { createFetcher, BIB_PATH, MAX };
