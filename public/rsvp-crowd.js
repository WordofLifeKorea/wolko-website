// 실제 RSVP 참석 인원(totalGuests)만큼 미니어처 사람을 표지 아랫단에 채워 넣고,
// 화면을 자유롭게 가로지르며 돌아다니게 한다. 손 흔들기·불꽃놀이 구경 역할은 특정
// 인물에게 고정하지 않고, 몇 초마다 무작위로 다른 사람에게 옮겨가며 계속 바뀐다.

export const PALETTES = [
  { hair: '#2e1c12', shirt: '#c96a4a', pants: '#4a3226' },
  { hair: '#5a3a24', shirt: '#d9a441', pants: '#3d2c22' },
  { hair: '#1f1a17', shirt: '#8a9b6e', pants: '#4a4034' },
  { hair: '#3a2418', shirt: '#b5566b', pants: '#43302a' },
  { hair: '#2b1f18', shirt: '#6f8fa0', pants: '#3f2f28' },
  { hair: '#4a2f1f', shirt: '#e0b979', pants: '#3a2a22' },
];

export const MAX_VISIBLE = 40;
const LANES = 3;       // 한 줄에 몰리지 않도록 앞뒤 3줄로 나눠 세운다
const LANE_STEP_PX = 5;
const ROLES = ['wave', 'lookup'];
const ROTATE_MIN_MS = 3200;
const ROTATE_JITTER_MS = 2200;

// 머리 모양 다섯 가지(짧은 머리 · 단발 · 똥머리 · 묶은 머리 · 곱슬). 사람마다 돌아가며 쓴다.
// 얼굴 위를 앞머리까지 덮어 '대머리'처럼 보이지 않게 하고, 뒤에 그릴 것(back)과 얼굴 위에 덮을 것(front)을 나눈다.
const HAIR_STYLES = [
  { front: 'M4.3 8.4 C3.9 3.6 6.8 1.6 10 1.6 C13.2 1.6 16.1 3.6 15.7 8.4 C14.9 6.6 13.6 5.6 12 5.2 C11 6.4 8.6 6.9 6.6 6.5 C5.6 7 4.9 7.6 4.3 8.4 Z' },
  { front: 'M3.9 12 C3 5 6.2 1.6 10 1.6 C13.8 1.6 17 5 16.1 12 L14.7 12 C15 9.2 14.6 7.2 13.6 6 C11.8 7 8.4 7.2 6.4 6.1 C5.5 7.4 5.1 9.4 5.3 12 Z' },
  { back: '<circle cx="10" cy="1.5" r="2.4"/>', front: 'M4.3 8.4 C3.9 3.6 6.8 1.8 10 1.8 C13.2 1.8 16.1 3.6 15.7 8.4 C14.6 6.4 12.6 5.4 10 5.4 C7.4 5.4 5.4 6.4 4.3 8.4 Z' },
  { back: '<path d="M5 6 C1.6 7 1.4 11.6 3.2 13.4 C3.6 11 4.2 9.4 5.6 8.6 Z"/>', front: 'M4.3 8.6 C3.9 3.6 6.8 1.6 10 1.6 C13.2 1.6 16.1 3.6 15.7 8.6 C15 6.6 13.4 5.4 11.2 5.2 C9.6 6.2 7.2 6.4 5.6 6.2 C5 7 4.6 7.6 4.3 8.6 Z' },
  { front: 'M4.2 9 C2.8 7.6 3.4 5.2 5 4.8 C5 2.6 7.4 1.4 9 2.2 C10.2 1 12.8 1.4 13.4 3.2 C15.4 3.2 16.6 5.4 15.8 7.4 C16.4 8 16.2 8.8 15.8 9 C15 7.2 13.6 6.2 12 6 C10.6 6.8 8.6 6.9 7 6.4 C5.8 7 4.8 7.8 4.2 9 Z' },
];

export function personMarkup(palette, index) {
  const dir = index % 2 === 0 ? 'r' : 'l';
  const duration = (16 + (index * 5) % 18).toFixed(1); // 16~34s, 인물마다 속도가 다르다
  const delay = (-((index * 6.7) % Number(duration))).toFixed(1); // 시작 지점을 서로 어긋나게 한다
  const bobDelay = (-(index % 5) * 0.13).toFixed(2);
  const lane = index % LANES;   // 0이 맨 앞줄 — 뒷줄일수록 위로 올라가고 앞사람 뒤에 가려진다
  const hair = HAIR_STYLES[index % HAIR_STYLES.length];
  // 머리를 크게(2등신) 그리고, 눈 · 볼터치 · 작은 웃음을 넣어 귀엽게
  return `<span class="inv-person is-walk-${dir}" style="animation-duration:${duration}s;animation-delay:${delay}s;bottom:${lane * LANE_STEP_PX}px;z-index:${LANES - lane}">` +
    `<svg viewBox="0 0 20 30" style="animation-delay:${bobDelay}s">` +
    `<rect class="inv-person-leg inv-person-leg-l" x="6.6" y="20.5" width="2.6" height="7.6" rx="1.3" fill="${palette.pants}"/>` +
    `<rect class="inv-person-leg inv-person-leg-r" x="10.8" y="20.5" width="2.6" height="7.6" rx="1.3" fill="${palette.pants}"/>` +
    `<path class="inv-person-body" d="M5.2 22.4 C5.2 16 6.8 13.4 10 13.4 C13.2 13.4 14.8 16 14.8 22.4 Z" fill="${palette.shirt}"/>` +
    '<g class="inv-person-head-group">' +
    (hair.back ? `<g fill="${palette.hair}">${hair.back}</g>` : '') +
    '<circle cx="10" cy="7.8" r="5.8" fill="currentColor"/>' +
    `<path d="${hair.front}" fill="${palette.hair}"/>` +
    '<ellipse cx="7.9" cy="9" rx=".62" ry=".78" fill="#2e211b"/><ellipse cx="12.1" cy="9" rx=".62" ry=".78" fill="#2e211b"/>' +
    '<ellipse cx="6.4" cy="10.6" rx="1.15" ry=".7" fill="#f08c8c" opacity=".55"/><ellipse cx="13.6" cy="10.6" rx="1.15" ry=".7" fill="#f08c8c" opacity=".55"/>' +
    '<path d="M9.1 10.9 Q10 11.8 10.9 10.9" fill="none" stroke="#9a4a3a" stroke-width=".55" stroke-linecap="round"/>' +
    '</g>' +
    '</svg></span>';
}

