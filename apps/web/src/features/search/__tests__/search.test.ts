import { describe, expect, it } from 'vitest';
import type { KnowledgePointDTO, QuestionDTO, SynonymsFile } from '@accounting/contracts';
import {
  FIELD_WEIGHTS,
  blocksPlainText,
  expandTerms,
  highlightParts,
  kpAliasHints,
  normalizeText,
  searchContent,
  tokenizeQuery,
} from '../search';
import { CPA_SYNONYMS, mergeSynonyms } from '../cpaSynonyms';

function makeKp(partial: Partial<KnowledgePointDTO> & { id: string }): KnowledgePointDTO {
  return {
    subject: 'accounting',
    title: '默认标题',
    chapterId: 'ch1',
    parentId: null,
    order: 1,
    summary: '',
    blocks: [],
    examWeight: 0.5,
    tags: [],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: {
      score: 0.8,
      dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
      level: 'verified',
      computedAt: '2026-12-01T00:00:00.000Z',
    },
    status: 'published',
    updatedAt: '2026-12-01T00:00:00.000Z',
    aliases: [],
    sectionId: null,
    examVariants: [],
    examples: [],
    relations: [],
    quotes: [],
    ...partial,
  };
}

function makeQuestion(partial: Partial<QuestionDTO> & { id: string }): QuestionDTO {
  return {
    subject: 'accounting',
    kpIds: ['kp-1'],
    type: 'single',
    stem: '默认题干',
    options: [
      { key: 'A', text: '甲选项' },
      { key: 'B', text: '乙选项' },
    ],
    answer: ['A'],
    explanation: '',
    difficulty: 0.5,
    expectedSeconds: 60,
    examWeight: 0.5,
    examRefs: [],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: {
      score: 0.8,
      dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
      level: 'verified',
      computedAt: '2026-12-01T00:00:00.000Z',
    },
    status: 'published',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

describe('字段权重契约（05 §5）', () => {
  it('title 100 > tags 60 > summary/stem 30 > explanation 15', () => {
    expect(FIELD_WEIGHTS.title).toBeGreaterThan(FIELD_WEIGHTS.tags);
    expect(FIELD_WEIGHTS.tags).toBeGreaterThan(FIELD_WEIGHTS.summaryOrStem);
    expect(FIELD_WEIGHTS.summaryOrStem).toBeGreaterThan(FIELD_WEIGHTS.explanation);
  });

  it('同一关键词：命中 title 的文档得分高于命中 tags、summary、explanation 的文档', () => {
    const keyword = '存货跌价准备';
    const snapshot = {
      kps: {
        'kp-title': makeKp({ id: 'kp-title', title: `关于${keyword}的确认`, summary: '无关摘要' }),
        'kp-tags': makeKp({ id: 'kp-tags', title: '其他主题', tags: [keyword] }),
        'kp-summary': makeKp({ id: 'kp-summary', title: '其他主题', summary: `涉及${keyword}` }),
        'kp-expl': makeKp({
          id: 'kp-expl',
          title: '其他主题',
          blocks: [{ kind: 'text', text: `正文提到${keyword}的处理` }],
        }),
        'kp-none': makeKp({ id: 'kp-none', title: '完全无关', summary: '不包含关键词' }),
      },
      questions: {},
    };
    const res = searchContent(snapshot, keyword);
    const ids = res.kps.map((h) => h.kp.id);
    expect(ids).toContain('kp-title');
    expect(ids).toContain('kp-tags');
    expect(ids).toContain('kp-summary');
    expect(ids).toContain('kp-expl');
    expect(ids).not.toContain('kp-none');
    const score = (id: string) => res.kps.find((h) => h.kp.id === id)!.score;
    expect(score('kp-title')).toBeGreaterThan(score('kp-tags'));
    expect(score('kp-tags')).toBeGreaterThan(score('kp-summary'));
    expect(score('kp-summary')).toBeGreaterThan(score('kp-expl'));
    // 排序与分数一致
    expect(ids[0]).toBe('kp-title');
    expect(ids[ids.length - 1]).toBe('kp-expl');
  });

  it('题目：题干（stem）权重高于解析与选项', () => {
    const keyword = '固定资产折旧';
    const snapshot = {
      kps: {},
      questions: {
        'q-stem': makeQuestion({ id: 'q-stem', stem: `下列有关${keyword}的说法正确的是`, explanation: '无关' }),
        'q-expl': makeQuestion({ id: 'q-expl', stem: '某题干', explanation: `本题考查${keyword}的范围`, options: [{ key: 'A', text: '是' }] }),
      },
    };
    const res = searchContent(snapshot, keyword);
    expect(res.questions.map((h) => h.question.id)).toEqual(['q-stem', 'q-expl']);
    expect(res.questions[0].score).toBeGreaterThan(res.questions[1].score);
  });

  it('题干与 summary 同权重档：命中正文 callout/case/table 也能被搜到', () => {
    const snapshot = {
      kps: {
        'kp-table': makeKp({
          id: 'kp-table',
          blocks: [{ kind: 'table', headers: ['项目', '金额'], rows: [['合同履约成本', '100']] }],
        }),
        'kp-case': makeKp({ id: 'kp-case', blocks: [{ kind: 'case', title: '例 1', text: '包含外币折算业务' }] }),
        'kp-callout': makeKp({ id: 'kp-callout', blocks: [{ kind: 'callout', tone: 'trap', text: '易错：账面价值与账面余额' }] }),
      },
      questions: {},
    };
    expect(searchContent(snapshot, '合同履约成本').kps.map((h) => h.kp.id)).toEqual(['kp-table']);
    expect(searchContent(snapshot, '外币折算').kps.map((h) => h.kp.id)).toEqual(['kp-case']);
    expect(searchContent(snapshot, '账面余额').kps.map((h) => h.kp.id)).toEqual(['kp-callout']);
  });
});

describe('同义词扩展', () => {
  const synonyms: SynonymsFile = {
    version: 1,
    map: { 增值税: ['销项税', '进项税'], 会计主体: ['核算主体'] },
  };

  it('expandTerms 正向与反向都能扩展，all 去重且含主词', () => {
    const fwd = expandTerms(['增值税'], synonyms);
    expect(fwd.all[0]).toBe('增值税');
    expect(fwd.all).toEqual(expect.arrayContaining(['销项税', '进项税']));
    expect(fwd.synonyms.get('增值税')).toEqual(['进项税', '销项税']);

    const back = expandTerms(['销项税'], synonyms);
    expect(back.all).toEqual(expect.arrayContaining(['销项税', '增值税']));
    // 只做一跳，不把 增值税 的其他同义词（进项税）带进来
    expect(back.all).not.toContain('进项税');
  });

  it('无同义词表时不扩展', () => {
    expect(expandTerms(['增值税'], null).all).toEqual(['增值税']);
    expect(expandTerms(['增值税'], { version: 1, map: {} }).all).toEqual(['增值税']);
  });

  it('搜索用同义词命中：权重低于主词命中，但仍纳入结果', () => {
    const snapshot = {
      kps: {
        'kp-main': makeKp({ id: 'kp-main', title: '增值税的计税方法' }),
        'kp-syn': makeKp({ id: 'kp-syn', title: '销项税的核算' }),
      },
      questions: {},
    };
    const res = searchContent(snapshot, '增值税', synonyms);
    expect(res.kps.map((h) => h.kp.id)).toEqual(['kp-main', 'kp-syn']);
    expect(res.terms).toEqual(expect.arrayContaining(['增值税', '销项税', '进项税']));
    expect(res.kps[0].score).toBeGreaterThan(res.kps[1].score);
    // 同义词命中 title 的分数 = 100 * 0.6 = 60（无整串/前缀加分）
    expect(res.kps[1].score).toBeCloseTo(60);
  });

  it('搜索主词是某个同义词本身时也能反查命中', () => {
    const snapshot = {
      kps: { 'kp-1': makeKp({ id: 'kp-1', title: '增值税的计税方法' }) },
      questions: {},
    };
    const res = searchContent(snapshot, '销项税', synonyms);
    expect(res.kps.map((h) => h.kp.id)).toEqual(['kp-1']);
  });
});

describe('分词与归一化', () => {
  it('normalizeText：NFKC + 小写 + 折叠空白', () => {
    expect(normalizeText('  ＡＢＣ   Def  ')).toBe('abc def');
    expect(normalizeText('会计  主体')).toBe('会计 主体');
  });

  it('tokenizeQuery 按空白/中英标点切分并去重', () => {
    expect(tokenizeQuery('增值税、销项税，进项税')).toEqual(['增值税', '销项税', '进项税']);
    expect(tokenizeQuery('  foo bar foo ')).toEqual(['foo', 'bar']);
    expect(tokenizeQuery('')).toEqual([]);
    expect(tokenizeQuery('  ，。 ')).toEqual([]);
  });

  it('空查询/空快照返回空结果', () => {
    expect(searchContent(null, '增值税')).toEqual({ kps: [], questions: [], terms: [], primaryTerms: ['增值税'] });
    expect(searchContent({ kps: {}, questions: {} }, '  ').kps).toEqual([]);
  });

  it('limit 限制每组返回数量', () => {
    const kps: Record<string, KnowledgePointDTO> = {};
    for (let i = 1; i <= 5; i += 1) kps[`kp-${i}`] = makeKp({ id: `kp-${i}`, title: `固定资产 ${i}` });
    const res = searchContent({ kps, questions: {} }, '固定资产', null, 2);
    expect(res.kps).toHaveLength(2);
  });

  it('多词查询：任一主词命中即可，多词命中总分更高', () => {
    const snapshot = {
      kps: {
        'kp-both': makeKp({ id: 'kp-both', title: '固定资产折旧', tags: ['固定资产'] }),
        'kp-one': makeKp({ id: 'kp-one', title: '固定资产概述' }),
      },
      questions: {},
    };
    const res = searchContent(snapshot, '固定资产 折旧');
    expect(res.kps.map((h) => h.kp.id)).toEqual(['kp-both', 'kp-one']);
  });
});

describe('blocksPlainText', () => {
  it('五类块都拍平成文本，空输入返回空串', () => {
    expect(
      blocksPlainText([
        { kind: 'text', text: '甲' },
        { kind: 'formula', latex: 'x=1', text: '公式说明' },
        { kind: 'table', headers: ['h'], rows: [['乙', '丙']] },
        { kind: 'callout', tone: 'warn', text: '丁' },
        { kind: 'case', title: '例', text: '戊' },
      ]),
    ).toBe('甲 x=1 公式说明 乙 丙 丁 例 戊');
    expect(blocksPlainText([])).toBe('');
    expect(blocksPlainText(undefined)).toBe('');
  });
});

describe('highlightParts', () => {
  it('大小写不敏感高亮，保留原始大小写文本', () => {
    const parts = highlightParts('IFRS 与 ifrs 准则', ['IFRS']);
    expect(parts).toEqual([
      { text: 'IFRS', hit: true },
      { text: ' 与 ', hit: false },
      { text: 'ifrs', hit: true },
      { text: ' 准则', hit: false },
    ]);
  });

  it('重叠/相邻命中去重合并', () => {
    const parts = highlightParts('abcde', ['abc', 'bcd']);
    expect(parts).toEqual([
      { text: 'abcd', hit: true },
      { text: 'e', hit: false },
    ]);
  });

  it('无命中/空词条/空文本', () => {
    expect(highlightParts('会计准则', ['税法'])).toEqual([{ text: '会计准则', hit: false }]);
    expect(highlightParts('会计准则', [])).toEqual([{ text: '会计准则', hit: false }]);
    expect(highlightParts('', ['x'])).toEqual([]);
  });
});

describe('v2：别名索引与 CPA 术语同义词（docs/08 §5.5）', () => {
  it('aliases 权重低于 title、高于 summary（FIELD_WEIGHTS 固定）', () => {
    expect(FIELD_WEIGHTS.title).toBeGreaterThan(FIELD_WEIGHTS.aliases);
    expect(FIELD_WEIGHTS.aliases).toBeGreaterThan(FIELD_WEIGHTS.summaryOrStem);
    expect(FIELD_WEIGHTS.aliases).toBeLessThanOrEqual(FIELD_WEIGHTS.tags);
  });

  it('命中 aliases 的文档得分高于仅命中 summary、低于命中 title 的文档', () => {
    const byTitle = makeKp({ id: 'kp-title', title: '借贷记账法' });
    const byAlias = makeKp({ id: 'kp-alias', title: '复式记账原理', aliases: ['借贷记账法', '借贷记账'] });
    const bySummary = makeKp({ id: 'kp-summary', title: '会计基础', summary: '介绍借贷记账法的概念' });
    const res = searchContent(
      { kps: { 'kp-title': byTitle, 'kp-alias': byAlias, 'kp-summary': bySummary } },
      '借贷记账法',
    );
    expect(res.kps.map((h) => h.kp.id)).toEqual(['kp-title', 'kp-alias', 'kp-summary']);
    expect(res.kps[0].score).toBeGreaterThan(res.kps[1].score);
    expect(res.kps[1].score).toBeGreaterThan(res.kps[2].score);
  });

  it('「借贷记账法」必命中：标题不含该词、只有别名含该词的 KP 也能被搜到', () => {
    const kp = makeKp({ id: 'kp-jd', title: '复式记账原理', aliases: ['借贷记账法'] });
    const res = searchContent({ kps: { 'kp-jd': kp } }, '借贷记账法');
    expect(res.kps).toHaveLength(1);
    expect(res.kps[0].kp.id).toBe('kp-jd');
  });

  it('CPA 内置同义词：销项税 → 增值税（同义词命中权重低于主词）', () => {
    const syn = mergedWithBuiltin();
    const byMain = makeKp({ id: 'kp-main', title: '增值税法律制度' });
    const bySyn = makeKp({ id: 'kp-syn', title: '销项税的计算' });
    const res = searchContent({ kps: { 'kp-main': byMain, 'kp-syn': bySyn } }, '销项税', syn);
    expect(res.kps.map((h) => h.kp.id)).toEqual(['kp-syn', 'kp-main']);
    expect(res.primaryTerms).toEqual(['销项税']);
    expect(res.terms).toContain('增值税');
  });

  it('mergeSynonyms：内容仓库优先、内置补缺、同键合并去重', () => {
    const content: SynonymsFile = { version: 1, map: { 增值税: ['销项税'], 存货: ['库存'] } };
    const merged = mergeSynonyms(content);
    expect(merged.map['增值税']).toEqual(['销项税', '进项税', 'VAT']);
    expect(merged.map['存货']).toEqual(['库存']);
    expect(merged.map['借贷记账法']).toEqual(CPA_SYNONYMS.map['借贷记账法']);
    expect(merged.map['销项税']).toContain('销项税额');
    expect(mergeSynonyms(null).map['净现值']).toEqual(['NPV']);
    expect(expandTerms([normalizeText('NPV')], mergeSynonyms(null)).all).toContain('净现值');
  });

  it('kpAliasHints：只提示「命中但标题里没有」的别名，最多 3 个', () => {
    const kp = { title: '会计基础', aliases: ['借贷记账法', '借贷记账', '复式记账法', '复式记账', '其他'] };
    expect(kpAliasHints(kp, ['借贷记账法'])).toEqual(['借贷记账法']);
    expect(kpAliasHints(kp, ['复式记账'])).toEqual(['复式记账法', '复式记账']);
    expect(kpAliasHints(kp, ['其他', '复式', '借贷'])).toHaveLength(3);
    expect(kpAliasHints({ title: '借贷记账法' }, ['借贷记账法'])).toEqual([]);
    expect(kpAliasHints({ title: 'x' }, [])).toEqual([]);
  });
});

/** 仅内置 CPA 同义词（无内容仓库 synonyms）时使用。 */
function mergedWithBuiltin(): SynonymsFile {
  return mergeSynonyms(null);
}
