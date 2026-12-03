import { logger } from '@/utils/logger';
import type { Persona } from '@/types/persona';
import type {
  JmeMceContextItem,
  JmeMceProjectContext,
  JmeMceResolveResponse,
  JmeMemoryContextItem,
  JmeMemoryItem,
  JmeSettings,
} from '@/types/jme';
import { JmeClientError, type JmeClient } from './jmeClient';
import {
  buildMemoryContext,
  policyForPersona,
  type MemoryRetrievalPolicy,
} from './memoryContextBuilder';
import {
  assembleMemoryContext,
  budgetForContextWindow,
  isSafeProjectContext,
  isUnsafeMemoryContent,
} from './memoryContextPolicy';

/**
 * 聊天前记忆检索（JME-6 / JME-MEMORY-CONTEXT-01）。
 *
 * 两条路径，按服务端能力自动选择：
 *
 * 1. `/api/v1/memories/context`（首选）：服务端已完成 ACTIVE / 过期 /
 *    敏感 / 相关性过滤，客户端再做一次凭据兜底与模型窗口预算裁剪。
 * 2. `/api/v1/memories/hybrid-search`（旧服务端回退）：保持 JME-6 行为，
 *    不因为服务端未升级而让聊天失去记忆能力。
 *
 * 共同约束：
 * - 总开关 / 检索开关 / Token 任一缺失即返回 null；
 * - 只检索当前用户消息相关的记忆，绝不加载全部记忆库；
 * - 单次调用使用短超时（默认 3s），JME 不可用时立即降级；
 * - 任何异常都只返回 null 并记录脱敏错误码，绝不阻断普通聊天，
 *   也不伪造“检索成功”。
 */

export interface MemoryRetrievalInput {
  userMessage: string;
  persona: Persona | null;
  /** 当前会话 ID；只用于服务端日志关联，不写入记忆。 */
  conversationId?: string | null;
  /** 当前模型的上下文窗口，用于按模型推导注入预算。 */
  contextWindowTokens?: number;
  /**
   * 当前项目 ID（MCE-01A）。仅当它是非空字符串时才优先走项目上下文重建；
   * 未提供时保持原有 `/memories/context` → 混合检索路径。
   */
  projectId?: string | null;
}

export interface MemoryRetrievalResult {
  context: string;
  /** 旧路径返回 JmeMemoryItem；新路径会映射成等价结构。 */
  items: readonly JmeMemoryItem[];
  truncated: boolean;
  /** 本次实际注入的记忆，供聊天页展示来源；旧路径为空数组。 */
  used?: readonly UsedMemory[];
  /** 客户端安全/预算闸门丢弃的条数。 */
  droppedBySafety?: number;
  /** 估算注入 token 数（含记忆区域固定外壳）。 */
  tokens?: number;
  /** MCE-01A：本次使用的项目上下文快照（仅 MCE 路径）。 */
  projectContext?: JmeMceProjectContext;
  /** MCE-01A：本次上下文是否由 `/mce/resolve` 生成。 */
  mceUsed?: boolean;
}

/** 供 UI 展示的“本次回答使用的记忆”。 */
export interface UsedMemory {
  memoryId: string;
  memoryType: string;
  content: string;
  summary: string | null;
  relevance: number;
  updatedAt: string;
  source: string;
}

export interface MemoryRetrievalDeps {
  client: JmeClient;
  getToken: () => Promise<string | null>;
  getSettings: () => Promise<JmeSettings> | JmeSettings;
  /** 检索专用短超时（毫秒），默认 3000。 */
  retrievalTimeoutMs?: number;
}

/** 上下文端点的三态结局；`empty` 不得当作 `unavailable` 处理。 */
type MemoryContextOutcome =
  | { kind: 'result'; result: MemoryRetrievalResult }
  | {
      kind: 'empty';
      excluded: {
        expired: number;
        sensitive: number;
        irrelevant: number;
        duplicate: number;
        filtered: number;
      };
    }
  | { kind: 'unavailable' };

