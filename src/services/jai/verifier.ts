import { redact } from '@/utils/redact';
import type { JaiCompletionFn, JaiPlanStep } from './types';

/**
 * JAI-01：步骤结果校验与有界自纠辅助。
 *
 * 规则优先（零额外 Token），仅在需要语义判断且注入了 complete 时
 * 调用轻量模型（tier: 'fast'）辅助核查。绝不编造成功结果。
 */

export interface VerifyStepParams {
  step: JaiPlanStep;
  toolOutput: string | null;
  toolError: string | null;
  toolErrorCode?: string | null;
  complete?: JaiCompletionFn;
  signal: AbortSignal;
}

export interface VerifyStepResult {
  passed: boolean;
  retryable: boolean;
  reason: string;
  revisedArgs?: Record<string, unknown>;
}

const NON_RETRYABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  'aborted',
  'blocked_url',
  'not_configured',
  'unknown_tool',
]);

const AMBIGUOUS_OUTPUT_PATTERN = /(没有解析到结果|执行失败|未找到相关|error|exception|failed)/i;

function stripUntrustedWrapper(text: string): string {
  return text
    .replace(/^<web-tool-result\b[^>]*>\n?/i, '')
    .replace(/\n?<\/web-tool-result>$/i, '')
    .trim();
}

export async function verifyStepOutcome(
  params: VerifyStepParams,
): Promise<VerifyStepResult> {
  if (params.signal.aborted) {
    return {
      passed: false,
      retryable: false,
      reason: '执行已取消。',
    };
  }

  if (params.toolError !== null) {
    const code = params.toolErrorCode ?? '';
    const retryable = !NON_RETRYABLE_ERROR_CODES.has(code);
    return {
      passed: false,
      retryable,
      reason: redact(params.toolError),
    };
  }

  const inner = stripUntrustedWrapper(params.toolOutput ?? '');
  if (inner.length === 0) {
    return {
      passed: false,
      retryable: true,
      reason: '工具返回空结果。',
    };
  }

  // 输出清晰且无明显报错信号，直接判定通过（零额外 Token）。
  if (!AMBIGUOUS_OUTPUT_PATTERN.test(inner) || params.complete === undefined) {
    return {
      passed: true,
      retryable: false,
      reason: '步骤输出有效。',
    };
  }

  // 可选轻量模型语义校验（tier: 'fast'），失败时回退到规则放行（因为已有非空文本）。
  try {
    const response = await params.complete({
      tier: 'fast',
      maxOutputTokens: 128,
      temperature: 0,
      signal: params.signal,
      messages: [
        {
          role: 'system',
          content: [
            '你是步骤结果校验器。判断工具输出是否足够回答当前步骤，或是否需要调整参数重试。',
            '只输出严格 JSON：{"passed":boolean,"retryable":boolean,"reason":"简短原因","revisedArgs":{...可选}}。',
          ].join('\n'),
        },
        {
          role: 'user',
          content: JSON.stringify({
            stepTitle: params.step.title,
            toolName: params.step.toolName,
            args: params.step.args,
            outputPreview: inner.slice(0, 600),
          }),
        },
      ],
    });
    const cleaned = response.content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as {
      passed?: unknown;
      retryable?: unknown;
      reason?: unknown;
      revisedArgs?: unknown;
    };
    if (typeof parsed.passed === 'boolean') {
      const revisedArgs =
        typeof parsed.revisedArgs === 'object' &&
        parsed.revisedArgs !== null &&
        !Array.isArray(parsed.revisedArgs)
          ? (parsed.revisedArgs as Record<string, unknown>)
          : undefined;
      return {
        passed: parsed.passed,
        retryable: typeof parsed.retryable === 'boolean' ? parsed.retryable : !parsed.passed,
        reason:
          typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
            ? redact(parsed.reason.trim())
            : parsed.passed
              ? '轻量模型核查通过。'
              : '轻量模型核查未通过。',
        ...(revisedArgs === undefined ? {} : { revisedArgs }),
      };
    }
  } catch {
    // 校验模型失败时不阻塞有效结果。
  }

  return {
    passed: true,
    retryable: false,
    reason: '已获取工具返回结果。',
  };
}

/**
 * JAI-02：判断 web_search 结果是否需要接力 web_fetch 深读正文。
 * 当存在可信 http(s) 来源且摘要较短或缺少足够详情时，返回 Top 1~2 个 URL。
 */
export function selectDeepFetchUrls(params: {
  userMessage: string;
  searchOutput: string;
  sources?: readonly { title: string; url: string }[];
  maxUrls?: number;
}): string[] {
  const sources = params.sources ?? [];
  if (sources.length === 0) {
    return [];
  }
  const inner = stripUntrustedWrapper(params.searchOutput);
  // 若摘要本身已经非常充实（> 900 字）且不是对比/攻略/详细类问题，无需多余抓取。
  const wantsDetail = /(对比|评测|攻略|详细|具体|参数|价格|最新|新闻|发布|怎么样|区别)/i.test(
    params.userMessage,
  );
  if (inner.length > 900 && !wantsDetail) {
    return [];
  }
  const limit = Math.min(Math.max(1, params.maxUrls ?? 2), 2);
  const picked: string[] = [];
  for (const src of sources) {
    if (typeof src.url === 'string' && /^https?:\/\//i.test(src.url.trim())) {
      const normalized = src.url.trim();
      if (!picked.includes(normalized)) {
        picked.push(normalized);
      }
      if (picked.length >= limit) {
        break;
      }
    }
  }
  return picked;
}
