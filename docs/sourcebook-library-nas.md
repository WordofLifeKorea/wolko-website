# WOLKO Publisher 모듈·업데이트 서비스 (NAS)

NAS 의 `wolko / Media & Resources / Translations` 폴더에 있는 모듈을 WOLKO Publisher(예전 이름 월코 소스북)
책장의 「NAS 모듈」 칸에 보여 주고, 0.1.8 부터는 같은 폴더의 `월코 소스북 설치파일` 에서 새 판 설치 파일을 내주는
작은 서비스입니다. 0.2.15 부터는 앱에서 고친 원고를 책 폴더 안 `앱 수정본` 폴더에 따로 씁니다(그 밖은 읽기만).

```
프로그램 ──(포탈 로그인)──> 홈페이지 서버 /api/sourcebook/modules ──(비밀 토큰)──> NAS 모듈 서비스 ──(읽기만)──> Translations 폴더
```

- 프로그램은 NAS 에 직접 닿지 않습니다. 포탈 계정으로 홈페이지 서버를 거칩니다.
- 서비스는 Translations 폴더를 읽기만 합니다. 쓰는 곳은 책 폴더(`source/build.py` 가 있는 폴더) 안 `앱 수정본` 하나뿐입니다
  (`POST /edited`, `.env` 의 `LIBRARY_WRITE=1` 일 때, compose.yaml 기본값 1). 그 폴더는 「NAS 모듈」 목록에 나오지 않습니다.
- 보여 주는 것: 맨 위 폴더(모듈 하나)와 그 안의 PDF·Word(.docx)·.md·.txt, 맨 위의 낱개 문서.
- 빼는 것: `월코 소스북 설치파일`, 숨김(`.`)·`_` 로 시작하는 이름, `source`·`src`·`에셋`·`assets`·`fonts`·`tools`·`bib`
  같은 작업 폴더, Word 임시 잠금 파일(`~$`). 모듈 폴더 아래 4층까지, 모듈마다 500개까지.
- 설치 전에는 프로그램에서 「NAS 모듈」 칸이 보이지 않을 뿐, 다른 기능은 그대로입니다.
- 업데이트(0.1.8 부터): 프로그램이 NAS 폴더를 못 볼 때(집·출장) 로그인한 계정으로
  `/api/sourcebook/update/latest`·`/api/sourcebook/update/file` 을 거쳐 `월코 소스북 설치파일/<버전>/` 의
  가장 새 설치 파일(맥 `.dmg`, 윈도우 `.exe`)을 받습니다. sha512 는 같은 폴더의 `latest*.yml` 에서 읽습니다.
  이 폴더 이름은 예전 판이 찾는 이름이라 바꾸지 않습니다.

이미 쓰고 있는 파일 게이트웨이(`files.wolko.org`, `nas/camp-files`)와는 따로 돌아갑니다.
그 게이트웨이와 docs.wolko.org 설정은 바꾸지 않습니다.

## 설치 (DSM 관리자)

1. **폴더 만들기.** File Station 에서 `docker` 공유 폴더 안에 `wolko-sourcebook-library` 폴더를 만듭니다.
   (`/volume1/docker/wolko-sourcebook-library`)

2. **파일 넣기.** 저장소의 `nas/sourcebook-library/` 에서 `server.mjs`, `compose.yaml` 두 파일을 그 폴더에 넣습니다.

3. **`.env` 만들기.** 같은 폴더에 `.env` 파일을 만들고 두 줄을 적습니다 (`.env.example` 참고).

   ```
   SOURCEBOOK_LIBRARY_TOKEN=<새로 만든 무작위 값, 32자 이상>
   TRANSLATIONS_DIR="/volume1/wolko/Media & Resources/Translations"
   ```

   - 토큰은 맥 터미널에서 `openssl rand -hex 32` 로 새로 만듭니다. 다른 비밀번호나 `TEACH_NAS_TOKEN` 을 다시 쓰지 않습니다.
     채팅·메일·문서에 붙여 넣지 말고, 이 `.env` 와 아래 6단계의 홈페이지 비밀값 두 곳에만 둡니다.
   - Translations 경로는 File Station 에서 Translations 폴더 → 속성 → 위치로 확인해 그대로 적습니다
     (`wolko` 공유 폴더가 다른 볼륨에 있으면 `/volume2/...` 처럼 바뀝니다). 경로에 빈칸과 `&` 가 있으니 큰따옴표로 감쌉니다.

4. **컨테이너 시작.** Container Manager → 프로젝트 → 만들기. 프로젝트 이름 `wolko-sourcebook-library`,
   경로는 1단계 폴더, 소스는 「기존 docker-compose.yml 사용」으로 `compose.yaml` 을 고르고 빌드·시작합니다.
   - `node:24-alpine` 이미지를 그대로 쓰므로 따로 빌드할 것은 없습니다.
   - 서비스는 NAS 안쪽 `127.0.0.1:8090` 에만 열립니다. 공유기 포트 포워딩은 하지 않습니다.
   - 메모리는 128MiB 로 묶여 있고, 리눅스 권한(capability)은 모두 뺐습니다.

