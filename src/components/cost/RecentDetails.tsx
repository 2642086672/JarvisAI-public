import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import {
  Button,
  EmptyState,
  GroupedSection,
  LoadingState,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  DEFAULT_LEDGER_LIMIT,
  loadUnifiedLedger,
} from '@/services/cost/ccSwitchSyncService';
import type { LedgerItem } from '@/types/ccSwitchUsage';
import type { CostScope } from '@/types/ccSwitchUsage';
import { formatClock, formatDate } from '@/utils/format';
import { LedgerEntryRow } from './LedgerEntryRow';

/**
 * 成本页「最近明细」区块（COST-CCSWITCH-01）。
 *
 * 布局契约：数据看板在上，明细在下；总览只渲染最新 RECENT_DETAIL_LIMIT 条，
 * 完整流水由「查看更多」跳转统一账本页（/ledger），不在本页无限展开。
 *
 * - scope='mobile'：只读本机账本，不发起任何电脑端请求；
 * - scope='all'  ：手机端 + 电脑端合并后取最新 10 条；
 * - scope='pc'   ：只取电脑端最新 10 条；
 * - 任一来源不可用只降级该来源（固定中文提示），绝不渲染 0 元占位。
 */

export const RECENT_DETAIL_LIMIT = 10;

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; items: readonly LedgerItem[]; message: string | null }
  | { status: 'error' };

type RecentDetailsProps = {
  scope: CostScope;
  rate: number;
  onViewMore: () => void;
  /** 变更时重新拉取（例如同步完成后的 lastSyncedAt）。 */
  refreshKey?: number;
};

function matchesScope(item: LedgerItem, scope: CostScope): boolean {
  if (scope === 'all') {
    return true;
  }
  return scope === 'mobile'
    ? item.source === 'mobile'
    : item.source === 'pc-ccswitch';
}

function timeLabel(occurredAtMs: number): string {
  if (!Number.isFinite(occurredAtMs) || occurredAtMs <= 0) {
    return '时间未知';
  }
  return `${formatDate(occurredAtMs).slice(5)} ${formatClock(occurredAtMs)}`;
}

function subtitleOf(item: LedgerItem): string | undefined {
  const parts: string[] = [];
  if (item.subtitle !== null && item.subtitle.length > 0) {
    parts.push(item.subtitle);
  }
  if (item.modelOrTool.length > 0 && item.modelOrTool !== item.title) {
    parts.push(item.modelOrTool);
  }
  if (item.status !== null && item.status.length > 0) {
    parts.push(
      item.source === 'mobile' ? item.status : `HTTP ${item.status}`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function RecentDetails({
  scope,
  rate,
  onViewMore,
  refreshKey,
}: RecentDetailsProps) {
  const theme = useColorTheme();
  const [state, setState] = useState<DetailState>({ status: 'loading' });

  const load = useCallback(
    async (targetScope: CostScope, usdToCnyRate: number) => {
      setState({ status: 'loading' });
      try {
        // 手机端视图不发电脑端请求：用 `client: null` 注入（未配置路径），
        // 仍能拿到本机账本流水，且不会向 pc-bridge 发起任何请求。
        const result = await loadUnifiedLedger({
          limit: DEFAULT_LEDGER_LIMIT,
          usdToCnyRate,
          ...(targetScope === 'mobile' ? { deps: { client: null } } : {}),
        });
        setState({
          status: 'ready',
          items: result.items,
          message: result.message,
        });
      } catch {
        setState({ status: 'error' });
      }
    },
    [],
  );

  useEffect(() => {
    void load(scope, rate);
  }, [load, scope, rate, refreshKey]);

  const scoped =
    state.status === 'ready'
      ? state.items.filter((item) => matchesScope(item, scope))
      : [];
  const items = scoped.slice(0, RECENT_DETAIL_LIMIT);

  const meta = (() => {
    if (state.status === 'loading') {
      return '正在读取流水…';
    }
    if (state.status === 'error') {
      return '流水读取失败，可到统一账本页重试。';
    }
    if (items.length === 0) {
      return scope === 'pc'
        ? '电脑端暂无流水。'
        : scope === 'mobile'
          ? '手机端本地账本暂无流水。'
          : '手机端与电脑端都暂无流水。';
    }
    return `最近 ${items.length} 条（最多 ${RECENT_DETAIL_LIMIT} 条）· 按时间倒序`;
  })();

  return (
    <>
      <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
        明细
      </Text>
      <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
        {meta}
      </Text>

      {state.status === 'loading' ? (
        <LoadingState label="正在读取流水…" />
      ) : null}

      {state.status === 'ready' && state.message !== null ? (
        <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
          {state.message}
        </Text>
      ) : null}

      {state.status === 'ready' && items.length === 0 ? (
        <EmptyState
          description="统一账本页可重试并查看全部来源。"
          icon="list.bullet.rectangle"
          onAction={onViewMore}
          actionLabel="查看更多"
          title="还没有流水"
        />
      ) : null}

      {items.length > 0 ? (
        <GroupedSection
          footer="手机端金额只显示 CNY；电脑端同时显示 USD 原值与按当前汇率折算的 CNY。"
          title="最近流水"
        >
          {items.map((item) => (
            <LedgerEntryRow
              cny={item.costCny}
              inputTokens={item.inputTokens}
              key={item.id}
              outputTokens={item.outputTokens}
              source={item.source}
              subtitle={subtitleOf(item)}
              timeLabel={timeLabel(item.occurredAtMs)}
              title={item.title}
              usd={item.costUsd}
            />
          ))}
        </GroupedSection>
      ) : null}

      <Button
        onPress={onViewMore}
        style={styles.moreButton}
        testID="open-unified-ledger"
        title="查看更多 →"
        variant="secondary"
      />
    </>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    ...typography.footnote,
    marginLeft: spacing.lg,
    textTransform: 'uppercase',
  },
  meta: {
    ...typography.footnote,
    marginHorizontal: spacing.lg,
  },
  moreButton: {
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
});
