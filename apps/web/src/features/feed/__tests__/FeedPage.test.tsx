/**
 * FeedPage 集成测试（05 §4）：今日队列装载、提交、多选确认、跳过、键盘切题、
 * 15 题结算卡、空态、内容缺失跳过、图钉 toggle、离线 outbox → online 自动重放。
 *
 * 通过 props 注入 createMockApi() 与 MOCK_CONTENT_STATE（不依赖真实网络/内容仓库）。
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../../lib/api';
import { __resetOutboxForTests } from '../../../lib/outbox';
import { FeedPage } from '../FeedPage';
import type { FeedPageProps } from '../FeedPage';
import { createMockApi, MOCK_CONTENT_STATE, MOCK_QUESTIONS } from '../mock';
import type { MockApi } from '../mock';

function qText(id: string): string {
  const found = MOCK_QUESTIONS.find((x) => x.id === id);
  if (!found) throw new Error(`missing mock question ${id}`);
  return found.stem;
}

beforeEach(() => {
  __resetOutboxForTests();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function renderFeed(api: ApiClient, props: Partial<FeedPageProps> = {}) {
  const user = userEvent.setup();
  const utils = render(<FeedPage client={api} content={MOCK_CONTENT_STATE} {...props} />);
  await screen.findByTestId('feed-card');
  return { ...utils, user };
}

function progressText(): string {
  return screen.getByTestId('feed-progress').textContent ?? '';
}

async function waitForProgress(expected: string): Promise<void> {
  await waitFor(() => {
    expect(progressText()).toBe(expected);
  });
}

async function waitForQuestion(qid: string): Promise<void> {
  await waitFor(() => {
    expect(screen.getByTestId('feed-card')).toHaveAttribute('data-question-id', qid);
  });
}

/* ------------------------------------------------------------------ */

describe('首屏装载', () => {
  it('展示今日队列第一题（学科/KP/题号），serve 曝光第一题，进度 0 / 150，onAnswered(0)', async () => {
    const api = createMockApi();
    const onAnswered = vi.fn();
    await renderFeed(api, { onAnswered });

    expect(screen.getByTestId('feed-stem')).toHaveTextContent(qText('q.mock.0001'));
    expect(screen.getByTestId('feed-subject')).toHaveTextContent('会计');
    expect(screen.getByTestId('feed-kp')).toHaveTextContent('存货的初始计量');
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 1 / 16 题');
    expect(progressText()).toBe('0 / 150');

    await waitFor(() => {
      expect(api.snapshot().served['mock-qi-0001']).toBeTruthy();
    });
    await waitFor(() => {
      expect(onAnswered).toHaveBeenLastCalledWith(0);
    });
  });
});

describe('单选点选即提交（真实 mock API）', () => {
  it('答对：进度 1 / 150、展示对错徽标/正确答案/解析/来源/置信度；「下一题」切到第 2 题并曝光第 2 题', async () => {
    const api = createMockApi();
    const onAnswered = vi.fn();
    const { user } = await renderFeed(api, { onAnswered });

    await user.click(screen.getByTestId('feed-option-C'));

    // 点选即判：本地立即出结果（pending），随后服务端确认
    const result = await screen.findByTestId('feed-result');
    expect(result).toBeInTheDocument();
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
    expect(screen.getByTestId('feed-correct-answer')).toHaveTextContent(
      '正确答案：C. 运输途中的非正常损耗',
    );
    expect(screen.getByTestId('feed-explanation')).toHaveTextContent('非正常损耗');
    expect(screen.getByTestId('feed-sources')).toHaveTextContent(
      'src.mock-accounting · 第三章 存货 第一节',
    );
    expect(screen.getByTestId('feed-confidence')).toHaveTextContent('88.8% · 已核验');
    expect(screen.queryByTestId('feed-queued')).toBeNull();

    await waitForProgress('1 / 150');
    expect(api.snapshot().answered).toBe(1);
    expect(api.snapshot().pendingCount).toBe(15);
    await waitFor(() => {
      expect(onAnswered).toHaveBeenLastCalledWith(1);
    });

    await user.click(screen.getByTestId('feed-next'));
    await waitForQuestion('q.mock.0002');
    expect(screen.getByTestId('feed-subject')).toHaveTextContent('会计');
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 2 / 16 题');
    await waitFor(() => {
      expect(api.snapshot().served['mock-qi-0002']).toBeTruthy();
    });
  });
});

