'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../src/update');

const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, body: '고침', assets: [{ name: `wolko-publisher-android-${tag.slice(19)}-release.apk`, browser_download_url: `https://github.com/WordofLifeKorea/wolko-website/releases/download/${tag}/x.apk` }], ...extra });

test('판 견주기', () => {
  assert.ok(U.newer('0.1.10', '0.1.9'));
  assert.ok(!U.newer('0.1.1', '0.1.1'));
  assert.ok(U.newer('1.0.0', '0.9.9'));
});

test('새 APK 고르기: 초안·다른 태그·APK 없는 것·예전 판은 뺀다', () => {
  const list = [rel('publisher-android-v0.1.2'), rel('publisher-android-v0.1.3', { draft: true }), rel('sourcebook-v0.2.30'),
    rel('publisher-android-v0.1.4', { assets: [] }), rel('publisher-android-v0.1.0'), rel('publisher-android-v0.2.0')];
  assert.equal(U.pickUpdate(list, '0.1.1').version, '0.2.0');
  assert.equal(U.pickUpdate([rel('publisher-android-v0.1.1')], '0.1.1'), null);
  assert.equal(U.pickUpdate([rel('publisher-android-v0.1.2', { assets: [{ name: 'a.apk', browser_download_url: 'https://evil.example/a.apk' }] })], '0.1.1'), null);
});
