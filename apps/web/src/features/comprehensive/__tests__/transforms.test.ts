import { describe, expect, it } from 'vitest';
import type { CardStateDTO, QuestionStatsResponse } from '@accounting/contracts';
import { FIXTURE_CARD_STATE } from '@accounting/contracts';
import {
  buildCodex,
  buildKpEdges,
  buildLearningRoute,
  buildMemoryRadar,
  buildOverviewSummary,
  buildTaskDesk,
  buildWeekReport,
  collectRealityAnchors,
  getComprehensiveKps,
  groupKpsByChapter,
  kpPinSet,
} from '../transforms';
import {
  createDemoSeed,
  createEmptySeed,
  createEmptySnapshot,
  createMockSnapshot,
} from '../mock';

const snapshot = createMockSnapshot();
const demo = createDemoSeed();

function almost(actual: number | null | undefined, expected: number, digits = 3): void {
  expect(actual).not.toBeNull();
  expect(actual as number).toBeCloseTo(expected, digits);
}

describe('transforms：基础提取', () => {
  it('getComprehensiveKps 只取 comprehensive 且 published 的 KP，按章节/order 稳定排序', () => {
    const kps = getComprehensiveKps(snapshot);
    expect(kps.length).toBe(8);
    expect(kps.every((kp) => kp.subject === 'comprehensive' && kp.status === 'published')).toBe(true);
    // 排序：chapterId → order → id
    const sorted = [...kps].sort(
      (a, b) => a.chapterId.localeCompare(b.chapterId) || a.order - b.order || a.id.localeCompare(b.id),
    );
    expect(kps.map((kp) => kp.id)).toEqual(sorted.map((kp) => kp.id));
    expect(getComprehensiveKps(null)).toEqual([]);
    expect(getComprehensiveKps(createEmptySnapshot())).toEqual([]);
  });

  it('groupKpsByChapter 按 index.json 章节顺序分组，覆盖全部 KP', () => {
    const kps = getComprehensiveKps(snapshot);
    const groups = groupKpsByChapter(kps, snapshot.indexes.comprehensive);
    expect(groups.map((g) => g.title)).toEqual(['基础认知', '思维方法', '职业素养']);
    expect(groups.map((g) => g.order)).toEqual([1, 2, 3]);
    expect(groups.reduce((sum, g) => sum + g.kps.length, 0)).toBe(kps.length);
    // 无 index 时按 chapterId 回退，不丢 KP
    const fallback = groupKpsByChapter(kps, undefined);
    expect(fallback.reduce((sum, g) => sum + g.kps.length, 0)).toBe(kps.length);
  });

  it('buildKpEdges 生成父子 + 同章节相邻边，且不产生自环/重复', () => {
    const kps = getComprehensiveKps(snapshot);
    const edges = buildKpEdges(kps);
    const keys = edges.map((e) => `${e.from}->${e.to}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(edges.every((e) => e.from !== e.to)).toBe(true);
    expect(edges.some((e) => e.kind === 'parent')).toBe(true);
    expect(edges.some((e) => e.kind === 'chapter')).toBe(true);
  });

  it('collectRealityAnchors 收集 kind=case 块 + KP tags', () => {
    const anchors = collectRealityAnchors(getComprehensiveKps(snapshot));
    expect(anchors.length).toBeGreaterThan(0);
    for (const anchor of anchors) {
      expect(anchor.title.length).toBeGreaterThan(0);
      expect(anchor.text.length).toBeGreaterThan(0);
      expect(anchor.kpId.startsWith('kp.comprehensive.')).toBe(true);
      expect(Array.isArray(anchor.tags)).toBe(true);
    }
    const kps = getComprehensiveKps(snapshot);
    const expectedCount = kps.reduce(
      (sum, kp) => sum + kp.blocks.filter((block) => block.kind === 'case').length,
      0,
    );
    expect(anchors.length).toBe(expectedCount);
  });

  it('buildOverviewSummary 统计 KP/章节/锚点/标签/图钉', () => {
    const kps = getComprehensiveKps(snapshot);
    const groups = groupKpsByChapter(kps, snapshot.indexes.comprehensive);
    const anchors = collectRealityAnchors(kps);
    const summary = buildOverviewSummary(kps, groups, demo.pins, anchors.length);
    expect(summary.kpCount).toBe(8);
    expect(summary.chapterCount).toBe(3);
    expect(summary.caseCount).toBe(anchors.length);
    expect(summary.kpPinTotal).toBe(2);
    expect(summary.questionPinTotal).toBe(1);
    // 已钉选 KP 必须存在于综合素质 KP 中
    const pinSet = kpPinSet(demo.pins);
    expect(summary.pinnedCount).toBe(kps.filter((kp) => pinSet.has(kp.id)).length);
    expect(summary.pinnedCount).toBe(2);
    expect(summary.tagCount).toBeGreaterThan(0);
  });
});

describe('transforms：学习路线', () => {
  it('勾选进度 + 图钉 + 已做/已学/已掌握聚合', () => {
    const route = buildLearningRoute(
      snapshot,
      demo.pins,
      demo.statsQuestions,
      new Set(['kp.comprehensive.foundation.definition']),
      demo.todayQueue,
    );
    expect(route.totalKps).toBe(8);
    expect(route.chapters.length).toBe(3);
    expect(route.checkedCount).toBe(1);
    expect(route.pinnedCount).toBe(2);
    // 综合素质 KP 默认不产出题目 → 演示数据中已学/已掌握为 0（真实口径，不造假）
    expect(route.learnedCount).toBe(0);
    expect(route.masteredCount).toBe(0);
    const definition = route.chapters[0].kps.find((kp) => kp.kpId === 'kp.comprehensive.foundation.definition');
    expect(definition?.checked).toBe(true);
    expect(definition?.attempts).toBe(0);

    // 给综合素质 KP 挂一张已掌握卡（state=2 且 stability≥7）→ 已学 + 已掌握 +1
    const masteredState: CardStateDTO = { ...FIXTURE_CARD_STATE, state: 2, stability: 7, reps: 3 };
    const queue = {
      ...demo.todayQueue,
      items: [
        ...demo.todayQueue.items,
        {
          queueItemId: 'test-qi',
          questionId: 'q.comprehensive.202612.0001',
          origin: 'review' as const,
          dayKey: demo.todayQueue.dayKey,
          status: 'done' as const,
          state: masteredState,
        },
      ],
    };
    const withMastered = buildLearningRoute(snapshot, demo.pins, demo.statsQuestions, new Set(), queue);
    expect(withMastered.learnedCount).toBe(1);
    expect(withMastered.masteredCount).toBe(1);
    const logic = withMastered.chapters[1].kps.find((kp) => kp.kpId === 'kp.comprehensive.thinking.logic');
    expect(logic?.learned).toBe(true);
    expect(logic?.mastered).toBe(true);
  });
});

describe('transforms：记忆雷达', () => {
  it('无数据 / 零作答 → null（页面显示 EmptyState）', () => {
    expect(buildMemoryRadar(snapshot, [], demo.statsWeek)).toBeNull();
    expect(buildMemoryRadar(snapshot, null, demo.statsWeek)).toBeNull();
    const zero: QuestionStatsResponse = demo.statsQuestions.map((row) => ({ ...row, attempts: 0, wrong: 0 }));
    expect(buildMemoryRadar(snapshot, zero, demo.statsWeek)).toBeNull();
  });

  it('按学科维度聚合：正确率 = 1 − Σwrong/Σattempts；覆盖度、相对练习量口径正确', () => {
    const model = buildMemoryRadar(snapshot, demo.statsQuestions, demo.statsWeek);
    expect(model).not.toBeNull();
    if (!model) return;
    expect(model.kind).toBe('subjects');
    expect(model.axes).toEqual(['会计学', '税法', '经济法', '战略与风控']);
    expect(model.series.map((s) => s.id)).toEqual(['accuracy', 'coverage', 'practice']);

    const accuracy = model.series.find((s) => s.id === 'accuracy')?.values ?? [];
    almost(accuracy[0], 1 - (3 + 2) / (12 + 5)); // accounting 12/17
    almost(accuracy[1], 1 - 4 / 8); // tax 0.5
    almost(accuracy[2], 1 - 1 / 6); // law 5/6
    almost(accuracy[3], 1 - 2 / (4 + 3)); // strategy-risk 5/7

    const coverage = model.series.find((s) => s.id === 'coverage')?.values ?? [];
    // eligible 题：accounting 2、tax 2、law 1、strategy-risk 2
    // 已练：accounting 2、tax 1（tax.0002 无 stats 行）、law 1、strategy-risk 2 → tax 覆盖 1/2
    expect(coverage).toEqual([1, 0.5, 1, 1]);

    const practice = model.series.find((s) => s.id === 'practice')?.values ?? [];
    // 练习量：accounting 17、tax 8、law 6、strategy-risk 7；最大 17
    almost(practice[0], 17 / 17);
    almost(practice[1], 8 / 17);
    almost(practice[2], 6 / 17);
    almost(practice[3], 7 / 17);

    expect(model.summary).toBe('本周正确率 79%（119/151） · 已练 6 题，覆盖 4/4 个学科');
    expect(model.fields).toContain('/api/stats/questions');
    expect(model.fields).toContain('1 − Σwrong/Σattempts');
    expect(model.fields).toContain('/api/stats/week');
  });

  it('内容未加载时退回题目维度：正确率 = 1 − errorRate，取练习次数 Top 6', () => {
    const model = buildMemoryRadar(null, demo.statsQuestions, demo.statsWeek);
    expect(model).not.toBeNull();
    if (!model) return;
    expect(model.kind).toBe('questions');
    expect(model.axes).toEqual([
      'q.accounting.202612.0001',
      'q.tax.202612.0001',
      'q.law.202612.0001',
      'q.accounting.202612.0002',
      'q.strategy-risk.202612.0001',
      'q.strategy-risk.202612.0002',
    ]);
    expect(model.series.map((s) => s.id)).toEqual(['accuracy']);
    const values = model.series[0].values;
    almost(values[0], 0.75);
    almost(values[1], 0.5);
    almost(values[5], 1 - 2 / 3);
    expect(model.fields).toContain('正确率 = 1 − errorRate');
  });

  it('周汇总缺失时 summary 仍可用', () => {
    const model = buildMemoryRadar(snapshot, demo.statsQuestions, null);
    expect(model?.summary.startsWith('已练 6 题')).toBe(true);
  });
});

describe('transforms：复盘周报', () => {
  it('无周数据 / 全零 → null', () => {
    expect(buildWeekReport(snapshot, null, demo.statsQuestions, demo.mistakes)).toBeNull();
    expect(buildWeekReport(snapshot, createEmptySeed().statsWeek, [], [])).toBeNull();
  });

  it('周汇总、7 天趋势、易错知识点 Top5、错题本 Top5', () => {
    const report = buildWeekReport(snapshot, demo.statsWeek, demo.statsQuestions, demo.mistakes);
    expect(report).not.toBeNull();
    if (!report) return;

    expect(report.fromDayKey).toBe('2026-12-22');
    expect(report.toDayKey).toBe('2026-12-28');
    expect(report.days.length).toBe(7);
    expect(report.days.map((d) => d.dayKey)).toEqual([...report.days.map((d) => d.dayKey)].sort());
    expect(report.days[0].shortLabel).toBe('12/22');
    expect(report.days[6].shortLabel).toBe('12/28');
    almost(report.days[6].accuracy, 33 / 42);
    expect(report.days[6].answered).toBe(42);
    expect(report.days[1].accuracy).toBeNull(); // 12-23 无答题
    expect(report.hasTrend).toBe(true);

    expect(report.totals.answered).toBe(151);
    expect(report.totals.correct).toBe(119);
    almost(report.totals.accuracy, 119 / 151);
    expect(report.totals.activeMs).toBe(840 * 60_000);
    expect(report.totals.questionMs).toBe(570 * 60_000);

    // 易错 KP：tax 4/8=0.5 > accounting 5/17≈0.294 > strategy 2/7≈0.286 > law 1/6≈0.167
    expect(report.topErrorKps.map((row) => row.id)).toEqual([
      'kp.tax.vat-scope',
      'kp.accounting.inventory-measurement',
      'kp.strategy-risk.swot',
      'kp.law.contract-validity',
    ]);
    expect(report.topErrorKps.length).toBeLessThanOrEqual(5);
    almost(report.topErrorKps[0].errorRate, 4 / 8);
    expect(report.topErrorKps[0].attempts).toBe(8);
    expect(report.topErrorKps[0].wrong).toBe(4);
    const errorRates = report.topErrorKps.map((row) => row.errorRate);
    expect(errorRates).toEqual([...errorRates].sort((a, b) => b - a));

    // 错题本：按 wrongCount 降序
    expect(report.topMistakes.map((row) => row.questionId)).toEqual([
      'q.law.202612.0001',
      'q.tax.202612.0001',
      'q.accounting.202612.0002',
    ]);
    expect(report.topMistakes.map((row) => row.wrongCount)).toEqual([4, 3, 2]);
    expect(report.topMistakes[0].lastWrongAt).toBe('2026-12-24T12:00:00.000Z');
    // label 优先取题干；内容未加载时退回 questionId
    expect(report.topMistakes[0].label).toBe(snapshot.questions['q.law.202612.0001'].stem);
    const noContent = buildWeekReport(null, demo.statsWeek, demo.statsQuestions, demo.mistakes);
    expect(noContent?.topMistakes[0].label).toBe('q.law.202612.0001');
    // 内容未加载时按题目维度聚合错误率：strategy-risk.0002 为 2/3≈0.667，高于 tax.0001 的 4/8=0.5
    expect(noContent?.topErrorKps[0].label).toBe('q.strategy-risk.202612.0002');
  });

  it('只有学习时长、没有答题 → 仍生成周报，hasTrend=false 且正确率为 null', () => {
    const silent = {
      ...demo.statsWeek,
      days: demo.statsWeek.days.map((day) => ({ ...day, answered: 0, correct: 0 })),
      totals: { ...demo.statsWeek.totals, answered: 0, correct: 0 },
    };
    const report = buildWeekReport(snapshot, silent, [], []);
    expect(report).not.toBeNull();
    expect(report?.hasTrend).toBe(false);
    expect(report?.totals.accuracy).toBeNull();
    expect(report?.topErrorKps).toEqual([]);
    expect(report?.topMistakes).toEqual([]);
  });
});

describe('transforms：任务台', () => {
  it('队列 + 今日统计聚合', () => {
    const model = buildTaskDesk(demo.todayQueue, demo.statsToday);
    expect(model).not.toBeNull();
    if (!model) return;
    expect(model.hasData).toBe(true);
    expect(model.dayKey).toBe('2026-12-28');
    expect(model.answered).toBe(42);
    expect(model.correct).toBe(33);
    almost(model.accuracy, 33 / 42);
    expect(model.cap).toBe(150);
    almost(model.completionRate, 42 / 150);
    expect(model.pendingCount).toBe(2);
    expect(model.queueTotal).toBe(7);
    expect(model.queueDone).toBe(5);
    expect(model.queuePending).toBe(2);
    expect(model.queueSkipped).toBe(0);
    expect(model.streakDays).toBe(5);
    expect(model.activeMs).toBe(216 * 60_000);
    expect(model.questionMs).toBe(144 * 60_000);
  });

  it('全空种子 hasData=false；两者都缺 → null', () => {
    const empty = createEmptySeed();
    expect(buildTaskDesk(empty.todayQueue, empty.statsToday)?.hasData).toBe(false);
    expect(buildTaskDesk(null, null)).toBeNull();
  });
});

describe('transforms：图鉴', () => {
  it('已学/已掌握 KP、图钉、连续天数、周答题 → 徽章墙', () => {
    const model = buildCodex(snapshot, demo.todayQueue, demo.pins, demo.statsToday, demo.statsWeek);
    expect(model.hasAny).toBe(true);
    // 队列里 state 聚合到各学科题目 → KP：
    // accounting.0001(9.5d) / tax.0001(8.2d) 已掌握；law.0001、strategy-risk.0001 只是已学
    expect(model.learnedCount).toBe(4);
    expect(model.masteredCount).toBe(2);
    expect(model.kpPinCount).toBe(2);
    expect(model.items.filter((item) => item.mastered).map((item) => item.kpId).sort()).toEqual([
      'kp.accounting.inventory-measurement',
      'kp.tax.vat-scope',
    ]);
    expect(model.badges.map((b) => b.id)).toEqual([
      'first-learned',
      'mastered-1',
      'pin-collector',
      'streak-3',
      'week-50',
    ]);
    expect(model.badges.every((b) => b.unlocked)).toBe(true);
    expect(model.badges.find((b) => b.id === 'week-50')?.progress).toBe(151);
    expect(model.items.every((item) => item.learned)).toBe(true);
  });

  it('空数据 → hasAny=false，全部徽章未解锁', () => {
    const empty = createEmptySeed();
    const model = buildCodex(createEmptySnapshot(), empty.todayQueue, empty.pins, empty.statsToday, empty.statsWeek);
    expect(model.hasAny).toBe(false);
    expect(model.learnedCount).toBe(0);
    expect(model.masteredCount).toBe(0);
    expect(model.badges.every((b) => !b.unlocked)).toBe(true);
    expect(model.items).toEqual([]);
  });
});
