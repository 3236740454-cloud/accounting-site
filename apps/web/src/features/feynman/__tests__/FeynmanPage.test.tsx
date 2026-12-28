import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FeynmanNote,
  KnowledgePointDTO,
} from '@accounting/contracts';

const { apiMock, contentMock, toastMock } = vi.hoisted(() => ({
  apiMock: {
    reviewFeynman: vi.fn(),
    getFeynmanNotes: vi.fn(),
    saveFeynmanNote: vi.fn(),
  },
  contentMock: {
    snapshot: null as null | Record<string, unknown>,
  },
  toastMock: vi.fn(),
}));

vi.mock('../../../lib/api', () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    details?: unknown;
    constructor(status: number, code: string, message: string, details?: unknown) {
      super(message);
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }
  return { api: apiMock, ApiClientError };
});

vi.mock('../../../lib/content', () => ({
  useContent: () => ({
    status: 'ready',
    snapshot: contentMock.snapshot,
    error: null,
    isStale: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock('../../../stores/toast', () => ({ toast: toastMock }));

import { ApiClientError } from '../../../lib/api';
import { FeynmanPage, appendSpeechText } from '../FeynmanPage';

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

const REVIEW = {
  score: 82,
  verdict: 'partial' as const,
  strengths: ['说清了存货成本的构成'],
  gaps: ['没有提到非正常消耗的处理'],
  suggestions: ['补充一句：非正常消耗的直接材料计入当期损益'],
  model: 'deepseek-chat',
};

const NOTE1: FeynmanNote = {
  id: 'n1',
  kpId: 'kp-1',
  text: '存货成本包括采购成本、加工成本和其他成本。',
  score: 82,
  review: REVIEW,
  createdAt: '2026-12-28T10:00:00.000Z',
};

const NOTE2: FeynmanNote = {
  id: 'n2',
  kpId: 'kp-1',
  text: '还没批改过的讲稿草稿。',
  score: null,
  review: null,
  createdAt: '2026-12-27T10:00:00.000Z',
};

function setSnapshot() {
  contentMock.snapshot = {
    subjects: [{ id: 'accounting', title: '会计', order: 1 }],
    kps: {
      'kp-1': makeKp({
        id: 'kp-1',
        title: '存货的初始计量',
        summary: '存货成本包括采购成本、加工成本和其他成本。',
        aliases: ['存货成本'],
      }),
      'kp-2': makeKp({
        id: 'kp-2',
        title: '固定资产折旧',
        summary: '折旧方法包括年限平均法、工作量法、双倍余额递减法和年数总和法。',
        aliases: ['折旧'],
      }),
    },
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname + location.search}</div>;
}

function renderPage(initial = '/feynman') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route
          path="/feynman"
          element={
            <>
              <FeynmanPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setSnapshot();
  apiMock.getFeynmanNotes.mockResolvedValue({ items: [] });
  apiMock.reviewFeynman.mockResolvedValue(REVIEW);
  apiMock.saveFeynmanNote.mockResolvedValue({ id: 'n-new' });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
});

describe('FeynmanPage：选知识点与 ?kp= 直达', () => {
  it('未选 KP 时展示「先选一个知识点」空态；点列表项后 URL 带 ?kp= 并出现表单', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByTestId('feynman-no-kp')).toHaveTextContent('先选一个知识点');
    expect(screen.getByTestId('kp-pick-list')).toHaveTextContent('存货的初始计量');
    expect(screen.getByTestId('kp-pick-list')).toHaveTextContent('固定资产折旧');

    await user.click(screen.getByTestId('kp-pick-kp-1'));
    expect(await screen.findByLabelText('你的讲解')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '存货的初始计量' })).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/feynman?kp=kp-1');
    expect(screen.getByTestId('kp-pick-kp-1')).toHaveAttribute('aria-pressed', 'true');
    // 笔记请求带 kpId
    await waitFor(() => {
      expect(apiMock.getFeynmanNotes).toHaveBeenCalledWith('kp-1', 20, expect.anything());
    });
  });

  it('?kp= 指向不存在的知识点 → 「未找到该知识点」，可重新选择', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=not-exist');
    expect(await screen.findByTestId('feynman-kp-missing')).toHaveTextContent('未找到该知识点');
    expect(screen.getByTestId('feynman-kp-missing')).toHaveTextContent('not-exist');
    await user.click(screen.getByRole('button', { name: '重新选择知识点' }));
    expect(await screen.findByTestId('feynman-no-kp')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/feynman');
  });

  it('搜索框按标题/别名过滤；无结果时可清空', async () => {
    const user = userEvent.setup();
    renderPage();
    const search = screen.getByLabelText('搜索知识点');
    await user.type(search, '折旧');
    const list = screen.getByTestId('kp-pick-list');
    expect(list).toHaveTextContent('固定资产折旧');
    expect(list).not.toHaveTextContent('存货的初始计量');

    await user.clear(search);
    await user.type(search, '存货成本'); // 别名命中
    expect(screen.getByTestId('kp-pick-list')).toHaveTextContent('存货的初始计量');

    await user.clear(search);
    await user.type(search, '不存在的词');
    expect(screen.getByText('没有匹配的知识点')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(screen.getByTestId('kp-pick-list')).toHaveTextContent('固定资产折旧');
  });

  it('切换知识点会清空草稿与批改结果', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    const textarea = await screen.findByLabelText('你的讲解');
    await user.type(textarea, '这是我的讲解草稿');
    expect(screen.getByLabelText('你的讲解')).toHaveValue('这是我的讲解草稿');
    await user.click(screen.getByTestId('kp-pick-kp-2'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '固定资产折旧' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText('你的讲解')).toHaveValue('');
  });

  it('内容库没有 KP 时显示「暂无知识点」', async () => {
    contentMock.snapshot = { subjects: [], kps: {} };
    renderPage();
    expect(await screen.findByText('暂无知识点')).toBeInTheDocument();
  });
});

describe('FeynmanPage：提交批改', () => {
  it('空讲稿提交 → 表单校验错误，不调用接口', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.click(await screen.findByTestId('feynman-submit'));
    expect(screen.getByTestId('feynman-form-error')).toHaveTextContent('请先写下你的讲解，再提交批改。');
    expect(apiMock.reviewFeynman).not.toHaveBeenCalled();
    // 输入后错误仍展示直到再次提交（aria-invalid 标注）
    await user.type(screen.getByLabelText('你的讲解'), '存货');
    expect(screen.getByLabelText('你的讲解')).toHaveAttribute('aria-invalid', 'true');
  });

  it('提交成功 → 调用 /api/feynman/review 并展示分数/结论/亮点/漏洞/建议', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    const textarea = await screen.findByLabelText('你的讲解');
    await user.type(textarea, '存货成本包括采购成本、加工成本和其他成本。');
    await user.click(screen.getByTestId('feynman-submit'));

    await waitFor(() => {
      expect(apiMock.reviewFeynman).toHaveBeenCalledWith({
        kpId: 'kp-1',
        kpTitle: '存货的初始计量',
        kpSummary: '存货成本包括采购成本、加工成本和其他成本。',
        text: '存货成本包括采购成本、加工成本和其他成本。',
      });
    });
    const result = await screen.findByTestId('feynman-result');
    expect(screen.getByTestId('feynman-score')).toHaveTextContent('82');
    expect(screen.getByTestId('feynman-verdict')).toHaveTextContent('基本掌握');
    expect(result).toHaveTextContent('说清了存货成本的构成');
    expect(result).toHaveTextContent('没有提到非正常消耗的处理');
    expect(result).toHaveTextContent('补充一句：非正常消耗的直接材料计入当期损益');
    expect(result).toHaveTextContent('批改模型：deepseek-chat');
    expect(screen.queryByTestId('feynman-form-error')).not.toBeInTheDocument();
  });

  it('批改返回 502 LLM_UNAVAILABLE → 展示可保存提示，不显示结果卡', async () => {
    const user = userEvent.setup();
    apiMock.reviewFeynman.mockRejectedValue(new ApiClientError(502, 'LLM_UNAVAILABLE', 'llm down'));
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '我的讲解');
    await user.click(screen.getByTestId('feynman-submit'));
    const err = await screen.findByTestId('feynman-review-error');
    expect(err).toHaveTextContent('批改服务暂不可用，讲稿可先保存。');
    expect(err).toHaveTextContent('讲稿不会丢');
    expect(screen.queryByTestId('feynman-result')).not.toBeInTheDocument();
  });

  it('批改网络错误（ApiClientError status 0 / NETWORK）→ 网络异常文案', async () => {
    const user = userEvent.setup();
    apiMock.reviewFeynman.mockRejectedValue(new ApiClientError(0, 'NETWORK', 'offline'));
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '我的讲解');
    await user.click(screen.getByTestId('feynman-submit'));
    expect(await screen.findByTestId('feynman-review-error')).toHaveTextContent(
      '网络异常，批改服务暂不可用，讲稿可先保存。',
    );
  });

  it('批改 429 → 频繁提示，不提示可保存', async () => {
    const user = userEvent.setup();
    apiMock.reviewFeynman.mockRejectedValue(new ApiClientError(429, 'RATE_LIMITED', 'too many'));
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '我的讲解');
    await user.click(screen.getByTestId('feynman-submit'));
    const err = await screen.findByTestId('feynman-review-error');
    expect(err).toHaveTextContent('请求太频繁，请稍等片刻再提交批改。');
    expect(err).not.toHaveTextContent('讲稿不会丢');
  });
});

