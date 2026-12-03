import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { IconBadge, type IconTone } from './IconBadge';
import type { SymbolName } from './EmptyState';

type RowProps = {
  title: string;
  value?: string;
  right?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  style?: StyleProp<ViewStyle>;
  /** 标题最大行数（默认 1：超长名称尾部省略，禁止逐字竖排）。 */
  titleLines?: number;
  /** 值最大行数（默认 1）。 */
  valueLines?: number;
  /** 标题下方的副行（单行，尾部省略）：用于 API ID / 价格 / 能力分行展示。 */
  subtitle?: string;
  /** 左侧图标徽章；提供后自动渲染 IconBadge。 */
  icon?: { name: SymbolName; tone: IconTone };
};

export function Row({
  title,
  value,
  right,
  onPress,
  destructive = false,
  style,
  titleLines = 1,
  valueLines = 1,
  subtitle,
  icon,
}: RowProps) {
  const theme = useColorTheme();
  const titleColor = destructive ? theme.colors.danger : theme.colors.text;

  const content = (
    <>
      {icon !== undefined ? (
        <IconBadge icon={icon.name} size={32} tone={icon.tone} />
      ) : null}
      <View style={styles.titleBlock}>
        <Text
          ellipsizeMode="tail"
          numberOfLines={titleLines}
          style={[styles.title, { color: titleColor }]}
        >
          {title}
        </Text>
        {subtitle !== undefined ? (
          <Text
            ellipsizeMode="tail"
            numberOfLines={1}
            style={[styles.subtitle, { color: theme.colors.textSecondary }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>
        {right !== undefined ? (
          right
        ) : value !== undefined ? (
          <Text
            ellipsizeMode="tail"
            numberOfLines={valueLines}
            style={[styles.value, { color: theme.colors.textSecondary }]}
          >
            {value}
          </Text>
        ) : null}
        {onPress !== undefined ? (
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.chevron, { color: theme.colors.textTertiary }]}
          >
            ›
          </Text>
        ) : null}
      </View>
    </>
  );

  if (onPress !== undefined) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          style,
          pressed && styles.pressed,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.row, style]}>{content}</View>;
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  titleBlock: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  title: {
    ...typography.body,
    // minWidth: 0 才能让文本真正收缩到可用宽度；配合 numberOfLines={1}
    // 才会出现尾部省略号，而不是被右侧标签挤压成逐字竖排。
    flexShrink: 1,
    minWidth: 0,
  },
  subtitle: {
    ...typography.footnote,
    flexShrink: 1,
    minWidth: 0,
  },
  right: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: spacing.xs,
    justifyContent: 'flex-end',
    marginLeft: 'auto',
    minWidth: 0,
  },
  value: {
    ...typography.subheadline,
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'right',
  },
  chevron: {
    ...typography.title2,
    fontWeight: '300',
  },
  pressed: {
    opacity: 0.72,
  },
});
