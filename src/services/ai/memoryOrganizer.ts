import { logger } from '@/utils/logger';
import type { BudgetGuard } from '@/services/budget/budgetGuard';
import type { ProviderRepository } from '@/services/repositories/contracts';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import type {
  ChatCompletionResult,
  ChatCompletionRequestSpec,
  OpenAICompatibleAdapter,
} from '@/services/providers/openAICompatibleAdapter';
import { resolveChatSelection } from '@/services/ai/modelSelection';
import { unsupportedReason } from '@/services/ai/summaryFactCheck';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';

/**
 * 记忆汇总整理器（JME-MEMORY-OVERVIEW-01）。
 *
 * 数据来自 JME 服务端的真实记忆；**整理发生在 App 本地配置的模型**上。
 * 这样不需要在服务端再配置一份 JME_LLM_*，也不需要把记忆交给第二处服务。
 *
 * 硬性约束（任一不满足即丢弃该分类）：
 * 1. 只能使用传入的摘录，不得补充用户没表达过的事实；
 * 2. 摘要中不得出现摘录里没有的多位数字；
 * 3. 必须引用该分类中真实存在的 memory_id；
 * 4. 摘要长度上限。
 *
 * 任何失败（无模型、无密钥、无价格、预算不足、超时、非 JSON、校验不过）
 * 都返回原样的 overview，绝不抛异常、绝不清空已展示内容。
 */

export const MAX_AI_SUMMARY_CHARS = 240;

/** 只比较长度 >= 2 的数字，避免把「3 条记忆」这类计数误判。 */
export function numericTokens(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  for (const char of text) {
    if (char >= '0' && char <= '9') {
      current += char;
    } else {
      if (current.length >= 2) {
        tokens.push(current);
      }
      current = '';
    }
  }
  if (current.length >= 2) {
    tokens.push(current);
  }
  return tokens;
}

export function hasNovelNumbers(
  summary: string,
  sources: readonly string[],
): boolean {
  const allowed = new Set<string>();
  for (const source of sources) {
    for (const token of numericTokens(source)) {
      allowed.add(token);
    }
  }
  return numericTokens(summary).some((token) => !allowed.has(token));
}

export interface RawCategory {
  key: string;
  summary: string;
  memoryIds: string[];
}

export type ParseOutcome =
  | { ok: true; rows: RawCategory[] }
  | { ok: false; reason: string };

/** 结构诊断：只描述形状，不含任何记忆内容。 */
function describeShape(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return '模型返回了空内容';
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  const head = trimmed.slice(0, 32).replace(/[\u4e00-\u9fa5]/g, '汉');
  return [
    `长度 ${trimmed.length}`,
    firstBrace < 0 ? '无左花括号' : '有左花括号',
    lastBrace < 0 ? '无右花括号（可能被截断）' : '有右花括号',
    `开头:${head}`,
  ].join('；');
}