/**
 * MCE 的三态结局。与 MemoryContextOutcome 不同：通用路径（无项目）下 MCE 失败
 * （旧服务端 404、503 mce_disabled、超时、网络、500）回退到 `/memories/context`；
 * 项目作用域下失败一律 fail-closed，绝不回退。成功返回空 `rendered_context` 是最终答案，
 * 同样绝不能回退到无项目过滤的路径。
 */
type MceOutcome =
  | { kind: 'result'; result: MemoryRetrievalResult }
  | { kind: 'empty' }
  | { kind: 'unavailable' };

const DEFAULT_RETRIEVAL_TIMEOUT_MS = 3000;

/**
 * 身份类问题（“我是谁/我叫什么”）的字面相关度通常很低：JME 的混合检索
 * 会把“称呼偏好/回答风格”排在姓名之前。这里追加一次固定查询扩展，
 * 只使用真实的 JME 检索结果，不构造任何记忆。
 */
const IDENTITY_QUERY =
  /(?:我是谁|知道我是谁|记得我是谁|还记得我是谁|我叫什么|我叫啥|我的名字(?:是什么|叫什么)?|我叫什么名字)/;
const IDENTITY_EXPANSION_QUERY = '用户姓名 名字 称呼';

//: Question words carry no retrieval signal. "我喜欢喝什么咖啡" must still
//: find "以后我更喜欢喝手冲咖啡". Removing them yields "我喜欢喝咖啡".
const QUESTION_NOISE =
  /(?:请问|请|帮我|告诉我|你知道|你还记得|还记得|我想知道|我想问|什么|哪些|哪个|哪里|怎么|怎样|为什么|多少|多久|是不是|是否|吗|呢|吧|？|\?)/g;

function retrievalQueries(query: string): string[] {
  const queries = [query];
  const cleaned = query.replace(QUESTION_NOISE, '').trim();
  if (cleaned.length >= 2 && cleaned !== query) {
    queries.push(cleaned);
  }
  return queries;
}

//: Verbs/pronouns that are not the topic of a question.
const KEYWORD_NOISE =
  /(?:我|你|他|她|它|喜欢|爱|喝|吃|用|使用|的|是|了|吗|呢|吧|什么|哪些|哪个|怎么|怎样|为什么|多少|请问|帮我|告诉)/g;

function keywordCore(query: string): string {
  return query
    .replace(KEYWORD_NOISE, '')
    .replace(/[？?！!。.,，、：:；;\s]/g, '')
    .trim();
}

/**
 * JME's RRF blends keyword and vector ranks. A question like "我喜欢喝什么
 * 咖啡" matches the coffee memory only through the keyword list, so its fused
 * score can sit below generic "喜欢..." memories. Boost items that actually
 * contain the question's keyword so the topic memory is not crowded out.
 */
function prioritizeKeywordMatches(
  items: readonly JmeMemoryItem[],
  core: string,
): JmeMemoryItem[] {
  if (core.length < 2) {
    return [...items];
  }
  return items.map((item) =>
    item.content.includes(core) || (item.summary ?? '').includes(core)
      ? { ...item, score: Math.min(1, item.score + 0.6) }
      : item,
  );
}

function mergeSearchItems(
  items: readonly JmeMemoryItem[],
): JmeMemoryItem[] {
  const byId = new Map<string, JmeMemoryItem>();
  for (const item of items) {
    const existing = byId.get(item.memory_id);
    if (existing === undefined || item.score > existing.score) {
      byId.set(item.memory_id, item);
    }
  }
  return [...byId.values()];
}

/** 服务端上下文项 → 旧结构，供共用排序/展示逻辑。 */
function toMemoryItem(item: JmeMemoryContextItem): JmeMemoryItem {
  return {
    memory_id: item.memory_id,
    content: item.content,
    summary: item.summary,
    memory_type: item.memory_type,
    importance: item.importance,
    confidence: 0.8,
    created_at: item.updated_at,
    score: item.relevance_score,
    sources: [item.source],
  };
}

