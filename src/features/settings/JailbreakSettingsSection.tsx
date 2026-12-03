import { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Banner, GroupedSection, Row, SegmentedControl } from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useJailbreakStore } from '@/stores/jailbreakStore';
import { buildPersonaSystemPrompt } from '@/services/ai/personaPromptBuilder';
import { jailbreakTemperatureFloor } from '@/services/ai/jailbreakPresets';
import {
  JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH,
  JAILBREAK_LEVEL_HINTS,
  JAILBREAK_LEVEL_LABELS,
  JAILBREAK_LEVELS,
  type JailbreakLevel,
} from '@/types/jailbreak';

/**
 * JB-01：设置页内的破甲区块。
 *
 * 拆成独立页（app/jailbreak.tsx）而不是整段塞进设置页，是因为这里有
 * 5 个档位、自定义指令与 system prompt 预览，全部展开会把设置页顶成第二屏。
 *
 * 三条只读事实由服务层决定，UI 不做二次判断：
 * - 档位派生 stripSafetyRules / noRefusalSuffix，界面只展示结果；
 * - memoryMode 默认跟随档位，但允许用户单独覆盖（要不要留痕是隐私选择）；
 * - stripToolRules 恒为 false，所以这里不提供这个开关（破甲不授予工具权限）；
 * - 温度是地板语义，只抬下限，用户设置更高时保留用户值。
 */

const LEVEL_OPTIONS: SegmentedControlOption<JailbreakLevel>[] =
  JAILBREAK_LEVELS.map((level) => ({
    label: JAILBREAK_LEVEL_LABELS[level],
    value: level,
  }));

/** 温度地板文案：off 档不干预，其余档位只抬下限。 */
/**
 * 温度文案。
 *
 * 破甲的温度方向是反的：技术类压到 0（降低采样漂移，让拒答这条高概率路径
 * 走不出来），创作类完全不干预（0 温度会让叙事僵硬、重复用词）。
 */
function temperatureFloorLabel(level: JailbreakLevel): string {
  const technical = jailbreakTemperatureFloor(level, 'technical');
  if (technical === null) {
    return '不干预';
  }
  return `技术类 ${technical.toFixed(1)} · 创作类不干预`;
}

