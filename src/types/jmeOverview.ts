/**
 * JME 记忆汇总（Memory Overview）传输模型。
 *
 * 汇总完全来自 JME 真实 ACTIVE 记忆，服务端只做抽取式摘录，不做生成式改写。
 * 每一条摘要都带 `memory_id`，因此界面可以跳回原始记忆。
 */

export interface JmeOverviewItem {
  memory_id: string;
  memory_type: string;
  excerpt: string;
  created_at: string;
  updated_at: string;
}

export interface JmeOverviewConflict {
  attribute: readonly string[];
  memory_ids: readonly string[];
  note: string;
}

export interface JmeOverviewCategory {
  key: string;
  title: string;
  summary: string;
  /**
   * AI 整理的说明（JME-MEMORY-OVERVIEW-01）。只有在通过追溯校验后才会出现；
   * 未通过时该字段不存在，界面回退到 `summary`（确定性摘录）。
   */
  ai_summary?: string;
  item_count: number;
  items: readonly JmeOverviewItem[];
  truncated: boolean;
  uncertain: boolean;
  conflicts: readonly JmeOverviewConflict[];
  available: boolean;
}

export interface JmeOverview {
  generated_at: string;
  source_version: string;
  eligible_count: number;
  excluded_count: number;
  excluded_reasons: Readonly<Record<string, number>>;
  recent_days: number;
  recent_min_importance: number;
  categories: readonly JmeOverviewCategory[];
  ai_enhanced: boolean;
  /** 服务端整理实际使用的模型名；未整理时为 null。 */
  ai_model?: string | null;
  /**
   * 服务端缓存的三种状态：
   * - `none`：从未整理过（或整理失败），只有确定性摘要
   * - `current`：缓存与当前记忆一致，可直接复用
   * - `stale`：记忆已变，旧摘要仍展示但已过期，需要重新整理
   */
  ai_state?: 'none' | 'current' | 'stale';
  /** 缓存生成时间。 */
  ai_generated_at?: string | null;
}
