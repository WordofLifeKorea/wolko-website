/**
 * 사역자 개인 뉴스레터 웹뷰 HTML — 한 호(/newsletter/{slug}/{id}) · 지난 뉴스레터 목록(/newsletter/{slug}/).
 * 사이트 머리 · 바닥 · 글꼴 · 스타일(nlv-…)은 빌드된 틀(/newsletter-view/, src/pages/newsletter-view.astro)에 있고,
 * functions/newsletter/[[path]].js 가 이 HTML 을 그 틀의 #nlv-root 안에 넣는다.
 * 뉴스레터 글은 원문 그대로 보여 준다. 번역본(issue.tr)이 있으면 원문 · 번역본을 둘 다 그려 두고,
 * 사이트 한/영 토글(html.lang-en)과 글 위의 "한국어 | English" 전환 단추가 둘 중 하나만 보이게 한다(nlv-v-ko · nlv-v-en).
 * 화면 단추 같은 글도 같은 토글을 따르므로(wl-ko · wl-en) 한 화면에 두 언어가 섞이지 않는다.
 * 모든 글은 여기서 이스케이프한다 — 블록 안에 HTML 은 없다.
 */
import { effectiveStatus, viewPath, archivePath } from './newsletterIssues.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = s => esc(s).replace(/\n/g, '<br>');
const both = (ko, en) => `<span class="wl-ko">${esc(ko)}</span><span class="wl-en">${esc(en)}</span>`;
/** 사이트 안 주소만 (블록 · 사진 주소는 서버가 만든 것이지만 한 번 더 막는다) */
const local = u => (/^\/(?!\/)[^\s"'<>]*$/.test(String(u || '')) ? String(u) : '');

export function dateText(iso, lang = 'ko') {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });
}
const whenBoth = iso => both(dateText(iso, 'ko'), dateText(iso, 'en'));
const nameBoth = (person, slug) => person ? both(person.ko || person.en || slug, person.en || person.ko || slug) : esc(slug);

function img(im, cls = '') {
  if (!im || !local(im.src)) return '';
  const wh = im.w && im.h ? ` width="${im.w}" height="${im.h}"` : '';
  return `<img${cls ? ` class="${cls}"` : ''} src="${esc(im.src)}"${wh} alt="" loading="lazy" decoding="async">`;
}

/** 블록 → HTML. cover 로 위에 이미 보인 사진은 본문에서 뺀다 */
export function renderBlocks(blocks, images, coverSrc = '') {
  const photo = n => images[n - 1];
  const out = [];
  for (const b of blocks || []) {
    if (b.type === 'photo' || b.type === 'photos') {
      const list = (b.photos || []).map(photo).filter(im => im && im.src !== coverSrc);
      if (!list.length) continue;
      const cap = b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : '';
      if (list.length === 1) {
        const tall = list[0].h > list[0].w * 1.1 ? ' nlv-tall' : '';
        out.push(`<figure class="nlv-fig nlv-single${tall}">${img(list[0])}${cap}</figure>`);
      } else {
        out.push(`<figure class="nlv-fig nlv-row nlv-row-${list.length}">${list.map(im => `<div class="nlv-cell">${img(im)}</div>`).join('')}${cap}</figure>`);
      }
    } else if (b.type === 'heading') out.push(`<h2>${esc(b.text)}</h2>`);
    else if (b.type === 'paragraph') out.push(`<p>${br(b.text)}</p>`);
    else if (b.type === 'quote') out.push(`<blockquote><p>${br(b.text)}</p>${b.cite ? `<p class="nlv-cite">${esc(b.cite)}</p>` : ''}</blockquote>`);
    else if (b.type === 'list') out.push(`<ul>${(b.items || []).map(i => `<li>${br(i)}</li>`).join('')}</ul>`);
    else if (b.type === 'prayer') out.push(`<section class="nlv-prayer"><h2 class="nlv-prayer-title">${b.text ? esc(b.text) : both('기도제목', 'Prayer Requests')}</h2><ol class="nlv-prayer-list">${(b.items || []).map(i => `<li>${br(i)}</li>`).join('')}</ol></section>`);
    else if (b.type === 'closing') out.push(`<div class="nlv-closing"><p>${br(b.text)}</p></div>`);
  }
  return out.join('\n');
}

const LANG_NAME = { ko: '한국어', en: 'English' };
const langOf = x => (x?.lang === 'en' ? 'en' : 'ko');
/** 목록 요약에서 언어별 글 (번역본이 있으면 한국어 · 영어 각각, 없으면 원문 하나) */
const trOf = x => (x.trStatus === 'ready' && x.tr && x.tr.lang && x.tr.lang !== langOf(x) ? x.tr : null);
function textBy(x, field) {
  const tr = trOf(x);
  if (!tr || !tr[field]) return x[field] ? esc(x[field]) : '';
  const o = langOf(x) === 'ko' ? { ko: x[field], en: tr[field] } : { ko: tr[field], en: x[field] };
  return both(o.ko || o.en, o.en || o.ko);
}
/** 이 호가 어떤 언어로 있는지 (예: "한국어 · English") */
function langsLabel(x) {
  return trOf(x) ? `${LANG_NAME.ko} · ${LANG_NAME.en}` : (LANG_NAME[x.lang] || '');
}

