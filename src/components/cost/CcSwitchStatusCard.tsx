import { StyleSheet, Text, View } from 'react-native';
import { Button, Card } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatClock, formatTokenCount } from '@/utils/format';

/**
 * 电脑端同步状态卡片（CC Switch）。
 *
 * 设计约束（COST-CCSWITCH-01）：
 * - 只做「轻量提示」：未配置 pc-bridge、离线、后端 available:false 时
 *   给出中文原因与重试入口，绝不遮挡或替换手机端本地账本；
 * - 电脑端同步失败不会产生任何硬停文案；
 * - 刷新按钮带 loading 态，并展示最近一次成功同步时间。
 */

export type CcSwitchSyncStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'error';

type CcSwitchStatusCardProps = {
  status: CcSwitchSyncStatus;
  message: string | null;
  lastSyncedAt: number | null;
  days: number;
  rangeLabel?: string;
  totalTokens?: number | null;
  onRefresh: () => void;
};

function statusSummary(
  status: CcSwitchSyncStatus,
  days: number,
  rangeLabel?: string,
  totalTokens?: number | null,
): string {
  const scopeText = rangeLabel ?? (days === 1 ? '当日' : `最近 ${days} 天`);
  switch (status) {
    case 'idle':
      return '尚未同步电脑端用量。';
    case 'loading':
      return `正在同步${scopeText}电脑端用量…`;
    case 'ready':
      return totalTokens !== null && totalTokens !== undefined
        ? `${scopeText}电脑端用量已就绪（Token ${formatTokenCount(totalTokens)}）。`
        : `${scopeText}电脑端用量已就绪。`;
    case 'unavailable':
      return '电脑端用量不可用，仅显示手机端账本。';
    case 'error':
      return '电脑端同步失败，仅显示手机端账本。';
  }
}

export function CcSwitchStatusCard({
  status,
  message,
  lastSyncedAt,
  days,
  rangeLabel,
  totalTokens,
  onRefresh,
}: CcSwitchStatusCardProps) {
  const theme = useColorTheme();
  const loading = status === 'loading';
  const tone =
    status === 'ready'
      ? theme.colors.success
      : status === 'error'
        ? theme.colors.danger
        : status === 'unavailable'
          ? theme.colors.warning
          : theme.colors.textSecondary;

  return (
    <Card style={styles.card} testID="cc-switch-status-card">
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.colors.text }]}>
            电脑端同步
          </Text>
          <Text style={[styles.meta, { color: tone }]}>
            {statusSummary(status, days, rangeLabel, totalTokens)}
          </Text>
        </View>
        <Button
          disabled={loading}
          onPress={onRefresh}
          style={styles.refresh}
          testID="cc-switch-refresh"
          title={loading ? '同步中…' : '刷新同步'}
          variant="secondary"
        />
      </View>

      {message !== null && message.length > 0 ? (
        <Text style={[styles.message, { color: theme.colors.textSecondary }]}>
          {message}
        </Text>
      ) : null}

      <Text style={[styles.footnote, { color: theme.colors.textTertiary }]}>
        {lastSyncedAt !== null
          ? `最近同步：${formatClock(lastSyncedAt)}`
          : '尚未完成过同步'}
        {' · '}
        电脑端金额仅用于展示与预警，100% 硬停仍只由手机端预算触发。
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  headerText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  title: {
    ...typography.title2,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
  },
  refresh: {
    marginLeft: 'auto',
    minWidth: 96,
  },
  message: {
    ...typography.footnote,
  },
  footnote: {
    ...typography.footnote,
  },
});
