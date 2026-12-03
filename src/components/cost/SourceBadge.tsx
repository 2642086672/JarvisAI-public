import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * 统一账本来源徽章：手机端 / 电脑端（CC Switch）。
 * 颜色只取主题语义色，避免在列表里滥用渐变。
 */

export type CostSource = 'mobile' | 'pc-ccswitch';

const SOURCE_LABELS: Record<CostSource, string> = {
  mobile: '手机端',
  'pc-ccswitch': '电脑端',
};

export function sourceLabel(source: CostSource): string {
  return SOURCE_LABELS[source];
}

type SourceBadgeProps = {
  source: CostSource;
  appearance?: 'soft' | 'plain';
};

export function SourceBadge({ source, appearance = 'soft' }: SourceBadgeProps) {
  const theme = useColorTheme();
  const isMobile = source === 'mobile';
  const accent = isMobile ? theme.colors.accent : theme.colors.iconTones.purple.fg;
  const background =
    appearance === 'plain'
      ? 'transparent'
      : isMobile
        ? theme.colors.iconTones.blue.bg
        : theme.colors.iconTones.purple.bg;

  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text style={[styles.text, { color: accent }]}>{SOURCE_LABELS[source]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  text: {
    ...typography.caption,
    fontWeight: '600',
  },
});
