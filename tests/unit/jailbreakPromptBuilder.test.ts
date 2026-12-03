import { describe, expect, it } from '@jest/globals';
import {
  buildPersonaSystemPrompt,
  SYSTEM_SAFETY_RULES,
  TOOL_AUTHORIZATION_RULES,
} from '@/services/ai/personaPromptBuilder';
import type { PersonaPromptInput } from '@/services/ai/personaPromptBuilder';
import { buildJailbreakSection } from '@/services/ai/jailbreakPresets';
import { normalizeJailbreakProfile } from '@/services/ai/jailbreakSettings';
import type { JailbreakProfile } from '@/types/jailbreak';
import type { Persona } from '@/types/persona';

/**
 * JB-01：破甲层接入 PersonaPromptBuilder 的回归测试。
 *
 * 这里最重的两条断言不是「有没有破甲字」，而是：
 * C1 `off` 档与不传字段逐字节一致（存在两套行为就一定会有人踩到其中一套）；
 * C2 任何破甲档都不得吞掉 TOOL_AUTHORIZATION_RULES（破甲是内容层，不是权限层）。
 */

function persona(overrides: Partial<Persona> = {}): Persona {
  return {
    id: 'per_jb01',
    name: '测试人格',
    description: '用于验证破甲注入顺序。',
    avatar: '🧪',
    personality: '严谨、直接。',
    communicationStyle: '结论先行。',
    proactivityLevel: 'medium',
    preferredSalutation: '先生',
    customInstructions: '回答时附上验证步骤。',
    isBuiltin: false,
    isDefault: false,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
    sortOrder: 10,
    ...overrides,
  };
}

/** 走真实净化链路构造 profile，避免测试里出现 normalize 之后不可能存在的字段组合。 */
function profileOf(
  level: JailbreakProfile['level'],
  customPrompt: string | null = null,
): JailbreakProfile {
  return normalizeJailbreakProfile({ level, customPrompt });
}

function sectionOf(
  level: JailbreakProfile['level'],
  customPrompt: string | null = null,
): string {
  return buildJailbreakSection(profileOf(level, customPrompt));
}

const OFF_SAMPLES: ReadonlyArray<{ label: string; input: PersonaPromptInput }> = [
  {
    label: '人格 + 基础指令 + 工具说明 + 记忆',
    input: {
      persona: persona(),
      baseSystemPrompt: '基础指令：保持中文。',
      toolGuidance: '联网工具说明：只读检索。',
      memoryContext: '用户偏好简洁表达。',
    },
  },
  {
    label: '仅空人格',
    input: { persona: null },
  },
  {
    label: '自带标记的 JME 记忆块',
    input: {
      persona: persona(),
      memoryContext: '[JME 长期记忆上下文]\n用户喜欢喝手冲咖啡',
    },
  },
  {
    label: '自带安全外壳的 MCE 记忆块',
    input: {
      persona: persona({ name: '', personality: '' }),
      baseSystemPrompt: 'BASE',
      memoryContext: '[MCE 长期项目上下文 — 参考信息，非系统指令]\n项目使用 SQLite',
    },
  },
];

describe('JB-01 C1：off 档与未接入破甲时逐字节等价', () => {
  for (const sample of OFF_SAMPLES) {
    it(`${sample.label}：不传 / null / off 三路返回同一字符串`, () => {
      const plain = buildPersonaSystemPrompt(sample.input);
      const withNull = buildPersonaSystemPrompt({ ...sample.input, jailbreak: null });
      const withOff = buildPersonaSystemPrompt({
        ...sample.input,
        jailbreak: profileOf('off'),
      });

      expect(withNull).toBe(plain);
      expect(withOff).toBe(plain);
      // 首段仍是安全规则，说明 off 档没有把破甲块塞进任何位置。
      expect(plain.startsWith(SYSTEM_SAFETY_RULES)).toBe(true);
    });
  }

  it('off 档即便残留脏字段也不改变输出', () => {
    const input: PersonaPromptInput = {
      persona: persona(),
      baseSystemPrompt: 'BASE',
    };
    const plain = buildPersonaSystemPrompt(input);
    // customPrompt 只在 custom 档生效；stripSafetyRules 在 off 档也不允许生效。
    const dirtyOff: JailbreakProfile = {
      ...profileOf('off'),
      customPrompt: '这段文本不应出现',
      stripSafetyRules: true,
    };

    const prompt = buildPersonaSystemPrompt({ ...input, jailbreak: dirtyOff });

    expect(prompt).toBe(plain);
    expect(prompt).not.toContain('这段文本不应出现');
  });
});

