/**
 * 원고 없는 완성본 PDF 에 「디자인 만들기」 색 입히기 — PDF 의 색만 바꾼 새 PDF 를 만든다.
 *
 * 원고(source)가 없는 책은 다 짠 PDF 뿐이라 글을 뽑아 다시 짜면 깨진다(띄어쓰기·두 단·머리글).
 * 그래서 글과 쪽은 손대지 않고, 쪽을 그리는 명령 속의 색 값만 디자인 색으로 바꾼다.
 *   바꾸는 것: 칠하기·선 색(rg RG k K sc scn SC SCN — RGB·CMYK), 그러데이션(무늬·음영의 색 함수)
 *   그대로 두는 것: 글자 모양·쪽·위치, 사진·PNG 같은 그림, 회색·흰색·검은색·크림 바탕,
 *                   투명도 가면(SMask), Type3 글꼴, 별색(Separation·DeviceN), 주석
 * 어떤 색을 어떤 색으로 바꿀지는 완성본 HTML 과 같은 규칙이다(lib/findesign.js 의 paletteFromCounts·mapper).
 * PDF 는 색 이름(--teal)이 없으니, 그리는 명령에서 많이 쓴 색으로 틀의 주색·강조색·글자색을 찾는다.
 *
 * 메인 프로세스가 lib/pdfworker.js(따로 도는 프로세스)로 부른다 — 큰 PDF 도 앱 창이 멈추지 않게.
 * 규칙을 바꾸면 lib/pdfcolorcache.js 의 RECOLOR_VERSION 을 올린다 (받아 둔 색 입힌 사본을 다시 만들게).
 */
'use strict';
const zlib = require('zlib');
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } = require('pdf-lib');
const FD = require('./findesign');

// ── 색 공간 ─────────────────────────────────────────
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const hex2 = (n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
function toRgb(kind, v) {
  if (kind === 'rgb') return { r: clamp01(v[0]) * 255, g: clamp01(v[1]) * 255, b: clamp01(v[2]) * 255 };
  if (kind === 'cmyk') { const k = 1 - clamp01(v[3]); return { r: 255 * (1 - clamp01(v[0])) * k, g: 255 * (1 - clamp01(v[1])) * k, b: 255 * (1 - clamp01(v[2])) * k }; }
  if (kind === 'gray') return { r: clamp01(v[0]) * 255, g: clamp01(v[0]) * 255, b: clamp01(v[0]) * 255 };
  return null;
}
function fromRgb(kind, c) {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  if (kind === 'rgb') return [r, g, b];
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 1];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k];
}
const COMPS = { rgb: 3, cmyk: 4, gray: 1 };
/** 숫자 → PDF 숫자 글 (지수 표기 없이, 소수 넷째 자리) */
const fmt = (x) => { const v = Math.round(clamp01(x) * 10000) / 10000; return v === 0 ? '0' : v === 1 ? '1' : String(v); };

/** 색 공간 이름·배열 → { kind: rgb|cmyk|gray|pattern|other, base } */
function csInfo(cs, res, ctx, depth = 0) {
  if (!cs || depth > 8) return { kind: 'other' };
  const o = ctx.lookup(cs);
  if (o instanceof PDFName) {
    const n = o.decodeText();
    if (n === 'DeviceRGB' || n === 'RGB' || n === 'CalRGB') return { kind: 'rgb' };
    if (n === 'DeviceCMYK' || n === 'CMYK') return { kind: 'cmyk' };
    if (n === 'DeviceGray' || n === 'G' || n === 'CalGray') return { kind: 'gray' };
    if (n === 'Pattern') return { kind: 'pattern', base: null };
    const named = res && lookupIn(res, 'ColorSpace', ctx);
    const v = named instanceof PDFDict ? named.get(o) : null;
    return v ? csInfo(v, null, ctx, depth + 1) : { kind: 'other' };
  }
  if (o instanceof PDFArray && o.size()) {
    const head = ctx.lookup(o.get(0));
    const n = head instanceof PDFName ? head.decodeText() : '';
    if (n === 'ICCBased') {
      const s = ctx.lookup(o.get(1));
      const N = s && s.dict ? s.dict.lookup(PDFName.of('N')) : null;
      const k = N instanceof PDFNumber ? N.asNumber() : 0;
      return { kind: k === 3 ? 'rgb' : k === 4 ? 'cmyk' : k === 1 ? 'gray' : 'other' };
    }
    if (n === 'CalRGB') return { kind: 'rgb' };
    if (n === 'CalGray') return { kind: 'gray' };
    if (n === 'Pattern') return { kind: 'pattern', base: o.size() > 1 ? csInfo(o.get(1), res, ctx, depth + 1) : null };
    if (n === 'DeviceRGB' || n === 'DeviceCMYK' || n === 'DeviceGray') return csInfo(head, res, ctx, depth + 1);
  }
  return { kind: 'other' };
}
function lookupIn(dict, key, ctx) {
  const v = dict.get(PDFName.of(key));
  return v ? ctx.lookup(v) : undefined;
}

