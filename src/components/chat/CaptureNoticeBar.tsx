import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ChatCaptureNotice } from '@/stores/chatStore';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * MCE-01B：本轮捕获到待审候选时的非打断提示条。
 *
 * 只在服务端确认创建了候选（count >= 1）时出现；点击直达 /jme 候选审批区。
 * 绝不表示「已保存」，也不触发任何批准/直写。
 */
export type CaptureNoticeBarProps = {
  notice: ChatCaptureNotice | null;
  onPress: () => void;
  onDismiss: () => void;
};

export function CaptureNoticeBar({
  notice,
  onPress,
  onDismiss,
}: CaptureNoticeBarProps) {
  const theme = useColorTheme();

  if (notice === null || notice.count < 1) {
    return null;
  }

  const projectScoped =
    notice.projectId !== null && notice.projectId.trim().length > 0;
  const text = projectScoped
    ? `捕获到 ${notice.count} 条项目候选记忆 · 去审核`
    : `捕获到 ${notice.count} 条候选记忆 · 去审核`;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
          borderWidth: StyleSheet.hairlineWidth,
          ...theme.cardShadow,
        },
      ]}
      testID="capture-notice-bar"
    >
      <Pressable
        accessibilityLabel={text}
        accessibilityRole="button"
        testID="capture-notice"
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={[styles.text, { color: theme.colors.text }]}
        >
          {text}
        </Text>
      </Pressable>
      <Pressable
        accessibilityLabel="关闭候选提示"
        accessibilityRole="button"
        testID="capture-notice-dismiss"
        onPress={onDismiss}
        style={styles.dismiss}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={[styles.dismissText, { color: theme.colors.textTertiary }]}
        >
          ✕
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    borderRadius: radii.medium,
    flexDirection: 'row',
    marginBottom: spacing.sm,
    marginHorizontal: spacing.md,
    paddingLeft: spacing.md,
  },
  dismiss: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  dismissText: {
    ...typography.body,
  },
  main: {
    alignItems: 'flex-start',
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  text: {
    ...typography.caption,
    fontWeight: '600',
  },
});