function toUsedMemory(item: JmeMemoryContextItem): UsedMemory {
  return {
    memoryId: item.memory_id,
    memoryType: item.memory_type,
    content: item.content,
    summary: item.summary,
    relevance: item.relevance_score,
    updatedAt: item.updated_at,
    source: item.source,
  };
}

/** MCE 条目类别 → 记忆来源标签（用于记忆详情面板）。 */
const MCE_SOURCE_LABELS: Record<string, string> = {
  STAGE: 'project_stage',
  COMPLETED: 'project_completed',
  DECISION: 'project_decision',
  TENTATIVE: 'project_tentative',
  RISK: 'project_risk',
  NEXT_STEP: 'project_next_step',
  NOTE: 'project_note',
};

function mceSource(item: JmeMceContextItem): string {
  const base = MCE_SOURCE_LABELS[item.kind] ?? 'project_note';
  return item.kind === 'DECISION' && item.decision_status === 'TENTATIVE'
    ? `${base}_tentative`
    : base;
}

/** 按注入优先级收集项目快照中的所有条目（stage 在最前）。 */
function collectMceItems(
  context: JmeMceProjectContext,
): JmeMceContextItem[] {
  const items: JmeMceContextItem[] = [];
  if (context.stage !== null && context.stage !== undefined) {
    items.push(context.stage);
  }
  items.push(
    ...context.completed_items,
    ...context.confirmed_decisions,
    ...context.tentative_items,
    ...context.superseded_decisions,
    ...context.open_risks,
    ...context.next_steps,
    ...context.background_items,
  );
  return items;
}

function toMceMemoryItem(item: JmeMceContextItem): JmeMemoryItem {
  return {
    memory_id: item.memory_id,
    content: item.content,
    summary: item.summary,
    // MCE 条目都是项目范围上下文；具体类别由 sources/decision 字段表达。
    memory_type: 'PROJECT',
    importance: item.importance,
    confidence: item.confidence,
    created_at: item.updated_at,
    score: item.relevance,
    sources: [mceSource(item)],
  };
}

function toMceUsedMemory(item: JmeMceContextItem): UsedMemory {
  return {
    memoryId: item.memory_id,
    memoryType: 'PROJECT',
    content: item.content,
    summary: item.summary,
    relevance: item.relevance,
    updatedAt: item.updated_at,
    source: mceSource(item),
  };
}

/**
 * 按 Persona 类型权重重新排序：服务端已保证相关性，这里只决定
 * 同等相关时哪些类型更适合当前人格。
 */
function sortByPersonaPreference(
  items: readonly JmeMemoryContextItem[],
  policy: MemoryRetrievalPolicy,
): JmeMemoryContextItem[] {
  return [...items].sort((left, right) => {
    const leftScore =
      left.relevance_score * (policy.typeBoost[left.memory_type] ?? 1);
    const rightScore =
      right.relevance_score * (policy.typeBoost[right.memory_type] ?? 1);
    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return right.importance - left.importance;
  });
}

export class MemoryRetrievalService {
  private readonly retrievalTimeoutMs: number;

  constructor(private readonly deps: MemoryRetrievalDeps) {
    this.retrievalTimeoutMs =
      deps.retrievalTimeoutMs ?? DEFAULT_RETRIEVAL_TIMEOUT_MS;
  }

