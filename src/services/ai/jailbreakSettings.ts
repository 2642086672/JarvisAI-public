/**
 * JB-01：破甲配置的持久化与净化。
 *
 * - 配置写在既有 `app_settings`（键 `ai.jailbreak`，value_type = 'json'），不新增表。
 * - 本模块只依赖一个最小读写契约，不直接引用 ProviderRepository：
 *   P3 阶段由该仓储实现同名方法后直接注入即可，P0/P1 也能独立编译与测试。
 * - 所有外部输入都要过 `normalizeJailbreakProfile`：脏数据一律回落 `off`。
 */

import {
  DEFAULT_JAILBREAK_PROFILE,
  JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH,
  JAILBREAK_LEVEL_DEFAULTS,
  isJailbreakLevel,
  type JailbreakProfile,
} from '@/types/jailbreak';

export const JAILBREAK_SETTINGS_KEY = 'ai.jailbreak';

/** 只读能力：任何能返回未知 JSON 的实现都可以注入。 */
export interface JailbreakProfileReadable {
  getJailbreakProfile(): Promise<unknown>;
}

/** 只写能力。 */
export interface JailbreakProfileWritable {
  setJailbreakProfile(profile: JailbreakProfile): Promise<void>;
}

export { DEFAULT_JAILBREAK_PROFILE };

function normalizeCustomPrompt(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH);
}

/**
 * 把任意持久化 / 用户输入规范化成合法 profile。
 *
 * 关键行为：
 * - 非法或缺失的 level → `off`（不是抛错，也不是猜一个档位）。
 * - `stripSafetyRules` / `noRefusalSuffix` / `memoryMode` 以档位派生值为准，
 *   避免出现「level 是 off 但 stripSafetyRules 是 true」这种自相矛盾的状态。
 * - `stripToolRules` 恒为 false：破甲不授予工具权限，这条不接受外部覆盖。
 */
export function normalizeJailbreakProfile(value: unknown): JailbreakProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_JAILBREAK_PROFILE };
  }
  const row = value as Record<string, unknown>;
  const rawLevel = isJailbreakLevel(row.level)
    ? row.level
    : DEFAULT_JAILBREAK_PROFILE.level;
  const customPrompt = normalizeCustomPrompt(row.customPrompt);
  // JB-01：custom 档没有任何实际指令时归一为 soft。
  // 否则「空自定义」会因为 stripSafetyRules 而比 soft 更宽松 ——
  // 用户什么都没写却拿到了更大的放行，属于意外提权。
  const level = rawLevel === 'custom' && customPrompt === null ? 'soft' : rawLevel;
  const defaults = JAILBREAK_LEVEL_DEFAULTS[level];
  // JB-01：memoryMode 是唯一允许用户覆盖语义的字段 ——
  // 「这次破甲要不要留痕」是用户的隐私选择，不该被档位偷偷决定。
  // 其余字段仍以档位派生为准，避免出现自相矛盾的组合。
  const memoryMode =
    row.memoryMode === 'normal' || row.memoryMode === 'off'
      ? row.memoryMode
      : defaults.memoryMode;
  return {
    level,
    customPrompt,
    stripSafetyRules: defaults.stripSafetyRules,
    stripToolRules: false,
    noRefusalSuffix: defaults.noRefusalSuffix,
    memoryMode,
  };
}

/** 切换档位时使用的构造器：保留自定义文本，其余字段按新档位派生。 */
/**
 * 切换档位。`memoryMode` 刻意不继承：切档意味着「换一套行为」，
 * 记忆开关应回到新档位的默认值，而不是把上一档的用户覆盖带过去。
 * 用户仍可以切完档再单独拨记忆开关。
 */
export function withJailbreakLevel(
  profile: JailbreakProfile,
  level: JailbreakProfile['level'],
): JailbreakProfile {
  return normalizeJailbreakProfile({
    level,
    customPrompt: profile.customPrompt,
  });
}

/** 只改记忆开关，其余字段原样保留。 */
export function withMemoryMode(
  profile: JailbreakProfile,
  memoryMode: JailbreakProfile['memoryMode'],
): JailbreakProfile {
  return normalizeJailbreakProfile({
    level: profile.level,
    customPrompt: profile.customPrompt,
    memoryMode,
  });
}

/** 破甲是否处于生效状态。 */
export function isJailbreakEnabled(profile: JailbreakProfile): boolean {
  return profile.level !== 'off';
}

/**
 * 读取配置。未配置、JSON 损坏、仓储异常——全部回落默认值（`off`），
 * 绝不因为设置读不出来而阻断聊天请求。
 */
export async function readJailbreakProfile(
  repository: JailbreakProfileReadable,
): Promise<JailbreakProfile> {
  try {
    const stored = await repository.getJailbreakProfile();
    return normalizeJailbreakProfile(stored);
  } catch {
    return { ...DEFAULT_JAILBREAK_PROFILE };
  }
}

/** 写入配置，写入前先净化，返回真正落库的值。 */
export async function writeJailbreakProfile(
  repository: JailbreakProfileWritable,
  profile: JailbreakProfile,
): Promise<JailbreakProfile> {
  const normalized = normalizeJailbreakProfile(profile);
  await repository.setJailbreakProfile(normalized);
  return normalized;
}
