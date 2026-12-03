import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { useMemoryStore } from '@/stores/memoryStore';

describe('memoryStore', () => {
  beforeEach(() => {
    useMemoryStore.getState().reset();
  });

  afterEach(() => {
    useMemoryStore.getState().reset();
  });

  it('creates a memory and trims its content', () => {
    const initialCount = useMemoryStore.getState().memories.length;
    const memory = useMemoryStore.getState().addMemory({
      content: '  我偏好简洁的界面  ',
      category: 'preference',
    });

    expect(memory).not.toBeNull();
    expect(useMemoryStore.getState().memories).toHaveLength(initialCount + 1);
    expect(useMemoryStore.getState().memories[0]?.content).toBe(
      '我偏好简洁的界面',
    );
    expect(useMemoryStore.getState().memories[0]?.category).toBe('preference');
  });

  it('rejects empty memory content', () => {
    const initialCount = useMemoryStore.getState().memories.length;
    const memory = useMemoryStore.getState().addMemory({
      content: '   ',
      category: 'other',
    });

    expect(memory).toBeNull();
    expect(useMemoryStore.getState().memories).toHaveLength(initialCount);
  });

  it('updates an existing memory', () => {
    const memory = useMemoryStore.getState().addMemory({
      content: '原内容',
      category: 'other',
    });
    expect(memory).not.toBeNull();
    if (memory === null) {
      return;
    }

    const updated = useMemoryStore.getState().updateMemory(memory.id, {
      content: '  新内容  ',
      category: 'work',
    });

    expect(updated).toBe(true);
    const stored = useMemoryStore
      .getState()
      .memories.find((item) => item.id === memory.id);
    expect(stored?.content).toBe('新内容');
    expect(stored?.category).toBe('work');
  });

  it('deletes a memory', () => {
    const memory = useMemoryStore.getState().addMemory({
      content: '待删除的记忆',
      category: 'project',
    });
    expect(memory).not.toBeNull();
    if (memory === null) {
      return;
    }
    const countWithMemory = useMemoryStore.getState().memories.length;

    expect(useMemoryStore.getState().deleteMemory(memory.id)).toBe(true);
    expect(useMemoryStore.getState().memories).toHaveLength(
      countWithMemory - 1,
    );
    expect(
      useMemoryStore
        .getState()
        .memories.some((item) => item.id === memory.id),
    ).toBe(false);
    expect(useMemoryStore.getState().deleteMemory(memory.id)).toBe(false);
  });
});
