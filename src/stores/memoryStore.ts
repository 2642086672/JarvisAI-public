import { create } from 'zustand';
import { createDemoMemories } from '@/constants/demo';
import type { MemoryDraft, MemoryEntry } from '@/types/memory';
import type { Id } from '@/types/jarvis-contracts';
import { createId } from '@/utils/id';

type MemoryState = {
  /** 仅内存状态，重启后恢复演示种子数据。P5 接入 SQLite 后替换。 */
  memories: MemoryEntry[];
  addMemory: (draft: MemoryDraft) => MemoryEntry | null;
  updateMemory: (id: Id, draft: MemoryDraft) => boolean;
  deleteMemory: (id: Id) => boolean;
  reset: () => void;
};

export const useMemoryStore = create<MemoryState>((set, get) => ({
  memories: createDemoMemories(),

  addMemory: (draft) => {
    const content = draft.content.trim();
    if (content.length === 0) {
      return null;
    }

    const now = Date.now();
    const memory: MemoryEntry = {
      id: createId('mem'),
      content,
      category: draft.category,
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({ memories: [memory, ...state.memories] }));
    return memory;
  },

  updateMemory: (id, draft) => {
    const content = draft.content.trim();
    if (content.length === 0) {
      return false;
    }

    const existing = get().memories.some((memory) => memory.id === id);
    if (!existing) {
      return false;
    }

    set((state) => ({
      memories: state.memories.map((memory) =>
        memory.id === id
          ? {
              ...memory,
              content,
              category: draft.category,
              updatedAt: Date.now(),
            }
          : memory,
      ),
    }));
    return true;
  },

  deleteMemory: (id) => {
    const existing = get().memories.some((memory) => memory.id === id);
    if (!existing) {
      return false;
    }

    set((state) => ({
      memories: state.memories.filter((memory) => memory.id !== id),
    }));
    return true;
  },

  reset: () => set({ memories: createDemoMemories() }),
}));
