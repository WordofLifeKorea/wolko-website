// www/ 를 만든다: src/main.js(+ 데스크톱 앱의 htmlbook·editednas)를 한 파일로 묶고, 화면 파일과 Pretendard 글꼴을 베낀다
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const www = join(here, 'www');
const fonts = join(here, '..', 'sourcebook', 'src', 'renderer', 'fonts', 'pretendard');
rmSync(www, { recursive: true, force: true });
mkdirSync(join(www, 'fonts'), { recursive: true });
await build({
  entryPoints: [join(here, 'src', 'main.js')], bundle: true, format: 'iife', platform: 'browser', target: ['chrome100'],
  outfile: join(www, 'app.js'), minify: true, define: { __APP_VERSION__: JSON.stringify(version) }, legalComments: 'none', logLevel: 'warning',
});
for (const f of ['index.html', 'app.css']) cpSync(join(here, 'src', f), join(www, f));
cpSync(fonts, join(www, 'fonts'), { recursive: true });
// 앱 판 번호를 화면에 (package.json)
writeFileSync(join(www, 'index.html'), readFileSync(join(www, 'index.html'), 'utf8').replace('<p class="brand">WOLKO Publisher</p>\n      <h1>월코', `<p class="brand">WOLKO Publisher ${version}</p>\n      <h1>월코`));
console.log('www 준비됨');
