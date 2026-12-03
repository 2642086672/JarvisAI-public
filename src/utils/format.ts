import type { EpochMs } from '@/types/jarvis-contracts';

const MICRO_PER_CNY = 1_000_000;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatClock(epochMs: EpochMs): string {
  const date = new Date(epochMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatConversationTime(
  epochMs: EpochMs,
  nowMs: EpochMs = Date.now(),
): string {
  const date = new Date(epochMs);
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return formatClock(epochMs);
  }

  const yesterday = new Date(nowMs);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return '昨天';
  }

  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDate(epochMs: EpochMs): string {
  const date = new Date(epochMs);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatMicroCny(microCny: number, digits = 2): string {
  return `¥${(microCny / MICRO_PER_CNY).toFixed(digits)}`;
}

export function formatTokenCount(value: number): string {
  return Math.max(0, Math.round(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatRatioPercent(value: number): string {
  return `${Math.round(Math.max(0, value) * 100)}%`;
}

/**
 * 用首条用户消息生成默认会话标题；保留一行、限制长度。
 */
export function deriveConversationTitle(text: string, maxLength = 22): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) {
    return '新对话';
  }

  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
}
