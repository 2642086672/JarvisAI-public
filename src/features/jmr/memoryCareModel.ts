import type { JmeGovernanceSummary } from '@/types/jme';
import type {
  JmrConflictClass,
  JmrProposal,
  JmrProposalRule,
  JmrProposalStatus,
} from '@/types/jmr';
import type { JmrPhase } from '@/stores/jmrStore';

/**
 * 智能记忆整理中心的纯展示模型（JARVIS-NEXT-01-A）。
 *
 * 这里只做“真实数据 → 用户语言”的映射，不产生任何数字：
 * 没有服务端计数时保持 null，由界面显示“暂无记录”或“未提供”。
 */

export type CareTone = 'ok' | 'info' | 'warn' | 'danger';

export interface CareCounts {
  activeMemories: number | null;
  autoSaved: number | null;
  merged: number | null;
  sensitivePending: number | null;
  pendingConflicts: number | null;
  recentAutoSaved: number | null;
  recentAutoUpdated: number | null;
  recentAutoMerged: number | null;
  recentAutoExpired: number | null;
  lastGovernanceAt: string | null;
}

export function buildCareCounts(
  governance: JmeGovernanceSummary | null,
): CareCounts {
  if (governance === null) {
    return {
      activeMemories: null,
      autoSaved: null,
      merged: null,
      sensitivePending: null,
      pendingConflicts: null,
      recentAutoSaved: null,
      recentAutoUpdated: null,
      recentAutoMerged: null,
      recentAutoExpired: null,
      lastGovernanceAt: null,
    };
  }
  const events = governance.recent_events;
  const countActions = (predicate: (event: (typeof events)[number]) => boolean) =>
    events.filter(predicate).length;
  return {
    activeMemories: governance.active,
    autoSaved: governance.auto_written,
    merged: governance.merged,
    sensitivePending: governance.pending_sensitive,
    pendingConflicts: governance.pending_conflicts,
    recentAutoSaved: countActions(
      (event) =>
        event.action === 'CREATE' && event.engine === 'auto-memory',
    ),
    recentAutoUpdated: countActions((event) => event.action === 'AUTO_UPDATE'),
    recentAutoMerged: countActions(
      (event) => event.action === 'AUTO_MERGE_CONFIRM',
    ),
    recentAutoExpired: countActions((event) => event.action === 'AUTO_EXPIRE'),
    lastGovernanceAt:
      events.find((event) => event.created_at.length > 0)?.created_at ?? null,
  };
}

export interface CareMaintenanceRow {
  key: string;
  label: string;
  value: string;
  detail: string;
  tone: CareTone;
}

export interface MaintenanceInput {
  jmeEnabled: boolean;
  governance: JmeGovernanceSummary | null;
  jmrPhase: JmrPhase;
  jmrConnected: boolean;
  jmrAutomaticExecutionAuthorized: boolean | null;
  jmrBreakerTripped: boolean | null;
  jmrSchemaInstalled: boolean | null;
  counts: CareCounts;
}