  async retrieve(
    input: MemoryRetrievalInput,
  ): Promise<MemoryRetrievalResult | null> {
    try {
      const settings = await this.deps.getSettings();
      if (!settings.enabled || !settings.memorySearchEnabled) {
        return null;
      }
      const query = input.userMessage.trim();
      if (query.length === 0) {
        return null;
      }
      const token = await this.deps.getToken();
      if (token === null) {
        logger.warn('JME retrieval skipped: token missing');
        return null;
      }

      const projectId =
        typeof input.projectId === 'string' ? input.projectId.trim() : '';
      if (
        projectId.length > 0 &&
        typeof this.deps.client.resolveProjectContext === 'function'
      ) {
        const mceOutcome = await this.retrieveFromMce(
          token,
          query,
          input,
          settings,
          projectId,
        );
        if (mceOutcome.kind === 'result') {
          return mceOutcome.result;
        }
        if (mceOutcome.kind === 'empty') {
          // 成功解析但没有可注入内容：这是项目范围的最终答案，不能
          // 回退到与项目无关的通用记忆。
          logger.debug('JME MCE context empty; no injection');
          return null;
        }
        // kind === 'unavailable'：项目作用域下 fail-closed（MCE 复审 B-1）。
        // /memories/context 没有项目隔离，404/503/500/超时/网络异常时回退
        // 会把他项目记忆注入本项目会话。宁可不注入，也不跨项目串台。
        // 未传 projectId 的通用路径不受影响（下方仍保持既有行为）。
        logger.debug('JME MCE unavailable; project-scoped retrieval fails closed');
        return null;
      }

      if (typeof this.deps.client.retrieveMemoryContext === 'function') {
        const outcome = await this.retrieveFromContextEndpoint(
          token,
          query,
          input,
          settings,
        );
        if (outcome.kind === 'result') {
          return outcome.result;
        }
        if (outcome.kind === 'empty') {
          // 端点可用且已经给出（可能是空的）过滤后结果：这就是最终答案。
          // 绝不能把空结果当成“端点不存在”去走无过滤的旧接口。
          logger.debug('JME memory context empty; no injection', {
            excluded: outcome.excluded,
          });
          return null;
        }
        // kind === 'unavailable'：只有旧服务端 404 才会走到这里。
        logger.debug('JME context endpoint unavailable; using hybrid search');
      }
      return await this.retrieveFromHybridSearch(token, query, input, settings);
    } catch (error) {
      logger.warn('JME memory retrieval failed; chat continues', {
        code: error instanceof JmeClientError ? error.code : 'unknown',
      });
      return null;
    }
  }

  // ----------------------------------------------------------------- MCE path
  /**
   * MCE-01A：项目范围重建优先。
   *
   * 只有“调用失败”才视为 unavailable；成功但渲染为空属于 handled-but-empty，
   * 由 retrieve() 直接返回 null。项目作用域下 unavailable 同样 fail-closed
   * （复审 B-1）：不回退到无项目隔离的 /memories/context。所有返回条目仍过
   * 客户端安全闸门：单条不安全只丢该条，整段 rendered_context 不安全则按
   * 空结果处理（不回退）。
   */
  private async retrieveFromMce(
    token: string,
    query: string,
    input: MemoryRetrievalInput,
    settings: JmeSettings,
    projectId: string,
  ): Promise<MceOutcome> {
    const personaPolicy = policyForPersona(input.persona);
    const budget = budgetForContextWindow(
      input.contextWindowTokens ?? 8192,
      settings,
    );
    let response: JmeMceResolveResponse;
    try {
      response = await this.deps.client.resolveProjectContext(token, {
        query,
        projectId,
        conversationId: input.conversationId ?? null,
        limit: Math.min(50, Math.max(budget.maxItems, personaPolicy.maxResults)),
        maxTokens: Math.min(8000, Math.max(128, budget.maxTokens)),
        includeJkg: true,
        includeSuperseded: false,
        timeoutMs: Math.min(this.retrievalTimeoutMs, settings.timeoutMs),
      });
    } catch (error) {
      // 404（旧服务端）/ 503（mce_disabled）/ 超时 / 网络 / 500 都只记录
      // 错误码，内容不进入日志；retrieve() 在项目作用域下 fail-closed
      // 返回 null（复审 B-1），不再回退到无项目隔离的端点。
      logger.warn('JME MCE resolve failed; project-scoped retrieval fails closed', {
        code: error instanceof JmeClientError ? error.code : 'unknown',
      });
      return { kind: 'unavailable' };
    }

    if (response.rendered_context.trim().length === 0) {
      return { kind: 'empty' };
    }
    if (!isSafeProjectContext(response.rendered_context)) {
      logger.warn('JME MCE context rejected by client safety gate');
      return { kind: 'empty' };
    }

    const allItems = collectMceItems(response.project_context);
    const safeItems = allItems.filter(
      (item) => !isUnsafeMemoryContent(item.content),
    );
    const droppedUnsafe = allItems.length - safeItems.length;
    const injected = safeItems.filter((item) => item.injected);
    logger.debug('JME MCE context ok', {
      candidates: allItems.length,
      injected: injected.length,
      droppedUnsafe,
      tokens: response.token_estimate,
      truncated: response.truncated,
    });
    return {
      kind: 'result',
      result: {
        context: response.rendered_context,
        items: injected.map(toMceMemoryItem),
        used: injected.map(toMceUsedMemory),
        truncated: response.truncated,
        tokens: response.token_estimate,
        droppedBySafety: response.dropped_by_budget,
        projectContext: response.project_context,
        mceUsed: true,
      },
    };
  }

