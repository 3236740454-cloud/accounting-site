import type {
  CardStateDTO,
  KnowledgePointDTO,
  MistakesResponse,
  Pin,
  QuestionDTO,
  QuestionStatsResponse,
  StatsToday,
  StatsWeek,
  SubjectId,
  SubjectIndex,
  TodayDTO,
} from '@accounting/contracts';
import type { ContentSnapshot } from '../../lib/content';
import { shortDayLabel } from './format';

/** 7 个学科分区的中文名（08 §2：新增审计、财务成本管理）。 */
export const SUBJECT_LABELS: Record<SubjectId, string> = {
  accounting: '会计学',
  audit: '审计',
  fm: '财务成本管理',
  tax: '税法',
  law: '经济法',
  'strategy-risk': '战略与风控',
  comprehensive: '综合素质',
};

/** 有题的六个专业学科（综合素质按 04 §1.2 不产出题目），固定顺序。 */
export const QUESTION_SUBJECT_ORDER: SubjectId[] = [
  'accounting',
  'audit',
  'fm',
  'tax',
  'law',
  'strategy-risk',
];

/** I-11：只有 published 且置信度 ≥ 0.65 的题才可入自动题库（此处作为「可练题」分母）。 */
export function isEligibleQuestion(question: QuestionDTO): boolean {
  return question.status === 'published' && question.confidence.score >= 0.65;
}

/** 综合素质全部已发布 KP，按章节 id / order / id 稳定排序。 */
export function getComprehensiveKps(snapshot: ContentSnapshot | null): KnowledgePointDTO[] {
  if (!snapshot) return [];
  return Object.values(snapshot.kps)
    .filter((kp) => kp.subject === 'comprehensive' && kp.status === 'published')
    .sort(
      (a, b) =>
        a.chapterId.localeCompare(b.chapterId) || a.order - b.order || a.id.localeCompare(b.id),
    );
}

export interface ChapterGroup {
  chapterId: string;
  title: string;
  order: number;
  kps: KnowledgePointDTO[];
}

/**
 * 按章节分组：优先使用 subjects/comprehensive/index.json 的 chapters 顺序与 kpIds 顺序；
 * index 缺失的章节/知识点（内容仓库未给 index 时）按 KP 的 chapterId/order 补入。
 */
export function groupKpsByChapter(
  kps: KnowledgePointDTO[],
  index?: SubjectIndex,
): ChapterGroup[] {
  const byId = new Map(kps.map((kp) => [kp.id, kp]));
  const seen = new Set<string>();
  const groups: ChapterGroup[] = [];
  const indexChapters = [...(index?.chapters ?? [])].sort((a, b) => a.order - b.order);

  for (const chapter of indexChapters) {
    const list: KnowledgePointDTO[] = [];
    for (const kpId of chapter.kpIds) {
      const kp = byId.get(kpId);
      if (kp && !seen.has(kp.id)) {
        list.push(kp);
        seen.add(kp.id);
      }
    }
    if (list.length > 0) {
      groups.push({ chapterId: chapter.id, title: chapter.title, order: chapter.order, kps: list });
    }
  }

  // index 未覆盖的 KP：按 chapterId 分组
  const leftovers = kps
    .filter((kp) => !seen.has(kp.id))
    .sort((a, b) => a.chapterId.localeCompare(b.chapterId) || a.order - b.order || a.id.localeCompare(b.id));
  if (leftovers.length > 0) {
    const meta = new Map(indexChapters.map((c) => [c.id, c]));
    const map = new Map<string, KnowledgePointDTO[]>();
    for (const kp of leftovers) {
      const list = map.get(kp.chapterId);
      if (list) list.push(kp);
      else map.set(kp.chapterId, [kp]);
    }
    const extra: ChapterGroup[] = [...map.entries()].map(([chapterId, list]) => ({
      chapterId,
      title: meta.get(chapterId)?.title ?? chapterId,
      order: meta.get(chapterId)?.order ?? Number.MAX_SAFE_INTEGER,
      kps: list,
    }));
    extra.sort((a, b) => a.order - b.order || a.chapterId.localeCompare(b.chapterId));
    groups.push(...extra);
  }
  return groups;
}

