import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * MCE-01B：聊天页顶部的项目作用域胶囊。
 *
 * 克制、单行：绑定后显示项目名，未绑定时提供「关联项目」入口。
 * 具体选择交互全部在 ProjectPickerSheet 内，便于 UI-POLISH-01 替换。
 */
export type ProjectScopeBarProps = {
  projectId: string | null;
  projectName: string | null;
  onOpenPicker: () => void;
};

export function ProjectScopeBar({
  projectId,
  projectName,
  onOpenPicker,
}: ProjectScopeBarProps) {
  const theme = useColorTheme();
  const bound = projectId !== null && projectId.trim().length > 0;
  const label = bound ? projectName ?? projectId : '';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        bound ? `项目上下文：${label}，点击切换项目` : '关联项目'
      }
      testID="project-scope-bar"
      onPress={onOpenPicker}
      style={({ pressed }) => [
        styles.container,
        {
          backgroundColor: bound
            ? theme.colors.bgSecondary
            : theme.colors.controlBg,
          borderColor: bound
            ? theme.colors.accent
            : theme.colors.separator,
        },
        pressed && styles.pressed,
      ]}
    >
      <SymbolView
        fallback={
          <Text
            style={[
              styles.scopeIconFallback,
              { color: bound ? theme.colors.accent : theme.colors.textTertiary },
            ]}
          >
            ◈
          </Text>
        }
        name="folder.fill"
        size={13}
        tintColor={bound ? theme.colors.accent : theme.colors.textTertiary}
      />
      <Text
        maxFontSizeMultiplier={1.3}
        numberOfLines={1}
        style={[styles.label, { color: theme.colors.textSecondary }]}
      >
        {bound ? `项目 · ${label}` : '关联项目'}
      </Text>
      <View style={styles.trailing}>
        <Text
          maxFontSizeMultiplier={1.3}
          style={[styles.hint, { color: theme.colors.textTertiary }]}
        >
          {bound ? '切换' : '＋'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 34,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.caption,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
  hint: {
    ...typography.caption,
  },
  scopeIconFallback: {
    fontSize: 12,
    lineHeight: 14,
  },
  trailing: {
    minWidth: 16,
  },
});