export function parseModelOutputDetailed(text: string): ParseOutcome {
  if (typeof text !== 'string') {
    return { ok: false, reason: '返回值不是字符串' };
  }
  let body = text.trim();
  if (body.length === 0) {
    return { ok: false, reason: '模型返回了空内容' };
  }

  const fenced = body.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced !== null && fenced[1] !== undefined && fenced[1].trim().length > 0) {
    body = fenced[1].trim();
  }

  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0) {
    return { ok: false, reason: `未找到 JSON 对象（${describeShape(text)}）` };
  }
  if (end <= start) {
    return {
      ok: false,
      reason: `JSON 未闭合，可能被截断（${describeShape(text)}）`,
    };
  }

  const slice = body.slice(start, end + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(slice);
  } catch (error) {
    const repaired = slice
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/'([^'\\]*)'/g, '"$1"');
    try {
      parsed = JSON.parse(repaired);
    } catch {
      const detail = error instanceof Error ? error.message.slice(0, 70) : '未知';
      return {
        ok: false,
        reason: `JSON 解析失败（${detail}；${describeShape(text)}）`,
      };
    }
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, reason: 'JSON 顶层不是对象' };
  }
  const categories = (parsed as { categories?: unknown }).categories;
  if (!Array.isArray(categories)) {
    const keys = Object.keys(parsed as Record<string, unknown>).slice(0, 6);
    return {
      ok: false,
      reason: `缺少 categories 数组（实际顶层键：${keys.join(',') || '无'}）`,
    };
  }
  if (categories.length === 0) {
    return { ok: false, reason: 'categories 为空数组' };
  }

  const rows: RawCategory[] = [];
  for (const entry of categories) {
    if (typeof entry !== 'object' || entry === null) {
      return { ok: false, reason: 'categories 中存在非对象元素' };
    }
    const row = entry as Record<string, unknown>;
    const key =
      typeof row.key === 'string'
        ? row.key
        : typeof row.category === 'string'
          ? row.category
          : null;
    const summary =
      typeof row.summary === 'string'
        ? row.summary
        : typeof row.text === 'string'
          ? row.text
          : typeof row.content === 'string'
            ? row.content
            : null;
    if (key === null || summary === null) {
      return {
        ok: false,
        reason: `分类元素缺少 key 或 summary（实际字段：${Object.keys(row).slice(0, 6).join(',')}）`,
      };
    }
    const idsRaw = Array.isArray(row.memory_ids)
      ? row.memory_ids
      : Array.isArray(row.memoryIds)
        ? row.memoryIds
        : [];
    rows.push({
      key,
      summary,
      memoryIds: idsRaw.filter((item): item is string => typeof item === 'string'),
    });
  }
  return { ok: true, rows };
}

/** 旧签名保留，供既有调用点使用。 */
export function parseModelOutput(text: string): RawCategory[] | null {
  const outcome = parseModelOutputDetailed(text);
  return outcome.ok ? outcome.rows : null;
}

export function explainRejection(
  raw: RawCategory,
  category: JmeOverviewCategory,
): string {
  if (raw.summary.trim().length === 0) {
    return '摘要为空';
  }
  if (raw.summary.trim().length > MAX_AI_SUMMARY_CHARS) {
    return '摘要过长';
  }
  if (raw.memoryIds.length === 0) {
    return '未引用任何 memory_id';
  }
  const allowed = new Set(category.items.map((item) => item.memory_id));
  if (raw.memoryIds.some((id) => !allowed.has(id))) {
    return '引用了不存在的 memory_id';
  }
  const sources = [
    ...category.items.map((item) => item.excerpt),
    category.title,
  ];
  if (hasNovelNumbers(raw.summary, sources)) {
    return '含摘录中没有的数字';
  }
  const unsupported = unsupportedReason(raw.summary, sources);
  if (unsupported === 'prediction') {
    return '含未来预测';
  }
  if (unsupported === 'title_escalation') {
    return '含摘录中没有的职务';
  }
  if (unsupported === 'unsupported_numeral') {
    return '含摘录中没有的数量';
  }
  return '未通过校验';
}

/** 校验单条分类输出。通过返回摘要正文，否则返回 null。 */
export function validateCategory(
  raw: RawCategory,
  category: JmeOverviewCategory,
): string | null {
  const allowedIds = new Set(category.items.map((item) => item.memory_id));
  const summary = raw.summary.trim();

  if (summary.length === 0) {
    return null;
  }
  if (summary.length > MAX_AI_SUMMARY_CHARS) {
    return null;
  }
  if (raw.memoryIds.length === 0) {
    return null;
  }
  if (raw.memoryIds.some((id) => !allowedIds.has(id))) {
    return null;
  }
  const sources = [
    ...category.items.map((item) => item.excerpt),
    category.title,
  ];
  if (hasNovelNumbers(summary, sources)) {
    return null;
  }
  // R2/A2: 中文数字、职务升级、未来预测同样拒绝。
  if (unsupportedReason(summary, sources) !== null) {
    return null;
  }
  return summary;
}

