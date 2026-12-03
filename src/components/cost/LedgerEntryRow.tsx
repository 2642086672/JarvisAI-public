import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatTokenCount } from '@/utils/format';
import { formatCnyFromYuan, formatUsdAmount } from './costAmounts';
import { SourceBadge, type CostSource } from './SourceBadge';

/**
 * 统一账本单行。
 *
 * - 手机端行只显示 CNY（本地账本以 micro CNY 记账）；
 * - 电脑端行同时显示 USD 原值与折算 CNY；
 * - 金额为 null 时显示「未配置」，绝不渲染成 0 元误导。
 */

type LedgerEntryRowProps = {
  source: CostSource;
  timeLabel: string;
  title: string;
  subtitle?: string;
  inputTokens: number;
  outputTokens: number;
  usd: number | null;
  cny: number | null;
};

export function LedgerEntryRow({
  source,
  timeLabel,
  title,
  subtitle,
  inputTokens,
  outputTokens,
  usd,
  cny,
}: LedgerEntryRowProps) {
  const theme = useColorTheme();

  return (
    <View style={styles.row} testID={`ledger-row-${source}`}>
      <View style={styles.topLine}>
        <SourceBadge source={source} />
        <Text style={[styles.time, { color: theme.colors.textTertiary }]}>
          {timeLabel}
        </Text>
      </View>

      <View style={styles.titleLine}>
        <Text
          ellipsizeMode="tail"
          numberOfLines={1}
          style={[styles.title, { color: theme.colors.text }]}
        >
          {title}
        </Text>
        <View style={styles.amounts}>
          {source === 'pc-ccswitch' ? (
            <Text style={[styles.usd, { color: theme.colors.text }]}>
              {formatUsdAmount(usd)}
            </Text>
          ) : null}
          <Text style={[styles.cny, { color: theme.colors.textSecondary }]}>
            {formatCnyFromYuan(cny)}
          </Text>
        </View>
      </View>

      {subtitle !== undefined ? (
        <Text
          ellipsizeMode="tail"
          numberOfLines={1}
          style={[styles.meta, { color: theme.colors.textTertiary }]}
        >
          {subtitle}
        </Text>
      ) : null}

      <Text style={[styles.meta, { color: theme.colors.textSecondary }]}>
        输入 {formatTokenCount(inputTokens)} · 输出{' '}
        {formatTokenCount(outputTokens)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  topLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  time: {
    ...typography.caption,
    marginLeft: 'auto',
  },
  titleLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: 2,
  },
  title: {
    ...typography.subheadline,
    flexShrink: 1,
    fontWeight: '600',
    minWidth: 0,
  },
  amounts: {
    alignItems: 'flex-end',
    gap: 2,
    marginLeft: 'auto',
  },
  usd: {
    ...typography.footnote,
    fontWeight: '600',
  },
  cny: {
    ...typography.footnote,
  },
  meta: {
    ...typography.footnote,
  },
});
