/**
 * PC-BRIDGE-01：电脑工作台（移动端）类型契约。
 *
 * 只放类型与常量，不 import 运行期模块。字段名以 Bridge REST 契约
 * （docs/04-开发记录/PC-BRIDGE-01/PC-BRIDGE-01-CONTRACT.md）为准，
 * 移动端内部统一使用 camelCase。
 */

export type PcBridgeRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 需要轮询的运行状态（排队 / 运行中 / 等待审批）。 */
export const PC_BRIDGE_ACTIVE_STATUSES: readonly PcBridgeRunStatus[] = [
  'queued',
  'running',
  'awaiting_approval',
];

export const PC_BRIDGE_RUN_STATUSES: readonly PcBridgeRunStatus[] = [
  'queued',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'cancelled',
];

/** app_settings 键 pc_bridge.config 的 JSON 形状。令牌不在此结构内。 */
export interface PcBridgeConfig {
  baseUrl: string;
}

/** 连接状态：未配置 / 在线 / 鉴权失败 / 不可达。 */
export type PcBridgeConnectionState =
  | 'unknown'
  | 'not_configured'
  | 'online'
  | 'unauthorized'
  | 'unreachable';

export interface PcBridgeWorkspace {
  id: string;
  name: string;
  branch: string | null;
  dirtyCount: number;
  defaultAgent: string | null;
}

export interface PcBridgeEvent {
  type: string;
  timestamp: string | null;
  /** 面向界面的一行摘要；未知事件类型以原始 JSON 摘要保留。 */
  text: string;
}

export interface PcBridgeApproval {
  approvalId: string;
  summary: string;
}

export interface PcBridgeRun {
  id: string;
  workspaceId: string;
  status: PcBridgeRunStatus;
  prompt: string | null;
  sessionId: string | null;
  agent: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** 日志尾部（服务端最多 200 条）。 */
  events: readonly PcBridgeEvent[];
  pendingApproval: PcBridgeApproval | null;
}

export type PcBridgeApprovalDecision = 'approve' | 'reject';

export interface PcBridgeCreateRunInput {
  workspaceId: string;
  prompt: string;
  sessionId?: string | null;
  agent?: string | null;
}

export type PcBridgeErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'unsupported'
  | 'bad_request'
  | 'unreachable'
  | 'timeout'
  | 'server_error'
  | 'invalid_response';
