# 월코 소스북 (번역·편집 데스크톱 프로그램)

미디어·소스 팀이 Dare to Share 같은 영어 사역 모듈·북클릿을 한국 교회 정서와 월코 용어에 맞는 한국어 책자로 만드는 Windows·Mac 프로그램입니다.

## 하는 일
1. **올리기** — Word(.docx), 글자가 있는 PDF, 텍스트(.txt/.md). 끌어다 놓아도 됩니다.
2. **자동 정리** — 장(제목 기준)으로 나누고 문단마다 종류(장 제목·소제목·본문·목록·성경 인용·토의 질문·인도자 노트)를 붙입니다.
3. **번역** — 월코 포탈 계정으로 로그인하면 홈페이지 서버(`/api/sourcebook/translate`)를 거쳐 Claude 가 번역합니다. 한국 기독교 출판 문체, 개역개정, 월코 용어집을 따릅니다. 진행 상황이 단계·막대로 보이고, 멈췄다 이어서 할 수 있습니다.
4. **감수** — 원문과 번역을 나란히 보고 고칩니다. 고른 단어를 바로 **용어집에 넣기**(팀 공용, 작업할수록 쌓임).
5. **책자** — A5 인쇄용 PDF. 테마 4가지(물결·새벽·들판·먹)로 책자마다 다른 느낌을 줍니다.
6. **책자 메모** — 미리보기에서 문단을 눌러 메모를 남기면 Claude 가 고친 안을 보여 주고, 사람이 보고 반영합니다. 반영한 것은 되돌릴 수 있습니다.

## 보안
- Claude API 키는 **홈페이지 서버(Cloudflare 비밀값 `ANTHROPIC_API_KEY`)에만** 있습니다. 프로그램에는 들어가지 않습니다.
- 프로그램은 포탈 로그인 토큰만 가지며, 운영체제 보안 저장소(맥 키체인 / 윈도우 DPAPI)로 암호화해 둡니다.
- 서버 선택 환경변수: `SOURCEBOOK_MODEL`(기본 `claude-opus-5-5`), `SOURCEBOOK_EFFORT`(기본 `high`).

## 개발
```bash
cd desktop/sourcebook
npm install
npm start          # 프로그램 실행
npm test           # 정리·책자·통신 시험
```

## 새 버전 내보내기 (자동 업데이트)
1. `package.json` 의 `version` 을 올립니다 (예: 0.1.0 → 0.2.0).
2. GitHub 저장소 변수 `SOURCEBOOK_UPDATE_URL` 에 NAS 업데이트 주소를 넣어 둡니다 (예: `https://updates.wolko.org`). 한 번만 하면 됩니다.
3. `sourcebook-v0.2.0` 태그를 올리거나 Actions 의 **sourcebook-build** 를 실행하면 Windows·Mac 설치 파일이 만들어집니다.
4. 결과 파일(`latest.yml`, `latest-mac.yml`, `*.exe`, `*.dmg`, `*.zip`, `*.blockmap`)을 NAS 의 `nas/sourcebook-updates/releases` 폴더에 복사합니다.
5. 켜져 있는 프로그램은 4시간마다(그리고 켤 때) 새 버전을 확인해 받아 두고, 화면 위 「새 버전 … 다시 시작」을 누르거나 다음에 끌 때 설치됩니다.

### NAS 업데이트 서버
`nas/sourcebook-updates` 에서 `docker compose up -d`. 내려받기 전용(정해진 확장자만, 업로드 없음)이고, 기존 docs 터널(`wolko-docs_default`)에 붙여 HTTPS 주소로 엽니다.

### 서명
- **Mac**: 자동 업데이트는 Apple 개발자 인증서로 서명·공증한 앱에서만 됩니다(Apple Developer Program, 연 99달러). 인증서가 준비되기 전에는 첫 설치 때 「확인되지 않은 개발자」 안내가 나오고, 새 버전은 직접 내려받아 덮어써야 합니다.
- **Windows**: 서명 없이도 자동 업데이트는 되지만 첫 설치 때 SmartScreen 경고가 나옵니다.