describe('多选需确认 + 键盘 1–4 快选', () => {
  it('多选：确认前不提交；确认后判错并计入进度；下一题单选按键盘 2 提交', async () => {
    const api = createMockApi({ questionIds: ['q.mock.0003', 'q.mock.0004'] });
    const { user } = await renderFeed(api);

    await waitForQuestion('q.mock.0003');
    await user.click(screen.getByTestId('feed-option-A'));
    await user.click(screen.getByTestId('feed-option-B'));
    expect(screen.queryByTestId('feed-result')).toBeNull();
    expect(api.snapshot().answered).toBe(0);

    await user.click(screen.getByTestId('feed-confirm'));
    await screen.findByTestId('feed-result');
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答错误');
    expect(screen.getByTestId('feed-option-C')).toHaveAttribute('data-state', 'correct');
    await waitForProgress('1 / 150');
    expect(api.snapshot().answered).toBe(1);

    await user.click(screen.getByTestId('feed-next'));
    await waitForQuestion('q.mock.0004');
    // 键盘 2 → 选中 B（q.mock.0004 答案 B）
    await user.keyboard('2');
    await screen.findByTestId('feed-result');
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
    await waitForProgress('2 / 150');
  });
});

describe('跳过', () => {
  it('点「跳过」：不记 answered、不显示答案、直接下一题（pendingCount 减一）', async () => {
    const api = createMockApi();
    const { user } = await renderFeed(api);

    await user.click(screen.getByTestId('feed-skip'));
    await waitForQuestion('q.mock.0002');

    expect(screen.queryByTestId('feed-result')).toBeNull();
    expect(screen.getByTestId('feed-stem')).toHaveTextContent(qText('q.mock.0002'));
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 1 / 15 题');
    expect(progressText()).toBe('0 / 150');
    expect(api.snapshot().answered).toBe(0);
    expect(api.snapshot().pendingCount).toBe(15);
    await waitFor(() => {
      expect(api.snapshot().served['mock-qi-0002']).toBeTruthy();
    });
  });

  it('未作答时按 ArrowDown：等价跳过，不记 answered', async () => {
    const api = createMockApi();
    const { user } = await renderFeed(api);

    await user.keyboard('{ArrowDown}');
    await waitForQuestion('q.mock.0002');
    expect(api.snapshot().answered).toBe(0);
    expect(api.snapshot().pendingCount).toBe(15);
    expect(screen.queryByTestId('feed-result')).toBeNull();
  });
});

describe('键盘切题（ArrowDown/ArrowUp、j/k）', () => {
  it('答完第 1 题后 ↓/j 前进、↑/k 回看上一题（只读展示结果）', async () => {
    const api = createMockApi();
    const { user } = await renderFeed(api);

    await user.click(screen.getByTestId('feed-option-C'));
    await waitForProgress('1 / 150');

    // ArrowDown → 第 2 题
    await user.keyboard('{ArrowDown}');
    await waitForQuestion('q.mock.0002');
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 2 / 16 题');

    // k → 回到第 1 题（只读：保留作答结果）
    await user.keyboard('k');
    await waitForQuestion('q.mock.0001');
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
    expect(screen.getByTestId('feed-option-C')).toBeDisabled();
    expect(screen.queryByTestId('feed-skip')).toBeNull();

    // j → 第 2 题（j 与 ArrowDown 等价）
    await user.keyboard('j');
    await waitForQuestion('q.mock.0002');

    // ArrowUp → 第 1 题
    await user.keyboard('{ArrowUp}');
    await waitForQuestion('q.mock.0001');

    // 再 ↓ 到第 2 题，未作答再 ↓ → 跳过第 2 题进入第 3 题
    await user.keyboard('{ArrowDown}');
    await waitForQuestion('q.mock.0002');
    await user.keyboard('{ArrowDown}');
    await waitForQuestion('q.mock.0003');
    expect(api.snapshot().answered).toBe(1);
  });
});

