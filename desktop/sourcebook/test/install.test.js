'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { installUpdate, macBundle } = require('../src/lib/install');

test('macBundle: 실행 파일에서 .app 경로를 찾는다', () => {
  assert.equal(macBundle('/Applications/Wolko Sourcebook.app/Contents/MacOS/Wolko Sourcebook'), '/Applications/Wolko Sourcebook.app');
  assert.equal(macBundle('/usr/bin/node'), '');
});

test('installUpdate: 윈도우는 조용히 설치하고 다시 띄운다', () => {
  const calls = [];
  const r = installUpdate('C:\\dl\\setup.exe', { platform: 'win32', spawnImpl: (cmd, args) => { calls.push([cmd, args]); return { unref() {} }; } });
  assert.equal(r.mode, 'auto');
  assert.deepEqual(calls[0], ['C:\\dl\\setup.exe', ['/S', '--updated', '--force-run']]);
});

test('installUpdate: 맥에서 쓸 수 있는 자리면 스크립트로 바꿔 넣는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inst-'));
  const exe = path.join(dir, 'Wolko Sourcebook.app', 'Contents', 'MacOS', 'Wolko Sourcebook');
  const calls = [];
  const r = installUpdate('/tmp/x.dmg', { platform: 'darwin', execPath: exe, pid: 42, logDir: dir, spawnImpl: (cmd, args) => { calls.push([cmd, args]); return { unref() {} }; } });
  assert.equal(r.mode, 'auto');
  assert.equal(calls[0][0], '/bin/bash');
  assert.deepEqual(calls[0][1].slice(1, 4), ['/tmp/x.dmg', path.join(dir, 'Wolko Sourcebook.app'), '42']);
});

test('installUpdate: 디스크 이미지에서 바로 연 앱은 손으로 설치하게 둔다', () => {
  const r = installUpdate('/tmp/x.dmg', { platform: 'darwin', execPath: '/Volumes/Wolko/Wolko Sourcebook.app/Contents/MacOS/Wolko Sourcebook', spawnImpl: () => { throw new Error('no'); } });
  assert.equal(r.mode, 'manual');
});
