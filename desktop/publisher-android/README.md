# WOLKO Publisher 안드로이드 앱

데스크톱 WOLKO Publisher(`desktop/sourcebook`)와 같은 팀 책장을 폰에서 보는 앱입니다. Capacitor 로 폰 화면(`src/`)을 감싸 APK 로 만듭니다.

## 폰에서 되는 것
- 월코 포탈 계정으로 로그인 (데스크톱과 같은 `/api/hub/account-login`)
- 팀 책장: NAS 「앱용 HTML 책」으로 꽂힌 HTML 책만 (책 폴더의 표지 그림이 있으면 그 그림)
- 책 읽기: 판 고르기(12주·4주 교사용·초등용·중고등용 …), 과로 가기, 글자 크게·작게. 「결정 필요」 표시가 있는 글은 점선으로
- 글 고치기: `data-id` 가 달린 글을 눌러 고치면 데스크톱과 같은 규칙으로 책(`manuscript.ids`)에 저장하고, 같은 글이 있는 모든 판에 들어갑니다. NAS 책 폴더의 「앱 수정본」(고친 곳.md · 고친 글.json)도 데스크톱과 같은 꼴로 씁니다
- 함께 고치기: 5초마다 다른 분이 고친 글을 받아 바로 보여 주고, 같은 글을 그사이 다른 분이 고쳤으면 어느 글로 둘지 묻습니다. 「보는 중 · 고치는 중」도 데스크톱과 서로 보입니다

## 새 판 (0.1.1~)
- `package.json` 판을 올리고 `publisher-android-v<판>` 태그를 올리면 Actions 가 정식 서명 APK 로 GitHub 릴리스를 냅니다 (태그 판은 정식 열쇠 비밀값이 있어야 만듭니다).
- 앱은 책장을 처음 열 때 이 저장소 릴리스를 보고, 새 판이 있으면 「새 판 받기」를 띄웁니다. 누르면 폰 브라우저가 APK 를 받고, 받은 파일을 열어 「업데이트」를 누르면 책·로그인은 그대로 남은 채 바뀝니다 (`src/update.js`).
- 같은 서명 열쇠로 만든 판끼리만 덮어 깔립니다. 테스트용(debug) 서명 판을 깐 폰은 처음 한 번 지우고 정식 판을 깔아야 합니다.

## 폰에서 빠진 것 (컴퓨터에서)
번역, 모듈 넣기, HTML 책 올리기, PDF 받기·인쇄소용 PDF, 디자인·표지 그림 만들기, Claude 대화, 이 컴퓨터 폴더로 꽂은 책, PDF 로만 된 완성본.

## 만들기
- Node 24 이상 (Capacitor 9). `npm ci && npm test && npm run build` → `www/`
- APK 는 GitHub Actions `publisher-android` 가 만듭니다 (`npx cap add android` → 아이콘 → `gradlew assembleDebug|assembleRelease`). `android/` 폴더는 저장소에 두지 않고 매번 새로 만듭니다.
- 서명: 저장소 비밀값 `ANDROID_KEYSTORE_BASE64`·`ANDROID_KEYSTORE_PASSWORD`·`ANDROID_KEY_ALIAS`·`ANDROID_KEY_PASSWORD` 가 있으면 정식 서명, 없으면 테스트용 서명(열쇠는 Actions 캐시에 두어 이어 씁니다. 캐시가 지워지면 한 번 지우고 다시 깔아야 합니다).
- 판 번호: `package.json` 의 version 이 앱 판 이름, Actions 실행 번호가 versionCode.

## 서버
데스크톱과 같은 `/api/sourcebook/*` 를 그대로 씁니다. 폰(웹뷰)이 파일을 받을 수 있게 `modules/source`(파일 받기)와 `books/:id/cover`(그림) 응답에 `Access-Control-Allow-Origin: *` 를 더했습니다 (로그인 토큰이 있어야 하는 것은 같습니다).

HTML 책 규칙·고친 글 얹기·앱 수정본 글은 `desktop/sourcebook/src/lib/htmlbook.js`·`editednas.js` 를 그대로 묶어 씁니다 (`src/core.js`).