export function buildMaintenanceRows(
  input: MaintenanceInput,
): CareMaintenanceRow[] {
  const {
    jmeEnabled,
    governance,
    counts,
    jmrPhase,
    jmrConnected,
    jmrAutomaticExecutionAuthorized,
    jmrBreakerTripped,
    jmrSchemaInstalled,
  } = input;
  const connected = jmeEnabled && governance !== null;
  const recent = '（最近 10 条治理记录）';

  const autoSave: CareMaintenanceRow = connected
    ? {
        key: 'auto-save',
        label: '普通记忆自动保存',
        value: '已启用',
        detail:
          counts.autoSaved !== null && counts.autoSaved > 0
            ? `累计 ${counts.autoSaved} 条由对话自动保存，无需逐条审核。`
            : '已启用，目前还没有自动保存的记忆。',
        tone: 'ok',
      }
    : {
        key: 'auto-save',
        label: '普通记忆自动保存',
        value: jmeEnabled ? '读取失败' : '未启用',
        detail: jmeEnabled
          ? '无法读取 JME 治理概览，暂时不能确认维护状态。'
          : '在设置中启用 JME 后，普通事实会自动保存。',
        tone: 'warn',
      };

  const dedupe: CareMaintenanceRow = connected
    ? {
        key: 'dedupe',
        label: '重复记忆识别',
        value: '已启用',
        detail: '重复内容会被跳过，不会写入第二条。',
        tone: 'ok',
      }
    : {
        key: 'dedupe',
        label: '重复记忆识别',
        value: '待连接',
        detail: '需要连接 JME 后才能识别重复内容。',
        tone: 'info',
      };

  const update: CareMaintenanceRow = connected
    ? {
        key: 'update',
        label: '明确修改自动更新',
        value: '已启用',
        detail:
          counts.recentAutoUpdated !== null && counts.recentAutoUpdated > 0
            ? `最近记录中 ${counts.recentAutoUpdated} 次明确更新${recent}。`
            : `最近记录中没有自动更新${recent}。`,
        tone: 'ok',
      }
    : {
        key: 'update',
        label: '明确修改自动更新',
        value: '待连接',
        detail: '需要连接 JME 后才能自动更新明确修改。',
        tone: 'info',
      };

  const sensitive: CareMaintenanceRow = connected
    ? {
        key: 'sensitive',
        label: '敏感信息保护',
        value:
          counts.sensitivePending !== null && counts.sensitivePending > 0
            ? `已保护 ${counts.sensitivePending} 条`
            : '已启用',
        detail:
          counts.sensitivePending !== null && counts.sensitivePending > 0
            ? '敏感信息没有自动写入权威记忆，当前版本不提供应用内授权。'
            : '敏感信息不会自动写入权威记忆。',
        tone:
          counts.sensitivePending !== null && counts.sensitivePending > 0
            ? 'warn'
            : 'ok',
      }
    : {
        key: 'sensitive',
        label: '敏感信息保护',
        value: '待连接',
        detail: '无法读取敏感信息保护状态。',
        tone: 'info',
      };

  const jmrTone: CareTone =
    jmrAutomaticExecutionAuthorized === true
      ? 'danger'
      : jmrConnected
        ? jmrBreakerTripped === true
          ? 'danger'
          : jmrSchemaInstalled === false
            ? 'warn'
            : 'ok'
        : 'warn';
  const jmrValue = jmrConnected
    ? jmrAutomaticExecutionAuthorized === true
      ? '自动执行已授权'
      : '已连接'
    : phaseLabel(jmrPhase);
  const jmrDetail = jmrConnected
    ? jmrAutomaticExecutionAuthorized === true
      ? '自动执行不应在当前阶段开启，请立即检查后端开关。'
      : jmrSchemaInstalled === false
        ? '后端缺少 P1 任务表，暂时无法读取整理建议。'
        : 'JMR 只生成建议，自动执行保持关闭。'
    : '整理建议暂时不可用；已保存的记忆不受影响。';

  return [
    autoSave,
    dedupe,
    update,
    sensitive,
    {
      key: 'jmr',
      label: 'JMR 记忆反思',
      value: jmrValue,
      detail: jmrDetail,
      tone: jmrTone,
    },
  ];
}

export const PHASE_LABELS: Record<JmrPhase, string> = {
  idle: '未连接',
  loading: '连接中…',
  ready: '已连接',
  disabled: 'JME 未启用',
  missing_token: '缺少 Token',
  unauthorized: '鉴权失败',
  forbidden: '访问被拒绝',
  unavailable: '后端不可用',
  timeout: '请求超时',
  not_found: '资源不存在',
  conflict: '状态冲突',
  validation: '响应异常',
  failed: '读取失败',
};

export function phaseLabel(phase: JmrPhase): string {
  return PHASE_LABELS[phase] ?? '未知状态';
}

export const RULE_LABELS: Record<JmrProposalRule, string> = {
  MERGE: '可合并记忆',
  CONFLICT: '记忆差异',
  STATUS_CHANGE: '状态变化',
  SUMMARY: '记忆总结',
  CORRUPT: '数据异常',
};

export const STATUS_LABELS: Record<JmrProposalStatus, string> = {
  PENDING: '待确认',
  APPROVED: '已确认',
  REJECTED: '已忽略',
  VOID: '已失效',
  RESOLVED: '已处理',
};

export function ruleLabel(rule: JmrProposalRule | string): string {
  return RULE_LABELS[rule as JmrProposalRule] ?? '记忆建议';
}

export function statusLabel(status: JmrProposalStatus): string {
  return STATUS_LABELS[status] ?? status;
}

const CONFLICT_EXPLANATIONS: Record<JmrConflictClass, string> = {
  FACT_CONFLICT: '两条记忆对同一件事给出了不同说法。',
  TIME_UPDATE: '较新的记忆可能表示情况已经变化。',
  WORDING_DIFF: '两条记忆在说同一主题，但表述不完全一样。',
  INSUFFICIENT_INFO: '现有信息不足以判断两条记忆是否一致。',
};

