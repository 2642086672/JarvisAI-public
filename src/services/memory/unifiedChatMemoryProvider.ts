/**
 * V2-UNIFIED 模块 A / Lane 1B：把统一记忆服务接到 `ChatMemoryProvider`。
 *
 * v1 的检索路径是「HTTP 打外部 JME」，地址未配置时整条记忆功能不可用。
 * v2 的路径是统一的 `IMemoryProvider` 接口：电脑端可达就查电脑端（完整语义
 * 检索），否则查本机 SQLite（关键词召回）。对 `chatEngine` 而言接口未变，
 * 所以这里只做一次形状转换，不改引擎。
 *
 * 刻意复用的既有能力：
 * - `policyForPersona` 的条数/字符预算/类型权重；
 * - `buildMemoryContext` 的分组、截断与「内容不覆盖系统规则」外壳。
 *
 * 刻意不做的：MCE 项目上下文重建。那是「电脑端内置 JME + MCE」的能力，
 * 只有拿到真实的 `/mce/resolve` 才有意义；本机后端没有它，伪造一个空壳
 * 只会让用户以为项目记忆生效了。
 */
import { logger } from '@/utils/logger';
import {
  buildMemoryContext,
  policyForPersona,
} from '@/services/jme/memoryContextBuilder';
import type {
  ChatMemoryProvider,
  MemoryRetrievalResult,
  UsedMemory,
} from '@/services/jme/jmeProvider';
import type { MemoryRetrievalInput } from '@/services/jme/memoryRetrievalService';
import type { JmeMemoryItem, JmeMemoryType } from '@/types/jme';
import type { UnifiedJmeService } from './unifiedJmeService';
import type { UnifiedMemory } from './types';

/** 本地/远端统一模型 → 上下文构建器认识的形状。 */
function toJmeItem(item: UnifiedMemory, score: number): JmeMemoryItem {
  return {
    memory_id: item.id,
    content: item.content,
    summary: item.summary,
    memory_type: item.memoryType as JmeMemoryType,
    importance: item.importance,
    confidence: item.confidence,
    created_at: item.createdAt,
    score,
    sources: [],
  };
}

function toUsed(
  item: UnifiedMemory,
  relevance: number,
  source: string,
): UsedMemory {
  return {
    memoryId: item.id,
    memoryType: item.memoryType,
    content: item.content,
    summary: item.summary,
    relevance,
    updatedAt: item.updatedAt,
    source,
  };
}

/**
 * 关键词召回没有相关性分数。用重要度折算一个 0–1 的值，
 * 而不是谎报 1.0：`minScore` 策略据此过滤时才有意义。
 */
function pseudoScore(item: UnifiedMemory): number {
  const importance = Math.max(0, Math.min(item.importance, 10));
  return 0.45 + (importance / 10) * 0.5;
}

export interface UnifiedChatMemoryOptions {
  /** 每次检索现取服务；未装配时返回 null（等价「没有记忆」）。 */
  getService: () => Promise<UnifiedJmeService | null>;
  /** 单次检索预算；超时即当作没有记忆，绝不拖慢首字。 */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2_500;

/**
 * 返回一个与 v1 签名一致的 `ChatMemoryProvider`。
 *
 * 任何异常都被吞成 `null` —— 这与 `chatEngine` 里「记忆是增强能力」的
 * 约定一致：记忆服务坏掉不应该让用户发不出消息。
 */
export function createUnifiedChatMemoryProvider(
  options: UnifiedChatMemoryOptions,
): ChatMemoryProvider {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    retrieve: async (
      input: MemoryRetrievalInput,
    ): Promise<MemoryRetrievalResult | null> => {
      const query = input.userMessage?.trim() ?? '';
      if (query.length === 0) {
        return null;
      }
      let service: UnifiedJmeService | null;
      try {
        service = await options.getService();
      } catch {
        return null;
      }
      if (service === null) {
        return null;
      }

      const policy = policyForPersona(input.persona);
      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, timeoutMs);
      });

      try {
        const page = await Promise.race([
          service.searchMemories(query, {
            limit: Math.max(policy.maxResults * 2, 10),
            status: 'ACTIVE',
          }),
          deadline,
        ]);
        if (timedOut || page === null) {
          logger.warn('memory retrieval timed out; continuing without memory');
          return null;
        }
        if (page.items.length === 0) {
          return null;
        }
        const items = page.items.map((item) =>
          toJmeItem(item, pseudoScore(item)),
        );
        const built = buildMemoryContext(items, policy);
        if (built.context.length === 0) {
          return null;
        }
        // buildMemoryContext 已按类型分组并截断；这里只把「真正进入上下文
        // 的条目」映射成来源信息，未入选的条目不出现在 used 里。
        const included = new Set(built.items.map((entry) => entry.memory_id));
        const used = page.items
          .filter((item) => included.has(item.id))
          .map((item) => toUsed(item, pseudoScore(item), page.backend));
        return {
          context: built.context,
          items: built.items,
          truncated: built.truncated,
          used,
          droppedBySafety: Math.max(0, page.items.length - built.items.length),
          tokens: Math.ceil(built.context.length / 4),
        };
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code: unknown }).code)
            : 'unknown';
        logger.warn('memory retrieval failed; continuing without memory', { code });
        return null;
      } finally {
        if (timer !== null) {
          clearTimeout(timer);
        }
      }
    },
  };
}