describe('FeynmanPage：保存讲稿与历史记录', () => {
  it('空讲稿点保存 → 保存校验错误，不调用接口', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.click(await screen.findByTestId('feynman-save'));
    expect(screen.getByTestId('feynman-save-error')).toHaveTextContent('请先写下你的讲解，再保存讲稿。');
    expect(apiMock.saveFeynmanNote).not.toHaveBeenCalled();
  });

  it('未批改直接保存 → 只提交 kpId+text（不带 score/review）；成功后提示并刷新历史', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '  存货成本包括采购成本。  ');
    await user.click(screen.getByTestId('feynman-save'));
    await waitFor(() => {
      expect(apiMock.saveFeynmanNote).toHaveBeenCalledWith({
        kpId: 'kp-1',
        text: '存货成本包括采购成本。',
      });
    });
    expect(toastMock).toHaveBeenCalledWith('讲稿已保存', 'success');
    await waitFor(() => {
      expect(apiMock.getFeynmanNotes).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId('feynman-save-error')).not.toBeInTheDocument();
  });

  it('批改后未改文本保存 → 附带 score 与 review', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '存货成本包括采购成本、加工成本和其他成本。');
    await user.click(screen.getByTestId('feynman-submit'));
    await screen.findByTestId('feynman-result');
    await user.click(screen.getByTestId('feynman-save'));
    await waitFor(() => {
      expect(apiMock.saveFeynmanNote).toHaveBeenCalledWith({
        kpId: 'kp-1',
        text: '存货成本包括采购成本、加工成本和其他成本。',
        score: 82,
        review: REVIEW,
      });
    });
  });

  it('批改后修改文本 → 提示结果过期，保存时不附带评分', async () => {
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    const textarea = await screen.findByLabelText('你的讲解');
    await user.type(textarea, '第一版讲解');
    await user.click(screen.getByTestId('feynman-submit'));
    await screen.findByTestId('feynman-result');
    expect(screen.queryByText(/讲稿已修改/)).not.toBeInTheDocument();

    await user.type(textarea, '，补充一点');
    expect(screen.getByText(/讲稿已修改/)).toBeInTheDocument();
    await user.click(screen.getByTestId('feynman-save'));
    await waitFor(() => {
      expect(apiMock.saveFeynmanNote).toHaveBeenCalledWith({
        kpId: 'kp-1',
        text: '第一版讲解，补充一点',
      });
    });
  });

  it('保存失败 → 展示保存失败提示', async () => {
    const user = userEvent.setup();
    apiMock.saveFeynmanNote.mockRejectedValue(new ApiClientError(500, 'INTERNAL', 'boom'));
    renderPage('/feynman?kp=kp-1');
    await user.type(await screen.findByLabelText('你的讲解'), '存货');
    await user.click(screen.getByTestId('feynman-save'));
    expect(await screen.findByTestId('feynman-save-error')).toHaveTextContent('保存失败，请稍后重试。');
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('历史讲稿渲染：有评分展示分数+结论+评语，未评分展示「未评分」', async () => {
    apiMock.getFeynmanNotes.mockResolvedValue({ items: [NOTE1, NOTE2] });
    renderPage('/feynman?kp=kp-1');
    const list = await screen.findByTestId('feynman-notes');
    const n1 = screen.getByTestId('feynman-note-n1');
    const n2 = screen.getByTestId('feynman-note-n2');
    expect(list).toContainElement(n1);
    expect(n1).toHaveTextContent('82 分');
    expect(n1).toHaveTextContent(NOTE1.text);
    expect(n1).toHaveTextContent('结论：基本掌握（82 分）');
    expect(n1).toHaveTextContent('说清了存货成本的构成');
    expect(n1).toHaveTextContent('没有提到非正常消耗的处理');
    expect(n2).toHaveTextContent('未评分');
    expect(n2).toHaveTextContent(NOTE2.text);
    expect(n2).not.toHaveTextContent('结论：');
  });

  it('暂无历史讲稿 → 空态「还没有保存的讲稿」', async () => {
    renderPage('/feynman?kp=kp-1');
    expect(await screen.findByText('还没有保存的讲稿')).toBeInTheDocument();
  });

  it('历史讲稿加载失败 → 错误态，点重试重新请求', async () => {
    const user = userEvent.setup();
    apiMock.getFeynmanNotes.mockRejectedValueOnce(new Error('boom'));
    renderPage('/feynman?kp=kp-1');
    expect(await screen.findByText('历史讲稿加载失败')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => {
      expect(apiMock.getFeynmanNotes).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('还没有保存的讲稿')).toBeInTheDocument();
  });
});

describe('FeynmanPage：语音听写（Web Speech API）', () => {
  class FakeRecognition {
    static last: FakeRecognition | null = null;
    lang = '';
    continuous = false;
    interimResults = false;
    onresult: ((event: unknown) => void) | null = null;
    onerror: ((event: { error?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn();
    abort = vi.fn();
    constructor() {
      FakeRecognition.last = this;
    }
  }

  it('浏览器不支持时隐藏麦克风并给出提示', async () => {
    renderPage('/feynman?kp=kp-1');
    expect(await screen.findByTestId('feynman-mic-unsupported')).toHaveTextContent('不支持语音听写');
    expect(screen.queryByTestId('feynman-mic')).not.toBeInTheDocument();
  });

  it('支持时：点麦克风开始 zh-CN 连续听写，最终片段追加进讲稿，再点停止', async () => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    const mic = await screen.findByTestId('feynman-mic');
    expect(mic).toHaveTextContent('语音听写');
    expect(mic).toHaveAttribute('aria-pressed', 'false');

    await user.click(mic);
    const rec = FakeRecognition.last;
    expect(rec).not.toBeNull();
    expect(rec!.lang).toBe('zh-CN');
    expect(rec!.continuous).toBe(true);
    expect(rec!.interimResults).toBe(true);
    expect(rec!.start).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('feynman-mic')).toHaveTextContent('停止听写');
    expect(screen.getByTestId('feynman-mic')).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByLabelText('你的讲解'), '开头：');
    act(() => {
      rec!.onresult?.({
        resultIndex: 0,
        results: Object.assign(
          [
            Object.assign([{ transcript: '存货成本包括采购成本' }], { isFinal: true, length: 1 }),
            Object.assign([{ transcript: '还没说完的临时片段' }], { isFinal: false, length: 1 }),
          ],
          { length: 2 },
        ),
      });
    });
    expect(screen.getByLabelText('你的讲解')).toHaveValue('开头：存货成本包括采购成本');

    await user.click(screen.getByTestId('feynman-mic'));
    expect(rec!.stop).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByTestId('feynman-mic')).toHaveTextContent('语音听写');
    });
    expect(screen.getByTestId('feynman-mic')).toHaveAttribute('aria-pressed', 'false');
  });

  it('识别出错（not-allowed）→ 展示中文错误提示并停止听写', async () => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.click(await screen.findByTestId('feynman-mic'));
    const rec = FakeRecognition.last!;
    act(() => {
      rec.onerror?.({ error: 'not-allowed' });
    });
    expect(screen.getByTestId('feynman-speech-error')).toHaveTextContent(
      '麦克风权限被拒绝，请在浏览器设置里允许后重试',
    );
    expect(screen.getByTestId('feynman-mic')).toHaveTextContent('语音听写');
  });

  it('no-speech 错误提示但不退出听写', async () => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    renderPage('/feynman?kp=kp-1');
    await user.click(await screen.findByTestId('feynman-mic'));
    const rec = FakeRecognition.last!;
    act(() => {
      rec.onerror?.({ error: 'no-speech' });
    });
    expect(screen.getByTestId('feynman-speech-error')).toHaveTextContent('没有听到声音');
    expect(screen.getByTestId('feynman-mic')).toHaveTextContent('停止听写');
  });
});

describe('appendSpeechText 纯函数', () => {
  it('空值与首段直接返回；中文之间不补空格；两侧 ASCII 字母数字补空格', () => {
    expect(appendSpeechText('', '  ')).toBe('');
    expect(appendSpeechText('', '  第一段 ')).toBe('第一段');
    expect(appendSpeechText('第一段', '第二段')).toBe('第一段第二段');
    expect(appendSpeechText('第一段，', '第二段')).toBe('第一段，第二段');
    expect(appendSpeechText('IFRS', '16')).toBe('IFRS 16');
    expect(appendSpeechText('IFRS 16', '租赁')).toBe('IFRS 16租赁');
    expect(appendSpeechText('租赁', 'IFRS')).toBe('租赁IFRS');
    expect(appendSpeechText('IFRS', '')).toBe('IFRS');
  });
});