/** 원문 · 번역본 → [{ lang, title, subtitle, dateLabel, summary, blocks, translated }] (원문이 먼저) */
export function versionsOf(issue) {
  const orig = { lang: langOf(issue), title: issue.title, subtitle: issue.subtitle, dateLabel: issue.dateLabel, summary: issue.summary, blocks: issue.blocks || [], translated: false };
  const tr = issue.trStatus === 'ready' && issue.tr && (issue.tr.lang === 'ko' || issue.tr.lang === 'en') && issue.tr.lang !== orig.lang && (issue.tr.blocks || []).length ? issue.tr : null;
  return tr ? [orig, { lang: tr.lang, title: tr.title || issue.title, subtitle: tr.subtitle, dateLabel: tr.dateLabel, summary: tr.summary, blocks: tr.blocks, translated: true }] : [orig];
}

function others(list, currentId, slug) {
  const rest = (list || []).filter(x => x.id !== currentId && effectiveStatus(x) !== 'converting').slice(0, 4);
  if (!rest.length) return '';
  return `<section class="nlv-more"><h2 class="nlv-more-title">${both('지난 뉴스레터', 'Past newsletters')}</h2>
    <ul class="nlv-list">${rest.map(x => listItem(x, slug)).join('')}</ul>
    <a class="nlv-tool" href="${esc(archivePath(slug))}">${both('모두 보기', 'See all')}</a></section>`;
}

function listItem(x, slug) {
  const thumb = local(x.cover) ? `<img src="${esc(x.cover)}" alt="" loading="lazy" decoding="async">` : '<span class="nlv-thumb-empty" aria-hidden="true"></span>';
  return `<li><a class="nlv-item" href="${esc(viewPath(slug, x.id))}"><span class="nlv-thumb">${thumb}</span><span class="nlv-item-text">
    <span class="nlv-item-date">${x.dateLabel ? textBy(x, 'dateLabel') : whenBoth(x.createdAt)}${effectiveStatus(x) === 'ready' && langsLabel(x) ? `<span class="nlv-item-lang">${esc(langsLabel(x))}</span>` : ''}</span>
    <span class="nlv-item-title">${textBy(x, 'title')}</span>${x.summary ? `<span class="nlv-item-sum">${textBy(x, 'summary')}</span>` : ''}</span></a></li>`;
}