const SYSTEM_PROMPT = [
  '你是记忆整理助手。任务：把用户已经确认的记忆摘录，写成按分类组织的中文说明。',
  '硬性规则：',
  '1. 只能使用给出的摘录，不得补充任何用户没有表达过的个人事实。',
  '2. 不得出现摘录中没有的数字、日期、金额、姓名或地点。',
  '3. 不得把推测写成确定结论；信息不足时省略，不要臆测。',
  '4. 只输出 JSON，不要解释，不要 Markdown 代码块。',
  '5. 格式：{"categories":[{"key":"分类键","summary":"说明","memory_ids":["引用的记忆ID"]}]}',
  '6. memory_ids 只能取自该分类列出的 id。',
  '7. 每个分类的 summary 不超过 200 字。',
  '8. 不得提升职级或职务（如总监、经理、主管），除非摘录中已明确写出。',
  '9. 不得使用中文数字表示数量或时间（如「五年前」「三万」）。',
  '10. 不得预测未来（如「一定会」「未来将」「必将」）。',
].join('\n');

function excerptOf(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= 120 ? clean : `${clean.slice(0, 120)}…`;
}

export function buildOverviewPrompt(overview: JmeOverview): string {
  const categories = overview.categories
    .filter((category) => category.items.length > 0)
    .map((category) => ({
      key: category.key,
      title: category.title,
      item_count: category.item_count,
      memories: category.items.slice(0, 40).map((item) => ({
        memory_id: item.memory_id,
        excerpt: excerptOf(item.excerpt),
      })),
    }));
  return [
    '以下是用户已确认的记忆摘录，按分类给出。请为每个分类写一段简洁的中文说明。',
    '只使用下面出现的信息。不要新增事实。不要输出摘录里没有的数字。',
    '',
    JSON.stringify({ categories }, null, 2),
  ].join('\n');
}

export type OrganizeFailureReason =
  | 'no_model'
  | 'no_api_key'
  | 'price_missing'
  | 'fx_missing'
  | 'budget'
  | 'request_failed'
  | 'invalid_output';

export interface OrganizeOutcome {
  overview: JmeOverview;
  enhanced: boolean;
  acceptedCategories: number;
  costMicroCny: number;
  failure: OrganizeFailureReason | null;
  message: string | null;
  /** 失败时的形状诊断（不含记忆内容）。 */
  diagnostic?: string | null;
  /** 实际使用的模型名。 */
  model?: string | null;
}

export interface MemoryOrganizerDeps {
  providerRepo: ProviderRepository;
  keyStore: SecureKeyStore;
  budget: BudgetGuard;
  adapter: Pick<OpenAICompatibleAdapter, 'chatCompletion'>;
  timeoutMs?: number;
  preferredModelId?: string | null;
}

const DEFAULT_TIMEOUT_MS = 90_000;

export class MemoryOrganizer {
  constructor(private readonly deps: MemoryOrganizerDeps) {}

  private fail(
    overview: JmeOverview,
    failure: OrganizeFailureReason,
    message: string,
  ): OrganizeOutcome {
    return {
      overview,
      enhanced: false,
      acceptedCategories: 0,
      costMicroCny: 0,
      failure,
      message,
      diagnostic: null,
    };
  }

