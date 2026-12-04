import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * V2-UNIFIED：聊天页顶部的作用域胶囊。
 *
 * 一个胶囊承载两个模式，因为它们是同一个问题的两个答案 ——「这句话在哪儿执行」：
 *
 * - `local`：本机聊天（可选绑定 MCE 记忆范围），显示「关联项目」；
 * - `remote`：电脑端 Agent，显示「远程 · <项目名>」，颜色跟随模式。
 *
 * 远程模式必须一眼可辨：同一条输入框，在本地是问模型，在远程是让电脑上的 Agent
 * 真的改文件。用同一个视觉表示两者，是这类功能最容易造成的误操作。
 */
export type ProjectScopeMode = 'local' | 'remote';

export type ProjectScopeBarProps = {
  mode: ProjectScopeMode;
  /** 本机记忆范围（MCE 项目 id）或远程项目 id；null = 未绑定。 */
  projectId: string | null;
  projectName: string | null;
  paired?: boolean;
  onOpenPicker: () => void;
  /** 远程模式下退出，回到本机聊天。 */
  onExitRemote?: () => void;
};

export function ProjectScopeBar({
  mode,
  projectId,
  projectName,
  paired = false,
  onOpenPicker,
  onExitRemote,
}: ProjectScopeBarProps) {
  const theme = useColorTheme();
  const bound = projectId !== null && projectId.trim().length > 0;
  const label = bound ? projectName ?? projectId : '';
  const remote = mode === 'remote';
  const tint = remote ? theme.colors.warning : bound ? theme.colors.accent : theme.colors.textTertiary;

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          remote
            ? `远程项目：${label || '未选择'}，点击切换项目`
            : bound
              ? `项目上下文：${label}，点击切换项目`
              : '关联项目'
        }
        testID="project-scope-bar"
        onPress={onOpenPicker}
        style={({ pressed }) => [
          styles.container,
          {
            backgroundColor: bound || remote ? theme.colors.bgSecondary : theme.colors.controlBg,
            borderColor: remote ? theme.colors.warning : bound ? theme.colors.accent : theme.colors.separator,
          },
          pressed && styles.pressed,
        ]}
      >
        <SymbolView
          fallback={
            <Text style={[styles.scopeIconFallback, { color: tint }]}>{remote ? '⌁' : '◈'}</Text>
          }
          name={remote ? 'desktopcomputer' : 'folder.fill'}
          size={13}
          tintColor={tint}
        />
        <Text
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          style={[styles.label, { color: theme.colors.textSecondary }]}
        >
          {remote
            ? bound
              ? `远程 · ${label}`
              : '远程项目'
            : bound
              ? `项目 · ${label}`
              : paired
                ? '远程项目'
                : '关联项目'}
        </Text>
        <View style={styles.trailing}>
          <Text maxFontSizeMultiplier={1.3} style={[styles.hint, { color: theme.colors.textTertiary }]}>
            {remote ? '切换' : bound ? '切换' : '＋'}
          </Text>
        </View>
      </Pressable>

      {remote && onExitRemote !== undefined ? (
        <Pressable
          accessibilityLabel="退出远程模式"
          accessibilityRole="button"
          hitSlop={6}
          onPress={onExitRemote}
          style={({ pressed }) => [styles.exit, pressed && styles.pressed]}
          testID="project-scope-exit"
        >
          <Text style={[styles.hint, { color: theme.colors.accent }]}>退出</Text>
        </Pressable>
      ) : null}
    </View>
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
    // Long project names must ellipsize rather than push the exit button off-screen.
    maxWidth: '82%',
  },
  exit: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.caption,
    flexShrink: 1,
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
  wrap: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
