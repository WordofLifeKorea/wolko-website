import { defineCollection, z } from 'astro:content';

const team = defineCollection({
  type: 'content',
  schema: z.object({
    name_ko: z.string(),
    name_en: z.string(),
    // 포털 계정에서 쓰는 다른 이름(쉼표로 구분, 예: "Peter Chae, Miriam Kim") — 복음 통계가 풀타임 선교사 계정을 알아볼 때 함께 본다
    other_names: z.string().optional(),
    gospel_reporter: z.boolean().optional(),   // 단기 사역자(stw)도 복음 통계 보고 담당자로(팀 보고 등)
    title_ko: z.string(),
    title_en: z.string(),
    role_badge: z.string(),
    campus: z.enum(['pyeongtaek', 'jeju']),
    category: z.enum(['missionary', 'stw']),
    order: z.number().default(99),
    // 비활성화 (본국 귀국 등으로 목록/페이지에서 숨김. 데이터는 보존)
    active: z.boolean().default(true).optional(),
    // 사진
    photo_url:      z.string().optional(),
    photo_position: z.string().optional(),
    photo_story:    z.string().optional(),
    photo_url_2:    z.string().optional(),
    // 히어로 문구
    hero_tagline_ko:  z.string().optional(),
    hero_tagline_en:  z.string().optional(),
    hero_tagline2_ko: z.string().optional(),
    hero_tagline2_en: z.string().optional(),
    hero_subtitle_ko: z.string().optional(),
    hero_subtitle_en: z.string().optional(),
    // Life Verse
    verse_ref: z.string().optional(),
    verse_ko:  z.string().optional(),
    verse_en:  z.string().optional(),
    // 배우자
    spouse_ko:    z.string().optional(),
    spouse_en:    z.string().optional(),
    show_spouse:  z.boolean().default(false).optional(),
    // 소개
    bio_ko:   z.string().optional(),
    bio_en:   z.string().optional(),
    bio_ko_2: z.string().optional(),
    bio_en_2: z.string().optional(),
    // 기도제목
    prayer_ko: z.string().optional(),
    prayer_en: z.string().optional(),
    // 성별 (His/Her Story 라벨)
    gender: z.enum(['male', 'female']).default('male').optional(),
    // 사역보고 (URL 또는 업로드 PDF 경로)
    report_url: z.string().optional(),
    // 후원
    support_url: z.string().optional(),
    support_url_en: z.string().optional(),
  }),
});

const news = defineCollection({
  type: 'content',
  schema: z.object({
    title_ko: z.string(),
    title_en: z.string().optional(),
    date: z.coerce.date(),
    thumbnail: z.string().optional(),
    category: z.enum(['mission-report', 'camp', 'wolbi', 'youth', 'general']).default('general'),
    body_en: z.string().optional(),
  }),
});

const mission_report = defineCollection({
  type: 'data',
  schema: z.object({
    title_ko: z.string(),
    title_en: z.string(),
    date: z.coerce.date(),
    pdf_url: z.string(),
    thumbnail_url: z.string().optional(),
    description_ko: z.string().optional(),
    description_en: z.string().optional(),
  }),
});

const camp_schedule = defineCollection({
  type: 'data',
  schema: z.object({
    title_ko: z.string(),
    title_en: z.string(),
    camp_type: z.enum(['english', 'jeju', 'union']),
    date_ko: z.string(),
    date_en: z.string(),
    target_ko: z.string(),
    target_en: z.string(),
    status: z.enum(['open', 'closed', 'upcoming', 'full']),
    registration_url: z.string().optional(),
    use_external_form: z.preprocess(
      (v) => v === true || v === 'true',
      z.boolean()
    ).optional().default(false),
    deadline_ko: z.string().optional(),
    deadline_en: z.string().optional(),
    price_ko: z.string().optional(),
    price_en: z.string().optional(),
    deposit_amount: z.number().int().nonnegative().optional(),
    contact_phone: z.string().optional(),
    contact_email: z.string().optional(),
    notes_ko: z.string().optional(),
    notes_en: z.string().optional(),
    capacity: z.number().default(40),
    capacity_male: z.number().optional(),
    capacity_female: z.number().optional(),
    order: z.number().default(99),
    open_date: z.string().optional(),
    start_date: z.string().optional(),
    staff_registration_open: z.boolean().optional(),
    show_when_closed: z.boolean().optional(), // true 면 status 가 closed 여도 공개 캠프 카드에 '마감' 상태로 계속 표시한다
    public_card_hidden: z.boolean().optional(), // true 면 공개 캠프 카드(캠프 안내·신청 페이지)에서는 숨기지만, 스태프 지원의 섬길 수 있는 캠프 목록에는 그대로 둔다
    staff_application_hidden: z.boolean().optional(), // true 면 '캠프 스태프 지원'의 섬길 수 있는 캠프 목록에 표시하지 않는다
    staff_training_ko: z.string().optional(),
    staff_commitment_required: z.boolean().optional(),
    staff_training_en: z.string().optional(),
  }),
});

// 선교보고 웹 기사 — 한 분기 보고를 휴대폰에서도 읽기 쉬운 기사 페이지로 보여 준다(/mission-report/<파일 이름>)
// 본문은 마크다운: "## 제목"으로 꼭지를 나누고, 사진은 ![사진 설명](/images/...) — 한 줄에 사진을 2장 붙여 쓰면 나란히 놓인다
const report_articles = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),                 // 기사 제목
    subtitle: z.string().optional(),   // 제목 아래 한 줄
    issue: z.string(),                 // 위쪽 작은 표시 (예: "굿 뉴스 · 2026년 3분기 사역보고")
    date: z.coerce.date(),             // 분기 마지막 날 — 목록의 분기 카드와 맞춘다
    published: z.coerce.date().optional(), // 실제로 낸 날 (기사 위에 보이는 날짜)
    hero: z.string(),                  // 맨 위 큰 사진
    hero_caption: z.string().optional(),
    summary: z.string(),               // 카카오톡 미리보기·검색 결과에 보이는 소개 글
    pdf_url: z.string().optional(),    // "PDF로 받기" 단추
    stats_title: z.string().optional(),
    stats: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
    prayers_title: z.string().optional(),
    prayers: z.array(z.object({ title: z.string(), body: z.string() })).optional(),
    signoff: z.object({
      name: z.string(), role: z.string(), photo: z.string().optional(), message: z.string().optional(),
    }).optional(),
  }),
});

export const collections = { team, news, mission_report, report_articles, camp_schedules: camp_schedule };