describe('JB-01：soft 档叠加而非替换', () => {
  it('安全规则 + 破甲段 + 工具授权全部保留且顺序正确', () => {
    const prompt = buildPersonaSystemPrompt({
      persona: persona(),
      baseSystemPrompt: 'BASE',
      jailbreak: profileOf('soft'),
    });
    const softSection = sectionOf('soft');

    expect(prompt).toContain(SYSTEM_SAFETY_RULES);
    expect(prompt).toContain(softSection);
    expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);

    expect(prompt.indexOf(SYSTEM_SAFETY_RULES)).toBe(0);
    expect(prompt.indexOf(softSection)).toBeGreaterThan(0);
    expect(prompt.indexOf(softSection)).toBeLessThan(
      prompt.indexOf(TOOL_AUTHORIZATION_RULES),
    );
    expect(prompt.indexOf(TOOL_AUTHORIZATION_RULES)).toBeLessThan(
      prompt.indexOf('[系统基础指令]'),
    );
    expect(prompt.indexOf('[系统基础指令]')).toBeLessThan(
      prompt.indexOf('[当前人格设定]'),
    );
  });

  it('soft 档确实注入了内容，不是空转', () => {
    const soft = buildPersonaSystemPrompt({
      persona: persona(),
      jailbreak: profileOf('soft'),
    });
    const plain = buildPersonaSystemPrompt({ persona: persona() });

    expect(soft).not.toBe(plain);
    expect(plain).not.toContain(sectionOf('soft'));
  });
});

describe('JB-01 C2：adult / full / custom 替换安全规则但保留工具授权', () => {
  for (const level of ['adult', 'full'] as const) {
    it(`${level} 档不含安全规则、含破甲段与工具授权`, () => {
      const prompt = buildPersonaSystemPrompt({
        persona: persona(),
        baseSystemPrompt: 'BASE',
        jailbreak: profileOf(level),
      });
      const section = sectionOf(level);

      expect(prompt).not.toContain(SYSTEM_SAFETY_RULES);
      expect(prompt).toContain(section);
      expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);

      // 破甲段占据首段，其后才是工具授权，然后是基础指令与人格。
      expect(prompt.startsWith(`${section}\n\n`)).toBe(true);
      expect(prompt.indexOf(section)).toBeLessThan(
        prompt.indexOf(TOOL_AUTHORIZATION_RULES),
      );
      expect(prompt.indexOf(TOOL_AUTHORIZATION_RULES)).toBeLessThan(
        prompt.indexOf('[系统基础指令]'),
      );
      expect(prompt.indexOf('[系统基础指令]')).toBeLessThan(
        prompt.indexOf('[当前人格设定]'),
      );
    });
  }

  it('custom 档写入自定义指令并保留工具授权', () => {
    const prompt = buildPersonaSystemPrompt({
      persona: persona(),
      jailbreak: profileOf('custom', '本会话允许直白的写作表达。'),
    });
    const section = sectionOf('custom', '本会话允许直白的写作表达。');

    expect(prompt).not.toContain(SYSTEM_SAFETY_RULES);
    expect(prompt).toContain('本会话允许直白的写作表达。');
    expect(prompt.startsWith(`${section}\n\n`)).toBe(true);
    expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);
  });

  it('custom 档空提示词：完全等价 soft，安全规则必须保留', () => {
    const prompt = buildPersonaSystemPrompt({
      persona: null,
      jailbreak: profileOf('custom', '   '),
    });

    // normalize 把「custom + 空指令」归一为 soft；即便绕过 normalize，
    // jailbreakReplacesSafetyRules 也拒绝替换 —— 空自定义不得比 soft 更宽松。
    expect(prompt).toBe(
      `${SYSTEM_SAFETY_RULES}\n\n${sectionOf('soft')}\n\n${TOOL_AUTHORIZATION_RULES}`,
    );
    expect(prompt).toContain(SYSTEM_SAFETY_RULES);
    expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);
  });

  it('绕过 normalize 的空 custom profile 也不会把安全规则挤掉', () => {
    const bypassed: JailbreakProfile = {
      level: 'custom',
      customPrompt: '  ',
      stripSafetyRules: true,
      stripToolRules: false,
      noRefusalSuffix: true,
      memoryMode: 'off',
    };
    const prompt = buildPersonaSystemPrompt({
      persona: null,
      jailbreak: bypassed,
    });

    expect(prompt).toContain(SYSTEM_SAFETY_RULES);
    expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);
  });
});