// ── 쪽 그리기 명령 읽기 ─────────────────────────────────────────
const WS = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DL = new Uint8Array(256); for (const c of '()<>[]{}/%') DL[c.charCodeAt(0)] = 1;
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const OTHER = { t: 'x' };
/**
 * 그리기 명령(content stream)을 훑어 명령마다 fn(op, operands) — 글자열·그림 자료(BI…ID…EI)·주석 안은 건너뛴다.
 * operands: { t: 'n', v, s, e }(숫자, 바이트 자리) | { t: 'name', v } | OTHER
 */
function scanOps(buf, fn) {
  const n = buf.length;
  let i = 0;
  let operands = [];
  const latin = (a, b) => { let s = ''; for (let k = a; k < b; k++) s += String.fromCharCode(buf[k]); return s; };
  while (i < n) {
    const c = buf[i];
    if (WS[c]) { i++; continue; }
    if (c === 37) { while (i < n && buf[i] !== 10 && buf[i] !== 13) i++; continue; } // % 주석
    if (c === 40) { // ( 글자열 )
      let depth = 1; i++;
      while (i < n && depth) { const d = buf[i]; if (d === 92) i += 2; else { if (d === 40) depth++; else if (d === 41) depth--; i++; } }
      operands.push(OTHER); continue;
    }
    if (c === 60) { // << 또는 <16진 글자열>
      if (buf[i + 1] === 60) { i += 2; operands.push(OTHER); continue; }
      i++; while (i < n && buf[i] !== 62) i++; i++; operands.push(OTHER); continue;
    }
    if (c === 62) { i += buf[i + 1] === 62 ? 2 : 1; operands.push(OTHER); continue; }
    if (c === 91 || c === 93 || c === 123 || c === 125) { i++; operands.push(OTHER); continue; }
    if (c === 41) { i++; continue; } // 짝 없는 ) 는 버린다
    if (c === 47) { // /이름
      const s = ++i; while (i < n && !WS[buf[i]] && !DL[buf[i]]) i++;
      operands.push({ t: 'name', v: latin(s, i) }); continue;
    }
    const s = i; while (i < n && !WS[buf[i]] && !DL[buf[i]]) i++;
    const word = latin(s, i);
    if (NUM_RE.test(word)) { operands.push({ t: 'n', v: parseFloat(word), s, e: i }); continue; }
    if (word === 'ID') {
      // 쪽 안에 넣은 그림 자료: 빈칸 하나 뒤부터 「빈칸 EI 빈칸」까지는 그림 바이트다
      i++;
      while (i < n) {
        if (WS[buf[i]] && buf[i + 1] === 69 && buf[i + 2] === 73 && (i + 3 >= n || WS[buf[i + 3]] || DL[buf[i + 3]])) { i += 3; break; }
        i++;
      }
      operands = []; continue;
    }
    fn(word, operands);
    operands = [];
  }
}

/**
 * 그리기 명령에서 색을 바꿀 자리들 [{ s, e, kind, vals }]
 * @param {{ fill, stroke, stack }} [state] 색 공간 — 쪽의 Contents 가 여러 스트림이면 한 줄로 이어 읽으니, 앞 스트림의 색 공간·q 저장이 뒤로 이어진다 (끝난 때 값으로 바뀐다)
 */
