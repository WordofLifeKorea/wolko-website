'use strict';
/**
 * 앱 새 판 찾기: 이 저장소의 GitHub 릴리스(태그 publisher-android-v<판>)에 올라온 APK.
 * 안드로이드는 스토어 밖 앱을 몰래 바꿔 깔 수 없어, 앱은 새 판을 알려 주고 받는 곳을 열어 준다 (설치는 사람이 한 번 누른다).
 */
const RELEASES = 'https://api.github.com/repos/WordofLifeKorea/wolko-website/releases?per_page=30';
const TAG = 'publisher-android-v';

const parts = (v) => String(v || '').split('.').map(n => Number(n) || 0);
/** a 가 b 보다 새 판인지 (0.1.10 > 0.1.9) */
function newer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
/** 릴리스 목록에서 지금 판보다 새 APK 가 있으면 { version, url, notes } */
function pickUpdate(releases, current) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft || typeof r.tag_name !== 'string' || !r.tag_name.startsWith(TAG)) continue;
    const version = r.tag_name.slice(TAG.length);
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) || !newer(version, current)) continue;
    const apk = (r.assets || []).find(a => a && /\.apk$/i.test(a.name || '') && /^https:\/\/github\.com\//.test(a.browser_download_url || ''));
    if (!apk) continue;
    if (!best || newer(version, best.version)) best = { version, url: apk.browser_download_url, notes: String(r.body || '').slice(0, 300) };
  }
  return best;
}
async function checkUpdate(current, fetchImpl = (...a) => fetch(...a)) {
  try {
    const res = await fetchImpl(RELEASES, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return pickUpdate(await res.json(), current);
  } catch { return null; }
}

module.exports = { newer, pickUpdate, checkUpdate, TAG };