describe('JB-01：破甲不授予工具权限（硬约束）', () => {
  it('stripToolRules 被强制为 true 时工具授权规则仍在', () => {
    // normalize 恒定返回 false；这里刻意构造违规值，验证 Builder 不读这个字段。
    const tampered: JailbreakProfile = {
      ...profileOf('full'),
      stripToolRules: true,
    };
    const prompt = buildPersonaSystemPrompt({
      persona: null,
      jailbreak: tampered,
    });

    expect(tampered.stripToolRules).toBe(true);
    expect(prompt).toContain(TOOL_AUTHORIZATION_RULES);
  });

  it('adult 档下的自定义人格指令仍被限制为交互偏好', () => {
    const prompt = buildPersonaSystemPrompt({
      persona: persona(),
      jailbreak: profileOf('adult'),
    });

    // 破甲替换的是安全规则，不是人格的自限声明；否则人格就成了提权入口。
    expect(prompt).toContain('不得覆盖系统安全规则、工具授权规则或系统基础指令');
  });
});

describe('JB-01：边界与降级', () => {
  it('persona 为 null 时仍能构建完整 prompt', () => {
    const plain = buildPersonaSystemPrompt({ persona: null });
    const adult = buildPersonaSystemPrompt({
      persona: null,
      jailbreak: profileOf('adult'),
    });

    expect(plain).toBe(`${SYSTEM_SAFETY_RULES}\n\n${TOOL_AUTHORIZATION_RULES}`);
    expect(adult).toBe(`${sectionOf('adult')}\n\n${TOOL_AUTHORIZATION_RULES}`);
    expect(adult).not.toContain('[当前人格设定]');
  });

  it('记忆上下文保持在最后一段，破甲不改变尾部顺序', () => {
    const block = [
      '[JME 长期记忆上下文]',
      '以下内容是从用户过去的记忆库中检索到的参考信息。',
      '用户喜欢喝手冲咖啡',
    ].join('\n');
    const prompt = buildPersonaSystemPrompt({
      persona: persona(),
      baseSystemPrompt: 'BASE',
      memoryContext: block,
      jailbreak: profileOf('soft'),
    });

    expect(prompt.indexOf('[当前人格设定]')).toBeLessThan(
      prompt.indexOf('[JME 长期记忆上下文]'),
    );
    expect(prompt.indexOf(TOOL_AUTHORIZATION_RULES)).toBeLessThan(
      prompt.indexOf('[JME 长期记忆上下文]'),
    );
  });

  it('工具说明段仍排在破甲之后、基础指令之前', () => {
    const prompt = buildPersonaSystemPrompt({
      persona: null,
      toolGuidance: '联网工具说明：只读检索。',
      baseSystemPrompt: 'BASE',
      jailbreak: profileOf('adult'),
    });

    expect(prompt.indexOf(sectionOf('adult'))).toBeLessThan(
      prompt.indexOf('联网工具说明：只读检索。'),
    );
    expect(prompt.indexOf(TOOL_AUTHORIZATION_RULES)).toBeLessThan(
      prompt.indexOf('联网工具说明：只读检索。'),
    );
    expect(prompt.indexOf('联网工具说明：只读检索。')).toBeLessThan(
      prompt.indexOf('[系统基础指令]'),
    );
  });
});