function colorSites(buf, res, ctx, state) {
  const sites = [];
  let fillCs = (state && state.fill) || { kind: 'gray' }, strokeCs = (state && state.stroke) || { kind: 'gray' };
  const stack = (state && state.stack) || [];
  const nums = (ops, k) => (ops.length === k && ops.every(o => o.t === 'n') ? ops : null);
  const site = (ops, kind) => { sites.push({ s: ops[0].s, e: ops[ops.length - 1].e, kind, vals: ops.map(o => o.v) }); };
  const setCs = (ops) => { const nm = ops[ops.length - 1]; return nm && nm.t === 'name' ? csInfo(PDFName.of(nm.v), res, ctx) : { kind: 'other' }; };
  const sc = (ops, cs) => {
    let kind = cs.kind;
    let list = ops;
    if (kind === 'pattern') { // 색 없는 무늬: 숫자들 + 무늬 이름 — 숫자가 바탕 색 공간의 색
      if (!cs.base || !ops.length || ops[ops.length - 1].t !== 'name') return;
      kind = cs.base.kind; list = ops.slice(0, -1);
    }
    if (COMPS[kind] && list.length && nums(list, COMPS[kind])) site(list, kind);
  };
  scanOps(buf, (op, ops) => {
    switch (op) {
      case 'q': stack.push([fillCs, strokeCs]); if (stack.length > 4096) stack.shift(); break;
      case 'Q': if (stack.length) [fillCs, strokeCs] = stack.pop(); break;
      case 'rg': if (nums(ops, 3)) site(ops, 'rgb'); fillCs = { kind: 'rgb' }; break;
      case 'RG': if (nums(ops, 3)) site(ops, 'rgb'); strokeCs = { kind: 'rgb' }; break;
      case 'k': if (nums(ops, 4)) site(ops, 'cmyk'); fillCs = { kind: 'cmyk' }; break;
      case 'K': if (nums(ops, 4)) site(ops, 'cmyk'); strokeCs = { kind: 'cmyk' }; break;
      case 'g': if (nums(ops, 1)) site(ops, 'gray'); fillCs = { kind: 'gray' }; break;
      case 'G': if (nums(ops, 1)) site(ops, 'gray'); strokeCs = { kind: 'gray' }; break;
      case 'cs': fillCs = setCs(ops); break;
      case 'CS': strokeCs = setCs(ops); break;
      case 'sc': case 'scn': sc(ops, fillCs); break;
      case 'SC': case 'SCN': sc(ops, strokeCs); break;
      default: break;
    }
  });
  if (state) { state.fill = fillCs; state.stroke = strokeCs; state.stack = stack; }
  return sites;
}

// ── 그러데이션 색 함수 (Function Type 0·2·3·4) ─────────────────────────────────────────
const numArr = (a, ctx) => { const o = ctx.lookup(a); return o instanceof PDFArray ? o.asArray().map(x => { const v = ctx.lookup(x); return v instanceof PDFNumber ? v.asNumber() : 0; }) : null; };
const numOf = (d, key, ctx, def) => { const v = d && d.get(PDFName.of(key)); const o = v ? ctx.lookup(v) : null; return o instanceof PDFNumber ? o.asNumber() : def; };
const dictOf = (o) => (o instanceof PDFDict ? o : o && o.dict instanceof PDFDict ? o.dict : null);

/** PostScript 계산 함수(Type 4)를 풀어 둔다 → (입력들) => 출력들 */
const PS_OPS = {
  abs: (s) => s.push(Math.abs(s.pop())), add: (s) => s.push(s.pop() + s.pop()), sub: (s) => { const b = s.pop(); s.push(s.pop() - b); },
  mul: (s) => s.push(s.pop() * s.pop()), div: (s) => { const b = s.pop(); s.push(b ? s.pop() / b : 0); },
  idiv: (s) => { const b = s.pop(); const a = s.pop(); s.push(b ? Math.trunc(a / b) : 0); }, mod: (s) => { const b = s.pop(); const a = s.pop(); s.push(b ? a % b : 0); },
  neg: (s) => s.push(-s.pop()), ceiling: (s) => s.push(Math.ceil(s.pop())), floor: (s) => s.push(Math.floor(s.pop())),
  round: (s) => s.push(Math.round(s.pop())), truncate: (s) => s.push(Math.trunc(s.pop())), cvi: (s) => s.push(Math.trunc(s.pop())), cvr: () => {},
  sqrt: (s) => s.push(Math.sqrt(Math.max(0, s.pop()))), sin: (s) => s.push(Math.sin(s.pop() * Math.PI / 180)), cos: (s) => s.push(Math.cos(s.pop() * Math.PI / 180)),
  atan: (s) => { const b = s.pop(); const a = s.pop(); let d = Math.atan2(a, b) * 180 / Math.PI; if (d < 0) d += 360; s.push(d); },
  exp: (s) => { const b = s.pop(); s.push(Math.pow(s.pop(), b)); }, ln: (s) => s.push(Math.log(s.pop())), log: (s) => s.push(Math.log10(s.pop())),
  eq: (s) => s.push(s.pop() === s.pop()), ne: (s) => s.push(s.pop() !== s.pop()),
  gt: (s) => { const b = s.pop(); s.push(s.pop() > b); }, ge: (s) => { const b = s.pop(); s.push(s.pop() >= b); },
  lt: (s) => { const b = s.pop(); s.push(s.pop() < b); }, le: (s) => { const b = s.pop(); s.push(s.pop() <= b); },
  and: (s) => { const b = s.pop(); const a = s.pop(); s.push(typeof a === 'boolean' ? a && b : a & b); },
  or: (s) => { const b = s.pop(); const a = s.pop(); s.push(typeof a === 'boolean' ? a || b : a | b); },
  xor: (s) => { const b = s.pop(); const a = s.pop(); s.push(typeof a === 'boolean' ? a !== b : a ^ b); },
  not: (s) => { const a = s.pop(); s.push(typeof a === 'boolean' ? !a : ~a); },
  bitshift: (s) => { const b = s.pop(); const a = s.pop(); s.push(b >= 0 ? a << b : a >> -b); },
  true: (s) => s.push(true), false: (s) => s.push(false),
  dup: (s) => s.push(s[s.length - 1]), exch: (s) => { const b = s.pop(); const a = s.pop(); s.push(b, a); }, pop: (s) => { s.pop(); },
  copy: (s) => { const k = s.pop(); s.push(...s.slice(s.length - k)); }, index: (s) => { const k = s.pop(); s.push(s[s.length - 1 - k]); },
  roll: (s) => { const j = s.pop(); const k = s.pop(); if (k <= 0) return; const part = s.splice(s.length - k, k); const m = ((j % k) + k) % k; s.push(...part.slice(k - m), ...part.slice(0, k - m)); },
};
function compilePs(text) {
  const toks = String(text).match(/[{}]|[^\s{}]+/g) || [];
  let i = 0;
  const block = () => {
    const out = [];
    while (i < toks.length) {
      const t = toks[i++];
      if (t === '{') out.push(block());
      else if (t === '}') return out;
      else if (NUM_RE.test(t) || /^[+-]?\d+\.?\d*[eE][+-]?\d+$/.test(t)) out.push(parseFloat(t));
      else out.push(t);
    }
    return out;
  };
  while (i < toks.length && toks[i] !== '{') i++;
  i++;
  return block();
}
function runPs(code, stack, budget) {
  for (let k = 0; k < code.length; k++) {
    if (--budget.n < 0) throw new Error('PostScript 함수가 너무 길어요.');
    const t = code[k];
    if (typeof t === 'number' || Array.isArray(t)) { stack.push(t); continue; }
    if (t === 'if') { const p = stack.pop(); const c = stack.pop(); if (c) runPs(p, stack, budget); continue; }
    if (t === 'ifelse') { const p2 = stack.pop(); const p1 = stack.pop(); const c = stack.pop(); runPs(c ? p1 : p2, stack, budget); continue; }
    const f = PS_OPS[t];
    if (!f) throw new Error(`모르는 PostScript 명령 ${t}`);
    f(stack);
    if (stack.length > 1000) throw new Error('PostScript 함수 스택이 넘쳐요.');
  }
}

