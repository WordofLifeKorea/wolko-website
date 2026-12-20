'use strict';
/**
 * 받은 새 버전을 설치하고 앱을 다시 연다.
 * - 맥: 디스크 이미지(.dmg)를 몰래 붙여 안의 앱을 지금 앱 자리에 바꿔 넣고 다시 연다 (앱이 꺼진 뒤 셸 스크립트가 한다).
 *   지금 앱 폴더에 쓸 수 없으면(관리자 권한 없음, 디스크 이미지에서 바로 실행 등) 예전처럼 디스크 이미지를 열어 준다.
 * - 윈도우: 설치 프로그램을 조용히(/S) 실행하고, 설치가 끝나면 앱을 다시 띄운다(--force-run).
 * @returns {{ mode: 'auto' } | { mode: 'manual', reason }}
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

/** 실행 파일 경로에서 맥 앱 번들(…/이름.app) 경로를 찾는다 */
function macBundle(execPath) {
  // 맥 경로는 늘 '/' 로 나뉘므로, 어느 운영체제에서 시험하든 posix 규칙으로 본다
  const p = path.posix.resolve(execPath, '..', '..', '..');
  return p.endsWith('.app') ? p : '';
}

function canWrite(dir) {
  try { fs.accessSync(dir, fs.constants.W_OK); return true; } catch { return false; }
}

const MAC_SCRIPT = `#!/bin/bash
# WOLKO Publisher 업데이트: $1=dmg $2=지금 앱 $3=앱 pid $4=기록 파일
DMG="$1"; DEST="$2"; PID="$3"; LOG="$4"
exec >>"$LOG" 2>&1
echo "== $(date) 업데이트 시작: $DMG -> $DEST"
fail() { echo "실패: $1"; [ -n "$MNT" ] && hdiutil detach "$MNT" -quiet; open "$DMG"; exit 1; }
MNT=$(mktemp -d /tmp/wolko-sourcebook-update.XXXXXX) || fail mktemp
hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$MNT" "$DMG" >/dev/null || fail attach
SRC=$(ls -d "$MNT"/*.app 2>/dev/null | head -n1)
[ -n "$SRC" ] || fail "앱이 없음"
PARENT=$(dirname "$DEST")
STAGE="$PARENT/.wolko-sourcebook-update.app"
rm -rf "$STAGE"
ditto "$SRC" "$STAGE" || fail ditto
hdiutil detach "$MNT" -quiet; MNT=""
for i in $(seq 1 120); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
NEW="$PARENT/$(basename "$SRC")"
rm -rf "$DEST" || fail "지우기"
[ "$NEW" != "$DEST" ] && rm -rf "$NEW"
mv "$STAGE" "$NEW" || fail "옮기기"
xattr -dr com.apple.quarantine "$NEW" 2>/dev/null
# Dock·Finder 가 옛 아이콘을 붙들지 않게: 날짜를 새로 하고 앱 정보를 다시 등록한다
touch "$NEW"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$NEW" 2>/dev/null
rm -f "$DMG"
echo "완료: $NEW"
open "$NEW"
`;

function installUpdate(file, { platform = process.platform, execPath = process.execPath, pid = process.pid, logDir = os.tmpdir(), spawnImpl = spawn, canWriteDir = canWrite } = {}) {
  if (platform === 'darwin') {
    const bundle = macBundle(execPath);
    if (!bundle) return { mode: 'manual', reason: 'no-bundle' };
    if (/AppTranslocation|^\/Volumes\//.test(bundle) || !canWriteDir(path.posix.dirname(bundle))) return { mode: 'manual', reason: 'not-writable' };
    const script = path.join(os.tmpdir(), `wolko-sourcebook-update-${Date.now()}.sh`);
    fs.writeFileSync(script, MAC_SCRIPT, { mode: 0o755 });
    spawnImpl('/bin/bash', [script, file, bundle, String(pid), path.join(logDir, 'wolko-sourcebook-update.log')], { detached: true, stdio: 'ignore' }).unref();
    return { mode: 'auto' };
  }
  if (platform === 'win32') {
    spawnImpl(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    return { mode: 'auto' };
  }
  return { mode: 'manual', reason: 'platform' };
}

module.exports = { installUpdate, macBundle, MAC_SCRIPT };
