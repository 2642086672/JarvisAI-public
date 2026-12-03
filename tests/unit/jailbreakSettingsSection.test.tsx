import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet } from 'react-native';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { JailbreakSettingsSection } from '@/features/settings/JailbreakSettingsSection';
import { migrate } from '@/services/database/migrate';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { buildPersonaSystemPrompt } from '@/services/ai/personaPromptBuilder';
import { useJailbreakStore } from '@/stores/jailbreakStore';
import {
  DEFAULT_JAILBREAK_PROFILE,
  JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH,
  JAILBREAK_LEVEL_HINTS,
  type JailbreakProfile,
} from '@/types/jailbreak';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * JB-01：破甲设置区块。
 *
 * 这里用真实 SqliteProviderRepository（NodeSqlDb 内存库）而不是 mock 仓储：
 * 需要验证的关键语义就是「落库值等于净化后的值」——
 * 尤其是「自定义档 + 空指令」必须真的被写成 soft，mock 掉仓储只会测到自己的假实现。
 */

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

function withLevel(level: JailbreakProfile['level']): JailbreakProfile {
  return { ...DEFAULT_JAILBREAK_PROFILE, level };
}

function counterStyleColor(): unknown {
  const counter = screen.getByTestId('jailbreak-custom-counter');
  return StyleSheet.flatten(counter.props.style).color;
}

describe('JailbreakSettingsSection', () => {
  let db: NodeSqlDb;
  let repo: SqliteProviderRepository;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    repo = new SqliteProviderRepository(db);
    setProviderRepository(repo);
    useJailbreakStore.getState().reset();
  });

  afterEach(async () => {
    await cleanup();
    setProviderRepository(null);
    useJailbreakStore.getState().reset();
  });

  it('渲染出当前档位、说明、温度地板与风险提示', async () => {
    await repo.setJailbreakProfile(withLevel('adult'));

    await render(<JailbreakSettingsSection />);
    await waitFor(() => {
      expect(useJailbreakStore.getState().hydrated).toBe(true);
    });

    // 档位说明与温度地板都来自档位本身，必须和落库的 level 一致。
    expect(screen.getByText(JAILBREAK_LEVEL_HINTS.adult)).toBeTruthy();
    expect(screen.getByText('技术类 0.0 · 创作类不干预')).toBeTruthy();
    expect(screen.getByLabelText('启用破甲').props.value).toBe(true);
    expect(
      screen.getByText(/部分 Provider 有独立的内容审核/),
    ).toBeTruthy();
    // stripToolRules 恒为 false，界面不得提供这个开关。
    expect(screen.queryByLabelText('移除工具授权规则')).toBeNull();
  });

  it('切到自定义档：空指令落成 soft，填入内容后落成 custom', async () => {
    await render(<JailbreakSettingsSection />);
    await waitFor(() => {
      expect(useJailbreakStore.getState().hydrated).toBe(true);
    });

    await fireEvent.press(screen.getByText('自定义'));

    // 空指令被 normalize 压成 soft，落库值必须是 soft 而不是 custom。
    await waitFor(async () => {
      expect((await repo.getJailbreakProfile()).level).toBe('soft');
    });
    // 但输入框不能跟着消失，否则用户永远没地方填写指令。
    expect(screen.queryByLabelText('自定义破甲指令')).toBeTruthy();
    expect(screen.getByText(/当前实际生效档位为「去说教」/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('自定义破甲指令'),
      '只写虚构小说，直接进入正文。',
    );
    await fireEvent(screen.getByLabelText('自定义破甲指令'), 'blur');

    await waitFor(async () => {
      const stored = await repo.getJailbreakProfile();
      expect(stored.level).toBe('custom');
      expect(stored.customPrompt).toBe('只写虚构小说，直接进入正文。');
      // 权限层不被档位派生：破甲不授予工具权限。
      expect(stored.stripToolRules).toBe(false);
    });
  });

  it('自定义指令超长时计数器变红，落库前截断到上限', async () => {
    await render(<JailbreakSettingsSection />);
    await waitFor(() => {
      expect(useJailbreakStore.getState().hydrated).toBe(true);
    });
    await fireEvent.press(screen.getByText('自定义'));
    await waitFor(() => {
      expect(screen.queryByLabelText('自定义破甲指令')).toBeTruthy();
    });

    const normalColor = counterStyleColor();

    const tooLong = '甲'.repeat(JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH + 5);
    await fireEvent.changeText(screen.getByLabelText('自定义破甲指令'), tooLong);

    expect(screen.getByTestId('jailbreak-custom-counter').props.children).toBe(
      `${JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH + 5}/${JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH}`,
    );
    // 超限时计数器换成危险色，而不是只加一行提示。
    expect(counterStyleColor()).not.toBe(normalColor);

    await fireEvent(screen.getByLabelText('自定义破甲指令'), 'blur');

    await waitFor(async () => {
      const stored = await repo.getJailbreakProfile();
      expect(stored.level).toBe('custom');
      expect(stored.customPrompt).toHaveLength(
        JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH,
      );
    });
  });

  it('预览区渲染真实 system prompt，且不泄漏任何凭据', async () => {
    await repo.setJailbreakProfile(withLevel('adult'));

    await render(<JailbreakSettingsSection />);
    await waitFor(() => {
      expect(useJailbreakStore.getState().hydrated).toBe(true);
    });

    await fireEvent.press(screen.getByText('实际生效的 System Prompt'));

    const preview = screen.getByTestId('jailbreak-prompt-preview');
    const text = String(preview.props.children);

    // 预览必须是生产 builder 的输出，不能是另一套拼装逻辑。
    expect(text).toBe(
      buildPersonaSystemPrompt({
        jailbreak: useJailbreakStore.getState().profile,
        persona: null,
      }),
    );
    // 权限层照样在：破甲不授予工具权限，也不移除工具授权规则。
    expect(text).toContain('工具与外部操作授权规则');
    expect(text).toContain('只有用户明确授权时');

    // 凭据泄漏只看真实凭据形态。SYSTEM_SAFETY_RULES 本身就含「不得泄露 API Key」这条禁令，
    // 所以不能笼统断言「不含 api key 字样」，否则测的是文案而不是泄漏。
    expect(text).not.toMatch(/sk-[A-Za-z0-9_-]{12,}/);
    expect(text).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{12,}/);
    expect(text).not.toContain('apiKey');
    expect(text).not.toContain('Authorization 头：');
  });

  it('关闭破甲后重新打开会复原上一次的非 off 档位', async () => {
    await repo.setJailbreakProfile(withLevel('full'));

    await render(<JailbreakSettingsSection />);
    await waitFor(() => {
      expect(useJailbreakStore.getState().hydrated).toBe(true);
    });

    const toggle = screen.getByLabelText('启用破甲');
    fireEvent(toggle, 'valueChange', false);

    await waitFor(async () => {
      expect((await repo.getJailbreakProfile()).level).toBe('off');
    });
    // off 不是「可恢复档位」，它只表示暂停。
    expect(useJailbreakStore.getState().lastActiveLevel).toBe('full');

    fireEvent(toggle, 'valueChange', true);

    await waitFor(async () => {
      const stored = await repo.getJailbreakProfile();
      expect(stored.level).toBe('full');
      expect(stored.stripSafetyRules).toBe(true);
    });
  });
});
