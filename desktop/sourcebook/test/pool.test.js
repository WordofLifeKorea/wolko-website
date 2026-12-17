'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runPool, createLimiter } = require('../src/lib/pool');

const tick = (ms) => new Promise(r => setTimeout(r, ms));

test('runPool: 한꺼번에 limit 개까지만 돌리고 모두 끝낸다', async () => {
  let now = 0, most = 0;
  const seen = [];
  await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (x, i) => {
    now++; most = Math.max(most, now);
    await tick(5 + (x % 3) * 3);
    seen.push(i);
    now--;
  });
  assert.strictEqual(most, 3);
  assert.deepStrictEqual(seen.sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6]);
});

test('runPool: 멈추면 새 일을 더 집지 않는다', async () => {
  let stopped = false;
  const ran = [];
  await runPool([1, 2, 3, 4, 5, 6], 2, async (x) => { ran.push(x); await tick(3); if (x === 2) stopped = true; }, { stop: () => stopped });
  assert.ok(ran.length < 6, `멈춘 뒤에도 다 돌았어요: ${ran}`);
});

test('runPool: 하나가 던지면 남은 일은 안 집고, 돌던 일이 끝난 뒤 그 오류를 던진다', async () => {
  const ran = [];
  let finished = 0;
  await assert.rejects(runPool([1, 2, 3, 4, 5], 2, async (x) => {
    ran.push(x);
    if (x === 1) throw Object.assign(new Error('로그인'), { status: 401 });
    await tick(10); finished++;
  }), /로그인/);
  assert.strictEqual(finished, ran.length - 1, '돌던 일은 끝까지 기다려야 해요');
  assert.ok(ran.length <= 2);
});

test('runPool: 빈 목록·limit 0 도 괜찮다', async () => {
  await runPool([], 3, async () => { throw new Error('안 불려야 해요'); });
  const ran = [];
  await runPool([1, 2], 0, async (x) => { ran.push(x); });
  assert.deepStrictEqual(ran, [1, 2]);
});

test('createLimiter: 여러 곳에서 불러도 모두 합쳐 limit 개까지만, 결과·오류는 그대로', async () => {
  const gate = createLimiter(2);
  let now = 0, most = 0;
  const job = (v, fail) => gate(async () => { now++; most = Math.max(most, now); await tick(5); now--; if (fail) throw new Error(v); return v; });
  const out = await Promise.allSettled([job('a'), job('b'), job('c', true), job('d'), job('e')]);
  assert.strictEqual(most, 2);
  assert.deepStrictEqual(out.map(o => o.status === 'fulfilled' ? o.value : `!${o.reason.message}`), ['a', 'b', '!c', 'd', 'e']);
});

test('createLimiter: 곧바로 끝나는 일(마이크로태스크)만 몰려도 limit 를 넘지 않는다', async () => {
  const gate = createLimiter(3);
  let now = 0, most = 0;
  const jobs = [];
  for (let i = 0; i < 12; i++) jobs.push(gate(async () => { now++; most = Math.max(most, now); await null; now--; }));
  // 앞 일이 끝나는 사이에 새로 부르는 쪽도 섞는다
  for (let i = 0; i < 6; i++) { await null; jobs.push(gate(async () => { now++; most = Math.max(most, now); await null; now--; })); }
  await Promise.all(jobs);
  assert.strictEqual(most, 3);
});

test('번역·다듬기·엮기는 Claude 요청을 함께 보낸다 (main.js)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(src, /const PARALLEL = 3;/);
  // 전체 다듬기·엮기 세션·과는 묶음을 함께
  assert.strictEqual((src.match(/await runPool\(todo, PARALLEL,/g) || []).length, 2);
  // 번역은 장을 함께, 한 장 안의 묶음은 차례대로 (흐름 참고가 비지 않게)
  assert.match(src, /await runPool\(lanes, PARALLEL, async \(lane\) => \{ try \{ for \(const batch of lane\)/);
  assert.match(src, /lane\.length < LANE_MAX/);
  // 로그인이 풀리면 함께 가던 요청도 멈춘다
  assert.ok((src.match(/ctl\.abort\(\)/g) || []).length >= 4);
  const se = src.slice(src.indexOf('async function startEditions'), src.indexOf("ipcMain.handle('edition:build'"));
  // 판이 여럿이어도 요청은 문지기 하나로 모두 합쳐 PARALLEL 개까지
  assert.match(se, /const gate = createLimiter\(PARALLEL\)/);
  assert.match(se, /await gate\(async \(\) =>/);
  // 강의안은 공과판이 다 끝난 뒤에 (다 쓴 과를 요약해 보내므로)
  assert.match(se, /for \(const group of \[kinds\.filter\(k => k !== 'lecture'\), kinds\.filter\(k => k === 'lecture'\)\]\)/);
  // 모듈 책 12과 지시 바꾸기는 판들을 함께 나누기 전에 한 번
  assert.ok(se.indexOf('MP.upgradeInstruction(project)') < se.indexOf('for (const group of'));
  assert.strictEqual((se.match(/MP\.shapeUnits\(/g) || []).length, 1);
});
