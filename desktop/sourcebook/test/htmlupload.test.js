'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { htmlUploadFiles, cleanDest, suggestDest } = require('../src/lib/htmlupload');

test('htmlUploadFiles: 책 파일만, images·fonts 한 층, book.json 은 맨 뒤, 못 올리는 파일은 알린다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));
  const mk = (rel, body = 'x') => { const p = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
  ['book.json', 'style.css', '12주 교사용.html', 'images/a.png', 'fonts/P.woff2', 'run.sh', '.DS_Store', '_old.html', 'images/sub/b.png', 'other/c.png'].forEach(f => mk(f));
  const win = process.platform === 'win32'; // 윈도우는 ? 가 든 이름을 만들 수 없다
  if (!win) mk('images/a?.png');
  const { files, skipped } = htmlUploadFiles(dir);
  const names = files.map(f => f.name);
  assert.deepEqual(names.slice(-1), ['book.json']);
  assert.deepEqual([...names].sort(), ['12주 교사용.html', 'book.json', 'fonts/P.woff2', 'images/a.png', 'style.css']);
  assert.ok(files.every(f => f.size === 1));
  assert.deepEqual(skipped, ['_old.html', ...(win ? [] : ['images/a?.png']), 'images/sub/b.png', 'other/c.png', 'run.sh']);
});

test('cleanDest: 「모듈/책」 꼴만, 작업 폴더·위로 가기·이상한 글자는 막는다', () => {
  assert.equal(cleanDest(' /Accelerate/앞으로 나아가라/ '), 'Accelerate/앞으로 나아가라');
  assert.equal(cleanDest('Missing Piece//12과 공과책'), 'Missing Piece/12과 공과책');
  for (const bad of ['', '../x', 'a/./b', 'Mobilize/html', 'x/source', '월코 소스북 설치파일/1', '_archive/x', 'a/b/c/d/e', 'a:b', '.hidden']) assert.equal(cleanDest(bad), null, bad);
});

test('suggestDest: NAS Translations 안이면 그 아래 경로, 아니면 모듈/제목', () => {
  assert.equal(suggestDest('/Volumes/wolko/Media & Resources/Translations/앱용 HTML 책/모빌라이즈 12과', { title: '모빌라이즈' }), '앱용 HTML 책/모빌라이즈 12과');
  assert.equal(suggestDest('/Volumes/wolko/Media & Resources/Translations/Accelerate/앞으로 나아가라', { title: '앞으로' }), '앱용 HTML 책/앞으로 나아가라');
  assert.equal(suggestDest('C:\\Users\\a\\Desktop\\book', { title: '나의 이야기', module: 'My Story' }), '앱용 HTML 책/나의 이야기');
  assert.equal(suggestDest('/tmp/x', { title: 'A/B: 책' }), '앱용 HTML 책/A B  책');
  assert.equal(suggestDest('/Volumes/wolko/Translations/앱용 HTML 책', { title: '새 책' }), '앱용 HTML 책/새 책');
});
