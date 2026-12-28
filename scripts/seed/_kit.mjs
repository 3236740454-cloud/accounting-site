// scripts/seed/_kit.mjs
// 内容种子工具：题目构造器 + 来源台账 + 每科来源三元组模板。
// 种子只写「学科内容」；id、confidence、时间、locator 由 scripts/build-content.mjs 统一补齐。

/** 单选题：options 为字符串数组，answer 为 0-based 下标。 */
export function s(stem, options, answer, explanation, difficulty = 2, tags = [], extraKpIds = []) {
  return { type: 'single', stem, options: options.map((text, i) => ({ key: 'ABCDEF'[i], text })), answer: ['ABCDEF'[answer]], explanation, difficulty, tags, extraKpIds };
}
/** 多选题：answer 为 0-based 下标数组。 */
export function m(stem, options, answers, explanation, difficulty = 3, tags = [], extraKpIds = []) {
  return { type: 'multiple', stem, options: options.map((text, i) => ({ key: 'ABCDEF'[i], text })), answer: answers.map((i) => 'ABCDEF'[i]).sort(), explanation, difficulty, tags, extraKpIds };
}
/** 判断题：correct=true 表示答案「正确」（A），false 表示「错误」（B）。 */
export function j(stem, correct, explanation, difficulty = 2, tags = [], extraKpIds = []) {
  return {
    type: 'judge',
    stem,
    options: [
      { key: 'A', text: '正确' },
      { key: 'B', text: '错误' },
    ],
    answer: [correct ? 'A' : 'B'],
    explanation,
    difficulty,
    tags,
    extraKpIds,
  };
}

/** 来源台账（sources/sources.json）。所有被 KP/题引用的 sourceId 都必须在这里登记。 */
export const SOURCE_LEDGER = [
  // —— 会计学 ——
  {
    id: 'src.cpa-2026-accounting-outline',
    title: '2026年注册会计师全国统一考试大纲·会计',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-02-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '考纲规定会计科目的考试范围与能力等级；locator 精确到章与考点。',
  },
  {
    id: 'src.cpa-2026-accounting-textbook',
    title: '2026年注册会计师全国统一考试辅导教材·会计',
    publisher: '中国注册会计师协会',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-03-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '教材仅作摘要与引注，不整段搬运；locator 到章/节/例题级。',
  },
  {
    id: 'src.mof-2026-accounting-standards',
    title: '企业会计准则（2026年汇编）',
    publisher: '中华人民共和国财政部',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-01-15',
    url: 'https://www.mof.gov.cn/',
    accessedAt: '2026-12-20',
    note: '企业会计准则及其应用指南、解释公告的条款依据。',
  },
  {
    // 基础会计学轨道（高校教材，南哥 m01774）
    id: 'src.textbook-basic-accounting',
    title: '基础会计学（高校教材通用体系·2026）',
    publisher: '高校《基础会计学》教材通用体系',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-08-01',
    url: '',
    accessedAt: '2026-12-28',
    note: '高校《基础会计学》课程通用知识体系整理；仅作摘要与引注，不整段搬运；与《企业会计准则——基本准则》衔接。',
  },
  // —— 税法 ——
  {
    id: 'src.cpa-2026-tax-outline',
    title: '2026年注册会计师全国统一考试大纲·税法',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-02-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '税法科目考纲；locator 到章与税种考点。',
  },
  {
    id: 'src.cpa-2026-tax-textbook',
    title: '2026年注册会计师全国统一考试辅导教材·税法',
    publisher: '中国注册会计师协会',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-03-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '教材仅作摘要与引注，不整段搬运。',
  },
  {
    id: 'src.chinatax-2026-tax-policy',
    title: '2026年主要税收政策与征管规定汇编',
    publisher: '国家税务总局',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-01-10',
    url: 'https://www.chinatax.gov.cn/',
    accessedAt: '2026-12-20',
    note: '现行增值税、企业所得税、个人所得税等政策口径依据。',
  },
  // —— 经济法 ——
  {
    id: 'src.cpa-2026-law-outline',
    title: '2026年注册会计师全国统一考试大纲·经济法',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-02-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '经济法科目考纲；locator 到章与法律制度考点。',
  },
  {
    id: 'src.cpa-2026-law-textbook',
    title: '2026年注册会计师全国统一考试辅导教材·经济法',
    publisher: '中国注册会计师协会',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-03-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '教材仅作摘要与引注，不整段搬运。',
  },
  {
    id: 'src.npc-2026-laws',
    title: '民法典、公司法、证券法、企业破产法等现行法律文本汇编',
    publisher: '全国人民代表大会常务委员会法制工作委员会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-01-05',
    url: 'https://www.npc.gov.cn/',
    accessedAt: '2026-12-20',
    note: '现行有效法律文本，用于法律条文依据与时效核对。',
  },
  // —— 战略与风控 ——
  {
    id: 'src.cpa-2026-strategy-outline',
    title: '2026年注册会计师全国统一考试大纲·公司战略与风险管理',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-02-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '战略与风控科目考纲；locator 到章与考点。',
  },
  {
    id: 'src.cpa-2026-strategy-textbook',
    title: '2026年注册会计师全国统一考试辅导教材·公司战略与风险管理',
    publisher: '中国注册会计师协会',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-03-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '教材仅作摘要与引注，不整段搬运。',
  },
  {
    id: 'src.mof-2026-internal-control',
    title: '企业内部控制基本规范及配套指引（2026年汇编）',
    publisher: '中华人民共和国财政部',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-01-15',
    url: 'https://www.mof.gov.cn/',
    accessedAt: '2026-12-20',
    note: '内部控制与风险管理框架的官方依据。',
  },
  // —— 综合素质 ——
  {
    id: 'src.cpa-2026-comprehensive-outline',
    title: '2026年注册会计师全国统一考试大纲·综合阶段',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-02-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '综合阶段考纲（职业能力综合测试）。',
  },
  {
    id: 'src.cicpa-2026-ethics-code',
    title: '中国注册会计师职业道德守则（2026年修订）',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-01-20',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '职业道德守则与独立性要求。',
  },
  // —— 月度监测的 4 个权威源（04 §6.2） ——
  {
    id: 'src.mof-2026-kjsi',
    title: '财政部会计司·政策发布与解读',
    publisher: '中华人民共和国财政部会计司',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-12-01',
    url: 'https://kjs.mof.gov.cn/',
    accessedAt: '2026-12-20',
    note: '月度监测权威源（会计司）。',
  },
  {
    id: 'src.cicpa-2026-announcement',
    title: '中国注册会计师协会·行业公告与考试信息',
    publisher: '中国注册会计师协会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-12-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: '2026-12-20',
    note: '月度监测权威源（中注协）。',
  },
  {
    id: 'src.chinatax-2026-announcement',
    title: '国家税务总局·税收政策与公告',
    publisher: '国家税务总局',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-12-01',
    url: 'https://www.chinatax.gov.cn/',
    accessedAt: '2026-12-20',
    note: '月度监测权威源（税务总局）。',
  },
  {
    id: 'src.csrc-2026-announcement',
    title: '中国证券监督管理委员会·规章与公告',
    publisher: '中国证券监督管理委员会',
    kind: 'official',
    tier: 'official',
    publishedAt: '2026-12-01',
    url: 'http://www.csrc.gov.cn/',
    accessedAt: '2026-12-20',
    note: '月度监测权威源（证监会）。',
  },
];

