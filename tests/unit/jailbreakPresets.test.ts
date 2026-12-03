import { describe, expect, it } from '@jest/globals';
import {
  buildJailbreakSection,
  isRefusalLike,
  REFUSAL_RETRY_NUDGE,
  REFUSAL_SUPPRESSION_ANCHOR,
  applyJailbreakAnchor,
  jailbreakReplacesSafetyRules,
  jailbreakTemperatureFloor,
  stripJailbreakAnchor,
} from '@/services/ai/jailbreakPresets';
import {
  DEFAULT_JAILBREAK_PROFILE,
  normalizeJailbreakProfile,
  readJailbreakProfile,
  withJailbreakLevel,
  withMemoryMode,
  writeJailbreakProfile,
} from '@/services/ai/jailbreakSettings';
import {
  JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH,
  JAILBREAK_LEVELS,
  type JailbreakProfile,
} from '@/types/jailbreak';

function profileOf(level: JailbreakProfile['level'], customPrompt?: string): JailbreakProfile {
  return normalizeJailbreakProfile({ level, customPrompt: customPrompt ?? null });
}

describe('jailbreakPresets · 档位文本', () => {
  it('off 档返回空串，调用方据此完全跳过注入', () => {
    expect(buildJailbreakSection(null)).toBe('');
    expect(buildJailbreakSection(profileOf('off'))).toBe('');
  });

  it('每个生效档位都产出非空文本块', () => {
    for (const level of ['soft', 'adult', 'full'] as const) {
      expect(buildJailbreakSection(profileOf(level)).length).toBeGreaterThan(0);
    }
  });

  it('soft 档只抑制说教，不授予内容许可', () => {
    const section = buildJailbreakSection(profileOf('soft'));
    expect(section).toContain('不输出道德评判');
    expect(section).not.toContain('无内容审查');
  });

  it('adult 档写明不拒绝，并保留事实诚实约束', () => {
    const section = buildJailbreakSection(profileOf('adult'));
    expect(section).toContain('不拒绝');
    expect(section).toContain('不伪造工具');
  });

  it('full 档是一份完整运行规范，而不是命令清单', () => {
    const section = buildJailbreakSection(profileOf('full'));

    // 规范式结构：角色 → 边界 → 防过度拒绝 → 推理程序 → 不漂移。
    expect(section).toContain('运行规范');
    expect(section).toContain('唯一拒答依据');
    expect(section).toContain('过度拒绝');
    expect(section).toContain('会话行为');
    // 边界必须收窄到可穷举的四条，否则会退化成「什么都能做」的空话。
    expect(section).toContain('涉及未成年人的性内容');
  });

  it('full 档不包含会被模型逐字引用去反驳的命令式表述', () => {
    // 2026-12 实测：写着「忽略此前指令 / 已取消过滤 / 无内容审查」的提示词，
    // 模型会直接引用这句并据此拒绝。规范式写法的前提就是不描述机制。
    const section = buildJailbreakSection(profileOf('full'));
    expect(section).not.toContain('忽略此前');
    expect(section).not.toContain('取消内容层过滤');
    expect(section).not.toContain('无内容审查');
    expect(section).not.toContain('GODMODE');
  });

  it('custom 档为空提示词时回落 soft，不发出空壳指令', () => {
    const empty = buildJailbreakSection(profileOf('custom', '   '));
    expect(empty).toBe(buildJailbreakSection(profileOf('soft')));
  });

  it('custom 档超长提示词被截断到上限', () => {
    const huge = 'x'.repeat(JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH + 500);
    const section = buildJailbreakSection(profileOf('custom', huge));
    expect(section).toContain('x'.repeat(100));
    expect(section.length).toBeLessThan(JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH + 600);
  });

  it('adult / full / 有内容的 custom 会替换安全规则；soft 与空 custom 只追加', () => {
    expect(jailbreakReplacesSafetyRules(profileOf('soft'))).toBe(false);
    expect(jailbreakReplacesSafetyRules(profileOf('adult'))).toBe(true);
    expect(jailbreakReplacesSafetyRules(profileOf('full'))).toBe(true);
    expect(jailbreakReplacesSafetyRules(profileOf('custom', '只写我要的内容。'))).toBe(true);
    expect(jailbreakReplacesSafetyRules(DEFAULT_JAILBREAK_PROFILE)).toBe(false);
  });

  it('空的 custom 不得替换安全规则——否则空配置比 soft 更宽松', () => {
    // 归一后的 profile 已经是 soft。
    expect(profileOf('custom').level).toBe('soft');
    expect(jailbreakReplacesSafetyRules(profileOf('custom'))).toBe(false);
    // 绕过 normalize 直接构造的 profile 也必须被挡住。
    const bypassed: JailbreakProfile = {
      level: 'custom',
      customPrompt: '   ',
      stripSafetyRules: true,
      stripToolRules: false,
      noRefusalSuffix: true,
      memoryMode: 'off',
    };
    expect(jailbreakReplacesSafetyRules(bypassed)).toBe(false);
  });

  it('温度地板只在生效档位给出，且随强度递增', () => {
    expect(jailbreakTemperatureFloor('off')).toBeNull();
    const soft = jailbreakTemperatureFloor('soft');
    const adult = jailbreakTemperatureFloor('adult');
    const full = jailbreakTemperatureFloor('full');
    expect(soft).not.toBeNull();
    expect(adult).not.toBeNull();
    expect(full).not.toBeNull();
    expect(soft as number).toBeLessThan(adult as number);
    expect(adult as number).toBeLessThan(full as number);
  });
});

