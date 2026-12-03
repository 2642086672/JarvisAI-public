import type { EpochMs, Id } from '@/types/jarvis-contracts';

export type MemoryCategory =
  | 'profile'
  | 'work'
  | 'preference'
  | 'project'
  | 'other';

/**
 * T1.3 的内存记忆模型。分类使用用户可理解的中文标签，
 * P5 接入长期记忆引擎时再映射到 MemoryType 与记忆表。
 */
export interface MemoryEntry {
  id: Id;
  content: string;
  category: MemoryCategory;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface MemoryDraft {
  content: string;
  category: MemoryCategory;
}
