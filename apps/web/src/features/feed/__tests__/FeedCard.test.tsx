/**
 * FeedCard 组件测试（05 §4.2）：
 * 单选/多选/判断、点选即判、多选确认、解析/来源/置信度展示、跳过、键盘 1–4、图钉 toggle。
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pin, QuestionDTO, QueueItemDTO } from '@accounting/contracts';
import { FeedCard } from '../FeedCard';
import type { FeedCardProps } from '../FeedCard';
import { MOCK_QUESTIONS } from '../mock';
import type { AnswerOutcome } from '../types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function q(id: string): QuestionDTO {
  const found = MOCK_QUESTIONS.find((x) => x.id === id);
  if (!found) throw new Error(`missing mock question ${id}`);
  return found;
}

function makeItem(question: QuestionDTO): QueueItemDTO {
  return {
    queueItemId: `qi-${question.id}`,
    questionId: question.id,
    origin: 'new',
    dayKey: '2026-12-28',
    status: 'pending',
    state: null,
  };
}

function makeOutcome(over: Partial<AnswerOutcome> = {}): AnswerOutcome {
  return {
    selected: ['C'],
    correct: true,
    elapsedMs: 4200,
    rating: 3,
    idempotencyKey: 'idem-1',
    status: 'confirmed',
    ...over,
  };
}

function setup(
  question: QuestionDTO,
  overrides: Partial<FeedCardProps> = {},
  extra: { outcome?: AnswerOutcome | null; pin?: Pin | null } = {},
) {
  const onAnswer = vi.fn();
  const onNext = vi.fn();
  const onSkip = vi.fn();
  const onPin = vi.fn();
  const props: FeedCardProps = {
    item: makeItem(question),
    question,
    state: null,
    elapsedMs: 1200,
    pin: extra.pin ?? null,
    kpTitle: '存货的初始计量',
    kpSources: [{ sourceId: 'src.kp', locator: 'KP 第一节' }],
    outcome: extra.outcome ?? null,
    submitting: false,
    position: 1,
    total: 16,
    onAnswer,
    onNext,
    onSkip,
    onPin,
    ...overrides,
  };
  const user = userEvent.setup();
  const utils = render(<FeedCard {...props} />);
  return { ...utils, props, onAnswer, onNext, onSkip, onPin, user };
}

describe('FeedCard 顶部小条与题干', () => {
  it('渲染学科 tag、KP 名、题号、题干与全部选项', () => {
    const question = q('q.mock.0001'); // 单选，答案 C
    setup(question);

    expect(screen.getByTestId('feed-subject')).toHaveTextContent('会计');
    expect(screen.getByTestId('feed-kp')).toHaveTextContent('存货的初始计量');
    expect(screen.getByTestId('feed-position')).toHaveTextContent('第 1 / 16 题');
    expect(screen.getByTestId('feed-stem')).toHaveTextContent(question.stem);
    expect(screen.getByTestId('feed-option-A')).toHaveTextContent('购买价款');
    expect(screen.getByTestId('feed-option-B')).toHaveTextContent('入库前的挑选整理费');
    expect(screen.getByTestId('feed-option-C')).toHaveTextContent('运输途中的非正常损耗');
    expect(screen.getByTestId('feed-option-D')).toHaveTextContent('运输途中的合理损耗');
    // 单选不出现确认按钮、未作答不出现结果区
    expect(screen.queryByTestId('feed-confirm')).toBeNull();
    expect(screen.queryByTestId('feed-result')).toBeNull();
  });
});

describe('单选：点选即判', () => {
  it('点正确选项立即提交 onAnswer([C], true)', async () => {
    const { onAnswer, user } = setup(q('q.mock.0001'));
    await user.click(screen.getByTestId('feed-option-C'));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(['C'], true);
  });

  it('点错误选项立即提交 onAnswer([A], false)', async () => {
    const { onAnswer, user } = setup(q('q.mock.0001'));
    await user.click(screen.getByTestId('feed-option-A'));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(['A'], false);
  });

  it('键盘 1–4 快选：按 3 提交正确选项', async () => {
    const { onAnswer, user } = setup(q('q.mock.0001'));
    await user.keyboard('3');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(['C'], true);
  });
});

describe('多选：多按钮 + 确认', () => {
  const question = q('q.mock.0003'); // 多选，答案 A,B,C

  it('点选只切换草稿不提交；确认按钮在空草稿时禁用', async () => {
    const { onAnswer, user } = setup(question);
    const confirm = screen.getByTestId('feed-confirm');
    expect(confirm).toBeDisabled();

    await user.click(screen.getByTestId('feed-option-A'));
    await user.click(screen.getByTestId('feed-option-B'));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByTestId('feed-option-A')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('feed-option-B')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('feed-option-C')).toHaveAttribute('aria-pressed', 'false');
    expect(confirm).toBeEnabled();

    // 再点 A 取消选中
    await user.click(screen.getByTestId('feed-option-A'));
    expect(screen.getByTestId('feed-option-A')).toHaveAttribute('aria-pressed', 'false');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('勾齐正确选项后点「确认」：按选项顺序提交且判定正确', async () => {
    const { onAnswer, user } = setup(question);
    await user.click(screen.getByTestId('feed-option-C'));
    await user.click(screen.getByTestId('feed-option-A'));
    await user.click(screen.getByTestId('feed-option-B'));
    expect(onAnswer).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('feed-confirm'));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(['A', 'B', 'C'], true);
  });

  it('少选则判定错误', async () => {
    const { onAnswer, user } = setup(question);
    await user.click(screen.getByTestId('feed-option-A'));
    await user.click(screen.getByTestId('feed-option-B'));
    await user.click(screen.getByTestId('feed-confirm'));
    expect(onAnswer).toHaveBeenCalledWith(['A', 'B'], false);
  });

  it('键盘 1/2/3 切换草稿 + Enter 确认提交', async () => {
    const { onAnswer, user } = setup(question);
    await user.keyboard('123');
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByTestId('feed-option-A')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('feed-option-B')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('feed-option-C')).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Enter}');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(['A', 'B', 'C'], true);
  });
});

describe('判断：正确/错误 两按钮，点选即判', () => {
  const question = q('q.mock.0002'); // 判断，答案 T（正确）

  it('只显示「正确」「错误」两个选项', () => {
    setup(question);
    expect(screen.getByTestId('feed-option-T')).toHaveTextContent('正确');
    expect(screen.getByTestId('feed-option-F')).toHaveTextContent('错误');
    expect(screen.queryByTestId('feed-option-A')).toBeNull();
    expect(screen.queryByTestId('feed-confirm')).toBeNull();
  });

  it('点「正确」→ onAnswer([T], true)；点「错误」→ onAnswer([F], false)', async () => {
    const first = setup(question);
    await first.user.click(screen.getByTestId('feed-option-T'));
    expect(first.onAnswer).toHaveBeenCalledWith(['T'], true);
    first.unmount();

    const second = setup(question);
    await second.user.click(screen.getByTestId('feed-option-F'));
    expect(second.onAnswer).toHaveBeenCalledWith(['F'], false);
  });

  it('判断键盘 1 = 正确、2 = 错误', async () => {
    const { onAnswer, user } = setup(question);
    await user.keyboard('1');
    expect(onAnswer).toHaveBeenCalledWith(['T'], true);
  });
});

describe('作答结果区：对错徽标 / 正确答案 / 解析 / 来源 / 置信度 / 下一题', () => {
  const question = q('q.mock.0001'); // 单选，答案 C

  it('答错后展示「回答错误」徽标、正确答案、解析、来源（题+K​P）、置信度', () => {
    setup(question, {}, { outcome: makeOutcome({ selected: ['A'], correct: false }) });

    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答错误');
    expect(screen.getByTestId('feed-result')).toBeInTheDocument();

    // 选项状态：C 正确、A 选错
    expect(screen.getByTestId('feed-option-C')).toHaveAttribute('data-state', 'correct');
    expect(screen.getByTestId('feed-option-A')).toHaveAttribute('data-state', 'wrong');
    expect(screen.getByTestId('feed-option-B')).toHaveAttribute('data-state', 'idle');

    expect(screen.getByTestId('feed-correct-answer')).toHaveTextContent(
      '正确答案：C. 运输途中的非正常损耗',
    );
    expect(screen.getByTestId('feed-explanation')).toHaveTextContent(
      '运输途中的非正常损耗属于非正常消耗',
    );
    const sources = screen.getByTestId('feed-sources');
    expect(sources).toHaveTextContent('src.mock-accounting · 第三章 存货 第一节');
    expect(sources).toHaveTextContent('src.kp · KP 第一节');
    expect(screen.getByTestId('feed-confidence')).toHaveTextContent('88.8% · 已核验');
    expect(screen.getByTestId('feed-elapsed')).toHaveTextContent('用时 4.2 秒');

    // 作答后：选项禁用、无跳过/确认、显示「下一题」
    expect(screen.getByTestId('feed-option-B')).toBeDisabled();
    expect(screen.queryByTestId('feed-skip')).toBeNull();
    expect(screen.queryByTestId('feed-confirm')).toBeNull();
    expect(screen.getByTestId('feed-next')).toHaveTextContent('下一题');
  });

  it('点「下一题」调用 onNext', async () => {
    const { onNext, user } = setup(
      question,
      {},
      { outcome: makeOutcome({ selected: ['C'], correct: true }) },
    );
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
    await user.click(screen.getByTestId('feed-next'));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('判断题结果展示「正确答案：正确」', () => {
    setup(q('q.mock.0002'), {}, { outcome: makeOutcome({ selected: ['T'], correct: true }) });
    expect(screen.getByTestId('feed-correct-answer')).toHaveTextContent('正确答案：正确');
    expect(screen.getByTestId('feed-verdict')).toHaveTextContent('回答正确');
  });

  it('离线暂存：显示「已暂存，待联网提交」', () => {
    setup(
      question,
      {},
      { outcome: makeOutcome({ status: 'queued', selected: ['C'], correct: true }) },
    );
    expect(screen.getByTestId('feed-queued')).toHaveTextContent('已暂存，待联网提交');
    expect(screen.queryByTestId('feed-replayed')).toBeNull();
  });

  it('outbox 补交确认：显示 replayed 标记', () => {
    setup(
      question,
      {},
      { outcome: makeOutcome({ status: 'confirmed', replayed: true }) },
    );
    expect(screen.getByTestId('feed-replayed')).toBeInTheDocument();
    expect(screen.queryByTestId('feed-queued')).toBeNull();
  });
});

describe('跳过与提交中状态', () => {
  it('点「跳过」只调用 onSkip，不调用 onAnswer，不显示答案', async () => {
    const { onSkip, onAnswer, user } = setup(q('q.mock.0001'));
    await user.click(screen.getByTestId('feed-skip'));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.queryByTestId('feed-result')).toBeNull();
  });

  it('submitting=true 时选项禁用，点击不触发提交', async () => {
    const { onAnswer, user } = setup(q('q.mock.0001'), { submitting: true });
    const optionC = screen.getByTestId('feed-option-C');
    expect(optionC).toBeDisabled();
    await user.click(optionC);
    expect(onAnswer).not.toHaveBeenCalled();
    await user.keyboard('3');
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe('图钉 toggle', () => {
  const question = q('q.mock.0001');

  it('未钉时点击 → onPin(true)；aria-pressed 反映状态', async () => {
    const { onPin, user } = setup(question);
    const pinBtn = screen.getByTestId('feed-pin');
    expect(pinBtn).toHaveAttribute('aria-pressed', 'false');
    expect(pinBtn).toHaveTextContent('图钉');
    await user.click(pinBtn);
    expect(onPin).toHaveBeenCalledTimes(1);
    expect(onPin).toHaveBeenCalledWith(true);
  });

  it('已钉时点击 → onPin(false)', async () => {
    const pin: Pin = {
      id: 'pin-1',
      targetType: 'question',
      targetId: question.id,
      createdAt: '2026-12-28T00:00:00.000Z',
    };
    const { onPin, user } = setup(question, {}, { pin });
    const pinBtn = screen.getByTestId('feed-pin');
    expect(pinBtn).toHaveAttribute('aria-pressed', 'true');
    expect(pinBtn).toHaveTextContent('已钉');
    await user.click(pinBtn);
    expect(onPin).toHaveBeenCalledTimes(1);
    expect(onPin).toHaveBeenCalledWith(false);
  });
});