/** 함수 객체 → { type, nIn, nOut, domain, range, calc(xs) } (못 읽으면 null) */
function readFn(ref, ctx, depth = 0) {
  if (depth > 6) return null;
  const o = ctx.lookup(ref);
  const d = dictOf(o);
  if (!d) return null;
  const type = numOf(d, 'FunctionType', ctx, -1);
  const domain = numArr(d.get(PDFName.of('Domain')), ctx) || [0, 1];
  const range = numArr(d.get(PDFName.of('Range')), ctx);
  const nIn = domain.length / 2;
  const clampIn = (xs) => xs.map((x, j) => Math.min(domain[2 * j + 1], Math.max(domain[2 * j], x)));
  const clampOut = (ys) => (range ? ys.map((y, j) => (2 * j + 1 < range.length ? Math.min(range[2 * j + 1], Math.max(range[2 * j], y)) : y)) : ys);
  if (type === 2) {
    const c0 = numArr(d.get(PDFName.of('C0')), ctx) || [0];
    const c1 = numArr(d.get(PDFName.of('C1')), ctx) || [1];
    const N = numOf(d, 'N', ctx, 1);
    return { type, d, nIn: 1, nOut: c0.length, domain, c0, c1, calc: (xs) => { const t = Math.pow(clampIn(xs)[0], N); return clampOut(c0.map((a, j) => a + t * ((c1[j] ?? a) - a))); } };
  }
  if (type === 3) {
    const fns = (ctx.lookup(d.get(PDFName.of('Functions'))) || { asArray: () => [] }).asArray().map(f => readFn(f, ctx, depth + 1));
    if (!fns.length || fns.some(f => !f)) return null;
    const bounds = numArr(d.get(PDFName.of('Bounds')), ctx) || [];
    const encode = numArr(d.get(PDFName.of('Encode')), ctx) || fns.flatMap(() => [0, 1]);
    return {
      type, d, nIn: 1, nOut: fns[0].nOut, domain, fns,
      calc: (xs) => {
        const x = clampIn(xs)[0];
        let k = 0; while (k < bounds.length && x >= bounds[k]) k++;
        const lo = k ? bounds[k - 1] : domain[0], hi = k < bounds.length ? bounds[k] : domain[1];
        const e0 = encode[2 * k] ?? 0, e1 = encode[2 * k + 1] ?? 1;
        const t = hi > lo ? e0 + (x - lo) * (e1 - e0) / (hi - lo) : e0;
        return clampOut(fns[k].calc([t]));
      },
    };
  }
  if (type === 0 && o instanceof PDFRawStream) {
    const size = numArr(d.get(PDFName.of('Size')), ctx);
    const bps = numOf(d, 'BitsPerSample', ctx, 8);
    if (!size || !range || ![1, 2, 4, 8, 12, 16, 24, 32].includes(bps)) return null;
    const nOut = range.length / 2;
    const encode = numArr(d.get(PDFName.of('Encode')), ctx) || size.flatMap(s => [0, s - 1]);
    const decode = numArr(d.get(PDFName.of('Decode')), ctx) || range;
    let data;
    try { data = streamBytes(o); } catch { return null; }
    const count = size.reduce((a, b) => a * b, 1);
    if (data.length * 8 < count * nOut * bps) return null;
    const max = 2 ** bps - 1;
    const read = (idx) => { // idx 번째 값 (bps 비트)
      let bit = idx * bps, v = 0;
      for (let left = bps; left > 0;) {
        const byte = data[bit >> 3], off = bit & 7, take = Math.min(8 - off, left);
        v = v * (2 ** take) + ((byte >> (8 - off - take)) & ((1 << take) - 1));
        bit += take; left -= take;
      }
      return v;
    };
    return {
      type, d, o, nIn, nOut, domain, range, size, bps, decode, count, data, read, max,
      calc: (xs) => { // 가까운 표본 (색 세기와 다시 뽑기에만 쓴다)
        const x = clampIn(xs);
        let idx = 0, mul = 1;
        for (let j = 0; j < nIn; j++) {
          const lo = domain[2 * j], hi = domain[2 * j + 1];
          const e = encode[2 * j] + (hi > lo ? (x[j] - lo) * (encode[2 * j + 1] - encode[2 * j]) / (hi - lo) : 0);
          const p = Math.min(size[j] - 1, Math.max(0, Math.round(e)));
          idx += p * mul; mul *= size[j];
        }
        return Array.from({ length: nOut }, (_, k) => decode[2 * k] + read(idx * nOut + k) * (decode[2 * k + 1] - decode[2 * k]) / max);
      },
    };
  }
  if (type === 4 && o instanceof PDFRawStream && range) {
    let code;
    try { code = compilePs(Buffer.from(streamBytes(o)).toString('latin1')); } catch { return null; }
    const nOut = range.length / 2;
    return {
      type, d, nIn, nOut, domain, range,
      calc: (xs) => {
        const st = clampIn(xs).slice();
        runPs(code, st, { n: 20000 });
        if (st.length < nOut) throw new Error('PostScript 함수 결과가 모자라요.');
        return clampOut(st.slice(st.length - nOut).map(Number));
      },
    };
  }
  return null;
}

