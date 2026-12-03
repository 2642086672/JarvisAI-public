/**
 * JMR（Jarvis Memory Reflection）提案与运行模型（JMR-UI-01）。
 *
 * 字段名与真实后端 `jme/app/schemas/jmr.py` 保持 snake_case 对齐。
 * 本文件只描述传输结构：审核结果、状态与运行态全部以服务端返回为准，
 * 客户端不得据此在本地推断“已批准”或“已写入权威记忆”。
 */

export type JmrProposalRule =
  | 'MERGE'
  | 'CONFLICT'
  | 'STATUS_CHANGE'
  | 'SUMMARY'
  | 'CORRUPT';

/**
 * 公开提案状态。
 *
 * 后端公开契约实际返回 PENDING / APPROVED / REJECTED / VOID；
 * RESOLVED 保留用于兼容生命周期原始状态（例如 corrections 的 RESOLVED）。
 */
export type JmrProposalStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'VOID'
  | 'RESOLVED';

export type JmrClaimType = 'FACT' | 'INFERENCE' | 'SPECULATION';

export type JmrConflictClass =
  | 'FACT_CONFLICT'
  | 'TIME_UPDATE'
  | 'WORDING_DIFF'
  | 'INSUFFICIENT_INFO';

export type JmrSourceTable =
  | 'memory_summaries'
  | 'memory_corrections'
  | 'memory_merges';

export type JmrTaskStatus =
  | 'CREATED'
  | 'RUNNING'
  | 'PAUSED'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'BLOCKED'
  | 'UNKNOWN';

/** 服务端保存的审核快照；`authoritative` 恒为 false。 */
export interface JmrReviewSnapshot {
  status: JmrProposalStatus;
  authoritative: false;
  source: 'stored_snapshot';
}

export interface JmrProposal {
  proposal_id: string;
  rule: JmrProposalRule;
  status: JmrProposalStatus;
  source_table: JmrSourceTable;
  source_memory_ids: readonly string[];
  lineage: readonly Record<string, unknown>[];
  task_id: string | null;
  run_id: string | null;
  algorithm_version: string | null;
  projection_digest: string | null;
  confidence: number | null;
  claim_type: JmrClaimType | null;
  sensitivity: string | null;
  conflict_class: JmrConflictClass | null;
  generation: number | null;
  evidence: readonly Record<string, unknown>[];
  source_fingerprint: string | null;
  source_watermark: string | null;
  created_at: string | null;
  expires_at: string | null;
  review: JmrReviewSnapshot;
  corrupt_reason: string | null;
}

export interface JmrProposalDetail extends JmrProposal {
  before_state_json: string | null;
  after_state_json: string | null;
}

export interface JmrProposalPage {
  items: readonly JmrProposal[];
  total: number;
  page: number;
  page_size: number;
}

export interface JmrStatus {
  governance_active: boolean;
  p1_schema_installed: boolean;
  p1_tables_present: readonly string[];
  algorithm_version: string;
  llm_online: boolean;
  notes: readonly string[];
  expired_pending: number;
  breaker_tripped: boolean;
  /** 后端契约当前恒为 false；UI 必须如实展示，不得假定自动执行已授权。 */
  automatic_execution_authorized: boolean;
  daily_spend_cny: number;
  monthly_spend_cny: number;
  daily_budget_cny: number;
  monthly_budget_cny: number;
}

/** GET /api/v1/jmr/runs/{task_id} 的真实任务状态。 */
export interface JmrRun {
  task_id: string;
  status: JmrTaskStatus;
  run_id: string;
  event_count: number;
  last_event: string | null;
  failure_reason: string;
  retry_count: number;
  retry_eligible: boolean;
  /**
   * 后端 JMRTaskResponse 当前不返回创建时间；保留可选字段以便未来兼容，
   * UI 在缺失时必须显示“未提供”，不得编造时间。
   */
  created_at: string | null;
}

export interface JmrControlResponse {
  task_id: string;
  status: JmrTaskStatus;
  noop: boolean;
  event_id: string;
}

export type JmrReviewDecision = 'approve' | 'reject';

export interface JmrReviewRequest {
  decision: JmrReviewDecision;
  /** 明确的服务端共享身份声明；不是已验证的人类身份。 */
  actor: string;
  reason?: string | null;
  chosen_memory_id?: string | null;
  corrected_content?: string | null;
}

export interface JmrReviewResponse {
  proposal_id: string;
  rule: string;
  status: string;
  decision: string;
  /** 服务端固定为 false：审核快照不是权威身份证明。 */
  authoritative: false;
  audit_id: string;
  review: Record<string, unknown>;
}

export type JmrRunAction = 'pause' | 'resume' | 'cancel';