export function renderCrowd(container, count) {
  const visible = Math.max(0, Math.min(Math.floor(count) || 0, MAX_VISIBLE));
  if (!visible) { container.innerHTML = ''; return; }
  let html = '';
  for (let i = 0; i < visible; i++) {
    html += personMarkup(PALETTES[i % PALETTES.length], i);
  }
  container.innerHTML = html;
}

// 사람 수보다 역할 종류가 적으면 있는 만큼만 배정한다(1명이면 손 흔들기만).
export function pickRoles(count, rng = Math.random) {
  const n = Math.max(0, Math.floor(count) || 0);
  const indices = Array.from({ length: n }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const assignment = {};
  ROLES.slice(0, Math.min(ROLES.length, n)).forEach((role, i) => { assignment[indices[i]] = role; });
  return assignment;
}

function setRole(personEl, role) {
  personEl.classList.remove('is-lookup');
  // 팔(line)과 손(circle) 둘 다 같은 클래스를 쓰므로 first-match만 지우면
  // 손이 점처럼 남는다 — querySelectorAll로 둘 다 지운다.
  //
  // <g>로 묶어서 그룹 하나만 애니메이션하면 더 간단하겠지만, 실제로 확인해보니
  // 이 렌더러에서는 SVG <g>에 건 CSS animation(transform)이 아예 재생되지 않는다
  // (getAnimations()가 항상 빈 배열). line은 정상 재생되므로, line과 circle에
  // 똑같은 transform-origin·keyframe으로 각각 애니메이션을 걸어 항상 같은 각도로
  // 같이 돌게 만든다 — 결과적으로 그룹으로 묶은 것과 동일하게 움직인다.
  personEl.querySelectorAll('.inv-person-wave-arm').forEach(el => el.remove());
  if (role === 'wave') {
    const svg = personEl.querySelector('svg');
    const ns = 'http://www.w3.org/2000/svg';
    const arm = document.createElementNS(ns, 'line');
    arm.setAttribute('class', 'inv-person-arm inv-person-wave-arm');
    arm.setAttribute('x1', '13.5'); arm.setAttribute('y1', '14.5');
    arm.setAttribute('x2', '19'); arm.setAttribute('y2', '8.5');
    const hand = document.createElementNS(ns, 'circle');
    hand.setAttribute('class', 'inv-person-arm inv-person-wave-arm');
    hand.setAttribute('cx', '19'); hand.setAttribute('cy', '8.5'); hand.setAttribute('r', '1.5');
    hand.setAttribute('fill', 'currentColor');
    svg.appendChild(arm);
    svg.appendChild(hand);
  } else if (role === 'lookup') {
    personEl.classList.add('is-lookup');
  }
}

export function applyRoles(container, assignment) {
  Array.from(container.children).forEach((person, i) => setRole(person, assignment[i] || null));
}

export function initCrowd(doc = document, request = fetch) {
  const wrapper = doc.getElementById('invPeople');
  const dolls = doc.getElementById('invPeopleDolls');
  if (!wrapper || !dolls) return;
  let newestRequest = 0;
  let rotateTimer = null;

  function scheduleRoleRotation() {
    clearTimeout(rotateTimer);
    const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;
    const count = dolls.children.length;
    if (!count) return;
    applyRoles(dolls, pickRoles(count));
    rotateTimer = setTimeout(scheduleRoleRotation, ROTATE_MIN_MS + Math.random() * ROTATE_JITTER_MS);
  }

  async function refresh() {
    const sequence = ++newestRequest;
    try {
      const response = await request('/api/rsvp-count?eventId=' + encodeURIComponent(wrapper.dataset.eventId));
      if (!response.ok) return;
      const data = await response.json();
      if (sequence !== newestRequest) return;
      const total = Math.max(0, Math.floor(Number(data.totalGuests) || 0));
      wrapper.hidden = total === 0;
      renderCrowd(dolls, total);
      scheduleRoleRotation();
    } catch { /* 장식용 정보이니 실패해도 초대장 사용에는 지장이 없다 */ }
  }

  doc.addEventListener('rsvp:submitted', refresh);
  refresh();
}

if (typeof document !== 'undefined') initCrowd();
