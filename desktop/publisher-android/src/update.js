'use strict';
/**
 * 앱 새 판 찾기: NAS 「월코 소스북 설치파일/android/<판>/」 의 APK 를 홈페이지 서버(포탈 로그인)를 거쳐 본다.
 * 데스크톱 앱과 같은 길(/api/sourcebook/update/latest·file)이고, 마켓은 쓰지 않는다.
 * 안드로이드는 앱을 몰래 바꿔 깔 수 없어, 앱이 APK 를 받아 설치 화면을 띄우고 사람이 「업데이트」를 한 번 누른다.
 */
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const APK_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.apk$/i;

const parts = (v) => String(v || '').split('.').map(n => Number(n) || 0);
/** a 가 b 보다 새 판인지 (0.1.10 > 0.1.9) */
function newer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
/** 서버 답({ installer })에서 지금 판보다 새 APK 면 { version, name, size } */
function pickUpdate(data, current) {
  const i = data && data.installer;
  if (!i || !VERSION_RE.test(String(i.version)) || !APK_RE.test(String(i.name))) return null;
  if (!newer(i.version, current)) return null;
  return { version: i.version, name: i.name, size: Number(i.size) || 0 };
}
/** 받을 주소 (서버 기준 경로) */
const fileUrl = (u) => `/api/sourcebook/update/file?version=${encodeURIComponent(u.version)}&name=${encodeURIComponent(u.name)}`;

/** 새 판 확인. 로그인 안 됐거나 NAS 가 꺼져 있으면 조용히 null */
async function checkUpdate(api, current) {
  try { return pickUpdate(await api.updateLatest(), current); } catch { return null; }
}

/** 받은 바이트를 base64 로 (큰 파일은 조각으로 나눠 다리(bridge)에 싣는다) */
function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

module.exports = { newer, pickUpdate, fileUrl, checkUpdate, toBase64 };
