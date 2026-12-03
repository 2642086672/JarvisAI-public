import type { MemoryCategory } from '@/types/memory';

export type MemoryCategoryOption = {
  value: MemoryCategory;
  label: string;
};

export const MEMORY_CATEGORIES: readonly MemoryCategoryOption[] = [
  { value: 'profile', label: '个人信息' },
  { value: 'work', label: '工作' },
  { value: 'preference', label: '偏好' },
  { value: 'project', label: '项目' },
  { value: 'other', label: '其他' },
];

export function memoryCategoryLabel(category: MemoryCategory): string {
  return (
    MEMORY_CATEGORIES.find((item) => item.value === category)?.label ?? '其他'
  );
}
