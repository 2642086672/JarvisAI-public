import { StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatCnyFromYuan, formatUsdAmount } from './costAmounts';

/**
 * 电脑端（CC Switch）按工具 / 按模型拆分卡片。
 *
 * 每行同时展示 USD 原值与按当前汇率折算的 CNY；
 * 只做展示，不参与任何预算硬停判定。
 */

export type CostBreakdownRow = {
  key: string;
  /** 工具名（OpenCode / Codex / Claude Code / …）或模型名。 */
  name: string;
  /** 副行：请求次数、Token 等。 */
  meta?: string;
  /** USD 原值；null 表示该行没有金额数据。 */
  usd: number | null;
  /** 折算后的人民币元；null 表示无法折算。 */
  cny: number | null;
};

type CostBreakdownCardProps = {
  title: string;
  meta?: string;
  rows: readonly CostBreakdownRow[];
  emptyText?: string;
  footer?: string;
  testID?: string;
};

export function CostBreakdownCard({
  title,
  meta,
  rows,
  emptyText = '暂无电脑端用量。',
  footer,
  testID,
}: CostBreakdownCardProps) {
  const theme = useColorTheme();
  const totalAmount = rows.reduce(
    (sum, row) => sum + Math.max(0, row.cny ?? row.usd ?? 0),
    0,
  );

  return (
    <Card style={styles.card} testID={testID}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
        {meta !== undefined ? (
          <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
            {meta}
          </Text>
        ) : null}
      </View>

      {rows.length === 0 ? (
        <Text style={[styles.empty, { color: theme.colors.textSecondary }]}>
          {emptyText}
        </Text>
      ) : (
        rows.map((row, index) => {
          const val = Math.max(0, row.cny ?? row.usd ?? 0);
          const ratio = totalAmount > 0 ? Math.min(1, val / totalAmount) : 0;
          const pct = Math.round(ratio * 100);
          return (
            <View
              key={row.key}
              style={[
                styles.rowWrap,
                index > 0
                  ? {
                      borderTopColor: theme.colors.separator,
                      borderTopWidth: StyleSheet.hairlineWidth,
                    }
                  : null,
              ]}
            >
              <View style={styles.row}>
                <View style={styles.rowText}>
                  <Text
                    ellipsizeMode="tail"
                    numberOfLines={1}
                    style={[styles.name, { color: theme.colors.text }]}
                  >
                    {row.name}
                  </Text>
                  {row.meta !== undefined ? (
                    <Text
                      ellipsizeMode="tail"
                      numberOfLines={1}
                      style={[styles.rowMeta, { color: theme.colors.textTertiary }]}
                    >
                      {row.meta}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.amounts}>
                  <Text style={[styles.usd, { color: theme.colors.text }]}>
                    {formatUsdAmount(row.usd)}
                  </Text>
                  <Text style={[styles.cny, { color: theme.colors.textSecondary }]}>
                    {formatCnyFromYuan(row.cny)}
                  </Text>
                </View>
              </View>
              <View style={styles.ratioRow}>
                <View
                  style={[styles.ratioTrack, { backgroundColor: theme.colors.bgSecondary }]}
                  testID={`breakdown-bar-${row.key}`}
                >
                  <View
                    style={[
                      styles.ratioFill,
                      {
                        width: `${pct}%`,
                        backgroundColor: theme.colors.accent,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.ratioPct, { color: theme.colors.textTertiary }]}>
                  {pct}%
                </Text>
              </View>
            </View>
          );
        })
      )}

      {footer !== undefined ? (
        <Text style={[styles.footer, { color: theme.colors.textTertiary }]}>
          {footer}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  header: {
    gap: 2,
  },
  title: {
    ...typography.title2,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
  },
  empty: {
    ...typography.subheadline,
    paddingVertical: spacing.xs,
  },
  rowWrap: {
    gap: 6,
    paddingVertical: spacing.sm,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 36,
  },
  ratioRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  ratioTrack: {
    borderRadius: 3,
    flex: 1,
    height: 5,
    overflow: 'hidden',
  },
  ratioFill: {
    borderRadius: 3,
    height: '100%',
  },
  ratioPct: {
    ...typography.caption,
    minWidth: 32,
    textAlign: 'right',
  },
  rowText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  name: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  rowMeta: {
    ...typography.footnote,
  },
  amounts: {
    alignItems: 'flex-end',
    gap: 2,
    marginLeft: 'auto',
  },
  usd: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  cny: {
    ...typography.footnote,
  },
  footer: {
    ...typography.footnote,
  },
});