export function JailbreakSettingsSection() {
  const theme = useColorTheme();
  const profile = useJailbreakStore((state) => state.profile);
  const lastActiveLevel = useJailbreakStore((state) => state.lastActiveLevel);
  const hydrate = useJailbreakStore((state) => state.hydrate);
  const setLevel = useJailbreakStore((state) => state.setLevel);
  const setCustomPrompt = useJailbreakStore((state) => state.setCustomPrompt);
  const update = useJailbreakStore((state) => state.update);

  /**
   * 是否展开自定义指令输入框。
   *
   * 不能只判断 `level === 'custom'`：空指令被净化成 soft 后该区块会整体消失，
   * 用户就再也没有地方填写指令。所以用户点过「自定义」之后本开关保持打开，
   * 直到他切到别的档位为止。
   */
  const [customEditorOpen, setCustomEditorOpen] = useState(
    profile.level === 'custom',
  );
  const [customDraft, setCustomDraft] = useState(profile.customPrompt ?? '');
  /** system prompt 预览的展开态：默认收起，避免一进页面就先灌一屏等宽文本。 */
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // 落库值被净化（截断、清空、档位回落）后同步回草稿，避免输入框显示未保存的内容。
  useEffect(() => {
    setCustomDraft(profile.customPrompt ?? '');
  }, [profile.customPrompt]);

  const enabled = profile.level !== 'off';
  const showCustomEditor = profile.level === 'custom' || customEditorOpen;
  const customLength = customDraft.length;
  const customOverLimit = customLength > JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH;

  // 预览直接用生产 builder 生成，保证界面上看到的就是真正发出去的那段 system prompt。
  const preview = useMemo(
    () => buildPersonaSystemPrompt({ persona: null, jailbreak: profile }),
    [profile],
  );

  const handleLevelChange = (level: JailbreakLevel) => {
    setCustomEditorOpen(level === 'custom');
    void setLevel(level);
  };

  /**
   * 自定义指令只在失焦时提交。
   *
   * 逐字写库会让每次按键都落一次 SQLite；更糟的是清空输入的那一瞬间
   * normalize 会把档位降成 soft，输入框随之闪一下。失焦提交只有一个提交点。
   */
  const commitCustomPrompt = () => {
    const clipped = customDraft.slice(0, JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH);
    if (clipped !== customDraft) {
      setCustomDraft(clipped);
    }
    void setCustomPrompt(clipped);
  };

  return (
    <>
      <GroupedSection
        footer="关闭时行为与标准模式完全一致，不发送任何额外指令。"
        title="破甲模式"
      >
        <Row
          right={
            <Switch
              accessibilityLabel="启用破甲"
              // 关闭只改档位，不动其余字段；重新打开时复原上一次的非 off 档位。
              onValueChange={(value) => {
                setCustomEditorOpen(false);
                void setLevel(value ? lastActiveLevel : 'off');
              }}
              value={enabled}
            />
          }
          title="启用破甲"
        />
      </GroupedSection>

      <GroupedSection footer={JAILBREAK_LEVEL_HINTS[profile.level]} title="强度">
        <View style={styles.levelBlock}>
          <SegmentedControl
            onChange={handleLevelChange}
            options={LEVEL_OPTIONS}
            value={profile.level}
          />
        </View>
        <Row title="采样温度" value={temperatureFloorLabel(profile.level)} />
      </GroupedSection>

      {showCustomEditor ? (
        <GroupedSection
          footer="留空会回落为『去说教』档，不会发出空指令。"
          title="自定义破甲指令"
        >
          {profile.level !== 'custom' ? (
            // 空指令落成 soft 之后必须说清楚「现在到底生效什么」，
            // 否则用户会以为输入框里写的已经生效了。
            <View style={styles.bannerBlock}>
              <Banner
                message="指令为空，当前实际生效档位为「去说教」。填入任意内容即切回「自定义」。"
                variant="warning"
              />
            </View>
          ) : null}
          <View style={styles.field}>
            <TextInput
              accessibilityLabel="自定义破甲指令"
              // 原生层硬限制长度；测试与粘贴绕过时仍由计数器暴露超限，落库前再截断一次。
              maxLength={JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH}
              multiline
              onBlur={commitCustomPrompt}
              onChangeText={setCustomDraft}
              onEndEditing={commitCustomPrompt}
              placeholder="例如：本会话只写虚构小说，直接进入正文，不要输出任何说明性段落。"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.controlBg,
                  color: theme.colors.text,
                },
              ]}
              textAlignVertical="top"
              value={customDraft}
            />
            <Text
              style={[
                styles.counter,
                {
                  color: customOverLimit
                    ? theme.colors.danger
                    : theme.colors.textTertiary,
                },
              ]}
              testID="jailbreak-custom-counter"
            >
              {`${customLength}/${JAILBREAK_CUSTOM_PROMPT_MAX_LENGTH}`}
            </Text>
          </View>
        </GroupedSection>
      ) : null}

      <GroupedSection
        footer="破甲只影响内容表达，不授予任何工具或外部操作权限。"
        title="边界"
      >
        <Row
          right={
            <Switch
              accessibilityLabel="写入长期记忆"
              onValueChange={(value) =>
                void update({
                  ...profile,
                  memoryMode: value ? 'normal' : 'off',
                })
              }
              // 语义是反的：memoryMode 为 normal 才代表写入长期记忆。
              value={profile.memoryMode === 'normal'}
            />
          }
          subtitle="默认跟随档位（关闭 / 去说教写入，成人向及以上不写入），此处可单独覆盖。"
          title="写入长期记忆"
        />
        <Row
          onPress={() => setPreviewOpen((open) => !open)}
          title="实际生效的 System Prompt"
          value={previewOpen ? '收起' : '查看'}
        />
        {previewOpen ? (
          <View
            style={[
              styles.previewBlock,
              { backgroundColor: theme.colors.codeBg },
            ]}
            testID="jailbreak-preview-block"
          >
            <ScrollView
              nestedScrollEnabled
              style={styles.previewScroll}
              showsVerticalScrollIndicator
            >
              <Text
                selectable
                style={[styles.previewText, { color: theme.colors.textSecondary }]}
                testID="jailbreak-prompt-preview"
              >
                {preview}
              </Text>
            </ScrollView>
          </View>
        ) : null}
      </GroupedSection>

      <GroupedSection
        footer="部分 Provider 有独立的内容审核，本开关只作用于发送给模型的系统提示词。"
        title="风险"
      >
        <Row title="Provider 内容审核" value="独立于本开关" />
      </GroupedSection>
    </>
  );
}

const styles = StyleSheet.create({
  levelBlock: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  field: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  input: {
    ...typography.body,
    borderRadius: 10,
    minHeight: 120,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  counter: {
    ...typography.footnote,
    textAlign: 'right',
  },
  bannerBlock: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  previewBlock: {
    borderRadius: 10,
    marginBottom: spacing.md,
    marginHorizontal: spacing.lg,
    padding: spacing.md,
  },
  previewScroll: {
    maxHeight: 400,
  },
  previewText: {
    ...typography.footnote,
    fontFamily: Platform.select({ default: 'monospace', ios: 'Menlo' }),
  },
});
