import { create } from 'zustand';
import {
  DEFAULT_JAILBREAK_PROFILE,
  type JailbreakLevel,
  type JailbreakProfile,
} from '@/types/jailbreak';
import {
  normalizeJailbreakProfile,
  readJailbreakProfile,
  withJailbreakLevel,
  writeJailbreakProfile,
} from '@/services/ai/jailbreakSettings';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import { logger } from '@/utils/logger';

/**
 * JB-01：破甲配置的 UI 状态。
 *
 * 持久化走既有的 app_settings（键 ai.jailbreak），不新增表，也不需要新的仓储方法。
 * 三条约定和 settingsStore 保持一致：
 * - hydrate 失败一律回落默认值（off），设置读不出来不能阻断聊天；
 * - 写库失败只记脱敏日志，不回滚用户已经做出的选择；
 * - 写库成功后用 writeJailbreakProfile 的**返回值**刷新内存，因为入参可能被净化。
 */

/** 非 off 档位。开关要记住的「上一次」只有这个类型，天然不会把 off 记成恢复目标。 */
export type ActiveJailbreakLevel = Exclude<JailbreakLevel, 'off'>;

type JailbreakState = {
  profile: JailbreakProfile;
  hydrated: boolean;
  /**
   * 内存里的「上一次非 off 档位」，不落库。
   *
   * 关闭破甲后重新打开时用它复原，避免把用户的档位选择抹成默认值。
   * 不持久化的原因：它只是一次会话内的撤销点，跨启动应该以落库的 profile 为准，
   * 否则「上次用完整档」会在下次冷启动后自动把破甲打开。
   */
  lastActiveLevel: ActiveJailbreakLevel;
  hydrate: () => Promise<void>;
  update: (next: JailbreakProfile) => Promise<void>;
  setLevel: (level: JailbreakLevel) => Promise<void>;
  setCustomPrompt: (text: string) => Promise<void>;
  reset: () => void;
};

export const useJailbreakStore = create<JailbreakState>((set, get) => {
  /** 落库结果回到内存；只有非 off 档位才会刷新「上一次」记忆点。 */
  const applyProfile = (profile: JailbreakProfile): void => {
    const next: Partial<JailbreakState> = { profile };
    if (profile.level !== 'off') {
      next.lastActiveLevel = profile.level;
    }
    set(next);
  };

  return {
    profile: { ...DEFAULT_JAILBREAK_PROFILE },
    hydrated: false,
    lastActiveLevel: 'soft',

    hydrate: async () => {
      // 重复挂载（设置页 + 破甲页来回切）不应该反复读库，
      // 否则会把用户刚改完、还没落盘完的档位覆盖成旧值。
      if (get().hydrated) {
        return;
      }
      try {
        const repository =
          getProviderRepository() ?? (await initializeProviderRepository());
        const stored = await readJailbreakProfile(repository);
        applyProfile(stored);
      } catch (error) {
        logger.warn('Jailbreak profile hydrate failed; using defaults', {
          message: error instanceof Error ? error.name : 'unknown',
        });
        set({ profile: { ...DEFAULT_JAILBREAK_PROFILE } });
      } finally {
        set({ hydrated: true });
      }
    },

    update: async (next) => {
      // 先算出净化结果留作兜底：normalize 会把「custom + 空指令」压成 soft，
      // 也会把 stripToolRules 强制为 false，这些都必须体现在界面上。
      const normalized = normalizeJailbreakProfile(next);
      try {
        const repository =
          getProviderRepository() ?? (await initializeProviderRepository());
        const persisted = await writeJailbreakProfile(repository, next);
        applyProfile(persisted);
      } catch (error) {
        // 写库失败不回滚：用户在界面上已经看到了新的档位，
        // 让它自己跳回去比假装没保存更糟；抛错交给调用方更会打断输入。
        logger.warn('Jailbreak profile persist failed; kept in memory only', {
          message: error instanceof Error ? error.name : 'unknown',
        });
        applyProfile(normalized);
      }
    },

    setLevel: async (level) => {
      await get().update(withJailbreakLevel(get().profile, level));
    },

    setCustomPrompt: async (text) => {
      const profile = get().profile;
      const trimmed = text.trim();
      // JB-01：档位与自定义指令是同一件事的两面。
      // 「自定义」档在没有指令时会被净化成 soft，此时输入框若跟着消失就形成死路：
      // 用户点了自定义、却永远没有地方填指令。所以输入了非空内容就同时把档位抬回 custom，
      // 清空则原样提交、由 normalize 回落为 soft（不会发出空壳指令）。
      await get().update({
        ...profile,
        level: trimmed.length === 0 ? profile.level : 'custom',
        customPrompt: text,
      });
    },

    reset: () => {
      set({
        profile: { ...DEFAULT_JAILBREAK_PROFILE },
        hydrated: false,
        lastActiveLevel: 'soft',
      });
    },
  };
});
