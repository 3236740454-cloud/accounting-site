import {
  FeynmanReviewResponseSchema,
  type FeynmanReviewResponse,
} from '@accounting/contracts';
import { HttpError } from './errors';

/**
 * 费曼 AI 复盘（docs/08 §4.2 / §5.3）：OpenAI 兼容 chat/completions 客户端。
 *
 * 环境变量：
 * - FEYNMAN_LLM_BASE_URL  上游基址，默认 http://127.0.0.1:15722/dsh/v1（本机网关）；
 * - FEYNMAN_LLM_API_KEY   上游密钥（未配置 → 502 LLM_UNAVAILABLE）；
 * - FEYNMAN_LLM_MODEL     模型名，默认 deepseek-flash。
 *
 * 上游失败（非 2xx / 超时 / 网络）/ 无 key / 返回不是合法 JSON → 502 LLM_UNAVAILABLE。
 */

export const DEFAULT_FEYNMAN_LLM_BASE_URL = 'http://127.0.0.1:15722/dsh/v1';
export const DEFAULT_FEYNMAN_LLM_MODEL = 'deepseek-flash';
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

export interface FeynmanLlmEnv {
  FEYNMAN_LLM_BASE_URL?: string;
  FEYNMAN_LLM_API_KEY?: string;
  FEYNMAN_LLM_MODEL?: string;
}

export interface FeynmanLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export interface FeynmanReviewInput {
  kpId: string;
  kpTitle: string;
  kpSummary: string;
  text: string;
}

function clean(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveFeynmanLlmConfig(
  env: FeynmanLlmEnv,
  timeoutMs: number = DEFAULT_LLM_TIMEOUT_MS,
): FeynmanLlmConfig {
  return {
    baseUrl: (clean(env.FEYNMAN_LLM_BASE_URL) || DEFAULT_FEYNMAN_LLM_BASE_URL).replace(/\/+$/, ''),
    apiKey: clean(env.FEYNMAN_LLM_API_KEY),
    model: clean(env.FEYNMAN_LLM_MODEL) || DEFAULT_FEYNMAN_LLM_MODEL,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_LLM_TIMEOUT_MS,
  };
}

function llmUnavailable(message: string): HttpError {
  return new HttpError(502, 'LLM_UNAVAILABLE', message);
}

export function buildFeynmanMessages(input: FeynmanReviewInput): Array<{ role: string; content: string }> {
  const system = [
    '你是一位严谨的 CPA 会计考试辅导老师，正在用费曼学习法批改学生口述的知识点讲解。',
    '请只输出一个 JSON 对象，不要输出任何解释文字或 Markdown 代码围栏。',
    'JSON 必须包含：score（0-100 整数，表示讲解的完整度与准确度）、verdict（"solid" 扎实 / "partial" 部分掌握 / "weak" 薄弱 三者之一）、',
    'strengths（1-4 条字符串，讲对的地方）、gaps（1-4 条字符串，遗漏或讲错的知识点）、suggestions（1-4 条字符串，具体改进建议）。',
  ].join('');
  const summary = clean(input.kpSummary) || '（无摘要）';
  const user = [
    `知识点：${input.kpTitle}（kpId：${input.kpId}）`,
    `知识点摘要：${summary}`,
    '',
    '学生的讲解：',
    input.text.trim(),
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** 剥掉 ```json 代码围栏（若存在）并截取首尾花括号之间的 JSON 文本。 */
function stripToJson(content: string): string {
  let text = content.trim();
  if (text.startsWith('```')) {
    const firstNewline = text.indexOf('\n');
    text = firstNewline >= 0 ? text.slice(firstNewline + 1) : text.replace(/^```[a-zA-Z]*/, '');
    text = text.replace(/```\s*$/, '').trim();
  }
  return text;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
    .slice(0, 8);
}

/**
 * 解析模型输出（健壮）：剥围栏 → JSON.parse（失败则取首 `{` 到末 `}`）→ 归一 → zod 校验。
 * 返回 null 表示不可解析（调用方转 502 LLM_UNAVAILABLE）。
 */
export function parseFeynmanReviewContent(
  content: string,
  model: string,
): FeynmanReviewResponse | null {
  const text = stripToJson(content);
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      raw = JSON.parse(text.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  // score：数字或数字字符串 → 四舍五入并夹在 0..100。
  const scoreRaw = typeof obj.score === 'string' ? Number(obj.score) : obj.score;
  if (typeof scoreRaw !== 'number' || !Number.isFinite(scoreRaw)) return null;
  const score = Math.max(0, Math.min(100, Math.round(scoreRaw)));

  // verdict：非法/缺失时按分数推导（>=80 solid，>=60 partial，其余 weak）。
  const verdictRaw = obj.verdict;
  const verdict =
    verdictRaw === 'solid' || verdictRaw === 'partial' || verdictRaw === 'weak'
      ? verdictRaw
      : score >= 80
        ? 'solid'
        : score >= 60
          ? 'partial'
          : 'weak';

  const parsed = FeynmanReviewResponseSchema.safeParse({
    score,
    verdict,
    strengths: toStringArray(obj.strengths),
    gaps: toStringArray(obj.gaps),
    suggestions: toStringArray(obj.suggestions),
    model,
  });
  return parsed.success ? parsed.data : null;
}

/** 调上游 chat/completions 并返回校验后的复盘结果；任何失败都是 502 LLM_UNAVAILABLE。 */
export async function reviewFeynmanWithLlm(
  config: FeynmanLlmConfig,
  input: FeynmanReviewInput,
  fetchImpl: typeof fetch = fetch,
): Promise<FeynmanReviewResponse> {
  if (!config.apiKey) {
    throw llmUnavailable('费曼 AI 复盘未配置：请设置 FEYNMAN_LLM_API_KEY');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let bodyText: string;
  try {
    const res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: buildFeynmanMessages(input),
        temperature: 0.2,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw llmUnavailable(`费曼 AI 复盘调用失败：上游返回 ${res.status}`);
    }
    bodyText = await res.text();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw llmUnavailable('费曼 AI 复盘调用失败：上游不可达或超时');
  } finally {
    clearTimeout(timer);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(bodyText) as unknown;
  } catch {
    throw llmUnavailable('费曼 AI 复盘返回异常：上游响应不是 JSON');
  }
  const choices =
    typeof payload === 'object' && payload !== null
      ? (payload as { choices?: unknown }).choices
      : undefined;
  const first = Array.isArray(choices) ? (choices[0] as { message?: { content?: unknown } } | undefined) : undefined;
  const content = first?.message?.content;
  if (typeof content !== 'string' || content.trim() === '') {
    throw llmUnavailable('费曼 AI 复盘返回异常：上游响应缺少 choices[0].message.content');
  }
  const review = parseFeynmanReviewContent(content, config.model);
  if (!review) {
    throw llmUnavailable('费曼 AI 复盘返回异常：模型输出不是合法 JSON');
  }
  return review;
}