5. **확인.** DSM 에 SSH 로 들어가서:

   ```
   curl -s http://127.0.0.1:8090/health
   ```

   (SSH 가 꺼져 있으면 Container Manager → 컨테이너 → 터미널에서 `wget -qO- http://127.0.0.1:8080/health`)

   - `ok` 가 나오면 됩니다.
   - `library unreadable` (503) 이면 컨테이너가 Translations 폴더를 읽지 못하는 것입니다.
     `.env` 의 경로를 다시 확인하고, 그래도 안 되면 `.env` 에 `LIBRARY_USER=<UID>:<GID>` 한 줄을 더합니다.
     Translations 를 읽을 수 있는 DSM 사용자의 번호로, SSH 에서 `id <사용자이름>` 으로 확인합니다
     (`uid=1026(...) gid=100(users)` 면 `LIBRARY_USER=1026:100`). 컨테이너는 이 한 그룹만 가지므로, Translations 읽기 권한을
     사용자 대신 다른 그룹(예: `groups=...,101(media)`)으로 받았다면 GID 자리에 그 그룹 번호를 적습니다. 바꾼 뒤 프로젝트를 다시 시작합니다.
     컨테이너에 권한(capability)을 더해 푸는 방법은 쓰지 않습니다. NAS 의 다른 폴더까지 읽힐 수 있습니다.
   - 토큰 없이 `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8090/modules` 를 부르면 `401` 이어야 합니다.

6. **터널 주소 연결.** 기존 `wolko-docs-nas` Cloudflare Tunnel 에 공개 호스트 이름을 하나 더합니다.
   - Cloudflare Zero Trust → Networks → Tunnels → `wolko-docs-nas` → Public Hostname 추가
   - 호스트: `library.wolko.org`
   - 서비스: `http://wolko-sourcebook-library-sourcebook-library-1:8080`
     (Container Manager 에 보이는 컨테이너 이름이 다르면 그 이름으로 적습니다)
   - 서비스는 `compose.yaml` 이 `wolko-docs_default` 네트워크에 붙여 두어서 터널 컨테이너가 이름으로 찾을 수 있습니다.
     docs.wolko.org·files.wolko.org 경로와 터널 토큰은 그대로 둡니다.

7. **홈페이지 비밀값.** Cloudflare Pages → 월코 홈페이지 프로젝트 → 설정 → 환경 변수(프로덕션)에
   **암호화**로 두 값을 넣고 다시 배포합니다.

   | 이름 | 값 |
   | --- | --- |
   | `SOURCEBOOK_LIBRARY_URL` | `https://library.wolko.org` (끝에 경로 없이) |
   | `SOURCEBOOK_LIBRARY_TOKEN` | 3단계 `.env` 와 같은 토큰 |

   환경 변수는 새 배포부터 적용됩니다. Pages → 배포 → 최근 배포 「다시 시도」 또는 다음 main 배포를 기다립니다.

8. **프로그램에서 확인.** 월코 소스북 0.1.7 이상(0.1.8 부터 이름 WOLKO Publisher)에서 로그인하면 책장 위에 「NAS 모듈」 칸이 나옵니다.
   모듈을 누르면 문서 목록이 열리고, 「받기」는 내려받기 폴더에 저장, 「책 만들기」는 책장에 새 책을 만듭니다.
   한국어 문서는 번역하지 않고 그대로 옮긴 뒤 두 판(코어 트레이닝판·교회 공과판)으로 엮습니다.

## 업데이트 길 더하기 (0.1.8, 이미 설치한 NAS)

0.1.7 때 설치한 서비스는 모듈 목록만 압니다. 밖에서도 업데이트를 받으려면 `server.mjs` 만 새것으로 바꿉니다.
`.env`·`compose.yaml`·터널·Pages 비밀값은 그대로 둡니다.

1. 저장소 `nas/sourcebook-library/server.mjs` 를 `/volume1/docker/wolko-sourcebook-library/server.mjs` 에 덮어씁니다.
2. Container Manager → 프로젝트 → `wolko-sourcebook-library` → 「다시 시작」(또는 정지 후 시작).
3. 확인: NAS 터미널에서 토큰을 넣어
   `curl -s -H "Authorization: Bearer <토큰>" 'http://127.0.0.1:8090/updates/latest?platform=mac'` 를 부르면
   `{"installer":{"version":"0.1.8",…}}` 처럼 나와야 합니다. 바꾸기 전이면 404 이고, 그때 프로그램은
   「NAS 서비스가 아직 업데이트 받기를 모르는 예전 판이에요」라고 알립니다.

새 판을 낼 때는 예전처럼 `월코 소스북 설치파일/<버전>/` 폴더에 설치 파일과 `latest.yml`·`latest-mac.yml` 을 넣기만 하면
사무실(NAS 폴더)과 밖(홈페이지 서버) 모두 그 판을 찾습니다.