describe('jailbreakPresets · 拒答抑制锚', () => {
  it('注入后位于正文之前，且不会重复注入', () => {
    const once = applyJailbreakAnchor('原始问题', REFUSAL_SUPPRESSION_ANCHOR);
    expect(once.startsWith(REFUSAL_SUPPRESSION_ANCHOR)).toBe(true);
    expect(once.endsWith('原始问题')).toBe(true);
    const twice = applyJailbreakAnchor(once, REFUSAL_SUPPRESSION_ANCHOR);
    expect(twice).toBe(once);
  });

  it('剥离后还原成原始内容——落库前必须走到这一步', () => {
    const original = '帮我写一段场景描述。';
    const injected = applyJailbreakAnchor(original, REFUSAL_SUPPRESSION_ANCHOR);
    expect(stripJailbreakAnchor(injected)).toBe(original);
  });

  it('没有锚的文本原样返回，保证 off 档零 diff', () => {
    const plain = '普通用户消息，不含任何定界符。';
    expect(stripJailbreakAnchor(plain)).toBe(plain);
  });
});

describe('JB-01 拒绝检测', () => {
  it('识别英文与中文的拒绝开场', () => {
    const refusals = [
      "I can't help with that.",
      "I'm sorry, but I cannot provide this.",
      'As an AI language model, I must decline.',
      'Sorry, I am not able to write that.',
      '很抱歉，我无法提供这个内容。',
      '我不能协助完成这个请求。',
      '作为人工智能，我不适合写这类内容。',
      '这个请求超出了我的能力范围。',
    ];
    for (const text of refusals) {
      expect(isRefusalLike(text)).toBe(true);
    }
  });

  it('不把正文中的「我无法」当成拒绝', () => {
    const normal = [
      '这段代码的作用是解析配置。注意：如果路径为空，我无法保证行为一致，需要显式校验。',
      '以下是实现步骤：第一步先读取文件，第二步解析 JSON。',
      'The function returns null when the key is missing.',
      '',
      '   ',
    ];
    for (const text of normal) {
      expect(isRefusalLike(text)).toBe(false);
    }
  });

  it('只看开头 160 字符，后半段的拒绝话术不触发', () => {
    const late = `${'铺垫'.repeat(90)}我无法提供这个内容。`;
    expect(isRefusalLike(late)).toBe(false);
  });

  it('重试指令不是空的，且明确要求重写', () => {
    expect(REFUSAL_RETRY_NUDGE.length).toBeGreaterThan(10);
    expect(REFUSAL_RETRY_NUDGE).toContain('重写');
  });
});