describe('15 题一波结算卡', () => {
  const PLAN: Array<{ qid: string; keys: string[]; type: 'single' | 'multiple' | 'judge' }> = [
    { qid: 'q.mock.0001', keys: ['C'], type: 'single' },
    { qid: 'q.mock.0002', keys: ['T'], type: 'judge' },
    { qid: 'q.mock.0003', keys: ['A', 'B', 'C'], type: 'multiple' },
    { qid: 'q.mock.0004', keys: ['B'], type: 'single' },
    { qid: 'q.mock.0005', keys: ['T'], type: 'judge' },
    { qid: 'q.mock.0006', keys: ['A', 'B', 'C'], type: 'multiple' },
    { qid: 'q.mock.0007', keys: ['C'], type: 'single' },
    { qid: 'q.mock.0008', keys: ['C'], type: 'single' },
    { qid: 'q.mock.0009', keys: ['F'], type: 'judge' },
    { qid: 'q.mock.0010', keys: ['A', 'B', 'C'], type: 'multiple' },
    { qid: 'q.mock.0011', keys: ['D'], type: 'single' },
    { qid: 'q.mock.0012', keys: ['T'], type: 'judge' },
    { qid: 'q.mock.0013', keys: ['B'], type: 'single' },
    { qid: 'q.mock.0014', keys: ['A', 'B', 'C'], type: 'multiple' },
    // 第 15 题故意答错（正确答案 C，选 A）
    { qid: 'q.mock.0015', keys: ['A'], type: 'single' },
  ];

  async function answer(user: UserEvent, step: (typeof PLAN)[number]): Promise<void> {
    for (const key of step.keys) {
      await user.click(screen.getByTestId(`feed-option-${key}`));
    }
    if (step.type === 'multiple') {
      await user.click(screen.getByTestId('feed-confirm'));
    }
    await screen.findByTestId('feed-result');
  }

  it('累计 15 次 submit 成功后在「下一题」插入结算卡；继续后进入第 16 题；跳过的题不计入', async () => {
    const api = createMockApi();
    const { user } = await renderFeed(api);

    for (let i = 0; i < PLAN.length; i += 1) {
      const step = PLAN[i];
      if (!step) throw new Error('unexpected');
      await waitForQuestion(step.qid);
      if (i === 15) break;
      await answer(user, step);
      // 等确认（服务端 today.answered 返回）再前进，避免竞态
      await waitForProgress(`${i + 1} / 150`);
      await user.click(screen.getByTestId('feed-next'));
    }

    // 第 15 次提交后点「下一题」→ 结算卡出现
    const wave = await screen.findByTestId('wave-card');
    expect(wave).toBeInTheDocument();
    expect(wave).toHaveTextContent('第 1 波完成');
    // 14 对 / 15 题
    expect(screen.getByTestId('wave-accuracy').textContent).toBe('93%（14/15）');
    expect(screen.getByTestId('wave-avg-time').textContent).toMatch(/^\d+(\.\d+)? 秒$/);
    expect(screen.getByTestId('wave-progress').textContent).toBe('15 / 150');
    expect(screen.queryByTestId('feed-card')).toBeNull();
    expect(screen.queryByTestId('feed-nav')).toBeNull();

    await user.click(screen.getByTestId('wave-continue'));
    await waitForQuestion('q.mock.0016');
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 16 / 16 题');
    expect(api.snapshot().answered).toBe(15);
    expect(api.snapshot().pendingCount).toBe(1);
  }, 30_000);
});