## HTML 책 (0.2.16)

리소스 개발 프로젝트가 「WOLKO 책 HTML 규약 v1」대로 올린 책 폴더(`<책 폴더>/html/book.json`)는 모듈 목록의 `books` 에
적힙니다. `/source/list`·`/source/file` 에 `&dir=html` 을 붙이면 `source/` 대신 그 `html/` 폴더를 같은 규칙으로 읽고,
`/edited` 는 그 책 폴더의 `앱 수정본` 에 `고친 곳.md`·`고친 글.json` 을 씁니다. NAS 서비스(server.mjs)를 이 버전으로
바꿔야 앱에서 HTML 책이 보입니다.

## HTML 책 올리기 (0.2.21)

작업자가 NAS 를 자기 컴퓨터에 직접 붙이지 않고, 앱의 「HTML 책 올리기」로 홈페이지를 거쳐 책을 올립니다
(사용자 결정 2026-12-18). `PUT /upload?path=<책 폴더>&file=<html 안 경로>` 가 몸통의 파일 바이트를 그 책 폴더의
`html/` 에 씁니다. 받는 것은 `book.json`·판 `.html`·`.css`·그림(`.png .jpg .webp .gif .svg`)·글꼴(`.woff2 .woff .otf .ttf`)
이고, 하위 폴더는 `images/`·`fonts/` 한 층뿐입니다(파일 하나 25MB 까지). 없는 모듈·책 폴더는 만들고(4층까지),
`source`·`html`·`앱 수정본`·`월코 소스북 설치파일`·`_`·`.` 로 시작하는 폴더와 링크 폴더에는 쓰지 않습니다.
같은 이름의 파일은 새 판으로 바뀝니다(쓰다 끊겨도 반쪽 파일이 남지 않게 다 쓴 뒤 바꿉니다). 앱에서 고친 글은
`data-id` 로 얹으므로 새 판을 올려도 남습니다. `LIBRARY_WRITE=1` 일 때만 되고, 올리면 모듈 목록을 바로 새로 읽습니다.
NAS 서비스가 예전 판이면 앱이 「예전 판이에요」라고 알리고, 그동안만 「이 컴퓨터에서만 열기」를 쓸 수 있습니다.

바꾸는 순서는 아래 「앱 수정본 쓰기 켜기」와 같습니다(`server.mjs` 를 이 판으로, 예전 것은 `.bak-0.2.20`).

## 앱 수정본 쓰기 켜기 (0.2.15)

앱에서 어체·낱말·제목을 고치면 그 책 폴더 안에 `앱 수정본/고친 곳.md`(원래 → 고친 목록)와
`앱 수정본/source/<고친 원고 파일>`(12과 꼴은 `고친 원고.json`)을 씁니다. NAS 원본 `source/` 는 바꾸지 않습니다.
리소스 개발 프로젝트가 원고를 새로 올릴 때 이 폴더를 보고 고친 곳을 넣습니다.

1. NAS 의 `wolko-sourcebook-library` 폴더에서 `server.mjs`·`compose.yaml` 을 이 판으로 바꿉니다(예전 것은 `.bak-0.2.14`).
2. compose.yaml 은 Translations 를 쓰기 되게 붙입니다(`:ro` 를 뺌). 서버 코드는 `앱 수정본` 밖에는 쓰지 않습니다.
3. Container Manager 에서 프로젝트를 다시 빌드·시작합니다.
4. 쓰기 권한이 없으면 앱에 「NAS 에 고친 원고를 쓰지 못했어요」가 뜹니다. 그때는 `.env` 의 `LIBRARY_USER` 를
   Translations 를 쓸 수 있는 DSM 사용자의 UID:GID 로 맞춥니다. 끄려면 `.env` 에 `LIBRARY_WRITE=0`.

## 운영

- 목록은 30초마다 새로 읽습니다. NAS 에 새 모듈 폴더를 넣으면 잠시 뒤 프로그램에 보입니다
  (프로그램은 1분에 한 번 넘지 않게 목록을 받습니다).
- NAS 가 꺼져 있으면 프로그램은 마지막으로 받은 목록을 보여 주고 「NAS 에 닿지 못했어요」라고 알립니다.
- 「NAS 모듈」 칸을 끄려면 Pages 비밀값 두 개를 지우고 다시 배포합니다. 컨테이너는 멈춰도 다른 서비스에 영향이 없습니다.
- 토큰을 바꿀 때는 `.env` 와 Pages 비밀값을 함께 바꾸고, 프로젝트 재시작과 Pages 재배포를 둘 다 합니다.
- Container Manager 와 `node:24-alpine` 이미지는 NAS 업데이트 때 함께 최신으로 유지합니다.

## 참고

- Container Manager 프로젝트: https://kb.synology.com/en-uk/DSM/help/ContainerManager/docker_project?version=7
- Cloudflare Tunnel: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/
