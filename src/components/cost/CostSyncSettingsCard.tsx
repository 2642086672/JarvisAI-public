import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Button, Card, Row } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { MAX_USD_TO_CNY_RATE } from './costAmounts';

/**
 * 电脑端同步设置（紧凑版）：USD→CNY 汇率 + 是否把电脑端花费计入预算预警。
 *
 * 关键边界：这里的开关只影响 50%/80%/90% 预警的展示口径，
 * 不会改变 100% 硬停判定（硬停只针对手机端本地预算）。
 */

type CostSyncSettingsCardProps = {
  rateText: string;
  onRateTextChange: (text: string) => void;
  includeInAlerts: boolean;
  onToggleAlerts: (next: boolean) => void;
  saving: boolean;
  onSave: () => void;
  message: string | null;
  messageTone: 'success' | 'danger';
  includeInAlertsDisabled?: boolean;
  onOpenLedger: () => void;
};

export function CostSyncSettingsCard({
  rateText,
  onRateTextChange,
  includeInAlerts,
  onToggleAlerts,
  saving,
  onSave,
  message,
  messageTone,
  includeInAlertsDisabled = false,
  onOpenLedger,
}: CostSyncSettingsCardProps) {
  const theme = useColorTheme();

  return (
    <Card style={styles.card} testID="cost-sync-settings">
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.text }]}>
          电脑端同步设置
        </Text>
        <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
          仅影响展示与预警口径
        </Text>
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
          USD→CNY 汇率（0 - {MAX_USD_TO_CNY_RATE}）
        </Text>
        <TextInput
          accessibilityLabel="USD→CNY 汇率"
          keyboardType="decimal-pad"
          onChangeText={onRateTextChange}
          placeholder="7.2"
          placeholderTextColor={theme.colors.textTertiary}
          style={[
            styles.input,
            {
              backgroundColor: theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
              color: theme.colors.text,
            },
          ]}
          testID="cost-rate-input"
          value={rateText}
        />
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.label, { color: theme.colors.text }]}>
          将电脑端花费计入预算预警
        </Text>
        <Switch
          disabled={includeInAlertsDisabled}
          onValueChange={onToggleAlerts}
          testID="cost-alerts-switch"
          trackColor={{
            false: theme.colors.controlBg,
            true: theme.colors.primaryFill,
          }}
          value={includeInAlerts}
        />
      </View>
      <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
        开启后，50% / 80% / 90% 预警会额外展示电脑端折算金额；100% 硬停仍只统计手机端预算。
      </Text>

      {message !== null ? (
        <Text
          style={[
            styles.message,
            {
              color:
                messageTone === 'success'
                  ? theme.colors.success
                  : theme.colors.danger,
            },
          ]}
        >
          {message}
        </Text>
      ) : null}

      <Button
        disabled={saving}
        onPress={onSave}
        style={styles.save}
        testID="cost-settings-save"
        title={saving ? '保存中…' : '保存设置'}
        variant="secondary"
      />

      <View
        style={[
          styles.ledgerBlock,
          {
            borderTopColor: theme.colors.separator,
            borderTopWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        <Row
          onPress={onOpenLedger}
          subtitle="手机端 + 电脑端合并流水"
          title="统一账本明细"
        />
      </View>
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
  field: {
    gap: spacing.xs,
  },
  label: {
    ...typography.subheadline,
  },
  input: {
    ...typography.body,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  switchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  hint: {
    ...typography.footnote,
  },
  message: {
    ...typography.footnote,
    fontWeight: '600',
  },
  save: {
    marginTop: spacing.xs,
  },
  ledgerBlock: {
    marginHorizontal: -spacing.lg,
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
  },
});
