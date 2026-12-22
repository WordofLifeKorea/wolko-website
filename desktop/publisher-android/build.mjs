// www/ 를 만든다: src/main.js(+ 데스크톱 앱의 htmlbook·editednas)를 한 파일로 묶고, 화면 파일과 Pretendard 글꼴을 베낀다
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
// --web: 홈페이지 웹 판 (public/publisher/, 로그인해야 책이 보인다). 없으면 안드로이드 앱용 www/
const WEB = process.argv.includes('--web');
const www = WEB ? join(here, '..', '..', 'public', 'publisher') : join(here, 'www');
const fonts = join(here, '..', 'sourcebook', 'src', 'renderer', 'fonts', 'pretendard');
rmSync(www, { recursive: true, force: true });
mkdirSync(join(www, 'fonts'), { recursive: true });
await build({
  entryPoints: [join(here, 'src', 'main.js')], bundle: true, format: 'iife', platform: 'browser', target: ['chrome100'],
  outfile: join(www, 'app.js'), minify: true, define: { __APP_VERSION__: JSON.stringify(version), __WEB__: JSON.stringify(WEB) }, legalComments: 'none', logLevel: 'warning',
});
for (const f of ['index.html', 'app.css']) cpSync(join(here, 'src', f), join(www, f));
cpSync(fonts, join(www, 'fonts'), { recursive: true });
// 앱 판 번호를 화면에 (package.json)
writeFileSync(join(www, 'index.html'), readFileSync(join(www, 'index.html'), 'utf8').replace('<p class="brand">WOLKO Publisher</p>\n      <h1>월코', `<p class="brand">WOLKO Publisher ${version}</p>\n      <h1>월코`));
if (WEB) {
  // 검색에 걸리지 않게, 폰 말 대신 웹 말로
  writeFileSync(join(www, 'index.html'), readFileSync(join(www, 'index.html'), 'utf8')
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="robots" content="noindex, nofollow">')
    .replace('<title>WOLKO Publisher</title>', '<title>WOLKO Publisher (웹)</title>')
    .replace('폰에서는 HTML 책을 읽고 문구를 고칠 수 있어요.', '웹에서도 HTML 책을 읽고 문구를 고칠 수 있어요.'));
}
console.log(WEB ? 'public/publisher 준비됨' : 'www 준비됨');