export function proposalExplanation(proposal: JmrProposal): string {
  if (proposal.corrupt_reason !== null) {
    return '这条建议的数据不完整，系统不会据此改动任何记忆。';
  }
  if (proposal.rule === 'MERGE') {
    return '系统认为这些记忆表达同一件事，建议合并为一条；合并需要你确认。';
  }
  if (proposal.rule === 'SUMMARY') {
    return '系统根据现有记忆生成了一条总结建议，是否采纳由你决定。';
  }
  if (proposal.rule === 'STATUS_CHANGE') {
    return '系统发现一条记忆可能表示状态已经变化，但没有自动改写原记忆。';
  }
  if (proposal.conflict_class !== null) {
    return CONFLICT_EXPLANATIONS[proposal.conflict_class];
  }
  return '系统发现两条记忆可能不一致，但没有自动覆盖任何一条。';
}

export function proposalHeadline(proposal: JmrProposal): string {
  if (proposal.corrupt_reason !== null) {
    return '数据异常的记忆建议';
  }
  if (proposal.rule === 'MERGE') {
    return `可合并的 ${proposal.source_memory_ids.length} 条记忆`;
  }
  if (proposal.rule === 'SUMMARY') {
    return '一条记忆总结建议';
  }
  if (proposal.rule === 'STATUS_CHANGE') {
    return '可能已经变化的状态';
  }
  return `涉及 ${proposal.source_memory_ids.length} 条记忆的差异`;
}

export interface ApprovalCopy {
  approveLabel: string;
  approveImpact: string;
  confirmTitle: string;
  confirmBody: string;
  rejectLabel: string;
  rejectImpact: string;
  rejectConfirmTitle: string;
  rejectConfirmLabel: string;
}

export function approvalCopy(proposal: JmrProposal): ApprovalCopy {
  if (proposal.rule === 'MERGE') {
    return {
      approveLabel: '确认合并',
      approveImpact: '确认后由 JME 把来源记忆合并为一条，原记忆标记为已合并。',
      confirmTitle: '确认合并这些记忆？',
      confirmBody:
        '合并会创建一条新的权威记忆，并把来源记忆标记为已合并。该操作由 JME 正式服务执行并记录审计。',
      rejectLabel: '不合并',
      rejectImpact: '不合并；所有记忆保持原样。',
      rejectConfirmTitle: '不合并这些记忆？',
      rejectConfirmLabel: '确认不合并',
    };
  }
  if (proposal.rule === 'SUMMARY') {
    return {
      approveLabel: '采纳这条总结',
      approveImpact: '采纳后会写入一条新的反思记忆，来源记忆不受影响。',
      confirmTitle: '采纳这条总结？',
      confirmBody:
        '采纳会通过 JME 写入一条反思记忆，并保留来源关系与审计记录。',
      rejectLabel: '忽略这条总结',
      rejectImpact: '忽略后不写入任何记忆。',
      rejectConfirmTitle: '忽略这条总结？',
      rejectConfirmLabel: '确认忽略',
    };
  }
  return {
    approveLabel: '保留现状，结束检查',
    approveImpact: '只记录本次判断，不改写任何记忆内容。',
    confirmTitle: '结束本次检查？',
    confirmBody:
      '系统会记录“已了解这条差异”，两条记忆都保持原样。不会覆盖、合并或删除任何内容。',
    rejectLabel: '判断为误报，忽略',
    rejectImpact: '忽略这条建议，不改写任何记忆内容。',
    rejectConfirmTitle: '忽略这条建议？',
    rejectConfirmLabel: '确认忽略',
  };
}

export interface SnapshotMemory {
  memoryId: string | null;
  content: string | null;
  createdAt: string | null;
  status: string | null;
}

/** before_state_json / after_state_json 是服务端保存的 JSON 快照。 */
export function parseSnapshot(raw: string | null): SnapshotMemory | null {
  if (raw === null || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const content =
      typeof record.content === 'string' && record.content.length > 0
        ? record.content
        : null;
    if (content === null) {
      return null;
    }
    return {
      memoryId:
        typeof record.memory_id === 'string' && record.memory_id.length > 0
          ? record.memory_id
          : null,
      content,
      createdAt:
        typeof record.created_at === 'string' && record.created_at.length > 0
          ? record.created_at
          : null,
      status:
        typeof record.status === 'string' && record.status.length > 0
          ? record.status
          : null,
    };
  } catch {
    return null;
  }
}

export type CareHistoryState = 'done' | 'reviewed' | 'void';