/** 한 호 화면. want: 주소의 ?lang (공유 링크의 언어). 반환 { html, title, description, image, lang } */
export function renderIssue(issue, person, list = [], want = '') {
  const slug = issue.slug, status = effectiveStatus(issue);
  const images = issue.images || [];
  const showBlocks = status === 'ready' && (issue.blocks || []).length;
  const cover = showBlocks && local(issue.cover) ? images.find(im => im.src === issue.cover) || { src: issue.cover } : null;
  const originalLabel = issue.srcType === 'docx' ? both('Word 원본', 'Original (Word)') : both('PDF 원본', 'Original PDF');
  const vers = showBlocks ? versionsOf(issue) : [versionsOf(issue)[0]];
  const bi = vers.length > 1;
  // 원문 · 번역본을 각각 그린다. 둘이면 nlv-v-{언어} 로 감싸 한쪽만 보이게 한다
  const wrap = (v, inner) => (bi ? `<div class="nlv-v nlv-v-${v.lang}" lang="${v.lang}">${inner}</div>` : inner);
  const top = vers.map(v => wrap(v, `
  <p class="nlv-issue">${v.dateLabel ? esc(v.dateLabel) : whenBoth(issue.createdAt)}</p>
  <h1 lang="${v.lang}">${esc(v.title)}</h1>
  ${v.subtitle && showBlocks ? `<p class="nlv-sub">${esc(v.subtitle)}</p>` : ''}`)).join('');
  const origName = LANG_NAME[vers[0].lang];
  const switcher = bi ? `<div class="nlv-lang" role="group" aria-label="언어 / Language">${['ko', 'en'].map(l => `<a class="nlv-lang-btn" href="?lang=${l}" data-nlv-lang="${l}" hreflang="${l}" lang="${l}">${LANG_NAME[l]}</a>`).join('')}</div>` : '';
  const head = `
  <nav class="nlv-crumb" aria-label="Breadcrumb"><a href="/team/${esc(slug)}/">${nameBoth(person, slug)}</a><span aria-hidden="true">/</span><a href="${esc(archivePath(slug))}">${both('뉴스레터', 'Newsletters')}</a></nav>
  ${switcher}${top}
  <div class="nlv-meta">
    <div class="nlv-author">${person?.photo && local(person.photo) ? `<img src="${esc(person.photo)}" alt="">` : ''}<span><strong>${nameBoth(person, slug)}</strong><br>${whenBoth(issue.createdAt)}</span></div>
    <div class="nlv-tools"><button type="button" class="nlv-tool" data-nlv-share>${both('공유하기', 'Share')}</button>${local(issue.original) ? `<a class="nlv-tool" href="${esc(issue.original)}" target="_blank" rel="noopener">${originalLabel}</a>` : ''}</div>
  </div>`;
  let body;
  if (showBlocks) {
    // 번역본 위에는 번역이라는 것을 그 언어로 밝힌다 (원문과 확실히 구분)
    const trNote = v => (v.translated ? `<p class="nlv-trnote">${v.lang === 'en'
      ? `This is an AI translation of the original ${origName === '한국어' ? 'Korean' : 'English'} newsletter. Tap “${origName}” above to read the original.`
      : `이 글은 ${origName === 'English' ? '영어' : '한국어'} 원문을 AI로 번역한 글이에요. 원문은 위의 “${origName}”를 누르면 볼 수 있어요.`}</p>` : '');
    body = `${cover ? `<figure class="nlv-hero">${img(cover)}</figure>` : ''}
  ${vers.map(v => wrap(v, `${trNote(v)}<div class="nlv-body" lang="${v.lang}">${renderBlocks(v.blocks, images, cover?.src || '')}</div>`)).join('\n')}`;
  } else if (issue.srcType === 'pdf' && local(issue.original)) {
    const note = status === 'converting'
      ? both('웹페이지로 바꾸는 중이에요. 그동안 PDF로 보여 드려요.', 'This newsletter is being prepared for the web. Here is the PDF in the meantime.')
      : both('이 뉴스레터는 PDF로 보여 드려요.', 'This newsletter is shown as a PDF.');
    body = `<p class="nlv-note">${note}</p><div class="nlv-pdf" data-nlv-pdf="${esc(issue.original)}"><p class="nlv-pdf-loading">${both('PDF를 불러오는 중…', 'Loading PDF…')}</p></div>`;
  } else {
    body = `<p class="nlv-note">${both('웹으로 보여 드릴 수 없어서 원본 파일로 열어 주세요.', 'This newsletter can only be opened as the original file.')}</p>${local(issue.original) ? `<p><a class="nlv-tool" href="${esc(issue.original)}">${originalLabel}</a></p>` : ''}`;
  }
  const support = person?.support && /^https?:\/\//.test(person.support) ? person.support : '';
  const html = `<article class="nlv${bi ? ' nlv-bi' : ''}"><div class="nlv-shell">${head}
  ${body}
  <div class="nlv-cta"><a class="nlv-btn" href="/team/${esc(slug)}/">${both('소개 페이지 보기', 'About this missionary')}</a>${support ? `<a class="nlv-btn nlv-btn-primary" href="${esc(support)}" target="_blank" rel="noopener">${both('후원하기', 'Support')}</a>` : ''}</div>
  ${others(list, issue.id, slug)}
</div></article>`;
  // 링크 미리보기(제목 · 설명)는 공유 링크의 언어(?lang)를 따른다. 없으면 원문
  const shown = vers.find(v => v.lang === want) || vers[0];
  const who = shown.lang === 'en' ? (person?.en || person?.ko || slug) : (person?.ko || person?.en || slug);
  return {
    html,
    title: shown.lang === 'en' ? `${shown.title} — ${who} | WOLKO Newsletter` : `${shown.title} — ${who} | 월코 뉴스레터`,
    description: shown.summary || (shown.lang === 'en' ? `Newsletter from ${who}` : `${who}의 뉴스레터`),
    image: cover?.src || images[0]?.src || person?.photo || '',
    // 보여 주는 언어 (html lang · og:locale). 번역본이 있고 ?lang 이 맞을 때만 주소에 ?lang 을 붙인다
    lang: shown.lang, langParam: bi && vers.some(v => v.lang === want),
  };
}

/** 지난 뉴스레터 목록 화면 */
export function renderArchive(slug, person, list = []) {
  const items = (list || []).filter(x => effectiveStatus(x) !== 'converting');
  const who = person?.ko || person?.en || slug;
  const html = `<article class="nlv"><div class="nlv-shell">
  <nav class="nlv-crumb" aria-label="Breadcrumb"><a href="/team/${esc(slug)}/">${nameBoth(person, slug)}</a><span aria-hidden="true">/</span><span>${both('뉴스레터', 'Newsletters')}</span></nav>
  <h1>${person ? both(`${person.ko || person.en}의 뉴스레터`, `Newsletters from ${person.en || person.ko}`) : esc(slug)}</h1>
  ${items.length ? `<ul class="nlv-list nlv-list-all">${items.map(x => listItem(x, slug)).join('')}</ul>` : `<p class="nlv-note">${both('아직 올린 뉴스레터가 없어요.', 'No newsletters yet.')}</p>`}
  <div class="nlv-cta"><a class="nlv-btn" href="/team/${esc(slug)}/">${both('소개 페이지 보기', 'About this missionary')}</a></div>
</div></article>`;
  return { html, title: `${who}의 뉴스레터 | 월코`, description: `${who}의 지난 뉴스레터`, image: items.find(x => local(x.cover))?.cover || person?.photo || '' };
}