  // ----------------------------------------------------------------- new path
  /**
   * 三种结局必须区分，否则“空结果”会被误当成“端点不存在”：
   * - `result`：已组装好的注入上下文；
   * - `empty`：端点正常应答但无可注入记忆（不相关、敏感、过期或被预算裁空）；
   * - `unavailable`：仅 404（旧服务端没有该端点）。
   * 其它错误一律抛出，由 retrieve() 降级为“本次无记忆”，不回退到无过滤接口。
   */
  private async retrieveFromContextEndpoint(
    token: string,
    query: string,
    input: MemoryRetrievalInput,
    settings: JmeSettings,
  ): Promise<MemoryContextOutcome> {
    const personaPolicy = policyForPersona(input.persona);
    const budget = budgetForContextWindow(
      input.contextWindowTokens ?? 8192,
      settings,
    );
    let response;
    try {
      response = await this.deps.client.retrieveMemoryContext(token, {
        query,
        conversationId: input.conversationId ?? null,
        // Ask for at least the persona/UI want; the client budget trims later.
        limit: Math.min(20, Math.max(budget.maxItems, personaPolicy.maxResults)),
        maxContentChars: budget.maxItemChars,
        timeoutMs: Math.min(this.retrievalTimeoutMs, settings.timeoutMs),
      });
    } catch (error) {
      if (error instanceof JmeClientError && error.code === 'not_found') {
        return { kind: 'unavailable' };
      }
      throw error;
    }

    if (response.items.length === 0) {
      return { kind: 'empty', excluded: response.excluded };
    }
    const ordered = sortByPersonaPreference(response.items, personaPolicy);
    const assembled = assembleMemoryContext(ordered, budget);
    if (assembled.context.length === 0) {
      return { kind: 'empty', excluded: response.excluded };
    }
    const byId = new Map(ordered.map((item) => [item.memory_id, item]));
    const used = assembled.items.map((item) =>
      toUsedMemory(byId.get(item.memory_id) ?? item),
    );
    const items = assembled.items.map(toMemoryItem);
    logger.debug('JME memory context ok', {
      candidates: response.items.length,
      injected: items.length,
      dropped: assembled.dropped,
      tokens: assembled.tokens,
      truncated: assembled.truncated,
    });
    return {
      kind: 'result',
      result: {
        context: assembled.context,
        items,
        truncated: assembled.truncated,
        used,
        droppedBySafety: assembled.dropped,
        tokens: assembled.tokens,
      },
    };
  }