export interface CareHistoryItem {
  key: string;
  state: CareHistoryState;
  title: string;
  detail: string;
  at: string;
  /** 治理事件的 at 是发生时间；提案的 at 是创建时间（服务端未公开处理时间）。 */
  timeLabel: '发生于' | '创建于';
}

export function buildCareHistory(
  governance: JmeGovernanceSummary | null,
  proposals: readonly JmrProposal[],
  limit = 8,
): CareHistoryItem[] {
  const items: CareHistoryItem[] = [];
  for (const event of governance?.recent_events ?? []) {
    if (event.action === 'AUTO_MERGE_SOURCE') {
      continue;
    }
    if (event.action === 'CREATE' && event.engine !== 'auto-memory') {
      continue;
    }
    const copy =
      event.action === 'CREATE'
        ? {
            title: '自动保存了一条记忆',
            detail: '来自对话中的普通事实，已通过 JME 写入。',
          }
        : event.action === 'AUTO_UPDATE'
          ? {
              title: '自动更新了一条记忆',
              detail: '用户明确表达了新的值，旧值已被替换。',
            }
          : event.action === 'AUTO_MERGE_CONFIRM'
            ? {
                title: '自动合并了一组重复记忆',
                detail: '等价记忆已收敛为一条，来源关系保留。',
              }
            : event.action === 'AUTO_EXPIRE'
              ? {
                  title: '归档了一条过期记忆',
                  detail: '该记忆自带的有效期已过，归档后仍可恢复。',
                }
              : null;
    if (copy !== null) {
      items.push({
        key: `gov-${event.action}-${event.memory_id}-${event.created_at}`,
        state: 'done',
        title: copy.title,
        detail: copy.detail,
        at: event.created_at,
        timeLabel: '发生于',
      });
    }
  }
  for (const proposal of proposals) {
    if (proposal.status === 'PENDING') {
      continue;
    }
    const copy =
      proposal.status === 'APPROVED' || proposal.status === 'RESOLVED'
        ? {
            state: 'reviewed' as const,
            title: '确认了一条记忆差异',
            detail: '判断已记录；权威记忆由 JME 按其规则维护。',
          }
        : proposal.status === 'REJECTED'
          ? {
              state: 'reviewed' as const,
              title: '忽略了一条记忆建议',
              detail: '建议已关闭，没有改写任何记忆。',
            }
          : {
              state: 'void' as const,
              title: '一条记忆建议已失效',
              detail: '来源发生变化或超过有效期，系统没有据此改动记忆。',
            };
    items.push({
      key: `jmr-${proposal.proposal_id}-${proposal.status}`,
      at: proposal.created_at ?? '',
      timeLabel: '创建于',
      ...copy,
    });
  }
  const timestamp = (value: string): number => {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
  };
  return items
    .sort((left, right) => timestamp(right.at) - timestamp(left.at))
    .slice(0, Math.max(0, limit));
}

export function relativeTime(
  value: string | null,
  nowMs: number = Date.now(),
): string {
  if (value === null || value.trim().length === 0) {
    return '暂无记录';
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return '时间未知';
  }
  const diff = nowMs - parsed;
  if (diff < 0) {
    return '刚刚';
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) {
    return '刚刚';
  }
  if (minutes < 60) {
    return `${minutes} 分钟前`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} 小时前`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days} 天前`;
  }
  const date = new Date(parsed);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDateTime(value: string | null): string {
  if (value === null || value.length === 0) {
    return '未提供';
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return value;
  }
  const date = new Date(parsed);
  const pad = (part: number) => (part < 10 ? `0${part}` : String(part));
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isExpired(value: string | null, nowMs = Date.now()): boolean {
  if (value === null) {
    return false;
  }
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed) && parsed <= nowMs;
}

/** 同类提案 ID 共享前缀，列表里只展示哈希尾段。 */
const JMR_ID_PREFIXES = [
  'jmr-CONFLICT-',
  'jmr-STATUS_CHANGE-',
  'jmr-SUMMARY-',
  'jmr-MERGE-',
  'jmr-CORRUPT-',
] as const;

export function shortProposalId(value: string): string {
  const prefix = JMR_ID_PREFIXES.find((item) => value.startsWith(item));
  if (prefix !== undefined) {
    const hash = value.slice(prefix.length);
    return hash.length > 10 ? `${hash.slice(0, 10)}…` : hash;
  }
  return value.length > 16 ? `${value.slice(0, 12)}…` : value;
}

export function shortMemoryId(value: string): string {
  return value.length > 8 ? value.slice(0, 8) : value;
}

export function formatConfidence(value: number | null): string {
  if (value === null) {
    return '未提供';
  }
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}