export interface KpEdge {
  from: string;
  to: string;
  kind: 'parent' | 'chapter';
}

/** 边：parentId 父子关系 + 同章节按 order 相邻串联（用于 3D 线与 2D 迷你关系图）。 */
export function buildKpEdges(kps: KnowledgePointDTO[]): KpEdge[] {
  const ids = new Set(kps.map((kp) => kp.id));
  const edges: KpEdge[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, kind: KpEdge['kind']) => {
    if (from === to || !ids.has(from) || !ids.has(to)) return;
    const key = `${from}->${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ from, to, kind });
  };

  for (const kp of kps) {
    if (kp.parentId) add(kp.parentId, kp.id, 'parent');
  }

  const byChapter = new Map<string, KnowledgePointDTO[]>();
  for (const kp of kps) {
    const list = byChapter.get(kp.chapterId);
    if (list) list.push(kp);
    else byChapter.set(kp.chapterId, [kp]);
  }
  for (const list of byChapter.values()) {
    const sorted = [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    for (let i = 1; i < sorted.length; i++) add(sorted[i - 1].id, sorted[i].id, 'chapter');
  }
  return edges;
}

/** 用户 pins 中的 KP 集合。 */
export function kpPinSet(pins: Pin[] | null | undefined): Set<string> {
  return new Set((pins ?? []).filter((p) => p.targetType === 'kp').map((p) => p.targetId));
}

/* ---------------- 星系总览 ---------------- */

export interface OverviewSummary {
  kpCount: number;
  chapterCount: number;
  pinnedCount: number;
  caseCount: number;
  tagCount: number;
  kpPinTotal: number;
  questionPinTotal: number;
}

export function buildOverviewSummary(
  kps: KnowledgePointDTO[],
  groups: ChapterGroup[],
  pins: Pin[] | null | undefined,
  anchorsCount: number,
): OverviewSummary {
  const pinSet = kpPinSet(pins);
  const tags = new Set<string>();
  for (const kp of kps) for (const tag of kp.tags) tags.add(tag);
  const allPins = pins ?? [];
  return {
    kpCount: kps.length,
    chapterCount: groups.length,
    pinnedCount: kps.filter((kp) => pinSet.has(kp.id)).length,
    caseCount: anchorsCount,
    tagCount: tags.size,
    kpPinTotal: allPins.filter((p) => p.targetType === 'kp').length,
    questionPinTotal: allPins.filter((p) => p.targetType === 'question').length,
  };
}

/* ---------------- 现实锚点 ---------------- */

export interface RealityAnchor {
  kpId: string;
  kpTitle: string;
  chapterId: string;
  title: string;
  text: string;
  anchor: string | null;
  tags: string[];
}

/** 收集综合素质 KP 的 blocks（kind='case'）+ KP tags。 */
export function collectRealityAnchors(kps: KnowledgePointDTO[]): RealityAnchor[] {
  const anchors: RealityAnchor[] = [];
  for (const kp of kps) {
    for (const block of kp.blocks) {
      if (block.kind !== 'case') continue;
      anchors.push({
        kpId: kp.id,
        kpTitle: kp.title,
        chapterId: kp.chapterId,
        title: block.title,
        text: block.text,
        anchor: block.anchor ?? null,
        tags: kp.tags,
      });
    }
  }
  return anchors;
}

/* ---------------- 学习路线 ---------------- */

export interface RouteKpView {
  kpId: string;
  title: string;
  chapterId: string;
  order: number;
  pinned: boolean;
  checked: boolean;
  attempts: number;
  wrong: number;
  learned: boolean;
  mastered: boolean;
}

export interface RouteChapterView {
  chapterId: string;
  title: string;
  order: number;
  kps: RouteKpView[];
}

export interface LearningRouteModel {
  chapters: RouteChapterView[];
  totalKps: number;
  checkedCount: number;
  pinnedCount: number;
  learnedCount: number;
  masteredCount: number;
}

/** 从 todayQueue items 的 state 聚合题目级 learned/mastered（与图鉴同口径）。 */
function aggregateQuestionStates(today: TodayDTO | null | undefined): Map<string, CardStateDTO> {
  const stateByQuestion = new Map<string, CardStateDTO>();
  for (const item of today?.items ?? []) {
    if (!item.state) continue;
    const prev = stateByQuestion.get(item.questionId);
    if (!prev || item.state.stability > prev.stability || item.state.state > prev.state) {
      stateByQuestion.set(item.questionId, item.state);
    }
  }
  return stateByQuestion;
}

function isLearnedState(state: CardStateDTO): boolean {
  return state.reps > 0 || state.state > 0;
}

function isMasteredState(state: CardStateDTO): boolean {
  return state.state === 2 && state.stability >= 7;
}

export function buildLearningRoute(
  snapshot: ContentSnapshot | null,
  pins: Pin[] | null | undefined,
  statsQuestions: QuestionStatsResponse | null | undefined,
  checkedIds: ReadonlySet<string>,
  todayQueue?: TodayDTO | null,
): LearningRouteModel {
  const kps = getComprehensiveKps(snapshot);
  const groups = groupKpsByChapter(kps, snapshot?.indexes?.comprehensive);
  const pinSet = kpPinSet(pins);
  const questions = snapshot?.questions ?? {};

  // 已练（statsQuestions → question.kpIds → KP）
  const attemptsByKp = new Map<string, { attempts: number; wrong: number }>();
  for (const row of statsQuestions ?? []) {
    if (row.attempts <= 0) continue;
    const question = questions[row.questionId];
    if (!question) continue;
    for (const kpId of question.kpIds) {
      const cur = attemptsByKp.get(kpId) ?? { attempts: 0, wrong: 0 };
      cur.attempts += row.attempts;
      cur.wrong += row.wrong;
      attemptsByKp.set(kpId, cur);
    }
  }

  // 已学 / 已掌握（todayQueue state → question.kpIds → KP）
  const stateByQuestion = aggregateQuestionStates(todayQueue);
  const learnedKpIds = new Set<string>();
  const masteredKpIds = new Set<string>();
  for (const [questionId, state] of stateByQuestion) {
    if (!isLearnedState(state)) continue;
    const question = questions[questionId];
    if (!question) continue;
    for (const kpId of question.kpIds) {
      learnedKpIds.add(kpId);
      if (isMasteredState(state)) masteredKpIds.add(kpId);
    }
  }

  let totalKps = 0;
  let checkedCount = 0;
  let pinnedCount = 0;
  let learnedCount = 0;
  let masteredCount = 0;

  const chapters: RouteChapterView[] = groups.map((group) => ({
    chapterId: group.chapterId,
    title: group.title,
    order: group.order,
    kps: group.kps.map((kp) => {
      const att = attemptsByKp.get(kp.id);
      const view: RouteKpView = {
        kpId: kp.id,
        title: kp.title,
        chapterId: kp.chapterId,
        order: kp.order,
        pinned: pinSet.has(kp.id),
        checked: checkedIds.has(kp.id),
        attempts: att?.attempts ?? 0,
        wrong: att?.wrong ?? 0,
        learned: learnedKpIds.has(kp.id),
        mastered: masteredKpIds.has(kp.id),
      };
      totalKps += 1;
      if (view.checked) checkedCount += 1;
      if (view.pinned) pinnedCount += 1;
      if (view.learned) learnedCount += 1;
      if (view.mastered) masteredCount += 1;
      return view;
    }),
  }));

  return { chapters, totalKps, checkedCount, pinnedCount, learnedCount, masteredCount };
}

/* ---------------- 记忆雷达 ---------------- */

export interface RadarSeries {
  id: string;
  label: string;
  /** 与 axes 同序；null 表示该维度无数据（表格显示「—」）。 */
  values: Array<number | null>;
}

export interface RadarModel {
  kind: 'subjects' | 'questions';
  axes: string[];
  series: RadarSeries[];
  /** 一句话结论（同时用于 aria-label）。 */
  summary: string;
  /** 明确写出所用 API 字段与计算口径。 */
  fields: string;
}

/**
 * 记忆雷达：
 * 1) 学科维度：/api/stats/questions {questionId, attempts, wrong} × 内容 QuestionDTO {subject, kpIds}
 *    → 正确率 = 1 − Σwrong/Σattempts；覆盖度 = 已练题数 ÷ 该学科 eligible 题数（published 且 score≥0.65）；
 *    相对练习量 = 学科 attempts ÷ 各学科最大 attempts。
 * 2) 内容未加载/无法映射时退回题目维度（练习次数 Top 6，正确率 = 1 − errorRate）。
 * 周汇总（/api/stats/week {totals.correct, totals.answered}）写入 summary。
 * 无任何 attempts>0 的数据 → 返回 null（页面显示 EmptyState）。
 */
export function buildMemoryRadar(
  snapshot: ContentSnapshot | null,
  statsQuestions: QuestionStatsResponse | null | undefined,
  statsWeek: StatsWeek | null | undefined,
): RadarModel | null {
  if (!statsQuestions || statsQuestions.length === 0) return null;
  const rows = statsQuestions.filter((row) => row.attempts > 0);
  if (rows.length === 0) return null;

  const weekAnswered = statsWeek?.totals.answered ?? 0;
  const weekCorrect = statsWeek?.totals.correct ?? 0;
  const weekPart =
    weekAnswered > 0
      ? `本周正确率 ${Math.round((weekCorrect / weekAnswered) * 100)}%（${weekCorrect}/${weekAnswered}） · `
      : '';

  const questions = snapshot?.questions ?? {};
  const mapped = rows
    .map((row) => ({ row, question: questions[row.questionId] }))
    .filter((entry): entry is { row: (typeof rows)[number]; question: QuestionDTO } => Boolean(entry.question));

  if (mapped.length > 0) {
    const eligibleBySubject = new Map<SubjectId, number>();
    for (const question of Object.values(questions)) {
      if (!isEligibleQuestion(question)) continue;
      eligibleBySubject.set(question.subject, (eligibleBySubject.get(question.subject) ?? 0) + 1);
    }
    const agg = new Map<SubjectId, { attempts: number; wrong: number; attempted: Set<string> }>();
    for (const { row, question } of mapped) {
      if (question.subject === 'comprehensive') continue;
      const cur = agg.get(question.subject) ?? { attempts: 0, wrong: 0, attempted: new Set<string>() };
      cur.attempts += row.attempts;
      cur.wrong += row.wrong;
      cur.attempted.add(row.questionId);
      agg.set(question.subject, cur);
    }
    const axesSubjects = QUESTION_SUBJECT_ORDER.filter(
      (subject) => (eligibleBySubject.get(subject) ?? 0) > 0 || agg.has(subject),
    );
    if (axesSubjects.length >= 2) {
      const maxAttempts = Math.max(1, ...axesSubjects.map((s) => agg.get(s)?.attempts ?? 0));
      const accuracy = axesSubjects.map((subject) => {
        const a = agg.get(subject);
        return a && a.attempts > 0 ? 1 - a.wrong / a.attempts : null;
      });
      const coverage = axesSubjects.map((subject) => {
        const a = agg.get(subject);
        const total = eligibleBySubject.get(subject) ?? 0;
        return a && total > 0 ? Math.min(1, a.attempted.size / total) : null;
      });
      const practice = axesSubjects.map((subject) => {
        const a = agg.get(subject);
        return a ? a.attempts / maxAttempts : null;
      });
      const series: RadarSeries[] = [
        { id: 'accuracy', label: '正确率', values: accuracy },
        ...(coverage.some((v) => v !== null)
          ? [{ id: 'coverage', label: '覆盖度', values: coverage }]
          : []),
        { id: 'practice', label: '相对练习量', values: practice },
      ];
      const attemptedTotal = new Set(mapped.map((entry) => entry.row.questionId)).size;
      const coveredSubjects = axesSubjects.filter((s) => (agg.get(s)?.attempts ?? 0) > 0).length;
      const summary = `${weekPart}已练 ${attemptedTotal} 题，覆盖 ${coveredSubjects}/${axesSubjects.length} 个学科`;
      return {
        kind: 'subjects',
        axes: axesSubjects.map((subject) => SUBJECT_LABELS[subject]),
        series,
        summary,
        fields:
          '数据字段：/api/stats/questions {questionId, attempts, wrong} × 内容 QuestionDTO {subject, kpIds}；正确率 = 1 − Σwrong/Σattempts；覆盖度 = 已练题数 ÷ 该学科 eligible 题数（status=published 且 confidence.score≥0.65）；相对练习量 = 学科 attempts ÷ 各学科最大 attempts；周汇总取 /api/stats/week {totals.correct, totals.answered}。',
      };
    }
  }

  // 退回题目维度（内容未加载 / 题目无法映射到学科）
  const top = [...rows]
    .sort((a, b) => b.attempts - a.attempts || b.errorRate - a.errorRate)
    .slice(0, 6);
  const axes = top.map((row) => row.questionId);
  const accuracyValues = top.map((row) => Math.max(0, Math.min(1, 1 - row.errorRate)));
  return {
    kind: 'questions',
    axes,
    series: [{ id: 'accuracy', label: '正确率', values: accuracyValues }],
    summary: `${weekPart}已练 ${rows.length} 题（以题为维度，取练习次数 Top ${top.length}）`,
    fields:
      '数据字段：/api/stats/questions {questionId, attempts, errorRate}；正确率 = 1 − errorRate；/api/stats/week {totals.correct, totals.answered}。内容未加载时无法按学科聚合。',
  };
}

/* ---------------- 任务台 ---------------- */

export interface TaskDeskModel {
  dayKey: string;
  cap: number;
  answered: number;
  correct: number;
  accuracy: number | null;
  pendingCount: number;
  queueTotal: number;
  queueDone: number;
  queueSkipped: number;
  queuePending: number;
  answeredToday: number;
  streakDays: number;
  activeMs: number;
  questionMs: number;
  completionRate: number;
  hasData: boolean;
}

/** 任务台：/api/stats/today {answered, correct, cap, streakDays, activeMs, questionMs} + /api/queue/today {answeredToday, pendingCount, items[].status}。 */
export function buildTaskDesk(
  today: TodayDTO | null | undefined,
  stats: StatsToday | null | undefined,
): TaskDeskModel | null {
  if (!today && !stats) return null;
  const items = today?.items ?? [];
  const queuePending = items.filter((item) => item.status === 'pending').length;
  const queueDone = items.filter((item) => item.status === 'done').length;
  const queueSkipped = items.filter((item) => item.status === 'skipped').length;
  const cap = stats?.cap ?? today?.cap ?? 150;
  const answered = stats?.answered ?? today?.answeredToday ?? 0;
  const correct = stats?.correct ?? 0;
  const activeMs = stats?.activeMs ?? 0;
  const questionMs = stats?.questionMs ?? 0;
  const streakDays = stats?.streakDays ?? 0;
  const pendingCount = today?.pendingCount ?? queuePending;
  const hasData =
    answered > 0 || pendingCount > 0 || items.length > 0 || streakDays > 0 || activeMs > 0 || questionMs > 0;
  return {
    dayKey: stats?.dayKey ?? today?.dayKey ?? '',
    cap,
    answered,
    correct,
    accuracy: stats && stats.answered > 0 ? stats.correct / stats.answered : null,
    pendingCount,
    queueTotal: items.length,
    queueDone,
    queueSkipped,
    queuePending,
    answeredToday: today?.answeredToday ?? answered,
    streakDays,
    activeMs,
    questionMs,
    completionRate: cap > 0 ? Math.min(1, answered / cap) : 0,
    hasData,
  };
}

/* ---------------- 复盘周报 ---------------- */

export interface WeekDayView {
  dayKey: string;
  shortLabel: string;
  answered: number;
  correct: number;
  accuracy: number | null;
  activeMs: number;
  questionMs: number;
}

export interface ErrorRow {
  id: string;
  label: string;
  attempts: number;
  wrong: number;
  errorRate: number;
}

export interface MistakeRow {
  questionId: string;
  label: string;
  wrongCount: number;
  lastWrongAt: string | null;
}

export interface WeekReport {
  fromDayKey: string;
  toDayKey: string;
  days: WeekDayView[];
  totals: {
    answered: number;
    correct: number;
    accuracy: number | null;
    activeMs: number;
    questionMs: number;
  };
  /** 易错 KP Top5（按 errorRate desc；内容未加载时退回题目维度，label=questionId）。 */
  topErrorKps: ErrorRow[];
  topMistakes: MistakeRow[];
  hasTrend: boolean;
}

/**
 * 复盘周报：/api/stats/week {fromDayKey,toDayKey,days[],totals} + /api/stats/questions {attempts,wrong} + /api/mistakes。
 * 周汇总直接取 StatsWeek（含 days 与 totals，等价于 packages/core summarizeWeek 的展示结果）。
 * 无答题且无学习时长 → 返回 null（页面显示 EmptyState）。
 */
export function buildWeekReport(
  snapshot: ContentSnapshot | null,
  week: StatsWeek | null | undefined,
  statsQuestions: QuestionStatsResponse | null | undefined,
  mistakes: MistakesResponse | null | undefined,
): WeekReport | null {
  if (!week) return null;
  const totals = week.totals;
  if (totals.answered === 0 && totals.activeMs === 0 && totals.questionMs === 0) return null;

  const days: WeekDayView[] = [...week.days]
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
    .map((day) => ({
      dayKey: day.dayKey,
      shortLabel: shortDayLabel(day.dayKey),
      answered: day.answered,
      correct: day.correct,
      accuracy: day.answered > 0 ? day.correct / day.answered : null,
      activeMs: day.activeMs,
      questionMs: day.questionMs,
    }));

  const questions = snapshot?.questions ?? {};
  const kps = snapshot?.kps ?? {};
  const agg = new Map<string, { attempts: number; wrong: number }>();
  for (const row of statsQuestions ?? []) {
    if (row.attempts <= 0) continue;
    const question = questions[row.questionId];
    const kpIds = question && question.kpIds.length > 0 ? question.kpIds : [`q:${row.questionId}`];
    for (const kpId of kpIds) {
      const cur = agg.get(kpId) ?? { attempts: 0, wrong: 0 };
      cur.attempts += row.attempts;
      cur.wrong += row.wrong;
      agg.set(kpId, cur);
    }
  }
  const topErrorKps: ErrorRow[] = [...agg.entries()]
    .map(([id, value]) => ({
      id,
      label: kps[id]?.title ?? (id.startsWith('q:') ? id.slice(2) : id),
      attempts: value.attempts,
      wrong: value.wrong,
      errorRate: value.attempts > 0 ? value.wrong / value.attempts : 0,
    }))
    .filter((row) => row.wrong > 0)
    .sort(
      (a, b) =>
        b.errorRate - a.errorRate || b.wrong - a.wrong || b.attempts - a.attempts || a.id.localeCompare(b.id),
    )
    .slice(0, 5);

  const topMistakes: MistakeRow[] = [...(mistakes ?? [])]
    .sort((a, b) => b.wrongCount - a.wrongCount || a.questionId.localeCompare(b.questionId))
    .slice(0, 5)
    .map((mistake) => ({
      questionId: mistake.questionId,
      label: questions[mistake.questionId]?.stem ?? mistake.questionId,
      wrongCount: mistake.wrongCount,
      lastWrongAt: mistake.lastWrongAt,
    }));

  return {
    fromDayKey: week.fromDayKey,
    toDayKey: week.toDayKey,
    days,
    totals: {
      answered: totals.answered,
      correct: totals.correct,
      accuracy: totals.answered > 0 ? totals.correct / totals.answered : null,
      activeMs: totals.activeMs,
      questionMs: totals.questionMs,
    },
    topErrorKps,
    topMistakes,
    hasTrend: days.some((day) => day.answered > 0),
  };
}

/* ---------------- 图鉴 ---------------- */

export interface CodexKp {
  kpId: string;
  title: string;
  learned: boolean;
  mastered: boolean;
  stability: number;
}

export interface CodexBadge {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progress: number;
  target: number;
  unit: string;
}

export interface CodexModel {
  items: CodexKp[];
  learnedCount: number;
  masteredCount: number;
  kpPinCount: number;
  badges: CodexBadge[];
  hasAny: boolean;
}

/**
 * 图鉴：05 §6.2「已掌握 KP（state.state === 2 && stability >= 7）/ 已学 KP 徽章墙（question_state 聚合）」
 * 数据字段：/api/queue/today items[].state {state, stability, reps} × 内容 QuestionDTO.kpIds → KP；
 * /api/pins {targetType:'kp'}；/api/stats/today {streakDays}；/api/stats/week {totals.answered}。
 * 无任何已学/已钉/连续/周答题记录 → hasAny=false（页面显示 EmptyState）。
 */
export function buildCodex(
  snapshot: ContentSnapshot | null,
  today: TodayDTO | null | undefined,
  pins: Pin[] | null | undefined,
  statsToday: StatsToday | null | undefined,
  statsWeek: StatsWeek | null | undefined,
): CodexModel {
  const questions = snapshot?.questions ?? {};
  const kps = snapshot?.kps ?? {};
  const stateByQuestion = aggregateQuestionStates(today);

  const kpAgg = new Map<string, { learned: boolean; mastered: boolean; stability: number }>();
  for (const [questionId, state] of stateByQuestion) {
    if (!isLearnedState(state)) continue;
    const question = questions[questionId];
    const kpIds = question && question.kpIds.length > 0 ? question.kpIds : [`q:${questionId}`];
    for (const kpId of kpIds) {
      const cur = kpAgg.get(kpId) ?? { learned: false, mastered: false, stability: 0 };
      cur.learned = true;
      cur.mastered = cur.mastered || isMasteredState(state);
      cur.stability = Math.max(cur.stability, state.stability);
      kpAgg.set(kpId, cur);
    }
  }

  const items: CodexKp[] = [...kpAgg.entries()]
    .map(([kpId, agg]) => ({
      kpId,
      title: kps[kpId]?.title ?? (kpId.startsWith('q:') ? kpId.slice(2) : kpId),
      learned: agg.learned,
      mastered: agg.mastered,
      stability: agg.stability,
    }))
    .sort(
      (a, b) =>
        Number(b.mastered) - Number(a.mastered) ||
        b.stability - a.stability ||
        a.title.localeCompare(b.title),
    );

  const kpPinCount = (pins ?? []).filter((pin) => pin.targetType === 'kp').length;
  const streakDays = statsToday?.streakDays ?? 0;
  const weekAnswered = statsWeek?.totals.answered ?? 0;
  const learnedCount = items.filter((item) => item.learned).length;
  const masteredCount = items.filter((item) => item.mastered).length;

  const badges: CodexBadge[] = [
    {
      id: 'first-learned',
      title: '开卷有益',
      description: '学过至少 1 个知识点',
      unlocked: learnedCount >= 1,
      progress: learnedCount,
      target: 1,
      unit: '个已学 KP',
    },
    {
      id: 'mastered-1',
      title: '记忆稳固',
      description: '掌握至少 1 个知识点（state=2 且 stability≥7 天）',
      unlocked: masteredCount >= 1,
      progress: masteredCount,
      target: 1,
      unit: '个已掌握 KP',
    },
    {
      id: 'pin-collector',
      title: '图钉收藏家',
      description: '钉选至少 1 个知识点',
      unlocked: kpPinCount >= 1,
      progress: kpPinCount,
      target: 1,
      unit: '个已钉 KP',
    },
    {
      id: 'streak-3',
      title: '三日连学',
      description: '连续学习天数达到 3 天',
      unlocked: streakDays >= 3,
      progress: streakDays,
      target: 3,
      unit: '天连续',
    },
    {
      id: 'week-50',
      title: '周练达人',
      description: '本周累计答题达到 50 题',
      unlocked: weekAnswered >= 50,
      progress: weekAnswered,
      target: 50,
      unit: '题本周',
    },
  ];

  const hasAny = learnedCount > 0 || masteredCount > 0 || kpPinCount > 0 || streakDays > 0 || weekAnswered > 0;
  return { items, learnedCount, masteredCount, kpPinCount, badges, hasAny };
}
