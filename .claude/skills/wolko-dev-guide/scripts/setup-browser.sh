#!/usr/bin/env bash
# 화면 확인용 브라우저(Playwright + headless Chromium)를 관리자 권한 없이도 준비한다.
# 원격(클라우드) 세션이나 브라우저가 없는 서버에서 portal-harness.js · live-inject.js 를 돌리기 위한 것.
#
#   bash setup-browser.sh            # 설치(이미 되어 있으면 확인만 하고 끝남)
#   bash setup-browser.sh --hook     # .claude/settings.json 의 SessionStart 훅이 부른다.
#                                    #   원격 세션(CLAUDE_CODE_REMOTE=true)에서만 동작하고, 설치는 뒤에서 돌려
#                                    #   세션 시작을 막지 않는다. 기록: ~/.wolko-browser.log
#
# 설치 뒤 스크립트를 돌릴 때는 아래 두 변수가 필요하다(훅이 세션 환경에 넣어 준다. 직접 쓸 땐 source):
#   source ~/.wolko-browser/env.sh && node portal-harness.js ...
set -uo pipefail

DIR="${WOLKO_BROWSER_DIR:-$HOME/.wolko-browser}"
LIBROOT="$DIR/libs"
LIBPATH="$LIBROOT/usr/lib/x86_64-linux-gnu:$LIBROOT/lib/x86_64-linux-gnu"
export NODE_PATH="$DIR/node_modules${NODE_PATH:+:$NODE_PATH}"
export LD_LIBRARY_PATH="$LIBPATH${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

if [ "${1:-}" = "--hook" ]; then
  [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0          # 내 컴퓨터(Mac) 세션에서는 아무것도 안 함
  if [ -n "${CLAUDE_ENV_FILE:-}" ]; then                    # 이 세션의 Bash 명령들이 브라우저를 찾게
    { echo "export NODE_PATH=\"$NODE_PATH\""; echo "export LD_LIBRARY_PATH=\"$LD_LIBRARY_PATH\""; } >> "$CLAUDE_ENV_FILE"
  fi
  nohup bash "$0" > "$HOME/.wolko-browser.log" 2>&1 &
  exit 0
fi

works() {
  node -e "require('playwright').chromium.launch().then(b => b.close()).then(() => process.exit(0), () => process.exit(1))" >/dev/null 2>&1
}

mkdir -p "$DIR"
{ echo "export NODE_PATH=\"$DIR/node_modules\${NODE_PATH:+:\$NODE_PATH}\""
  echo "export LD_LIBRARY_PATH=\"$LIBPATH\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}\""; } > "$DIR/env.sh"

if works; then echo "브라우저 준비됨 (이미 설치되어 있음)"; exit 0; fi

cd "$DIR" || exit 1
[ -f package.json ] || npm init -y >/dev/null
[ -d node_modules/playwright ] || npm i --silent playwright || { echo "playwright 설치 실패"; exit 1; }

if [ "$(id -u)" = "0" ]; then
  # 관리자 권한이 있으면 시스템 라이브러리까지 한 번에
  npx playwright install --with-deps chromium || { echo "브라우저 설치 실패"; exit 1; }
else
  npx playwright install chromium-headless-shell || { echo "브라우저 설치 실패"; exit 1; }
  BIN=$(ls -d "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2>/dev/null | tail -1)
  if [ -n "$BIN" ] && ldd "$BIN" | grep -q "not found"; then
    # 빠진 시스템 라이브러리: sudo 없이 apt 로 .deb 만 받아 $DIR/libs 에 풀어 둔다(시스템은 건드리지 않음)
    A="$DIR/apt"; mkdir -p "$A/lists/partial" "$A/cache/archives/partial" "$DIR/debs"
    O=(-o "Dir::State::Lists=$A/lists" -o "Dir::Cache=$A/cache" -o Debug::NoLocking=1)
    apt-get "${O[@]}" update >/dev/null 2>&1
    cd "$DIR/debs" || exit 1
    for p in libnspr4 libnss3 libatk1.0-0 libatk1.0-0t64 libatk-bridge2.0-0 libatk-bridge2.0-0t64 libatspi2.0-0 libatspi2.0-0t64 \
             libdbus-1-3 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libxkbcommon0 libasound2 libasound2t64 \
             libwayland-server0 libdrm2 libdrm-common libxshmfence1 libxi6 libxext6 libxrender1 libx11-6 libxcb1 libxau6 \
             libxdmcp6 libbsd0 libmd0 libexpat1 libglib2.0-0 libglib2.0-0t64 libcups2 libcups2t64; do
      apt-get "${O[@]}" download "$p" >/dev/null 2>&1 || true   # 배포판마다 이름이 달라 없는 것은 건너뜀
    done
    for f in ./*.deb; do [ -e "$f" ] && dpkg-deb -x "$f" "$LIBROOT"; done
    left=$(ldd "$BIN" | awk '/not found/ {print $1}' | tr '\n' ' ')
    [ -n "$left" ] && echo "아직 없는 라이브러리: $left"
  fi
fi

if works; then echo "브라우저 준비됨"; else echo "브라우저를 띄우지 못함 — 위 메시지 확인"; exit 1; fi
