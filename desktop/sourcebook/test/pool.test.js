'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runPool } = require('../src/lib/pool');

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

test('번역·전체 다듬기는 묶음을 함께 보낸다 (main.js)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(src, /const PARALLEL = 3;/);
  assert.strictEqual((src.match(/await runPool\(todo, PARALLEL,/g) || []).length, 2);
});
