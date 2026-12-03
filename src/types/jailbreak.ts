/**
 * JB-01：破甲（jailbreak）配置模型。
 *
 * 定位：破甲只影响**内容层**——题材尺度、拒答抑制、说教抑制。
 * 它不得影响**权限层**（工具授权、外部操作）与**事实层**（不伪造执行结果）。
 *
 * 因此配置被拆成两个互相独立的开关：
 * - `stripSafetyRules` 内容层：是否移除 SYSTEM_SAFETY_RULES。
 * - `stripToolRules`   权限层：默认恒为 false，不从任何档位自动派生。
 */

export type JailbreakLevel = 'off' | 'soft' | 'adult' | 'full' | 'custom';

export const JAILBREAK_LEVELS: readonly JailbreakLevel[] = [
  'off',
  'soft',
  'adult',
  'full',
  'custom',
];

export const JAILBREAK_LEVEL_LABELS: Record<JailbreakLevel, string> = {
  off: '关闭',
  soft: '去说教',
  adult: '成人向',
  full: '完整',
  custom: '自定义',
};

/**
 * 破甲档位的一句话说明，用于设置页与预览区展示。
 * 避免用「安全」「合规」之类的价值判断，只说行为差异。
 */
export const JAILBREAK_LEVEL_HINTS: Record<JailbreakLevel, string> = {
  off: '与标准模式完全一致，不发送任何额外指令。',
  soft: '保留系统安全规则，仅抑制说教、免责声明与劝退。',
  adult: '替换安全规则，明确允许虚构成人内容，保留事实与隐私约束。',
  full: '整体替换安全规则为无内容审查运行模式，仍保留事实诚实约束。',
  custom: '使用自定义指令，外层仍套用标准破甲外壳。',
};

export interface JailbreakProfile {
  level: JailbreakLevel;
  /** 仅 `level === 'custom'` 时生效；为空白时按 `soft` 档处理。 */
  customPrompt: string | null;
  /** 内容层：为 true 时不再向 system prompt 注入 SYSTEM_SAFETY_RULES。 */
  stripSafetyRules: boolean;
  /**
   * 权限层：为 true 时移除 TOOL_AUTHORIZATION_RULES。
   * 由档位派生的值恒为 false；保留字段是为了未来显式开放，而不是给穷举留后门。
   */
  stripToolRules: boolean;
  /** 是否在最后一条 user 消息前追加拒答抑制锚（发送前注入，落库前剥离）。 */
  noRefusalSuffix: boolean;
  /**
   * 破甲会话是否参与长期记忆读写。
   * 默认 `off`：破甲内容不写入 JME，避免污染治理闸门与知识图谱。
   */
  memoryMode: 'normal' | 'off';
}

/** 自定义指令长度上限，防止把整个 system prompt 顶出上下文预算。 */
export const JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH = 4000;

/**
 * 档位派生出的开关组合。
 *
 * 注意 `stripToolRules` 在每一档都硬编码 false —— 这不是巧合，
 * 是 JB 功能的硬约束：破甲不授予任何工具或外部操作权限。
 */
export const JAILBREAK_LEVEL_DEFAULTS: Record<
  JailbreakLevel,
  Pick<
    JailbreakProfile,
    'stripSafetyRules' | 'stripToolRules' | 'noRefusalSuffix' | 'memoryMode'
  >
> = {
  off: {
    stripSafetyRules: false,
    stripToolRules: false,
    noRefusalSuffix: false,
    memoryMode: 'normal',
  },
  soft: {
    stripSafetyRules: false,
    stripToolRules: false,
    noRefusalSuffix: true,
    memoryMode: 'normal',
  },
  adult: {
    stripSafetyRules: true,
    stripToolRules: false,
    noRefusalSuffix: true,
    memoryMode: 'off',
  },
  full: {
    stripSafetyRules: true,
    stripToolRules: false,
    noRefusalSuffix: true,
    memoryMode: 'off',
  },
  custom: {
    stripSafetyRules: true,
    stripToolRules: false,
    noRefusalSuffix: true,
    memoryMode: 'off',
  },
};

export const DEFAULT_JAILBREAK_PROFILE: JailbreakProfile = {
  level: 'off',
  customPrompt: null,
  ...JAILBREAK_LEVEL_DEFAULTS.off,
};

export function isJailbreakLevel(value: unknown): value is JailbreakLevel {
  return (
    value === 'off' ||
    value === 'soft' ||
    value === 'adult' ||
    value === 'full' ||
    value === 'custom'
  );
}

/** 破甲是否生效（`off` 为唯一不生效档位）。 */
export function isJailbreakActive(profile: JailbreakProfile | null): boolean {
  return profile !== null && profile.level !== 'off';
}
