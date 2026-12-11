// 선교보고 웹 기사(src/content/report_articles/*.md) 전용 마크다운 다듬기
// - 사진만 있는 문단 → 사진 설명이 붙은 <figure>. 한 문단에 사진이 2장이면 나란히(휴대폰에서도 2칸) 놓는다
// - <!-- stats --> 자리에 머리말(frontmatter)의 통계 숫자를 넣는다
// 다른 마크다운(팀 소개 등)은 건드리지 않는다

const el = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children });
const txt = (value) => ({ type: 'text', value });
const isBlank = (n) => n.type === 'text' && !n.value.trim();
const isImg = (n) => n.type === 'element' && n.tagName === 'img';

// ![설명](사진 "portrait") 처럼 제목 자리에 portrait 라고 쓰면 세로 사진 — 나란히 놓일 때 얼굴이 잘리지 않게 세로 비율로 자른다
function figureFor(img) {
  const alt = String(img.properties?.alt ?? '').trim();
  const tall = String(img.properties?.title ?? '').trim() === 'portrait';
  const { title, ...rest } = img.properties ?? {};
  img.properties = { ...rest, loading: 'lazy', decoding: 'async' };
  return el('figure', { className: ['rf-fig', ...(tall ? ['rf-tall'] : [])] }, [img, ...(alt ? [el('figcaption', {}, [txt(alt)])] : [])]);
}

function statsBlock(fm) {
  const items = Array.isArray(fm?.stats) ? fm.stats : [];
  if (!items.length) return null;
  return el('section', { className: ['rf-stats'], ariaLabel: fm.stats_title || '통계' }, [
    ...(fm.stats_title ? [el('p', { className: ['rf-stats-title'] }, [txt(fm.stats_title)])] : []),
    el('ul', { className: ['rf-stats-list'] }, items.map((s) =>
      el('li', {}, [
        el('strong', {}, [txt(String(s.value))]),
        el('span', {}, [txt(String(s.label))]),
      ]))),
  ]);
}

export default function rehypeReportFigures() {
  return (tree, file) => {
    const path = String(file?.path ?? file?.history?.[0] ?? '').replace(/\\/g, '/');
    if (!path.includes('/content/report_articles/')) return;
    const fm = file.data?.astro?.frontmatter;

    const walk = (node) => {
      if (!Array.isArray(node.children)) return;
      node.children = node.children.flatMap((child) => {
        // 마크다운 속 <!-- stats --> 는 그대로 넘어온 HTML 조각(raw)이거나 주석(comment)으로 온다
        const isStatsMark = (child.type === 'comment' && child.value.trim() === 'stats')
          || (child.type === 'raw' && /^<!--\s*stats\s*-->$/.test(String(child.value).trim()));
        // <!-- gospel-stats --> 는 포탈 복음 통계에서 그 분기 숫자를 읽어 와 그리는 차트 자리(/api/report-stats, 그림은 src/components/ReportArticle.astro)
        const isLiveMark = (child.type === 'comment' && child.value.trim() === 'gospel-stats')
          || (child.type === 'raw' && /^<!--\s*gospel-stats\s*-->$/.test(String(child.value).trim()));
        if (isLiveMark) {
          const quarter = (/\/report_articles\/(\d{4}-q[1-4])\//.exec(path) || [])[1];
          return quarter ? [el('section', { className: ['rf-live'], dataQuarter: quarter, hidden: true }, [])] : [];
        }
        if (isStatsMark) {
          const block = statsBlock(fm);
          if (block && fm) fm.statsPlaced = true;
          return block ? [block] : [];
        }
        if (child.type === 'element' && child.tagName === 'p') {
          const kids = child.children.filter((n) => !isBlank(n) && !(n.type === 'element' && n.tagName === 'br'));
          if (kids.length && kids.every(isImg)) {
            const figs = kids.map(figureFor);
            if (figs.length === 1) return [{ ...figs[0], properties: { className: [...figs[0].properties.className, 'rf-single'] } }];
            return [el('div', { className: ['rf-row', `rf-row-${Math.min(figs.length, 3)}`] }, figs)];
          }
        }
        walk(child);
        return [child];
      });
    };
    walk(tree);

    // 한 쪽에 한국어 · 영어 기사가 함께 있어 같은 제목이면 id 가 겹친다 — 영어판 제목 id 앞에 en- 을 붙인다(미리 정한 id 는 Astro 가 그대로 둔다)
    if (path.endsWith('/en.md')) {
      const seen = new Map();
      const textOf = (n) => (n.type === 'text' ? n.value : (n.children || []).map(textOf).join(''));
      const visit = (node) => {
        for (const c of node.children || []) {
          if (c.type === 'element' && /^h[1-6]$/.test(c.tagName) && !c.properties?.id) {
            const base = 'en-' + (textOf(c).toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-') || 'section');
            const n = seen.get(base) || 0; seen.set(base, n + 1);
            c.properties = { ...(c.properties || {}), id: n ? `${base}-${n}` : base };
          }
          visit(c);
        }
      };
      visit(tree);
    }
  };
}