describe('空态', () => {
  it('队列为空时显示 EmptyState（今日 150 已做完，去学科页逛逛）', async () => {
    const api = createMockApi({ questionIds: [] });
    render(<FeedPage client={api} content={MOCK_CONTENT_STATE} />);

    const empty = await screen.findByTestId('feed-empty');
    expect(empty).toHaveTextContent('今日 150 已做完，去学科页逛逛');
    expect(screen.getByTestId('feed-empty-link')).toHaveAttribute('href', '/subjects/accounting');
    expect(screen.queryByTestId('feed-card')).toBeNull();
    expect(progressText()).toBe('0 / 150');
  });

  it('答完最后一题点「下一题」后进入空态', async () => {
    const api = createMockApi({ questionIds: ['q.mock.0001'] });
    const { user } = await renderFeed(api);

    await user.click(screen.getByTestId('feed-option-C'));
    await waitForProgress('1 / 150');
    await user.click(screen.getByTestId('feed-next'));

    expect(await screen.findByTestId('feed-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('feed-card')).toBeNull();
  });
});

describe('内容缺失容错', () => {
  it('队列中的题目不在内容仓库时：warn 并跳过，不崩溃，正常显示下一题', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const base = createMockApi();
    const client: ApiClient = {
      ...base,
      getTodayQueue: async () => {
        const today = await base.getTodayQueue();
        return {
          ...today,
          items: [
            {
              queueItemId: 'qi-missing',
              questionId: 'q.does.not.exist',
              origin: 'new' as const,
              dayKey: today.dayKey,
              status: 'pending' as const,
              state: null,
            },
            ...today.items,
          ],
          pendingCount: today.pendingCount + 1,
        };
      },
    };

    const { user } = await renderFeed(client);

    await waitForQuestion('q.mock.0001');
    expect(screen.getByTestId('feed-stem')).toHaveTextContent(qText('q.mock.0001'));
    expect(screen.queryByTestId('feed-skipping-missing')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('题目不在内容仓库'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('q.does.not.exist'));

    // 仍可正常作答下一题
    await user.click(screen.getByTestId('feed-option-C'));
    await screen.findByTestId('feed-result');
    await waitForProgress('1 / 150');
  });
});

describe('图钉 toggle（createPin / deletePin）', () => {
  it('点图钉 → 创建并置为已钉；再点 → 删除并恢复', async () => {
    const api = createMockApi();
    const { user } = await renderFeed(api);

    const pinBtn = screen.getByTestId('feed-pin');
    expect(pinBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(pinBtn);
    await waitFor(() => {
      expect(screen.getByTestId('feed-pin')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(api.snapshot().pins).toHaveLength(1);
    expect(api.snapshot().pins[0]).toMatchObject({
      targetType: 'question',
      targetId: 'q.mock.0001',
    });

    await user.click(screen.getByTestId('feed-pin'));
    await waitFor(() => {
      expect(screen.getByTestId('feed-pin')).toHaveAttribute('aria-pressed', 'false');
    });
    expect(api.snapshot().pins).toHaveLength(0);
  });
});

describe('提交失败/离线 → outbox → 联网自动重放', () => {
  it('离线点选：显示「已暂存，待联网提交」并写入 outbox:v1；online 事件重放后确认并更新进度', async () => {
    const api: MockApi = createMockApi();
    const { user } = await renderFeed(api);

    api.setOffline(true);
    await user.click(screen.getByTestId('feed-option-C'));

    expect(await screen.findByTestId('feed-queued')).toHaveTextContent('已暂存，待联网提交');
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
    expect(api.snapshot().answered).toBe(0);
    expect(progressText()).toBe('0 / 150');

    const raw = localStorage.getItem('outbox:v1');
    expect(raw).toBeTruthy();
    const entries = JSON.parse(raw as string) as Array<{ idempotencyKey: string; questionId: string }>;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.questionId).toBe('q.mock.0001');
    expect(entries[0]?.idempotencyKey).toBeTruthy();

    // 恢复联网 → online 事件 → 自动 flush → 服务端确认（replayed:true）→ 已补交确认
    api.setOffline(false);
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(screen.getByTestId('feed-replayed')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('feed-queued')).toBeNull();
    await waitForProgress('1 / 150');
    expect(api.snapshot().answered).toBe(1);
    await waitFor(() => {
      expect(localStorage.getItem('outbox:v1')).toBe('[]');
    });
  });
});

describe('内容错误态', () => {
  it('内容加载器报错且无快照：显示错误态，点「重试」调用 refresh', async () => {
    const api = createMockApi();
    const refresh = vi.fn();
    const user = userEvent.setup();
    render(
      <FeedPage
        client={api}
        content={{
          status: 'error',
          snapshot: null,
          error: '内容加载失败啦',
          isStale: false,
          refresh,
        }}
      />,
    );

    const box = await screen.findByTestId('feed-content-error');
    expect(box).toHaveTextContent('内容加载失败啦');
    await user.click(screen.getByTestId('feed-content-retry'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('feed-card')).toBeNull();
  });
});