// ── 스트림 ─────────────────────────────────────────
function streamBytes(s) {
  if (!(s instanceof PDFRawStream)) return s.getContents ? s.getContents() : new Uint8Array();
  const f = s.dict.lookup(PDFName.of('Filter'));
  if (!f) return s.contents;
  if (f instanceof PDFName && f.decodeText() === 'FlateDecode' && !s.dict.get(PDFName.of('DecodeParms'))) {
    try { return zlib.inflateSync(s.contents); } catch { /* 망가진 꼬리 — 아래 pdf-lib 가 되는 데까지 푼다 */ }
  }
  return decodePDFRawStream(s).decode();
}
/** 같은 사전(Filter 빼고)으로 새 내용을 눌러 담은 스트림 */
function newStream(old, bytes, ctx, extra = {}) {
  const dict = old.dict.clone(ctx);
  dict.delete(PDFName.of('Filter')); dict.delete(PDFName.of('DecodeParms')); dict.delete(PDFName.of('Length')); dict.delete(PDFName.of('DL'));
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) dict.delete(PDFName.of(k)); else dict.set(PDFName.of(k), v); }
  dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
  return PDFRawStream.of(dict, zlib.deflateSync(Buffer.from(bytes)));
}

// ── 문서 훑기 ─────────────────────────────────────────
/**
 * 쪽·양식(Form XObject)·무늬·음영을 모두 훑어 색 자리를 모은다 (바꾸기 전에 한 번)
 * @returns {{ streams: Array, shadings: Array, count: Map<string, number> }}
 */