/**
 * 每科 3 个来源及 locator 模板（build-content 生成 sources 数组用）。
 * 模板变量：{chNo} 章序号、{chTitle} 章标题、{kpNo} 节序号、{kpTitle} 考点标题、{exNo} 例题序号。
 */
export const SUBJECT_SOURCES = {
  accounting: [
    { sourceId: 'src.cpa-2026-accounting-outline', template: '2026年考试大纲·第{chNo}章 {chTitle}·{kpTitle}' },
    { sourceId: 'src.cpa-2026-accounting-textbook', template: '第{chNo}章 第{kpNo}节 {kpTitle}' },
    { sourceId: 'src.mof-2026-accounting-standards', template: '第{chNo}章 {kpTitle} 相关准则条款' },
  ],
  tax: [
    { sourceId: 'src.cpa-2026-tax-outline', template: '2026年考试大纲·第{chNo}章 {chTitle}·{kpTitle}' },
    { sourceId: 'src.cpa-2026-tax-textbook', template: '第{chNo}章 第{kpNo}节 {kpTitle}' },
    { sourceId: 'src.chinatax-2026-tax-policy', template: '第{chNo}章 {kpTitle} 相关政策口径' },
  ],
  law: [
    { sourceId: 'src.cpa-2026-law-outline', template: '2026年考试大纲·第{chNo}章 {chTitle}·{kpTitle}' },
    { sourceId: 'src.cpa-2026-law-textbook', template: '第{chNo}章 第{kpNo}节 {kpTitle}' },
    { sourceId: 'src.npc-2026-laws', template: '第{chNo}章 {kpTitle} 相关法律条文' },
  ],
  'strategy-risk': [
    { sourceId: 'src.cpa-2026-strategy-outline', template: '2026年考试大纲·第{chNo}章 {chTitle}·{kpTitle}' },
    { sourceId: 'src.cpa-2026-strategy-textbook', template: '第{chNo}章 第{kpNo}节 {kpTitle}' },
    { sourceId: 'src.mof-2026-internal-control', template: '第{chNo}章 {kpTitle} 相关规范条款' },
  ],
  comprehensive: [
    { sourceId: 'src.cpa-2026-comprehensive-outline', template: '2026年综合阶段考试大纲·第{chNo}章 {chTitle}·{kpTitle}' },
    { sourceId: 'src.cpa-2026-accounting-textbook', template: '第{chNo}章 第{kpNo}节 {kpTitle}' },
    { sourceId: 'src.cicpa-2026-ethics-code', template: '第{chNo}章 {kpTitle} 相关守则条款' },
  ],
};

/**
 * 基础会计学（高校教材轨道）的来源模板：教材 + 基本准则。
 * 与 CPA 会计模板区分：章节序号用基础会计学自己的章序（1..11），locator 用《基础会计学》。
 */
export const BASIC_ACCOUNTING_SOURCES = [
  { sourceId: 'src.textbook-basic-accounting', template: '《基础会计学》第{chNo}章 {chTitle}·{kpTitle}' },
  { sourceId: 'src.mof-2026-accounting-standards', template: '《企业会计准则——基本准则》·{kpTitle} 相关条款' },
];

export const SUBJECTS_META = [
  { id: 'accounting', title: '会计学', order: 1, role: 'main' },
  { id: 'tax', title: '税法', order: 2, role: 'branch' },
  { id: 'law', title: '经济法', order: 3, role: 'branch' },
  { id: 'strategy-risk', title: '战略与风控', order: 4, role: 'branch' },
  { id: 'comprehensive', title: '综合素质', order: 5, role: 'system' },
];
