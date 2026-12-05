#!/usr/bin/env bash
# 화면 확인용 브라우저(Playwright + headless Chromium)를 관리자 권한 없이도 준비한다.
# 원격(클라우드) 세션이나 브라우저가 없는 서버에서 portal-harness.js · live-inject.js 를 돌리기 위한 것.
# 모든 것을 ~/.wolko-browser 한 곳에 둔다(Playwright · 브라우저 · 빠진 시스템 라이브러리). 시스템은 건드리지 않는다.
#
#   bash setup-browser.sh            # 설치(이미 되어 있으면 확인만 하고 끝남)
#   bash setup-browser.sh --hook     # .claude/settings.json 의 SessionStart 훅이 부른다.
#                                    #   원격 세션(CLAUDE_CODE_REMOTE=true)에서만 동작하고, 설치는 뒤에서 돌려
#                                    #   세션 시작을 막지 않는다. 기록: ~/.wolko-browser.log
#
# 설치 뒤 스크립트를 돌릴 때는 env.sh 의 변수가 필요하다(원격 세션에서는 훅이 세션 환경에 넣어 준다):
#   source ~/.wolko-browser/env.sh && node portal-harness.js ...
set -uo pipefail

DIR="${WOLKO_BROWSER_DIR:-$HOME/.wolko-browser}"
case "$DIR" in /*) ;; *) DIR="$PWD/$DIR" ;; esac   # 상대 경로로 줘도 아래 cd 뒤에 어긋나지 않게(폴더는 만들지 않음 — 로컬 훅은 아무것도 안 남겨야)
LIBDIR="$DIR/libs"   # 빠진 라이브러리만 여기에 — 이미 있는 시스템 라이브러리를 가리지 않게
export NODE_PATH="$DIR/node_modules${NODE_PATH:+:$NODE_PATH}"
export PLAYWRIGHT_BROWSERS_PATH="$DIR/browsers"
export LD_LIBRARY_PATH="$LIBDIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

env_lines() {
  echo "export NODE_PATH=\"$DIR/node_modules\${NODE_PATH:+:\$NODE_PATH}\""
  echo "export PLAYWRIGHT_BROWSERS_PATH=\"$DIR/browsers\""
  echo "export LD_LIBRARY_PATH=\"$LIBDIR\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}\""
}

if [ "${1:-}" = "--hook" ]; then
  [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0          # 내 컴퓨터(Mac) 세션에서는 아무것도 안 함
  if [ -n "${CLAUDE_ENV_FILE:-}" ] && ! grep -qs "PLAYWRIGHT_BROWSERS_PATH=\"$DIR/browsers\"" "$CLAUDE_ENV_FILE"; then
    env_lines >> "$CLAUDE_ENV_FILE"                         # 이 세션의 Bash 명령들이 브라우저를 찾게(한 번만)
  fi
  # 훅이 끝난 뒤에도 살아 있게 새 세션으로 떼어 낸다
  if command -v setsid >/dev/null 2>&1; then
    setsid nohup bash "$0" >> "$HOME/.wolko-browser.log" 2>&1 < /dev/null &
  else
    nohup bash "$0" >> "$HOME/.wolko-browser.log" 2>&1 < /dev/null &
  fi
  exit 0
fi

mkdir -p "$DIR" "$LIBDIR"
env_lines > "$DIR/env.sh"

works() {
  node -e "require('playwright').chromium.launch().then(b => b.close()).then(() => process.exit(0), () => process.exit(1))" >/dev/null 2>&1
}
if works; then echo "브라우저 준비됨 (이미 설치되어 있음)"; exit 0; fi

# 같은 때 두 번 돌지 않게(예: 설치 중에 세션을 다시 시작). 10분 넘은 잠금은 죽은 것으로 보고 치운다.
LOCK="$DIR/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || exit 0
  else echo "다른 설치가 진행 중"; exit 0; fi
fi
trap 'rm -rf "$LOCK"' EXIT

cd "$DIR" || exit 1
[ -f package.json ] || npm init -y >/dev/null
[ -d node_modules/playwright ] || npm i --silent playwright || { echo "playwright 설치 실패"; exit 1; }

# 1) 관리자 권한이 있으면 시스템 라이브러리까지 한 번에 시도
if [ "$(id -u)" = "0" ] && npx playwright install --with-deps chromium && works; then
  echo "브라우저 준비됨"; exit 0
fi

# 2) 아니면(또는 1이 막히면) 브라우저만 받고, 빠진 라이브러리는 sudo 없이 .deb 를 받아 필요한 파일만 꺼내 둔다
npx playwright install chromium-headless-shell || { echo "브라우저 설치 실패"; exit 1; }
BIN=$(ls -d "$PLAYWRIGHT_BROWSERS_PATH"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2>/dev/null | tail -1)
missing() { ldd "$BIN" 2>/dev/null | awk '/not found/ {print $1}'; }
if [ -n "$BIN" ] && [ -n "$(missing)" ]; then
  A="$DIR/apt"; STAGE="$DIR/stage"
  mkdir -p "$A/lists/partial" "$A/cache/archives/partial" "$DIR/debs" "$STAGE"
  O=(-o "Dir::State::Lists=$A/lists" -o "Dir::Cache=$A/cache" -o Debug::NoLocking=1)
  apt-get "${O[@]}" update >/dev/null 2>&1
  cd "$DIR/debs" || exit 1
  for p in libnspr4 libnss3 libatk1.0-0 libatk1.0-0t64 libatk-bridge2.0-0 libatk-bridge2.0-0t64 libatspi2.0-0 libatspi2.0-0t64 \
           libdbus-1-3 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libxkbcommon0 libasound2 libasound2t64 \
           libwayland-server0 libdrm2 libxshmfence1 libxi6 libxext6 libxrender1 libx11-6 libxcb1 libxau6 libxdmcp6 \
           libbsd0 libmd0 libexpat1 libglib2.0-0 libglib2.0-0t64 libcups2 libcups2t64; do
    apt-get "${O[@]}" download "$p" >/dev/null 2>&1 || true   # 배포판마다 이름이 달라 없는 것은 건너뜀
  done
  for f in ./*.deb; do [ -e "$f" ] && dpkg-deb -x "$f" "$STAGE"; done
  # 빠졌다고 나오는 것만 libs 로 옮긴다. 옮긴 파일이 또 다른 빠진 파일을 부를 수 있어 몇 번 되풀이.
  for _ in 1 2 3 4 5; do
    m=$(missing); [ -z "$m" ] && break
    for so in $m; do
      src=$(find "$STAGE" -name "$so" \( -type f -o -type l \) 2>/dev/null | head -1)
      [ -n "$src" ] && cp -L "$src" "$LIBDIR/$so"
    done
  done
  # NSS 는 암호 모듈을 실행 중에 불러와 ldd 에 안 나온다 — libnss3 를 옮겼다면 같은 꾸러미의 모듈도(시스템에 없을 때만)
  if [ -e "$LIBDIR/libnss3.so" ]; then
    for so in libsoftokn3.so libfreeblpriv3.so libfreebl3.so libnssckbi.so libnssdbm3.so libsmime3.so libssl3.so; do
      ldconfig -p 2>/dev/null | grep -q "/$so\$" && continue
      src=$(find "$STAGE" -name "$so" \( -type f -o -type l \) 2>/dev/null | head -1)
      [ -n "$src" ] && cp -L "$src" "$LIBDIR/$so"
    done
  fi
  left=$(missing | tr '\n' ' ')
  [ -n "$left" ] && echo "아직 없는 라이브러리: $left"
  rm -rf "$STAGE"
fi

if works; then echo "브라우저 준비됨"; else echo "브라우저를 띄우지 못함 — 위 메시지 확인"; exit 1; fi
