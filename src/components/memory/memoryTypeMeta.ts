import type { SymbolName } from '@/components/ui/EmptyState';
import type { IconTone } from '@/components/ui/IconBadge';
import type { JmeMemoryType } from '@/types/jme';

/** JME 真实记忆类型的中文标签；分类 Tab 与卡片共用同一份映射。 */
export const TYPE_LABELS: Record<JmeMemoryType, string> = {
  PROFILE: '个人信息',
  SEMANTIC: '知识',
  EPISODIC: '经历',
  PROJECT: '项目',
  WORKING: '工作',
  REFLECTION: '反思',
};

/** 每种记忆类型对应的图标徽章色调。 */
export const TYPE_TONES: Record<JmeMemoryType, IconTone> = {
  PROFILE: 'blue',
  SEMANTIC: 'purple',
  EPISODIC: 'green',
  PROJECT: 'orange',
  WORKING: 'teal',
  REFLECTION: 'purple',
};

/** 每种记忆类型对应的单色 SF Symbol。 */
export const TYPE_ICONS: Record<JmeMemoryType, SymbolName> = {
  PROFILE: 'person.fill',
  SEMANTIC: 'book.fill',
  EPISODIC: 'clock.fill',
  PROJECT: 'folder.fill',
  WORKING: 'briefcase.fill',
  REFLECTION: 'sparkles',
};