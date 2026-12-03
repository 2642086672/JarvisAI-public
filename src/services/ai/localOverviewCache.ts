import { logger } from '@/utils/logger';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';

/**
 * 本地记忆汇总缓存（JME-MEMORY-OVERVIEW-01）。
 *
 * 为什么要本地缓存：整理成本由 App 的模型承担，如果每次进页面都重新整理，
 * 既慢又费钱。这里把「哪一版记忆 + 模型写出的摘要」一起存下来，并用
 * `source_version` 判断是否过期 —— 服务端任何记忆变更都会改变这个哈希。
 *
 * 只存派生文本，不存记忆原文，不构成第二套记忆库。
 */

const STORAGE_KEY = 'jme.overview.local_ai.v1';

export interface LocalOverviewSummary {
  /** 生成时对应的服务端记忆版本。 */
  sourceVersion: string;
  /** 生成时间（ISO 8601）。 */
  generatedAt: string;
  /** 实际使用的模型显示名。 */
  model: string;
  /** 分类 key -> 模型写出的说明。 */
  summaries: Record<string, string>;
  /**
   * 摘要来源（R2/B-3）。用于界面显示真实来源，避免把本地整理说成服务端整理。
   * - `local`：App 本地模型生成
   * - `server`：服务端 enrich 生成（App 当前不走这条路径）
   */
  source?: 'local' | 'server';
}

export interface LocalOverviewState {
  summary: LocalOverviewSummary | null;
  /** 上次自动整理尝试的时间，避免频繁重试。 */
  lastAttemptAt: string | null;
}

export interface OverviewStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}

const EMPTY: LocalOverviewState = { summary: null, lastAttemptAt: null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseLocalOverviewState(raw: string | null): LocalOverviewState {
  if (raw === null || raw.trim().length === 0) {
    return { ...EMPTY };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...EMPTY };
  }
  if (!isRecord(parsed)) {
    return { ...EMPTY };
  }

  const lastAttemptAt =
    typeof parsed.lastAttemptAt === 'string' ? parsed.lastAttemptAt : null;

  const rawSummary = parsed.summary;
  if (!isRecord(rawSummary)) {
    return { summary: null, lastAttemptAt };
  }
  const sourceVersion = rawSummary.sourceVersion;
  const generatedAt = rawSummary.generatedAt;
  const model = rawSummary.model;
  if (
    typeof sourceVersion !== 'string' ||
    typeof generatedAt !== 'string' ||
    typeof model !== 'string'
  ) {
    return { summary: null, lastAttemptAt };
  }
  const summariesRaw = rawSummary.summaries;
  const summaries: Record<string, string> = {};
  if (isRecord(summariesRaw)) {
    for (const [key, value] of Object.entries(summariesRaw)) {
      if (typeof value === 'string' && value.trim().length > 0) {
        summaries[key] = value;
      }
    }
  }
  if (Object.keys(summaries).length === 0) {
    return { summary: null, lastAttemptAt };
  }
  const source =
    rawSummary.source === 'server' || rawSummary.source === 'local'
      ? rawSummary.source
      : 'local';
  return {
    summary: { sourceVersion, generatedAt, model, summaries, source },
    lastAttemptAt,
  };
}

export function serializeLocalOverviewState(state: LocalOverviewState): string {
  return JSON.stringify(state);
}

/** 把缓存里的摘要合并进服务端返回的 overview。 */
export function applyLocalSummary(
  overview: JmeOverview,
  summary: LocalOverviewSummary | null,
): JmeOverview {
  if (summary === null) {
    return overview;
  }
  // R2/B-2：版本不一致时绝不套用旧摘要 —— 旧摘要可能描述已被遗忘的记忆，
  // 继续展示等于让旧事实通过 AI 摘要泄露。
  if (!isSummaryCurrent(summary, overview.source_version)) {
    return overview;
  }
  const categories: JmeOverviewCategory[] = overview.categories.map((category) => {
    const text = summary.summaries[category.key];
    return text === undefined ? category : { ...category, ai_summary: text };
  });
  return { ...overview, categories, ai_enhanced: true };
}

/**
 * 判断缓存是否仍对当前记忆有效。
 *
 * 保守策略：版本不一致即视为过期。宁可多整理一次，也不展示与记忆不符的说明。
 */
export function isSummaryCurrent(
  summary: LocalOverviewSummary | null,
  sourceVersion: string,
): boolean {
  return summary !== null && summary.sourceVersion === sourceVersion;
}

/** 距离上次尝试是否已经超过给定间隔（小时）。`intervalHours <= 0` 表示不自动整理。 */
export function isDueForAutoOrganize(
  lastAttemptAt: string | null,
  intervalHours: number,
  now: Date = new Date(),
): boolean {
  if (intervalHours <= 0) {
    return false;
  }
  if (lastAttemptAt === null) {
    return true;
  }
  const last = Date.parse(lastAttemptAt);
  if (Number.isNaN(last)) {
    return true;
  }
  return now.getTime() - last >= intervalHours * 3_600_000;
}

export class LocalOverviewStore {
  constructor(private readonly storage: OverviewStorage) {}

  async load(): Promise<LocalOverviewState> {
    try {
      return parseLocalOverviewState(await this.storage.read());
    } catch (error) {
      logger.warn('local overview cache read failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      return { ...EMPTY };
    }
  }

  async save(state: LocalOverviewState): Promise<void> {
    try {
      await this.storage.write(serializeLocalOverviewState(state));
    } catch (error) {
      logger.warn('local overview cache write failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  async clear(): Promise<void> {
    await this.save({ ...EMPTY });
  }
}

export const LOCAL_OVERVIEW_STORAGE_KEY = STORAGE_KEY;