  // -------------------------------------------------------------- legacy path
  private async retrieveFromHybridSearch(
    token: string,
    query: string,
    input: MemoryRetrievalInput,
    settings: JmeSettings,
  ): Promise<MemoryRetrievalResult | null> {
    const personaPolicy = policyForPersona(input.persona);
    const policy: MemoryRetrievalPolicy = {
      ...personaPolicy,
      maxResults: Math.min(personaPolicy.maxResults, settings.maxResults),
      maxContextChars: Math.min(
        personaPolicy.maxContextChars,
        settings.maxContextChars,
      ),
    };

    // A question is often phrased differently from the memory it asks about.
    // Search the literal text AND the de-questioned text, then merge.
    const queries = retrievalQueries(query);
    // Fetch a wider candidate pool than the context budget: RRF can rank a
    // topic memory below generic "喜欢..." memories, and the keyword boost
    // must be able to see it before buildMemoryContext trims to maxResults.
    const candidateLimit = Math.min(50, Math.max(policy.maxResults * 4, 16));
    const responses = await Promise.all(
      queries.map(async (item, index) => {
        try {
          return await this.deps.client.searchMemories(token, item, {
            limit: candidateLimit,
            status: 'ACTIVE',
            timeoutMs: Math.min(this.retrievalTimeoutMs, settings.timeoutMs),
          });
        } catch (error) {
          if (index === 0) {
            throw error;
          }
          logger.debug('JME expanded retrieval query failed', {
            code: error instanceof JmeClientError ? error.code : 'unknown',
          });
          return null;
        }
      }),
    );

    let items = mergeSearchItems(
      responses.flatMap((item) => item?.data ?? []),
    );
    items = prioritizeKeywordMatches(items, keywordCore(query));
    if (IDENTITY_QUERY.test(query)) {
      try {
        const expanded = await this.deps.client.searchMemories(
          token,
          IDENTITY_EXPANSION_QUERY,
          {
            limit: policy.maxResults,
            status: 'ACTIVE',
            timeoutMs: Math.min(this.retrievalTimeoutMs, settings.timeoutMs),
          },
        );
        items = mergeSearchItems([...items, ...expanded.data]);
      } catch (error) {
        // 扩展查询失败不影响主检索结果；不伪造姓名记忆。
        logger.debug('JME identity query expansion failed', {
          code: error instanceof JmeClientError ? error.code : 'unknown',
        });
      }
    }

    const built = buildMemoryContext(items, policy);
    if (built.context.length === 0) {
      return null;
    }

    // 旧接口没有过期/敏感/相关性过滤，客户端至少要把凭据与 PII 拦住。
    // 这里只做安全与预算，不再重新判定相关性（旧接口已经返回 ACTIVE 的
    // 关键字/向量命中）。
    const budget = budgetForContextWindow(
      input.contextWindowTokens ?? 8192,
      settings,
    );
    const candidates: JmeMemoryContextItem[] = built.items.map((item) => ({
      memory_id: item.memory_id,
      content: item.content,
      summary: item.summary,
      memory_type: item.memory_type,
      importance: item.importance,
      relevance_score: Math.max(0, Math.min(1, item.score)),
      updated_at: item.created_at,
      source: item.sources[0] ?? 'user_memory',
      truncated: false,
    }));
    const assembled = assembleMemoryContext(candidates, budget);
    if (assembled.context.length === 0) {
      logger.debug('JME legacy retrieval dropped by client safety/budget', {
        candidates: candidates.length,
        dropped: assembled.dropped,
      });
      return null;
    }
    logger.debug('JME memory retrieval ok', {
      items: assembled.items.length,
      dropped: assembled.dropped,
      truncated: assembled.truncated,
    });
    const byId = new Map(candidates.map((item) => [item.memory_id, item]));
    const used: UsedMemory[] = assembled.items.map((item) =>
      toUsedMemory(byId.get(item.memory_id) ?? item),
    );
    return {
      context: assembled.context,
      items: assembled.items.map(toMemoryItem),
      truncated: assembled.truncated,
      used,
      droppedBySafety: assembled.dropped,
      tokens: assembled.tokens,
    };
  }
}