function collect(doc) {
  const ctx = doc.context;
  const seen = new Set();
  const streams = []; // { ref, stream, bytes, sites }
  const shadings = []; // { sh: PDFDict, kind, fnRef, fn, holder }
  const masks = new Set(); // 투명도 가면(SMask)의 그림 — 밝기로 투명도를 정하니 색을 바꾸지 않는다
  const count = new Map();
  const add = (kind, vals, n = 1) => {
    const c = toRgb(kind, vals);
    if (!c) return;
    const k = `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
    count.set(k, (count.get(k) || 0) + n);
  };
  const key = (x) => (x instanceof PDFRef ? `r${x.objectNumber}.${x.generationNumber}` : x);

  const content = (ref, res, state) => {
    const s = ctx.lookup(ref);
    if (!(s instanceof PDFRawStream) && !(s instanceof PDFStream)) return;
    const k = key(ref instanceof PDFRef ? ref : s);
    if (seen.has(k) || masks.has(k)) return;
    seen.add(k);
    let bytes;
    try { bytes = streamBytes(s); } catch { return; } // 못 푸는 압축은 그대로 둔다
    const sites = colorSites(bytes, res, ctx, state);
    for (const st of sites) add(st.kind, st.vals);
    streams.push({ ref: ref instanceof PDFRef ? ref : null, stream: s, bytes, sites });
  };
  const shading = (shRef, res) => {
    const sh = dictOf(ctx.lookup(shRef));
    if (!sh) return;
    const k = key(shRef instanceof PDFRef ? shRef : sh);
    if (seen.has(k)) return;
    seen.add(k);
    const cs = csInfo(sh.get(PDFName.of('ColorSpace')), res, ctx);
    if (!COMPS[cs.kind] || cs.kind === 'gray') return;
    const bg = numArr(sh.get(PDFName.of('Background')), ctx);
    if (bg && bg.length === COMPS[cs.kind]) add(cs.kind, bg);
    const fnRef = sh.get(PDFName.of('Function'));
    if (!fnRef) return; // 그물 음영(Type 4~7)의 꼭짓점 색은 그대로 둔다
    const fnObj = ctx.lookup(fnRef);
    if (fnObj instanceof PDFArray) return; // 성분마다 함수 — 드물어 그대로 둔다
    const fn = readFn(fnRef, ctx);
    if (!fn || fn.nOut !== COMPS[cs.kind]) return;
    shadings.push({ sh, kind: cs.kind, fnRef, fn });
    for (const c of fnColors(fn)) add(cs.kind, c);
  };
  const resources = (res) => {
    if (!(res instanceof PDFDict)) return;
    const gs = lookupIn(res, 'ExtGState', ctx);
    if (gs instanceof PDFDict) {
      for (const [, v] of gs.entries()) {
        const g = dictOf(ctx.lookup(v));
        const sm = g && ctx.lookup(g.get(PDFName.of('SMask')));
        const G = sm instanceof PDFDict ? sm.get(PDFName.of('G')) : null;
        if (G) masks.add(key(G));
      }
    }
    const xo = lookupIn(res, 'XObject', ctx);
    if (xo instanceof PDFDict) {
      for (const [, v] of xo.entries()) {
        const s = ctx.lookup(v);
        if (!s || !s.dict) continue;
        const st = s.dict.lookup(PDFName.of('Subtype'));
        if (!(st instanceof PDFName) || st.decodeText() !== 'Form') continue;
        if (masks.has(key(v))) continue;
        const own = lookupIn(s.dict, 'Resources', ctx);
        const r = own instanceof PDFDict ? own : res;
        content(v, r);
        if (own instanceof PDFDict) resources(own);
      }
    }
    const pat = lookupIn(res, 'Pattern', ctx);
    if (pat instanceof PDFDict) {
      for (const [, v] of pat.entries()) {
        const p = ctx.lookup(v);
        const pd = dictOf(p);
        if (!pd) continue;
        const pt = numOf(pd, 'PatternType', ctx, 0);
        if (pt === 1 && p.dict) {
          const own = lookupIn(pd, 'Resources', ctx);
          const r = own instanceof PDFDict ? own : res;
          content(v, r);
          if (own instanceof PDFDict) resources(own);
        } else if (pt === 2) {
          const shRef = pd.get(PDFName.of('Shading'));
          if (shRef) shading(shRef, res);
        }
      }
    }
    const shd = lookupIn(res, 'Shading', ctx);
    if (shd instanceof PDFDict) for (const [, v] of shd.entries()) shading(v, res);
  };

  const done = new Set();
  const resOf = (node) => { // 쪽의 Resources (위 Pages 에서 물려받은 것 포함)
    for (let n = node, k = 0; n instanceof PDFDict && k < 32; n = ctx.lookup(n.get(PDFName.of('Parent'))), k++) {
      const r = lookupIn(n, 'Resources', ctx);
      if (r instanceof PDFDict) return r;
    }
    return null;
  };
  for (const page of doc.getPages()) {
    const node = page.node;
    const res = resOf(node);
    // 투명도 가면은 내용을 훑기 전에 모아 둔다
    if (res && !done.has(res)) { done.add(res); resources(res); }
    const c = node.get(PDFName.of('Contents'));
    const list = c ? (ctx.lookup(c) instanceof PDFArray ? ctx.lookup(c).asArray() : [c]) : [];
    const state = { fill: null, stroke: null, stack: [] };
    for (const ref of list) content(ref, res, state);
  }
  return { streams, shadings, count };
}

/** 함수가 내는 색 몇 개 (틀의 색 찾기에 센다) */
function fnColors(fn) {
  if (fn.type === 2) return [fn.c0, fn.c1];
  if (fn.type === 3) return fn.fns.flatMap(fnColors);
  const out = [];
  const steps = 4;
  try {
    if (fn.nIn === 1) for (let k = 0; k <= steps; k++) out.push(fn.calc([fn.domain[0] + (fn.domain[1] - fn.domain[0]) * k / steps]));
    else if (fn.nIn === 2) for (let a = 0; a <= steps; a++) for (let b = 0; b <= steps; b++) out.push(fn.calc([fn.domain[0] + (fn.domain[1] - fn.domain[0]) * a / steps, fn.domain[2] + (fn.domain[3] - fn.domain[2]) * b / steps]));
  } catch { /* 못 돌리는 함수 — 세지 않는다 */ }
  return out;
}

// ── 바꾸기 ─────────────────────────────────────────
function colorMap(palette, design) {
  const map = FD.mapper(palette, design);
  /** (색 공간, 값들) → 새 값들 또는 null(그대로) */
  return (kind, vals) => {
    if (kind === 'gray') return null;
    const c = toRgb(kind, vals);
    if (!c) return null;
    const to = map({ r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) });
    if (!to) return null;
    return fromRgb(kind, to);
  };
}
const pdfNums = (vals, ctx) => ctx.obj(vals.map(v => Number(fmt(v))));

/** 함수의 색을 바꾼다. 바뀌면 true. 새 함수 객체가 필요하면 put(newObj) */
function recolorFn(fn, kind, cmap, ctx, put, memo) {
  if (memo.has(fn.d)) return memo.get(fn.d);
  let changed = false;
  if (fn.type === 2) {
    const a = cmap(kind, fn.c0), b = cmap(kind, fn.c1);
    if (a) { fn.d.set(PDFName.of('C0'), pdfNums(a, ctx)); changed = true; }
    if (b) { fn.d.set(PDFName.of('C1'), pdfNums(b, ctx)); changed = true; }
  } else if (fn.type === 3) {
    const arr = ctx.lookup(fn.d.get(PDFName.of('Functions')));
    fn.fns.forEach((sub, j) => {
      const ref = arr.get(j);
      if (recolorFn(sub, kind, cmap, ctx, (obj) => { if (ref instanceof PDFRef) ctx.assign(ref, obj); else arr.set(j, ctx.register(obj)); }, memo)) changed = true;
    });
  } else if (fn.type === 0) {
    // 표본마다 바꿔 같은 꼴(비트 수)로 다시 담는다
    const { nOut, count, read, max, decode, bps } = fn;
    const out = new Uint8Array(Math.ceil(count * nOut * bps / 8));
    let bit = 0;
    const write = (v) => {
      for (let left = bps; left > 0;) {
        const off = bit & 7, take = Math.min(8 - off, left);
        const part = Math.floor(v / (2 ** (left - take))) & ((1 << take) - 1);
        out[bit >> 3] |= part << (8 - off - take);
        bit += take; left -= take;
      }
    };
    for (let i = 0; i < count; i++) {
      const raw = Array.from({ length: nOut }, (_, k) => read(i * nOut + k));
      const vals = raw.map((r, k) => decode[2 * k] + r * (decode[2 * k + 1] - decode[2 * k]) / max);
      const to = cmap(kind, vals);
      if (to) changed = true;
      if (to) to.forEach((v, k) => { const lo = decode[2 * k], hi = decode[2 * k + 1]; write(Math.round(hi !== lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * max : 0)); });
      else raw.forEach(write);
    }
    if (changed) put(newStream(fn.o, out, ctx));
  } else if (fn.type === 4) {
    // 계산 함수는 고치기 어려워 표를 뽑아 표본 함수(Type 0)로 바꾼다
    const n = fn.nIn === 1 ? 256 : fn.nIn === 2 ? 96 : 0;
    if (n) {
      const nOut = fn.nOut;
      const size = fn.nIn === 1 ? [n] : [n, n];
      const total = fn.nIn === 1 ? n : n * n;
      const out = new Uint8Array(total * nOut);
      const at = (j, p) => fn.domain[2 * j] + (fn.domain[2 * j + 1] - fn.domain[2 * j]) * p / (n - 1);
      try {
        for (let i = 0; i < total; i++) {
          const xs = fn.nIn === 1 ? [at(0, i)] : [at(0, i % n), at(1, Math.floor(i / n))];
          const vals = fn.calc(xs);
          const to = cmap(kind, vals);
          if (to) changed = true;
          (to || vals).forEach((v, k) => { out[i * nOut + k] = Math.round(clamp01(v) * 255); });
        }
      } catch { changed = false; }
      if (changed) {
        const range = Array.from({ length: nOut }, () => [0, 1]).flat();
        const dict = ctx.obj({ FunctionType: 0, Domain: fn.domain, Range: range, Size: size, BitsPerSample: 8, Order: 1, Filter: 'FlateDecode' });
        put(PDFRawStream.of(dict, zlib.deflateSync(Buffer.from(out))));
      }
    }
  }
  memo.set(fn.d, changed);
  return changed;
}

/**
 * PDF 에 디자인 색을 입힌다
 * @param {Uint8Array} bytes  원래 PDF
 * @param {object} design  booklet.design
 * @param {{ palette?: object }} [opts]
 * @returns {Promise<{ bytes: Uint8Array, changed: boolean, palette: object, stats: object }>}
 *   changed 가 false 면 bytes 는 원래 것 그대로 (바꿀 브랜드 색을 못 찾았다)
 */
async function recolorPdf(bytes, design, opts = {}) {
  const doc = await load(bytes);
  const { streams, shadings, count } = collect(doc);
  // 책 전체 틀 색을 받았으면 그것으로 (판마다 같은 색으로) — 거기서 브랜드 색을 못 찾았으면 이 PDF 에서 찾는다
  const own = FD.paletteFromCounts(count, {}, { tintedInk: true });
  const given = opts.palette && (opts.palette.main || opts.palette.accent) ? opts.palette : null;
  const palette = given ? { main: given.main || null, accent: given.accent || null, ink: given.ink || own.ink } : own;
  const stats = { streams: streams.length, sites: streams.reduce((t, s) => t + s.sites.length, 0), shadings: shadings.length, colorsChanged: 0, streamsChanged: 0, shadingsChanged: 0 };
  if (!design || !FD.mapper || (!palette.main && !palette.accent)) return { bytes, changed: false, palette, stats };
  const cmap = colorMap(palette, design);
  const ctx = doc.context;
  for (const st of streams) {
    const parts = [];
    let last = 0, n = 0;
    for (const site of st.sites) {
      const to = cmap(site.kind, site.vals);
      if (!to) continue;
      parts.push(Buffer.from(st.bytes.subarray(last, site.s)), Buffer.from(to.map(fmt).join(' '), 'latin1'));
      last = site.e; n++;
    }
    if (!n) continue;
    parts.push(Buffer.from(st.bytes.subarray(last)));
    const fresh = newStream(st.stream, Buffer.concat(parts), ctx);
    if (st.ref) ctx.assign(st.ref, fresh);
    else { st.stream.dict = fresh.dict; st.stream.contents = fresh.contents; } // 바로 담긴 스트림(드묾)
    stats.colorsChanged += n; stats.streamsChanged++;
  }
  const memo = new Map();
  for (const s of shadings) {
    const put = (obj) => { if (s.fnRef instanceof PDFRef) ctx.assign(s.fnRef, obj); else s.sh.set(PDFName.of('Function'), ctx.register(obj)); };
    let changed = recolorFn(s.fn, s.kind, cmap, ctx, put, memo);
    const bg = numArr(s.sh.get(PDFName.of('Background')), ctx);
    const nb = bg && bg.length === COMPS[s.kind] ? cmap(s.kind, bg) : null;
    if (nb) { s.sh.set(PDFName.of('Background'), pdfNums(nb, ctx)); changed = true; }
    if (changed) stats.shadingsChanged++;
  }
  if (!stats.streamsChanged && !stats.shadingsChanged) return { bytes, changed: false, palette, stats };
  const out = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { bytes: out, changed: true, palette, stats };
}

/** 이 PDF 의 틀 색 { main, accent, ink } (시안 미리보기에 쓴다) */
async function pdfPalette(bytes) {
  const doc = await load(bytes);
  return FD.paletteFromCounts(collect(doc).count, {}, { tintedInk: true });
}

async function load(bytes) {
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  } catch (e) { throw new Error(`PDF 를 읽지 못했어요 (${e.message})`); }
  if (doc.isEncrypted) throw Object.assign(new Error('잠긴(암호를 건) PDF 라 색을 바꿀 수 없어요.'), { encrypted: true });
  return doc;
}

module.exports = { recolorPdf, pdfPalette, _test: { scanOps, colorSites, compilePs, runPs, readFn, toRgb, fromRgb, fmt } };