  async organize(overview: JmeOverview): Promise<OrganizeOutcome> {
    if (overview.categories.length === 0 || overview.eligible_count === 0) {
      return this.fail(overview, 'invalid_output', '没有可整理的记忆。');
    }

    const resolved = await resolveChatSelection(
      this.deps.providerRepo,
      this.deps.preferredModelId ?? null,
    );
    if ('reason' in resolved) {
      return this.fail(overview, 'no_model', resolved.message);
    }

    const bearerKey = await this.deps.keyStore.readApiKey(resolved.provider.id);
    if (bearerKey === null || bearerKey.length === 0) {
      return this.fail(
        overview,
        'no_api_key',
        `Provider「${resolved.provider.name}」未保存 API Key。`,
      );
    }
    if (resolved.price === null) {
      return this.fail(overview, 'price_missing', '默认模型未配置价格，已跳过 AI 整理。');
    }
    if (resolved.price.currency === 'USD' && resolved.fxRate === null) {
      return this.fail(overview, 'fx_missing', '美元计价缺少汇率，已跳过 AI 整理。');
    }

    const prompt = buildOverviewPrompt(overview);
    const estimatedInputTokens =
      Math.ceil((SYSTEM_PROMPT.length + prompt.length) / 2.5) + 64;

    // 推理模型（reasoner）会先把 token 花在思考上，再写正文。给它任何上限
    // 都可能在正文开始前就把预算耗尽，所以**完全不下发 max_tokens**，
    // 由供应商使用自己的默认上限。普通模型仍给一个上限，避免失控输出。
    const isReasoning =
      resolved.model.roleTag === 'reasoning' ||
      resolved.model.thinkingMode === 'enabled';
    // 预算核算仍需要一个估计值；它只用于费用预估，不发给供应商。
    const budgetEstimateTokens = isReasoning
      ? Math.max(resolved.model.maxOutputTokens || 0, 8000)
      : Math.min(resolved.model.maxOutputTokens || 2000, 3000);

    let reservation: Awaited<ReturnType<BudgetGuard['reserve']>>;
    try {
      reservation = await this.deps.budget.reserve({
        providerId: resolved.provider.id,
        providerName: resolved.provider.name,
        modelId: resolved.model.id,
        modelName: resolved.model.displayName,
        apiModelId: resolved.model.apiModelId,
        price: resolved.price,
        fxRate: resolved.fxRate,
        estimatedInputTokens,
        maxOutputTokens: budgetEstimateTokens,
      });
    } catch {
      return this.fail(overview, 'budget', '预算不足或不可用，已跳过 AI 整理。');
    }

    const callModel = async (): Promise<ChatCompletionResult> => {
      const spec: ChatCompletionRequestSpec = {
        apiModelId: resolved.model.apiModelId,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
        // null 表示不发送 max_tokens 字段，交给供应商默认值。
        maxOutputTokens: isReasoning ? null : budgetEstimateTokens,
        temperature: 0.2,
        maxTokensField:
          resolved.model.maxTokensField === 'max_completion_tokens'
            ? 'max_completion_tokens'
            : 'max_tokens',
      };
      return this.deps.adapter.chatCompletion(
        {
          baseUrl: resolved.provider.baseUrl,
          chatCompletionsPath: resolved.provider.chatCompletionsPath,
          extraHeaders: {},
        },
        { bearerKey },
        spec,
        { timeoutMs: this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS },
      );
    };

    const startedAt = Date.now();
    let result: ChatCompletionResult;
    try {
      result = await callModel();
      // 普通模型被截断时补一次；推理模型没有上限，理论上不会走到这里。
      if (
        !isReasoning &&
        result.content.trim().length === 0 &&
        result.finishReason === 'length'
      ) {
        logger.warn('memory overview reply truncated; retrying without a cap');
        result = await this.deps.adapter.chatCompletion(
          {
            baseUrl: resolved.provider.baseUrl,
            chatCompletionsPath: resolved.provider.chatCompletionsPath,
            extraHeaders: {},
          },
          { bearerKey },
          {
            apiModelId: resolved.model.apiModelId,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: prompt },
            ],
            maxOutputTokens: null,
            temperature: 0.2,
            maxTokensField:
              resolved.model.maxTokensField === 'max_completion_tokens'
                ? 'max_completion_tokens'
                : 'max_tokens',
          },
          { timeoutMs: this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS },
        );
      }
    } catch (error) {
      logger.warn('memory overview organize request failed', {
        phase: error instanceof Error ? error.name : 'unknown',
        elapsedMs: Date.now() - startedAt,
      });
      await this.deps.budget
        .settle(reservation, {
          requestStatus: 'failed',
          usage: {
            inputTokens: estimatedInputTokens,
            cachedInputTokens: 0,
            outputTokens: 0,
          },
          usageSource: 'estimated',
          latencyMs: Date.now() - startedAt,
          providerRequestId: null,
          note: 'memory_overview',
        })
        .catch(() => null);
      const detail =
        error instanceof Error && error.message.length > 0
          ? `（${error.message.slice(0, 120)}）`
          : '';
      return {
        overview,
        enhanced: false,
        acceptedCategories: 0,
        costMicroCny: 0,
        failure: 'request_failed',
        message: '模型请求失败，已保留原文摘要。',
        diagnostic: detail.length > 0 ? detail : null,
        model: resolved.model.displayName,
      };
    }

    const usage = result.usage ?? {
      inputTokens: estimatedInputTokens,
      outputTokens: Math.ceil(result.content.length / 2.5),
      cachedInputTokens: 0,
      reasoningTokens: 0,
    };
    const settlement = await this.deps.budget
      .settle(reservation, {
        requestStatus: 'success',
        usage: {
          inputTokens: usage.inputTokens,
          cachedInputTokens: usage.cachedInputTokens,
          outputTokens: usage.outputTokens,
        },
        usageSource: result.usage === null ? 'estimated' : 'provider',
        latencyMs: result.latencyMs,
        providerRequestId: result.providerRequestId,
        note: 'memory_overview',
      })
      .catch(() => null);

    const costMicroCny = settlement?.costMicroCny ?? 0;

    // 空正文：适配器已给出可定位的原因（token 耗尽 / 只有推理 / 空数组…）。
    if (result.content.trim().length === 0) {
      return {
        overview,
        enhanced: false,
        acceptedCategories: 0,
        costMicroCny,
        failure: 'invalid_output',
        message: '模型没有返回内容，已保留原文摘要。',
        diagnostic: result.emptyReason ?? '模型返回了空内容',
        model: resolved.model.displayName,
      };
    }

    const rowsOutcome = parseModelOutputDetailed(result.content);
    if (!rowsOutcome.ok) {
      return {
        overview,
        enhanced: false,
        acceptedCategories: 0,
        costMicroCny,
        failure: 'invalid_output',
        message: '模型输出不是可解析的 JSON，已保留原文摘要。',
        diagnostic: rowsOutcome.reason,
        model: resolved.model.displayName,
      };
    }

    const byKey = new Map(rowsOutcome.rows.map((row) => [row.key, row]));
    let accepted = 0;
    const rejections: string[] = [];
    const categories = overview.categories.map((category) => {
      const raw = byKey.get(category.key);
      if (raw === undefined) {
        rejections.push(`${category.key}:模型未返回该分类`);
        return category;
      }
      const summary = validateCategory(raw, category);
      if (summary === null) {
        rejections.push(`${category.key}:${explainRejection(raw, category)}`);
        return category;
      }
      accepted += 1;
      return { ...category, ai_summary: summary };
    });

    if (accepted === 0) {
      return {
        overview,
        enhanced: false,
        acceptedCategories: 0,
        costMicroCny,
        failure: 'invalid_output',
        message: '模型未能给出可追溯的摘要，已保留原文摘要。',
        diagnostic: rejections.slice(0, 4).join('；'),
        model: resolved.model.displayName,
      };
    }

    return {
      overview: { ...overview, categories, ai_enhanced: true },
      enhanced: true,
      acceptedCategories: accepted,
      costMicroCny,
      failure: null,
      message: null,
      diagnostic: rejections.length > 0 ? rejections.slice(0, 3).join('；') : null,
      model: resolved.model.displayName,
    };
  }
}
