import type { EpochMs, Id } from '@/types/jarvis-contracts';

/**
 * Persona（人格）运行期模型。
 *
 * Persona 与 Provider / Model / Conversation 完全分离：
 * - Provider 决定“用哪条 API 通道”；
 * - Model 决定“用哪个模型”；
 * - Persona 只决定助手的性格、表达方式与交互倾向；
 * - Conversation 仍是聊天记录与请求会话的边界。
 */

export type ProactivityLevel = 'low' | 'medium' | 'high';

export const PROACTIVITY_LEVELS: readonly ProactivityLevel[] = [
  'low',
  'medium',
  'high',
];

export interface Persona {
  id: Id;
  name: string;
  description: string;
  /** 可选图标（emoji 或短文本）；null 表示使用名称首字。 */
  avatar: string | null;
  /** 性格特点。 */
  personality: string;
  /** 说话风格。 */
  communicationStyle: string;
  proactivityLevel: ProactivityLevel;
  /** 对用户的默认称呼，例如“先生”。 */
  preferredSalutation: string;
  /** 用户自定义人格指令（仅影响表达与交互，不得覆盖安全规则）。 */
  customInstructions: string;
  isBuiltin: boolean;
  isDefault: boolean;
  isActive: boolean;
  createdAt: EpochMs;
  updatedAt: EpochMs;
  sortOrder: number;
}

/** 新建/编辑人格的可变字段。 */
export interface PersonaInput {
  name: string;
  description: string;
  avatar: string | null;
  personality: string;
  communicationStyle: string;
  proactivityLevel: ProactivityLevel;
  preferredSalutation: string;
  customInstructions: string;
}

export type NewPersonaInput = PersonaInput;

export interface PersonaUpdateInput extends PersonaInput {
  id: Id;
}

export const PROACTIVITY_LABELS: Record<ProactivityLevel, string> = {
  low: '克制',
  medium: '均衡',
  high: '主动',
};

/** 内置人格固定 ID：迁移与重复初始化依赖这些稳定值。 */
export const BUILTIN_PERSONA_IDS = {
  jarvis: 'persona_builtin_jarvis',
  technical: 'persona_builtin_technical',
  business: 'persona_builtin_business',
  companion: 'persona_builtin_companion',
  minimal: 'persona_builtin_minimal',
} as const;

export const DEFAULT_PERSONA_ID = BUILTIN_PERSONA_IDS.jarvis;
