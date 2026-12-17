/**
 * PDF 색 입히기 일꾼 — 메인 프로세스가 utilityProcess.fork 로 따로 띄워 일 하나를 맡긴다(lib/pdfrecolor.js).
 * 큰 인쇄용 PDF 를 읽고 쓰는 동안에도 앱 창이 멈추지 않게. 결과를 보내면 메인이 이 프로세스를 끝낸다.
 *   { job: 'recolor', inFile, outFile, design, palette? } → 색을 바꿨으면 outFile 에 쓰고 { ok, changed, palette, stats }
 *     (palette: 책 전체에 쓸 틀 색 — 없으면 이 PDF 에서 찾는다)
 *   { job: 'palette', inFile }                  → { ok, palette }
 */
'use strict';
const fs = require('fs');

process.parentPort.once('message', async (e) => {
  const { job, inFile, outFile, design, palette } = (e && e.data) || {};
  try {
    const { recolorPdf, pdfPalette } = require('./pdfrecolor');
    const bytes = fs.readFileSync(inFile);
    if (job === 'palette') {
      process.parentPort.postMessage({ ok: true, palette: await pdfPalette(bytes) });
      return;
    }
    const r = await recolorPdf(bytes, design, { palette: palette || undefined });
    if (r.changed) {
      // 다 쓴 뒤에 이름을 바꿔, 쓰다 멈춘 반쪽 파일을 앱이 열지 않게
      const part = `${outFile}.part`;
      fs.writeFileSync(part, r.bytes);
      fs.renameSync(part, outFile);
    }
    process.parentPort.postMessage({ ok: true, changed: r.changed, palette: r.palette, stats: r.stats });
  } catch (err) {
    if (outFile) try { fs.rmSync(`${outFile}.part`, { force: true }); } catch { /* 못 지움 */ } // 쓰다 멈춘 반쪽 파일 — 답을 보내면 곧 끝나니 바로 지운다
    process.parentPort.postMessage({ ok: false, error: (err && err.message) || String(err), encrypted: !!(err && err.encrypted), code: (err && err.code) || '' });
  }
});
