import { useCallback, useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import {
  Banner,
  EmptyState,
  GroupedSection,
  LoadingState,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { LedgerEntryRow } from '@/components/cost/LedgerEntryRow';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { REQUEST_STATUS_LABELS } from '@/services/cost/costCenterMath';
import { loadUnifiedLedger } from '@/services/cost/ccSwitchSyncService';
import { useCcSwitchCostStore } from '@/stores/ccSwitchCostStore';
import type { LedgerItem } from '@/types/ccSwitchUsage';
import { formatClock, formatDate } from '@/utils/format';

/**
 * 统一账本明细（COST-CCSWITCH-01）。
 *
 * 数据来源：
 * - 手机端：CostCenterSnapshot.records（本地 SQLite 真实流水）；
 * - 电脑端：CC Switch logs（pc-bridge 只读接口）。
 *
 * 任一侧不可用都只降级该来源并展示固定中文提示；
 * 金额为 0 的真实流水会照实显示，未读取到数据时用空态而不是 0 元占位。
 */

type LedgerFilter = 'all' | 'mobile' | 'pc';

const FILTERS: readonly SegmentedControlOption<LedgerFilter>[] = [
  { value: 'all', label: '全部' },
  { value: 'mobile', label: '手机端' },
  { value: 'pc', label: '电脑端' },
];

const LEDGER_LIMIT = 50;

type LedgerState =
  | { status: 'loading' }
  | {
      status: 'ready';
      items: readonly LedgerItem[];
      message: string | null;
      ccSwitchAvailable: boolean;
    }
  | { status: 'error'; message: string };

function mobileStatusLabel(status: string): string {
  return (
    (REQUEST_STATUS_LABELS as Record<string, string>)[status] ?? status
  );
}

function ledgerTimeLabel(occurredAtMs: number): string {
  if (!Number.isFinite(occurredAtMs) || occurredAtMs <= 0) {
    return '时间未知';
  }
  return `${formatDate(occurredAtMs).slice(5)} ${formatClock(occurredAtMs)}`;
}

function ledgerSubtitle(item: LedgerItem): string | undefined {
  const parts: string[] = [];
  if (item.subtitle !== null && item.subtitle.length > 0) {
    parts.push(item.subtitle);
  }
  if (item.modelOrTool.length > 0 && item.modelOrTool !== item.title) {
    parts.push(item.modelOrTool);
  }
  if (item.status !== null && item.status.length > 0) {
    parts.push(
      item.source === 'mobile'
        ? mobileStatusLabel(item.status)
        : `HTTP ${item.status}`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function matchesFilter(item: LedgerItem, filter: LedgerFilter): boolean {
  if (filter === 'all') {
    return true;
  }
  return filter === 'mobile'
    ? item.source === 'mobile'
    : item.source === 'pc-ccswitch';
}

function emptyDescription(filter: LedgerFilter): string {
  switch (filter) {
    case 'mobile':
      return '手机端本地账本还没有真实流水。发起一次真实聊天后，这里会显示费用记录。';
    case 'pc':
      return '电脑端还没有可读取的 CC Switch 流水；请确认 pc-bridge 与 CC Switch 数据库可用。';
    default:
      return '手机端与电脑端都还没有真实流水。发起一次真实调用后再查看。';
  }
}

export default function LedgerScreen() {
  const theme = useColorTheme();
  const settings = useCcSwitchCostStore((state) => state.settings);
  const hydrateSettings = useCcSwitchCostStore((state) => state.hydrateSettings);
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [state, setState] = useState<LedgerState>({ status: 'loading' });

  const rate = settings.usdToCnyRate;

  const loadLedger = useCallback(async (usdToCnyRate: number) => {
    setState({ status: 'loading' });
    try {
      const result = await loadUnifiedLedger({
        limit: LEDGER_LIMIT,
        usdToCnyRate,
      });
      setState({
        status: 'ready',
        items: result.items,
        message: result.message,
        ccSwitchAvailable: result.ccSwitchAvailable,
      });
    } catch {
      setState({
        status: 'error',
        message: '读取统一账本失败，请稍后重试。',
      });
    }
  }, []);

  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  useEffect(() => {
    void loadLedger(rate);
  }, [loadLedger, rate]);

  const retry = () => {
    void loadLedger(rate);
  };

  const items =
    state.status === 'ready'
      ? state.items.filter((item) => matchesFilter(item, filter))
      : [];

  return (
    <>
      <Stack.Screen options={{ title: '流水明细' }} />
      <Screen subtitle="手机端与电脑端（CC Switch）统一流水。" title="流水明细">
        <SegmentedControl
          onChange={setFilter}
          options={FILTERS}
          value={filter}
        />

        {state.status === 'loading' ? (
          <LoadingState label="正在读取统一账本…" />
        ) : null}

        {state.status === 'error' ? (
          <>
            <Banner
              message={state.message}
              title="读取失败"
              variant="danger"
            />
            <EmptyState
              actionLabel="重试"
              description="未读取到任何流水时不会展示 0 元占位金额。"
              icon="list.bullet.rectangle"
              onAction={retry}
              title="无法读取统一账本"
            />
          </>
        ) : null}

        {state.status === 'ready' ? (
          <>
            {state.message !== null ? (
              <Banner
                actionLabel="重试"
                message={state.message}
                onAction={retry}
                title={
                  state.ccSwitchAvailable
                    ? '电脑端提示'
                    : '电脑端用量不可用'
                }
                variant="warning"
              />
            ) : null}

            <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
              {items.length > 0
                ? `共 ${items.length} 条（最多 ${LEDGER_LIMIT} 条）· 按时间倒序`
                : `最近 ${LEDGER_LIMIT} 条统一流水`}
            </Text>

            {items.length === 0 ? (
              <EmptyState
                actionLabel="重试"
                description={emptyDescription(filter)}
                icon="list.bullet.rectangle"
                onAction={retry}
                title="还没有流水"
              />
            ) : (
              <GroupedSection
                footer="手机端金额只显示 CNY；电脑端同时显示 USD 原值与按当前汇率折算的 CNY。"
                title="统一流水"
              >
                {items.map((item) => (
                  <LedgerEntryRow
                    cny={item.costCny}
                    inputTokens={item.inputTokens}
                    key={item.id}
                    outputTokens={item.outputTokens}
                    source={item.source}
                    subtitle={ledgerSubtitle(item)}
                    timeLabel={ledgerTimeLabel(item.occurredAtMs)}
                    title={item.title}
                    usd={item.costUsd}
                  />
                ))}
              </GroupedSection>
            )}
          </>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  hint: {
    ...typography.footnote,
    paddingHorizontal: spacing.sm,
  },
});
