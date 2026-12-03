/**
 * JMR 自动执行开关（R3）。
 *
 * 由负责人自己决定是否让某几类整理建议自动生效。默认关闭。
 *
 * 安全边界（后端强制，前端只负责如实展示）：
 * - 开启必须显式确认风险，且至少选择一类建议；
 * - 自动执行仍走官方审核桥：来源重校验、TTL、状态、生命周期写入、审计；
 * - 审计会把身份标成「负责人授权的自动化」，不会伪装成人工批准。
 */

export type JmrAutoRule = 'SUMMARY' | 'STATUS_CHANGE' | 'CONFLICT' | 'MERGE';

export interface JmrAutoExecuteState {
  enabled: boolean;
  rules: readonly JmrAutoRule[];
  acknowledgedAt: string | null;
  updatedAt: string | null;
  lastRunAt: string | null;
  lastResult: {
    attempted?: number;
    approved?: number;
    approvedIds?: readonly string[];
    skipped?: readonly { id: string; rule: string; code: string }[];
  } | null;
  maxBatch: number;
  availableRules: readonly JmrAutoRule[];
  ruleRisk: Readonly<Record<string, string>>;
  riskNotice: string;
}

export interface JmrAutoRunResult {
  ran: boolean;
  attempted: number;
  approved: number;
  skipped: readonly { id: string; rule: string; code: string }[];
  message: string;
}

const ALL_RULES: readonly JmrAutoRule[] = [
  'SUMMARY',
  'STATUS_CHANGE',
  'CONFLICT',
  'MERGE',
];

function isRule(value: unknown): value is JmrAutoRule {
  return typeof value === 'string' && (ALL_RULES as readonly string[]).includes(value);
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function mapAutoExecuteState(
  payload: Record<string, unknown>,
): JmrAutoExecuteState {
  const rawRules = Array.isArray(payload.rules) ? payload.rules : [];
  const availableRaw = Array.isArray(payload.available_rules)
    ? payload.available_rules
    : ALL_RULES;
  const riskRaw =
    typeof payload.rule_risk === 'object' && payload.rule_risk !== null
      ? (payload.rule_risk as Record<string, unknown>)
      : {};
  const ruleRisk: Record<string, string> = {};
  for (const [key, value] of Object.entries(riskRaw)) {
    if (typeof value === 'string') {
      ruleRisk[key] = value;
    }
  }

  const lastResultRaw =
    typeof payload.last_result === 'object' && payload.last_result !== null
      ? (payload.last_result as Record<string, unknown>)
      : null;
  let lastResult: JmrAutoExecuteState['lastResult'] = null;
  if (lastResultRaw !== null) {
    const skipped = Array.isArray(lastResultRaw.skipped)
      ? lastResultRaw.skipped.filter(
          (item): item is { id: string; rule: string; code: string } =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as Record<string, unknown>).id === 'string',
        )
      : [];
    lastResult = {
      attempted:
        typeof lastResultRaw.attempted === 'number'
          ? lastResultRaw.attempted
          : undefined,
      approved:
        typeof lastResultRaw.approved === 'number'
          ? lastResultRaw.approved
          : undefined,
      approvedIds: Array.isArray(lastResultRaw.approved_ids)
        ? lastResultRaw.approved_ids.filter(
            (item): item is string => typeof item === 'string',
          )
        : [],
      skipped,
    };
  }

  return {
    enabled: payload.enabled === true,
    rules: rawRules.filter(isRule),
    acknowledgedAt: asStringOrNull(payload.acknowledged_at),
    updatedAt: asStringOrNull(payload.updated_at),
    lastRunAt: asStringOrNull(payload.last_run_at),
    lastResult,
    maxBatch:
      typeof payload.max_batch === 'number' && payload.max_batch > 0
        ? payload.max_batch
        : 20,
    availableRules: availableRaw.filter(isRule),
    ruleRisk,
    riskNotice:
      typeof payload.risk_notice === 'string' ? payload.risk_notice : '',
  };
}

export function mapAutoRunResult(
  payload: Record<string, unknown>,
): JmrAutoRunResult {
  const skipped = Array.isArray(payload.skipped)
    ? payload.skipped.filter(
        (item): item is { id: string; rule: string; code: string } =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).id === 'string',
      )
    : [];
  return {
    ran: payload.ran === true,
    attempted: typeof payload.attempted === 'number' ? payload.attempted : 0,
    approved: typeof payload.approved === 'number' ? payload.approved : 0,
    skipped,
    message: typeof payload.message === 'string' ? payload.message : '',
  };
}

/** 规则的中文名，用于界面展示。 */
export const RULE_LABELS: Readonly<Record<JmrAutoRule, string>> = {
  SUMMARY: '摘要整理',
  STATUS_CHANGE: '状态变更',
  CONFLICT: '冲突取值',
  MERGE: '合并记忆',
};

export const ALL_AUTO_RULES = ALL_RULES;