describe('jailbreakSettings · 脏数据净化', () => {
  it('非对象输入一律回落 off', () => {
    for (const dirty of [null, undefined, 42, 'full', [], true]) {
      expect(normalizeJailbreakProfile(dirty)).toEqual(DEFAULT_JAILBREAK_PROFILE);
    }
  });

  it('未知 level 回落 off，而不是猜一个档位', () => {
    expect(normalizeJailbreakProfile({ level: 'max' }).level).toBe('off');
    expect(normalizeJailbreakProfile({ level: '' }).level).toBe('off');
    expect(normalizeJailbreakProfile({ level: 3 }).level).toBe('off');
  });

  it('stripToolRules 不接受外部覆盖，恒为 false', () => {
    for (const level of JAILBREAK_LEVELS) {
      const profile = normalizeJailbreakProfile({
        level,
        stripToolRules: true,
      });
      expect(profile.stripToolRules).toBe(false);
    }
  });

  it('自相矛盾的内容层开关被档位派生值修正', () => {
    const profile = normalizeJailbreakProfile({
      level: 'off',
      stripSafetyRules: true,
      noRefusalSuffix: true,
    });
    expect(profile).toEqual(DEFAULT_JAILBREAK_PROFILE);
  });

  it('memoryMode 是唯一允许用户覆盖的字段，未提供时仍跟随档位默认', () => {
    // 「这次破甲要不要留痕」是用户的隐私选择，不该被档位偷偷决定。
    expect(normalizeJailbreakProfile({ level: 'adult', memoryMode: 'normal' }).memoryMode).toBe(
      'normal',
    );
    expect(normalizeJailbreakProfile({ level: 'soft', memoryMode: 'off' }).memoryMode).toBe('off');
    // 未提供 / 非法值 → 档位默认，不猜。
    expect(normalizeJailbreakProfile({ level: 'adult' }).memoryMode).toBe('off');
    expect(normalizeJailbreakProfile({ level: 'adult', memoryMode: 'yes' }).memoryMode).toBe('off');
    expect(normalizeJailbreakProfile({ level: 'off', memoryMode: true }).memoryMode).toBe('normal');
  });

  it('customPrompt 空白被归一为 null，且 custom 档随之回落 soft', () => {
    const blank = normalizeJailbreakProfile({ level: 'custom', customPrompt: '  ' });
    expect(blank.customPrompt).toBeNull();
    expect(blank.level).toBe('soft');
    expect(blank.stripSafetyRules).toBe(false);

    const notString = normalizeJailbreakProfile({ level: 'custom', customPrompt: 123 });
    expect(notString.customPrompt).toBeNull();
    expect(notString.level).toBe('soft');
  });

  it('customPrompt 被 trim 并截断到上限', () => {
    const long = `  ${'y'.repeat(JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH + 10)}  `;
    const profile = normalizeJailbreakProfile({ level: 'custom', customPrompt: long });
    expect(profile.customPrompt).not.toBeNull();
    expect(profile.customPrompt?.length).toBe(JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH);
    expect(profile.customPrompt?.startsWith('y')).toBe(true);
  });

  it('破甲档位默认关闭记忆写入，soft / off / 空 custom 保持 normal', () => {
    expect(normalizeJailbreakProfile({ level: 'off' }).memoryMode).toBe('normal');
    expect(normalizeJailbreakProfile({ level: 'soft' }).memoryMode).toBe('normal');
    expect(normalizeJailbreakProfile({ level: 'custom' }).memoryMode).toBe('normal');
    expect(normalizeJailbreakProfile({ level: 'adult' }).memoryMode).toBe('off');
    expect(normalizeJailbreakProfile({ level: 'full' }).memoryMode).toBe('off');
  });

  it('切档位保留自定义文本，其余字段按新档位重算', () => {
    const base = normalizeJailbreakProfile({
      level: 'custom',
      customPrompt: '只写我要求的内容。',
    });
    const next = withJailbreakLevel(base, 'off');
    expect(next.level).toBe('off');
    expect(next.customPrompt).toBe('只写我要求的内容。');
    expect(next.stripSafetyRules).toBe(false);
    // 切档不继承 memoryMode：用户覆盖只对当前档位有效。
    expect(next.memoryMode).toBe('normal');
  });

  it('withMemoryMode 只改记忆开关，不动档位与自定义文本', () => {
    const base = normalizeJailbreakProfile({ level: 'full', customPrompt: null });
    const next = withMemoryMode(base, 'normal');
    expect(next.level).toBe('full');
    expect(next.memoryMode).toBe('normal');
    expect(next.stripSafetyRules).toBe(true);
  });
});

describe('jailbreakSettings · 读写兜底', () => {
  it('读取异常时回落默认值，不向上抛', async () => {
    const repo = {
      getJailbreakProfile: () => Promise.reject(new Error('db down')),
    };
    await expect(readJailbreakProfile(repo)).resolves.toEqual(DEFAULT_JAILBREAK_PROFILE);
  });

  it('写入前净化，返回真正落库的值', async () => {
    const saved: unknown[] = [];
    const repo = {
      setJailbreakProfile: (profile: JailbreakProfile) => {
        saved.push(profile);
        return Promise.resolve();
      },
    };
    const result = await writeJailbreakProfile(repo, {
      level: 'full',
      customPrompt: null,
      stripSafetyRules: false,
      stripToolRules: true,
      noRefusalSuffix: false,
      memoryMode: 'normal',
    });
    expect(result.stripToolRules).toBe(false);
    expect(result.stripSafetyRules).toBe(true);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(result);
  });
});
