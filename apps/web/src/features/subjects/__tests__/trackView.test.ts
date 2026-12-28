import { describe, expect, it } from 'vitest';
import type { Chapter, KnowledgePointDTO } from '@accounting/contracts';
import {
  buildAccountingChapters,
  flattenTrackChapters,
  linkViewForTarget,
  parseAccountingView,
  trackOf,
} from '../trackView';

function ch(id: string, title: string, order: number, extra: Partial<Chapter> = {}): Chapter {
  return { id, title, order, kpIds: [], ...extra };
}

function kp(id: string, chapterId: string, extra: Partial<KnowledgePointDTO> = {}): KnowledgePointDTO {
  return { id, chapterId, title: id, ...extra } as unknown as KnowledgePointDTO;
}

const CHAPTERS: Chapter[] = [
  ch('ch01-overview', 'CPA 总论', 1),
  ch('ch02-inventory', 'CPA 存货', 2),
  ch('bch01-overview', '基础 会计概述', 1, { track: 'basic', mergeInto: 'ch01-overview' }),
  ch('bch02-elements', '基础 会计要素', 2, { track: 'basic' }),
];

const KPS_BY_CHAPTER = new Map<string, KnowledgePointDTO[]>([
  ['ch01-overview', [kp('kp.accounting.overview.framework', 'ch01-overview', { order: 10 })]],
  ['ch02-inventory', [kp('kp.accounting.inventory.definition', 'ch02-inventory', { order: 10 })]],
  [
    'bch01-overview',
    [
      kp('kp.accounting.basic.overview.concept', 'bch01-overview', { track: 'basic', order: 10 }),
      kp('kp.accounting.basic.overview.assumptions', 'bch01-overview', {
        track: 'basic',
        order: 20,
        canonicalId: 'kp.accounting.overview.framework',
      }),
    ],
  ],
  [
    'bch02-elements',
    [
      kp('kp.accounting.basic.elements.assets', 'bch02-elements', {
        track: 'basic',
        order: 10,
        canonicalId: 'kp.accounting.overview.framework',
      }),
      kp('kp.accounting.basic.elements.equation', 'bch02-elements', { track: 'basic', order: 20 }),
    ],
  ],
]);

describe('parseAccountingView / trackOf', () => {
  it('缺省与非法值回落到综合全集', () => {
    expect(parseAccountingView(null)).toBe('all');
    expect(parseAccountingView('nope')).toBe('all');
    expect(parseAccountingView('basic')).toBe('basic');
    expect(parseAccountingView('cpa')).toBe('cpa');
    expect(parseAccountingView('all')).toBe('all');
  });
  it('track 缺省 = cpa', () => {
    expect(trackOf({})).toBe('cpa');
    expect(trackOf({ track: 'basic' })).toBe('basic');
    expect(trackOf(null)).toBe('cpa');
  });
});

describe('buildAccountingChapters', () => {
  it('basic：只显示基础章与基础 KP，保留 canonicalId（不隐藏）', () => {
    const out = buildAccountingChapters(CHAPTERS, KPS_BY_CHAPTER, 'basic');
    expect(out.map((t) => t.chapter.id)).toEqual(['bch01-overview', 'bch02-elements']);
    expect(out[0].kps.map((k) => k.id)).toEqual([
      'kp.accounting.basic.overview.concept',
      'kp.accounting.basic.overview.assumptions',
    ]);
    expect(out[1].kps).toHaveLength(2);
  });

  it('cpa：只显示 CPA 章与 CPA KP', () => {
    const out = buildAccountingChapters(CHAPTERS, KPS_BY_CHAPTER, 'cpa');
    expect(out.map((t) => t.chapter.id)).toEqual(['ch01-overview', 'ch02-inventory']);
    expect(out[0].kps.map((k) => k.id)).toEqual(['kp.accounting.overview.framework']);
  });

  it('all：基础章顺序为骨架，mergeInto 章显示目标 CPA 章并追加非重复基础 KP，其余基础章隐藏 canonical KP，最后追加未合并 CPA 章', () => {
    const out = buildAccountingChapters(CHAPTERS, KPS_BY_CHAPTER, 'all');
    expect(out.map((t) => t.chapter.id)).toEqual(['ch01-overview', 'bch02-elements', 'ch02-inventory']);
    expect(out[0].chapter.title).toBe('CPA 总论');
    expect(out[0].chapter.track).toBeUndefined();
    expect(out[0].kps.map((k) => k.id)).toEqual([
      'kp.accounting.overview.framework',
      'kp.accounting.basic.overview.concept',
    ]);
    expect(out[1].kps.map((k) => k.id)).toEqual(['kp.accounting.basic.elements.equation']);
    expect(out[2].kps.map((k) => k.id)).toEqual(['kp.accounting.inventory.definition']);
    expect(flattenTrackChapters(out)).toHaveLength(4);
  });

  it('all：mergeInto 目标缺失时该基础章按普通基础章处理（隐藏 canonical KP）', () => {
    const chapters = [ch('bch01-overview', '基础 会计概述', 1, { track: 'basic', mergeInto: 'missing-cpa' })];
    const out = buildAccountingChapters(chapters, KPS_BY_CHAPTER, 'all');
    expect(out).toHaveLength(1);
    expect(out[0].chapter.id).toBe('bch01-overview');
    expect(out[0].kps.map((k) => k.id)).toEqual(['kp.accounting.basic.overview.concept']);
  });
});

describe('linkViewForTarget', () => {
  it('基础重复 KP 指向 basic；跨轨目标切到 all', () => {
    const basicDup = { track: 'basic', canonicalId: 'kp.x' };
    const basic = { track: 'basic' };
    const cpa = {};
    expect(linkViewForTarget('all', basicDup)).toBe('basic');
    expect(linkViewForTarget('cpa', basicDup)).toBe('basic');
    expect(linkViewForTarget('cpa', basic)).toBe('all');
    expect(linkViewForTarget('basic', cpa)).toBe('all');
    expect(linkViewForTarget('all', cpa)).toBeNull();
    expect(linkViewForTarget('all', basic)).toBeNull();
    expect(linkViewForTarget('basic', basic)).toBeNull();
    expect(linkViewForTarget('cpa', cpa)).toBeNull();
  });
});
