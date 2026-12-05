import { Pressable, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ReasoningEffort } from '@/types/chat';
import type { WebSearchMode } from '@/services/jai/types';
import { ModelBrandLogo } from './ModelBrandLogo';

/**
 * UI-POLISH-02：输入框上方的紧凑控制条。
 *
 * 单行 30–34px：
 * - 左：当前模型胶囊（品牌徽章 + 模型名），点击打开模型选择；
 * - 右：思考强度四档分段（默认 / 低 / 中 / 高），选中档位实心高亮。
 *
 * 组件本身不读 store，全部状态与回调由 ChatScreen 传入。
 */

const EFFORT_OPTIONS: readonly {
  value: ReasoningEffort;
  label: string;
}[] = [
  { value: 'default', label: '默认' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
];

export type ModelReasoningBarProps = {
  /** null 表示尚未配置模型。 */
  modelName: string | null;
  reasoningEffort: ReasoningEffort;
  onChangeReasoningEffort: (value: ReasoningEffort) => void;
  onOpenModelPicker: () => void;
  /** AGENT-TOOLS-01：联网开关状态；未传回调时不渲染该胶囊。 */
  webSearchEnabled?: boolean;
  onToggleWebSearch?: () => void;
  /** JAI-01：三态自主联网模式（auto / on / off）。 */
  webSearchMode?: WebSearchMode;
  onCycleWebSearchMode?: () => void;
};

export function ModelReasoningBar({
  modelName,
  reasoningEffort,
  onChangeReasoningEffort,
  onOpenModelPicker,
  webSearchEnabled = false,
  onToggleWebSearch,
  webSearchMode,
  onCycleWebSearchMode,
}: ModelReasoningBarProps) {
  const theme = useColorTheme();
  const trimmedName = modelName?.trim() ?? '';
  const hasModel = trimmedName.length > 0;
  const displayName = hasModel ? trimmedName : '未配置模型';

  return (
    <View style={styles.container} testID="model-reasoning-bar">
      <Pressable
        accessibilityLabel="切换模型"
        accessibilityHint={
          hasModel ? `当前模型：${displayName}` : '尚未配置模型，将前往 Provider 设置'
        }
        accessibilityRole="button"
        onPress={onOpenModelPicker}
        style={({ pressed }) => [
          styles.modelChip,
          {
            backgroundColor: theme.colors.controlBg,
            borderColor: theme.colors.separator,
          },
          pressed && styles.pressed,
        ]}
        testID="model-reasoning-model-chip"
      >
        <ModelBrandLogo name={displayName} size={18} />
        <Text
          ellipsizeMode="tail"
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={[styles.modelName, { color: theme.colors.text }]}
        >
          {displayName}
        </Text>
        <Text
          maxFontSizeMultiplier={1.2}
          style={[styles.chevron, { color: theme.colors.textTertiary }]}
        >
          ⌄
        </Text>
      </Pressable>

      {webSearchMode !== undefined && onCycleWebSearchMode !== undefined ? (
        <Pressable
          accessibilityLabel={
            webSearchMode === 'auto'
              ? '自动联网，点击切换为强制联网'
              : webSearchMode === 'on'
                ? '强制联网，点击切换为关闭联网'
                : '关闭联网，点击切换为自动联网'
          }
          accessibilityRole="button"
          onPress={onCycleWebSearchMode}
          style={({ pressed }) => [
            styles.webSearchChip,
            {
              backgroundColor:
                webSearchMode === 'on'
                  ? theme.colors.accent
                  : webSearchMode === 'auto'
                    ? theme.colors.controlBg
                    : 'transparent',
              borderColor:
                webSearchMode === 'off'
                  ? theme.colors.separator
                  : theme.colors.accent,
            },
            pressed && styles.pressed,
          ]}
          testID="web-search-toggle"
        >
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              styles.webSearchIcon,
              {
                color:
                  webSearchMode === 'on'
                    ? '#FFFFFF'
                    : webSearchMode === 'auto'
                      ? theme.colors.accent
                      : theme.colors.textTertiary,
              },
            ]}
          >
            🌐
          </Text>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              styles.webSearchText,
              {
                color:
                  webSearchMode === 'on'
                    ? '#FFFFFF'
                    : webSearchMode === 'auto'
                      ? theme.colors.accent
                      : theme.colors.textSecondary,
              },
            ]}
          >
            {webSearchMode === 'auto'
              ? '自动联网'
              : webSearchMode === 'on'
                ? '强制联网'
                : '关闭联网'}
          </Text>
        </Pressable>
      ) : onToggleWebSearch !== undefined ? (
        <Pressable
          accessibilityLabel={
            webSearchEnabled
              ? '联网已开启，点击关闭'
              : '联网已关闭，点击开启'
          }
          accessibilityRole="switch"
          accessibilityState={{ checked: webSearchEnabled }}
          onPress={onToggleWebSearch}
          style={({ pressed }) => [
            styles.webSearchChip,
            {
              backgroundColor: webSearchEnabled
                ? theme.colors.controlBg
                : 'transparent',
              borderColor: webSearchEnabled
                ? theme.colors.accent
                : theme.colors.separator,
            },
            pressed && styles.pressed,
          ]}
          testID="web-search-toggle"
        >
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              styles.webSearchIcon,
              {
                color: webSearchEnabled
                  ? theme.colors.accent
                  : theme.colors.textTertiary,
              },
            ]}
          >
            🌐
          </Text>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              styles.webSearchText,
              {
                color: webSearchEnabled
                  ? theme.colors.accent
                  : theme.colors.textSecondary,
              },
            ]}
          >
            联网
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.reasoningGroup}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={[styles.prefix, { color: theme.colors.textTertiary }]}
        >
          思考：
        </Text>
        <View
          accessibilityLabel="思考强度"
          style={[
            styles.segmentGroup,
            {
              backgroundColor: theme.colors.controlBg,
              borderColor: theme.colors.separator,
            },
          ]}
        >
          {EFFORT_OPTIONS.map((option) => {
            const selected = option.value === reasoningEffort;
            return (
              <Pressable
                accessibilityLabel={`思考强度：${option.label}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                key={option.value}
                onPress={() => onChangeReasoningEffort(option.value)}
                style={({ pressed }) => [
                  styles.segment,
                  selected && { backgroundColor: theme.colors.primaryFill },
                  pressed && styles.pressed,
                ]}
                testID={`reasoning-option-${option.value}`}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[
                    styles.segmentText,
                    {
                      color: selected
                        ? theme.colors.primaryFillText
                        : theme.colors.textSecondary,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 32,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  modelChip: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 30,
    minWidth: 0,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  modelName: {
    ...typography.caption,
    flexShrink: 1,
    fontWeight: '600',
  },
  chevron: {
    ...typography.caption,
    fontWeight: '700',
  },
  webSearchChip: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 2,
    minHeight: 30,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  webSearchIcon: {
    fontSize: 11,
    lineHeight: 14,
  },
  webSearchText: {
    ...typography.caption,
    fontWeight: '600',
  },
  reasoningGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  prefix: {
    ...typography.caption,
  },
  segmentGroup: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    overflow: 'hidden',
    padding: 1,
  },
  segment: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 24,
    minWidth: 30,
    paddingHorizontal: 6,
  },
  segmentText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.65,
  },
});