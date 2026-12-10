import { defineConfig } from 'astro/config';
import rehypeReportFigures from './src/lib/rehypeReportFigures.mjs';

export default defineConfig({
  site: 'https://wolko.org',
  redirects: {
    '/camp-progress': '/portal/campstaff',
    '/camp-progress/': '/portal/campstaff/',
  },
  markdown: {
    // 선교보고 웹 기사의 사진·통계 모양 (report_articles 파일에만 적용)
    rehypePlugins: [rehypeReportFigures],
  },
});
