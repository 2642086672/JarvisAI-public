import type { PcBridgeConnectionState, PcBridgeRunStatus } from '@/types/bridge';

export const RUN_STATUS_LABEL: Record<PcBridgeRunStatus, string> = {
  queued: '排队中',
  running: '运行中',
  awaiting_approval: '等待审批',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export const CONNECTION_LABEL: Record<PcBridgeConnectionState, string> = {
  unknown: '未检测',
  not_configured: '未配置',
  online: '在线',
  unauthorized: '鉴权失败',
  unreachable: '无法连接',
};

/** 一句话截断，用于卡片摘要与二次确认文案。 */
export function summarizeText(value: string, maxChars: number): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();
  return singleLine.length > maxChars
    ? `${singleLine.slice(0, maxChars)}…`
    : singleLine;
}

export const CONTINUE_PROMPT_SUMMARY_CHARS = 120;
export const LOG_WINDOW_LINES = 60;
export const RECENT_RUN_LIMIT = 5;
