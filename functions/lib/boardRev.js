/**
 * 사무실 공용 대시보드(/dashboard)의 "바뀜 도장"(rev).
 * 화면은 15초마다 이 도장만 물어보고, 값이 달라졌을 때만 주방·차량 데이터를 통째로 다시 읽는다 — 하루 종일 켜 두어도 KV 읽기가 늘지 않게.
 * 주방 보조 · 차량 운행의 신청/취소/칸 닫기/정원/시간 설정이 바뀔 때마다 bumpBoardRev 로 올린다(포탈에서 바꾸든 공용 화면에서 바꾸든).
 *
 * D1(env.DB)이 있으면 거기에 둔다 — KV 는 다른 지역에서 쓴 값이 보이기까지 1분쯤 걸릴 수 있지만 D1 은 쓰자마자 보인다.
 * D1 이 없는 환경(테스트 등)에서는 KV 'board:rev' 를 쓴다.
 * 도장을 올리다 실패해도 신청 자체는 막지 않는다(화면은 몇 분마다 한 번씩 도장과 상관없이 전체를 다시 읽는다).
 */
export const REV_KEY = 'board:rev';
const CREATE_SQL = 'CREATE TABLE IF NOT EXISTS board_rev (id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, at TEXT)';
const BUMP_SQL = 'INSERT INTO board_rev (id, rev, at) VALUES (1, 1, ?1) ON CONFLICT(id) DO UPDATE SET rev = rev + 1, at = excluded.at';
const READ_SQL = 'SELECT rev FROM board_rev WHERE id = 1';
const FALLBACK_WINDOW_MS = 5 * 60 * 1000;

const bumpD1 = (env, at) => env.DB.prepare(BUMP_SQL).bind(at).run();

export async function bumpBoardRev(env, now = Date.now()) {
  try {
    if (env.DB) {
      const at = new Date(now).toISOString();
      try { await bumpD1(env, at); }
      catch { await env.DB.prepare(CREATE_SQL).run(); await bumpD1(env, at); }   // 처음 한 번: 표를 만들고 다시
      return;
    }
    await env.CAMP_KV.put(REV_KEY, `${now}-${Math.random().toString(36).slice(2, 8)}`);
  } catch (error) {
    console.error('board rev bump failed:', error?.message || error);
  }
}

/** 지금 도장 — 같은 값이면 바뀐 게 없다는 뜻. 읽지 못하면 5분마다 바뀌는 값을 돌려 화면이 그때마다 전체를 다시 읽게 한다 */
export async function readBoardRev(env, now = Date.now()) {
  if (env.DB) {
    try {
      const row = await env.DB.prepare(READ_SQL).first();
      return `d${Number(row?.rev) || 0}`;
    } catch (error) {
      if (/no such table/i.test(String(error?.message || error))) return 'd0';   // 아직 한 번도 올린 적이 없다
      return `e${Math.floor(now / FALLBACK_WINDOW_MS)}`;
    }
  }
  try { return `k${(await env.CAMP_KV.get(REV_KEY)) || '0'}`; }
  catch { return `e${Math.floor(now / FALLBACK_WINDOW_MS)}`; }
}
