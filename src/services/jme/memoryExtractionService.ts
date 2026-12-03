import { logger } from '@/utils/logger';
import type { JmeSettings } from '@/types/jme';
import { JmeClientError, type JmeClient } from './jmeClient';

/**
 * 聊天后记忆提取（JME-6）。
 *
 * - 异步、非阻塞：失败绝不影响已完成的聊天；
 * - 同一消息只提取一次（dedupeKey + 内存去重集合）；
 * - 短消息跳过，避免无意义候选；
 * - 并发上限，避免重复提交压满请求队列；
 * - 提取结果进入 JME 候选审批，不自动覆盖历史记忆。
 */

export interface MemoryExtractionInput {
  /** 去重键：调用方传入稳定的消息 ID（例如 assistant message id）。 */
  dedupeKey: string;
  conversationId: string;
  userMessage: string;
  assistantMessage: string;
}

export interface MemoryExtractionDeps {
  client: JmeClient;
  getToken: () => Promise<string | null>;
  getSettings: () => Promise<JmeSettings> | JmeSettings;
}

const DEFAULT_MAX_IN_FLIGHT = 2;

export class MemoryExtractionService {
  private readonly processed = new Set<string>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly maxInFlight: number;

  constructor(
    private readonly deps: MemoryExtractionDeps,
    options?: { maxInFlight?: number },
  ) {
    this.maxInFlight = Math.max(1, options?.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT);
  }

  /** 返回 true 表示已受理；false 表示被去重、跳过或并发已满。 */
  schedule(input: MemoryExtractionInput): boolean {
    const key = input.dedupeKey.trim();
    if (key.length === 0) {
      return false;
    }
    if (this.processed.has(key) || this.inFlight.has(key)) {
      return false;
    }
    if (this.inFlight.size >= this.maxInFlight) {
      return false;
    }
    if (
      input.userMessage.trim().length === 0 ||
      input.assistantMessage.trim().length === 0
    ) {
      return false;
    }

    const task = this.run(input);
    this.inFlight.set(key, task);
    void task
      .catch(() => undefined)
      .finally(() => {
        this.inFlight.delete(key);
        this.processed.add(key);
      });
    return true;
  }

  /** 测试与优雅退出使用：等待所有在途提取完成。 */
  async flush(): Promise<void> {
    await Promise.all([...this.inFlight.values()]);
  }

  private async run(input: MemoryExtractionInput): Promise<void> {
    try {
      const settings = await this.deps.getSettings();
      if (!settings.enabled || !settings.autoExtractionEnabled) {
        return;
      }
      if (input.userMessage.trim().length < settings.minExtractLength) {
        logger.debug('JME extraction skipped: message too short');
        return;
      }
      const token = await this.deps.getToken();
      if (token === null) {
        logger.warn('JME extraction skipped: token missing');
        return;
      }
      const conversation = [
        { role: 'user', content: input.userMessage },
        { role: 'assistant', content: input.assistantMessage },
      ]
        .map((message) => `${message.role}: ${message.content}`)
        .join('\n');
      const result = await this.deps.client.extractMemories(token, {
        conversation,
        conversationId: input.conversationId,
        mode: settings.extractionMode,
      });
      logger.info('JME extraction finished', {
        engine: result.engine,
        pending: result.counts.PENDING,
        approved: result.counts.APPROVED,
        rejected: result.counts.REJECTED,
      });
    } catch (error) {
      logger.warn('JME extraction failed; chat result unaffected', {
        code: error instanceof JmeClientError ? error.code : 'unknown',
      });
    }
  }
}
