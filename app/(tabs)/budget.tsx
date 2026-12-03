import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  GradientCard,
  GroupedSection,
  IconBadge,
  LoadingState,
  ProgressBar,
  Row,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import type { ProgressTone } from '@/components/ui/ProgressBar';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useCostStore } from '@/stores/costStore';
import { readJmrCostStatus } from '@/services/cost/jmrCostStatus';
import {
  DEFAULT_BUDGET_THRESHOLDS,
  validateBudgetConfig,
  type BudgetConfig,
} from '@/services/budget/budgetSettings';
import type { JmrStatus } from '@/types/jmr';
import type {
  CostBudgetScope,
  CostCenterSnapshot,
  CostDailyPoint,
  CostGovernanceLevel,
  CostRange,
  CostUsageRecord,
} from '@/types/cost';
import {
  COST_RANGE_OPTIONS,
  governanceLevelLabel,
  REQUEST_STATUS_LABELS,
  USAGE_SOURCE_LABELS,
  formatCostPercent,
  formatCnyAmount,
  isAbnormalUsage,
} from '@/services/cost/costCenterMath';
import { formatClock, formatDate, formatTokenCount } from '@/utils/format';

/**
 * 成本 Tab（COST-UI-01）。
 *
 * 数据全部来自本机 SQLite 的真实账本：
 * api_usage_logs（entry_source='app'，voided_at IS NULL）
 * + budget_periods（ledger='dev'，period_key='once'）。
 *
 * 页面不写入流水、不生成演示金额；预算上限与阈值只能在「自定义预算」中修改（UI-POLISH-02）。
 * 没有数据的指标显示“暂无数据”；没有预算来源的维度显示“未配置”。
 */

type CostTab = 'overview' | 'records' | 'budget' | 'governance';

const TABS: readonly SegmentedControlOption<CostTab>[] = [
  { value: 'overview', label: '总览' },
  { value: 'records', label: '流水' },
  { value: 'budget', label: '预算' },
  { value: 'governance', label: '治理' },
];

const RANGE_OPTIONS: readonly SegmentedControlOption<CostRange>[] =
  COST_RANGE_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  }));

const DEFAULT_THRESHOLDS = DEFAULT_BUDGET_THRESHOLDS;
const EMPTY_TREND: readonly CostDailyPoint[] = [];

const LEVEL_ORDER: readonly CostGovernanceLevel[] = [
  'ok',
  'warn50',
  'warn80',
  'warn90',
  'exhausted',
];

function budgetTone(level: CostGovernanceLevel | null): ProgressTone {
  switch (level) {
    case 'exhausted':
      return 'danger';
    case 'warn50':
    case 'warn80':
    case 'warn90':
      return 'warning';
    case 'ok':
      return 'success';
    default:
      return 'accent';
  }
}

function statusColor(
  status: CostUsageRecord['requestStatus'],
  colors: ReturnType<typeof useColorTheme>['colors'],
): string {
  switch (status) {
    case 'success':
      return colors.success;
    case 'failed':
      return colors.danger;
    case 'aborted':
      return colors.textSecondary;
    case 'interrupted':
      return colors.warning;
  }
}

function localDayKey(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value));
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfLocalDayOffset(nowMs: number, offsetDays: number): number {
  const date = new Date(nowMs);
  date.setDate(date.getDate() + offsetDays);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}



export default function CostScreen() {
  const theme = useColorTheme();
  const status = useCostStore((state) => state.status);
  const snapshot = useCostStore((state) => state.snapshot);
  const errorMessage = useCostStore((state) => state.errorMessage);
  const load = useCostStore((state) => state.load);
  const refresh = useCostStore((state) => state.refresh);

  const [tab, setTab] = useState<CostTab>('overview');

  useEffect(() => {
    void load();
  }, [load]);

  const isLoading = status === 'idle' || status === 'loading';
  const isError = status === 'error';

  return (
    <Screen subtitle="真实调用流水与预算。" title="成本">

      <View style={styles.toolbar}>
        <Text style={[styles.count, { color: theme.colors.textSecondary }]}>
          {snapshot !== null && status === 'ready'
            ? snapshot.hasUsage
              ? `累计 ${snapshot.total.requests} 条流水`
              : '暂无成本流水'
            : '成本账本'}
        </Text>
        <Button
          disabled={isLoading}
          onPress={() => void refresh()}
          style={styles.refreshButton}
          title={isLoading ? '读取中…' : '刷新'}
          variant="secondary"
        />
      </View>

      <SegmentedControl
        onChange={setTab}
        options={TABS}
        value={tab}
      />

      {isLoading ? <LoadingState label="正在读取本机成本账本…" /> : null}

      {isError ? (
        <View style={styles.errorBlock}>
          <Banner
            message={errorMessage ?? '读取本机成本账本失败，请稍后重试。'}
            title="读取失败"
            variant="danger"
          />
          <EmptyState
            actionLabel="重试"
            description="未能读取 SQLite 成本账本，因此不展示任何金额、Token 或请求次数。"
            icon="yensign.circle"
            onAction={() => void refresh()}
            title="无法读取成本数据"
          />
        </View>
      ) : null}

      {status === 'ready' && snapshot !== null ? (
        <>
          {tab === 'overview' ? <OverviewTab snapshot={snapshot} /> : null}
          {tab === 'records' ? (
            <RecordsTab
              onChangeRange={(range) => void load(range)}
              snapshot={snapshot}
            />
          ) : null}
          {tab === 'budget' ? <BudgetTab snapshot={snapshot} /> : null}
          {tab === 'governance' ? (
            <GovernanceTab snapshot={snapshot} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function OverviewTab({ snapshot }: { snapshot: CostCenterSnapshot }) {
  const theme = useColorTheme();
  const dev = snapshot.budget.dev;
  const level = snapshot.governance.level;
  const thresholds = snapshot.governance.thresholds ?? DEFAULT_THRESHOLDS;
  const nowMs = snapshot.generatedAt;
  // 趋势、昨日、日均统一来自 dailyTrend（近 30 天真实流水按日聚合），
  // 不再依赖当前时间筛选与 50 条明细，避免「总计 90 条、趋势 0 天」。
  const trend = snapshot.dailyTrend ?? EMPTY_TREND;
  const dailyCosts = useMemo(
    () =>
      trend.map((point) => ({
        day: localDayKey(point.dayStartMs),
        costMicroCny: point.costMicroCny,
      })),
    [trend],
  );
  const yesterdayStart = startOfLocalDayOffset(nowMs, -1);
  const yesterdayPoint = trend.find(
    (point) => point.dayStartMs === yesterdayStart,
  );
  const yesterdayCost = yesterdayPoint ? yesterdayPoint.costMicroCny : null;
  const averageDailyCost =
    dailyCosts.length > 0
      ? Math.round(
          dailyCosts.reduce((sum, item) => sum + item.costMicroCny, 0) /
            dailyCosts.length,
        )
      : null;
  const maxDailyCost = dailyCosts.reduce(
    (max, item) => Math.max(max, item.costMicroCny),
    0,
  );
  const chartDays = dailyCosts.slice(-7);

  return (
    <>
      <GradientCard testID="budget-hero">
        <View style={styles.heroTop}>
          <View style={styles.heroBlock}>
            <Text style={styles.heroLabel}>本月已用成本</Text>
            <Text style={styles.heroAmount}>
              {snapshot.month.requests > 0
                ? formatCnyAmount(snapshot.month.costMicroCny)
                : '暂无数据'}
            </Text>
          </View>
          <View style={[styles.heroBlock, styles.heroRight]}>
            <Text style={styles.heroLabel}>预算上限</Text>
            <Text style={styles.heroBudget}>
              {dev.configured ? formatCnyAmount(dev.totalMicroCny) : '未配置'}
            </Text>
          </View>
        </View>
        <View style={styles.heroProgress}>
          <ProgressBar tone="brand" value={dev.usageRatio ?? 0} />
          <View style={styles.heroFoot}>
            <Text style={styles.heroFootText}>
              {dev.configured ? formatCostPercent(dev.usageRatio) : '—'}
            </Text>
            <Text style={styles.heroFootText}>
              剩余{' '}
              {dev.configured ? formatCnyAmount(dev.remainingMicroCny) : '—'}
            </Text>
          </View>
        </View>
      </GradientCard>

      {!dev.configured ? (
        <Banner
          message="尚未建立预算周期，本页不会显示 0 元预算。可在「预算」页签中设置上限。"
          title="预算未配置"
          variant="warning"
        />
      ) : null}

      <Card style={styles.trendCard}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            成本趋势
          </Text>
          <Text style={[styles.cardMeta, { color: theme.colors.textTertiary }]}>
            近 30 天 · {dailyCosts.length} 天有流水
          </Text>
        </View>
        {chartDays.length === 0 ? (
          <>
            <Text style={[styles.trendEmpty, { color: theme.colors.textSecondary }]}>
              暂无数据
            </Text>
            <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
              近 30 天没有按日流水，暂不绘制趋势。
            </Text>
          </>
        ) : (
          <View style={styles.chartRow}>
            {chartDays.map((item) => {
              const ratio =
                maxDailyCost > 0 ? item.costMicroCny / maxDailyCost : 0;
              return (
                <View
                  accessibilityLabel={`${item.day} 成本 ${formatCnyAmount(
                    item.costMicroCny,
                  )}`}
                  key={item.day}
                  style={styles.chartColumn}
                >
                  <View style={styles.chartTrack}>
                    <View
                      style={[
                        styles.chartBar,
                        {
                          backgroundColor: theme.colors.brandStart,
                          height: Math.max(4, Math.round(88 * ratio)),
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[styles.chartLabel, { color: theme.colors.textTertiary }]}
                  >
                    {item.day.slice(5)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
          基于本机真实流水按本地日期聚合（近 30 天，仅绘制有流水的日，最多展示最近 7 个）。
        </Text>
      </Card>

      <Card style={styles.policyCard}>
        <View style={styles.cardHeader}>
          <IconBadge
            icon="shield.fill"
            tone={
              snapshot.governance.hardStop
                ? 'red'
                : level === null
                  ? 'blue'
                  : level === 'ok'
                    ? 'green'
                    : 'orange'
            }
          />
          <View style={styles.cardHeaderText}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
              策略状态
            </Text>
            <Text style={[styles.cardMeta, { color: theme.colors.textSecondary }]}>
              {level === null
                ? '无法判定：缺少 dev 预算周期'
                : `当前：${governanceLevelLabel(
                    level,
                    thresholds,
                    snapshot.governance.hardStopEnabled !== false,
                  )}`}
            </Text>
          </View>
        </View>
        <PolicyRow level={level} threshold="warn50" title={`预警 ${thresholds[0]}%`} />
        <PolicyRow level={level} threshold="warn80" title={`预警 ${thresholds[1]}%`} />
        <PolicyRow level={level} threshold="warn90" title={`预警 ${thresholds[2]}%`} />
        <View style={styles.policyRow}>
          <Text style={[styles.policyTitle, { color: theme.colors.text }]}>
            硬停止 100%
          </Text>
          <Text
            style={[
              styles.policyValue,
              {
                color: snapshot.governance.hardStop
                  ? theme.colors.danger
                  : theme.colors.textTertiary,
              },
            ]}
          >
            {level === null
              ? '无法判定'
              : snapshot.governance.hardStop
                ? '已硬停'
                : level === 'exhausted' &&
                    snapshot.governance.hardStopEnabled === false
                  ? '已关闭，超额不拦截'
                  : '未触发'}
          </Text>
        </View>
      </Card>

      <GroupedSection
        footer="按设备本地时区统计；昨日与日均基于近 30 天的真实流水，缺失时显示“—”。"
        title="今日 / 昨日 / 日均"
      >
        <Row
          title="今日"
          value={
            snapshot.today.requests > 0
              ? formatCnyAmount(snapshot.today.costMicroCny)
              : '—'
          }
        />
        <Row
          title="昨日"
          value={
            yesterdayCost !== null ? formatCnyAmount(yesterdayCost) : '—'
          }
        />
        <Row
          title="日均"
          value={
            averageDailyCost !== null
              ? formatCnyAmount(averageDailyCost)
              : '—'
          }
        />
      </GroupedSection>

      <GroupedSection
        footer="金额为 CNY，展示时按分四舍五入；今日/本月按设备本地时区划分。"
        title="成本总览"
      >
        <Row
          title="累计请求数"
          value={
            snapshot.hasUsage
              ? `${snapshot.total.requests} 次`
              : '暂无数据'
          }
        />
        <Row
          title="累计输入 Token"
          value={
            snapshot.hasUsage
              ? formatTokenCount(snapshot.total.inputTokens)
              : '暂无数据'
          }
        />
        <Row
          title="累计输出 Token"
          value={
            snapshot.hasUsage
              ? formatTokenCount(snapshot.total.outputTokens)
              : '暂无数据'
          }
        />
        <Row
          title="预算状态"
          value={dev.configured ? '已配置' : '未配置'}
        />
      </GroupedSection>

      <GroupedSection
        footer={
          dev.configured
            ? snapshot.hasUsage
              ? '已用为实际结算金额；剩余已扣除在途预留。'
              : '预算周期已建立，但尚无调用流水，已用 ¥0.00 为真实读取结果。'
            : '缺少预算周期时无法计算已用、剩余与使用百分比，因此统一显示“未配置”。'
        }
        title={
          dev.configured
            ? `预算（${formatCnyAmount(dev.totalMicroCny)}）`
            : '预算'
        }
      >
        <Row title="已用" value={formatCnyAmount(dev.usedMicroCny)} />
        <Row title="在途预留" value={formatCnyAmount(dev.reservedMicroCny)} />
        <View style={styles.progressBlock}>
          {dev.configured ? (
            <ProgressBar
              label={`使用 ${formatCostPercent(dev.usageRatio)}`}
              tone={budgetTone(level)}
              value={dev.usageRatio ?? 0}
            />
          ) : (
            <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
              预算未配置，无法计算使用百分比。
            </Text>
          )}
        </View>
      </GroupedSection>

      {level !== null && level !== 'ok' && level !== 'exhausted' ? (
        <Banner
          message={`当前已用加在途预留达到 ${formatCostPercent(dev.usageRatio)}，请留意后续调用。`}
          title="预算预警"
          variant="warning"
        />
      ) : null}
    </>
  );
}

function PolicyRow({
  level,
  threshold,
  title,
}: {
  level: CostGovernanceLevel | null;
  threshold: CostGovernanceLevel;
  title: string;
}) {
  const theme = useColorTheme();
  const reached =
    level === null
      ? null
      : LEVEL_ORDER.indexOf(level) >= LEVEL_ORDER.indexOf(threshold);
  const value = reached === null ? '无法判定' : reached ? '已触发' : '未触发';
  const color =
    reached === null
      ? theme.colors.textTertiary
      : reached
        ? theme.colors.warning
        : theme.colors.textTertiary;

  return (
    <View style={styles.policyRow}>
      <Text style={[styles.policyTitle, { color: theme.colors.text }]}>
        {title}
      </Text>
      <Text style={[styles.policyValue, { color }]}>{value}</Text>
    </View>
  );
}

function RecordsTab({
  snapshot,
  onChangeRange,
}: {
  snapshot: CostCenterSnapshot;
  onChangeRange: (range: CostRange) => void;
}) {
  const theme = useColorTheme();

  return (
    <>
      <SegmentedControl
        onChange={onChangeRange}
        options={RANGE_OPTIONS}
        value={snapshot.range}
      />

      <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
        {snapshot.records.length > 0
          ? `最近 ${snapshot.records.length} 条（最多 50 条）`
          : '最近 50 条成本流水'}
      </Text>

      {snapshot.records.length === 0 ? (
        <EmptyState
          description={
            snapshot.hasUsage
              ? '当前筛选时间内没有成本流水，可切换到“全部”查看。'
              : '本机账本中还没有真实调用流水。发起一次真实聊天后，这里会显示费用记录。'
          }
          icon="yensign.circle"
          title="暂无成本流水"
        />
      ) : (
        <View style={styles.recordList}>
          {snapshot.records.map((record) => (
            <UsageRecordCard key={record.id} record={record} />
          ))}
        </View>
      )}
    </>
  );
}

function BudgetConfigEditor({ snapshot }: { snapshot: CostCenterSnapshot }) {
  const theme = useColorTheme();
  const saveConfig = useCostStore((state) => state.saveBudgetConfig);
  const dev = snapshot.budget.dev;
  const thresholds = snapshot.governance.thresholds ?? DEFAULT_THRESHOLDS;
  const hardStopOn = snapshot.governance.hardStopEnabled !== false;
  const currentLimit =
    dev.configured && dev.totalMicroCny !== null
      ? String(dev.totalMicroCny / 1_000_000)
      : '';
  const [open, setOpen] = useState(false);
  const [limitText, setLimitText] = useState(currentLimit);
  const [thresholdTexts, setThresholdTexts] = useState<readonly string[]>(
    thresholds.map(String),
  );
  const [hardStopDraft, setHardStopDraft] = useState(hardStopOn);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openEditor = () => {
    setLimitText(currentLimit);
    setThresholdTexts(thresholds.map(String));
    setHardStopDraft(hardStopOn);
    setMessage(null);
    setOpen(true);
  };

  const persist = async (config: BudgetConfig) => {
    setSaving(true);
    const error = await saveConfig(config);
    setSaving(false);
    if (error !== null) {
      setMessage(error);
      return;
    }
    setMessage(null);
    setOpen(false);
  };

  const submit = () => {
    const checked = validateBudgetConfig({
      limitCny: Number(limitText.trim()),
      thresholds: thresholdTexts.map((text) => Number(text.trim())),
      hardStopEnabled: hardStopDraft,
    });
    if (!checked.ok) {
      setMessage(checked.message);
      return;
    }
    const nextConfig = checked.config;
    if (hardStopOn && !nextConfig.hardStopEnabled) {
      Alert.alert(
        '关闭 100% 硬停？',
        '关闭后，预算用尽仍会允许新的真实请求，超出部分会照常计费，不会被拦截。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '仍然关闭',
            style: 'destructive',
            onPress: () => void persist(nextConfig),
          },
        ],
      );
      return;
    }
    void persist(nextConfig);
  };

  const summary = `上限 ${formatCnyAmount(
    dev.configured ? dev.totalMicroCny : null,
  )} · 预警 ${thresholds.join(' / ')}% · 100% 硬停${
    hardStopOn ? '开启' : '已关闭'
  }`;

  return (
    <Card style={styles.editorCard} testID="budget-editor">
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            自定义预算
          </Text>
          <Text style={[styles.cardMeta, { color: theme.colors.textSecondary }]}>
            {summary}
          </Text>
        </View>
      </View>

      {open ? (
        <View style={styles.editorBody}>
          <Text style={[styles.editorLabel, { color: theme.colors.textSecondary }]}>
            预算上限（元）
          </Text>
          <TextInput
            accessibilityLabel="预算上限（元）"
            keyboardType="decimal-pad"
            onChangeText={setLimitText}
            placeholder="例如 20"
            placeholderTextColor={theme.colors.textTertiary}
            style={[
              styles.editorInput,
              {
                color: theme.colors.text,
                borderColor: theme.colors.cardBorder,
                backgroundColor: theme.colors.bgSecondary,
              },
            ]}
            testID="budget-limit-input"
            value={limitText}
          />

          <Text style={[styles.editorLabel, { color: theme.colors.textSecondary }]}>
            预警阈值（%，从小到大）
          </Text>
          <View style={styles.thresholdRow}>
            {thresholdTexts.map((text, index) => (
              <TextInput
                accessibilityLabel={`第 ${index + 1} 档预警阈值`}
                key={index}
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={(next) =>
                  setThresholdTexts((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? next : item,
                    ),
                  )
                }
                style={[
                  styles.editorInput,
                  styles.thresholdInput,
                  {
                    color: theme.colors.text,
                    borderColor: theme.colors.cardBorder,
                    backgroundColor: theme.colors.bgSecondary,
                  },
                ]}
                testID={`budget-threshold-${index}`}
                value={text}
              />
            ))}
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.policyTitle, { color: theme.colors.text }]}>
              100% 硬停止
            </Text>
            <Switch
              onValueChange={setHardStopDraft}
              testID="budget-hardstop-switch"
              trackColor={{
                true: theme.colors.primaryFill,
                false: theme.colors.controlBg,
              }}
              value={hardStopDraft}
            />
          </View>

          {message !== null ? (
            <Text style={[styles.editorError, { color: theme.colors.danger }]}>
              {message}
            </Text>
          ) : null}

          <View style={styles.editorActions}>
            <Button
              onPress={() => setOpen(false)}
              style={styles.editorButton}
              title="取消"
              variant="secondary"
            />
            <Button
              disabled={saving}
              onPress={submit}
              style={styles.editorButton}
              testID="budget-save"
              title={saving ? '保存中…' : '保存'}
              variant="primary"
            />
          </View>
        </View>
      ) : (
        <Button
          onPress={openEditor}
          style={styles.editorOpenButton}
          testID="budget-editor-open"
          title="自定义预算"
          variant="secondary"
        />
      )}
    </Card>
  );
}

function BudgetTab({ snapshot }: { snapshot: CostCenterSnapshot }) {
  const theme = useColorTheme();
  const dev = snapshot.budget.dev;
  const level = snapshot.governance.level;

  return (
    <>
      <BudgetConfigEditor snapshot={snapshot} />

      {!dev.configured ? (
        <Banner
          message="尚未建立预算周期，无法读取预算金额、已用与剩余。可在上方设置上限。"
          title="预算未配置"
          variant="warning"
        />
      ) : null}

      <GroupedSection
        footer="预算上限来自 dev 账本的一次性周期（period_key='once'），不是月度预算；可在上方「自定义预算」修改。"
        title="预算"
      >
        <Row title="预算总额" value={formatCnyAmount(dev.totalMicroCny)} />
        <Row title="已用" value={formatCnyAmount(dev.usedMicroCny)} />
        <Row title="在途预留" value={formatCnyAmount(dev.reservedMicroCny)} />
        <Row title="剩余" value={formatCnyAmount(dev.remainingMicroCny)} />
        <Row
          title="使用百分比"
          value={
            dev.configured
              ? formatCostPercent(dev.usageRatio)
              : '未配置'
          }
        />
        <View style={styles.progressBlock}>
          {dev.configured ? (
            <ProgressBar
              label={`已用 + 在途 ${formatCostPercent(dev.usageRatio)}`}
              tone={budgetTone(level)}
              value={dev.usageRatio ?? 0}
            />
          ) : (
            <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
              预算未配置，不展示进度条。
            </Text>
          )}
        </View>
      </GroupedSection>

      <GroupedSection
        footer="当前 app 本地账本不提供日/月/单次调用维度，因此这些预算明确显示“未配置”，不会按调用金额推算。"
        title="其他预算维度"
      >
        <BudgetScopeRow scope={snapshot.budget.daily} />
        <BudgetScopeRow scope={snapshot.budget.monthly} />
        <BudgetScopeRow scope={snapshot.budget.perRequest} />
      </GroupedSection>

      <Text style={[styles.note, { color: theme.colors.textTertiary }]}>
        {dev.configured && !snapshot.hasUsage
          ? '预算周期已建立，但尚无调用流水；已用 ¥0.00 来自真实账本读取。'
          : '流水只读；预算上限与阈值可在上方「自定义预算」中修改。'}
      </Text>
    </>
  );
}

function BudgetScopeRow({ scope }: { scope: CostBudgetScope }) {
  return (
    <Row
      subtitle="当前本地账本不提供该维度"
      title={scope.label}
      value={scope.configured ? formatCnyAmount(scope.totalMicroCny) : '未配置'}
    />
  );
}

function GovernanceTab({ snapshot }: { snapshot: CostCenterSnapshot }) {
  const theme = useColorTheme();
  const dev = snapshot.budget.dev;
  const level = snapshot.governance.level;
  const consumed =
    dev.configured
      ? (dev.usedMicroCny ?? 0) + (dev.reservedMicroCny ?? 0)
      : null;
  const [jmrStatus, setJmrStatus] = useState<JmrStatus | null>(null);
  const [jmrChecked, setJmrChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readJmrCostStatus()
      .then((value) => {
        if (!cancelled) {
          setJmrStatus(value);
          setJmrChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setJmrStatus(null);
          setJmrChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      {level === null ? (
        <Banner
          message="未找到可读取的 dev 预算周期，因此无法判断 ok / warn50 / warn80 / warn90 / exhausted。"
          title="无法判定治理状态"
          variant="warning"
        />
      ) : (
        <GroupedSection
          footer="阈值与 BudgetGuard 使用同一计算口径：已用 + 在途预留 / 预算总额。"
          title="预算治理"
        >
          <Row
            title="当前状态"
            value={governanceLevelLabel(
              level,
              snapshot.governance.thresholds,
              snapshot.governance.hardStopEnabled !== false,
            )}
          />
          <Row
            title="已用 + 在途预留"
            value={formatCnyAmount(consumed)}
          />
          <Row title="预算总额" value={formatCnyAmount(dev.totalMicroCny)} />
          <View style={styles.progressBlock}>
            <ProgressBar
              label={`占用 ${formatCostPercent(dev.usageRatio)}`}
              tone={budgetTone(level)}
              value={dev.usageRatio ?? 0}
            />
          </View>
        </GroupedSection>
      )}

      {level === 'exhausted' && snapshot.governance.hardStopEnabled === false ? (
        <Banner
          message="预算已用尽，但 100% 硬停已关闭：新的真实请求仍会发起，超出部分会照常计费。请在「预算」页签中确认是否重新开启。"
          title="预算已用尽 · 硬停已关闭"
          variant="warning"
        />
      ) : null}

      {snapshot.governance.hardStop ? (
        <Banner
          message="开发预算已用尽，BudgetGuard 已进入硬停止状态，新的真实请求会被拒绝。本页不会自动恢复预算。"
          title="预算已用尽 · 硬停止"
          variant="danger"
        />
      ) : null}

      {level !== null && level !== 'ok' && level !== 'exhausted' ? (
        <Banner
          message={`已用加在途预留达到 ${formatCostPercent(dev.usageRatio)}，仍可发起请求，但请控制调用量。`}
          title="预算预警"
          variant="warning"
        />
      ) : null}

      <GroupedSection
        footer="JMR 日/月预算为 0 表示未配置；不会按调用金额推算，也不会自动开启。"
        title="JMR 成本治理"
      >
        {!jmrChecked ? (
          <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
            正在读取 JMR 状态…
          </Text>
        ) : jmrStatus === null ? (
          <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
            JMR 未连接或 JME 未启用；未显示任何推测预算。
          </Text>
        ) : (
          <>
            <Row
              title="治理运行态"
              value={jmrStatus.governance_active ? '已启用' : '未启用'}
            />
            <Row
              title="日预算"
              value={
                jmrStatus.daily_budget_cny > 0
                  ? formatCnyAmount(Math.round(jmrStatus.daily_budget_cny * 1_000_000))
                  : '未配置'
              }
            />
            <Row
              title="日成本"
              value={formatCnyAmount(Math.round(jmrStatus.daily_spend_cny * 1_000_000))}
            />
            <Row
              title="月预算"
              value={
                jmrStatus.monthly_budget_cny > 0
                  ? formatCnyAmount(Math.round(jmrStatus.monthly_budget_cny * 1_000_000))
                  : '未配置'
              }
            />
            <Row
              title="月成本"
              value={formatCnyAmount(Math.round(jmrStatus.monthly_spend_cny * 1_000_000))}
            />
            <Row title="熔断状态" value={jmrStatus.breaker_tripped ? '已熔断' : '正常'} />
            <Row
              title="自动执行授权"
              value={jmrStatus.automatic_execution_authorized ? '已开启' : '关闭'}
            />
          </>
        )}
      </GroupedSection>

      <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
        异常记录（最近 {snapshot.governance.abnormalRecords.length} 条，最多 20 条）
      </Text>
      <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
        异常 = request_status 不是 success，或 usage_source 为 reserved。
      </Text>

      {snapshot.governance.abnormalRecords.length === 0 ? (
        <Card>
          <Text style={[styles.emptyAbnormal, { color: theme.colors.textSecondary }]}>
            暂无异常记录。
          </Text>
        </Card>
      ) : (
        <View style={styles.recordList}>
          {snapshot.governance.abnormalRecords.map((record) => (
            <UsageRecordCard key={record.id} record={record} />
          ))}
        </View>
      )}

      <Text style={[styles.note, { color: theme.colors.textTertiary }]}>
        当前版本未配置模型降级链；达到预算阈值不会自动切换模型。
      </Text>
    </>
  );
}

function UsageRecordCard({ record }: { record: CostUsageRecord }) {
  const theme = useColorTheme();
  const abnormal = isAbnormalUsage(record);

  return (
    <Card style={styles.recordCard}>
      <View style={styles.recordHeader}>
        <View
          style={[styles.tag, { backgroundColor: theme.colors.controlBg }]}
        >
          <Text
            style={[
              styles.tagText,
              { color: statusColor(record.requestStatus, theme.colors) },
            ]}
          >
            {REQUEST_STATUS_LABELS[record.requestStatus]}
          </Text>
        </View>
        {abnormal ? (
          <View
            style={[styles.tag, { backgroundColor: theme.colors.controlBg }]}
          >
            <Text style={[styles.tagText, { color: theme.colors.warning }]}>
              异常
            </Text>
          </View>
        ) : null}
        <Text style={[styles.recordTime, { color: theme.colors.textTertiary }]}>
          {formatDate(record.createdAt)} {formatClock(record.createdAt)}
        </Text>
      </View>

      <View style={styles.recordTitleRow}>
        <Text
          ellipsizeMode="tail"
          numberOfLines={1}
          style={[styles.recordTitle, { color: theme.colors.text }]}
        >
          {record.providerName} · {record.modelName}
        </Text>
        <Text style={[styles.recordCost, { color: theme.colors.text }]}>
          实际成本 {formatCnyAmount(record.costMicroCny)}
        </Text>
      </View>

      <Text
        ellipsizeMode="middle"
        numberOfLines={1}
        style={[styles.recordMeta, { color: theme.colors.textSecondary }]}
      >
        请求 ID：{record.requestId}
      </Text>
      <Text style={[styles.recordMeta, { color: theme.colors.textSecondary }]}>
        输入 {formatTokenCount(record.inputTokens)} · 输出{' '}
        {formatTokenCount(record.outputTokens)} · 总计{' '}
        {formatTokenCount(record.totalTokens)}
      </Text>
      <Text style={[styles.recordMeta, { color: theme.colors.textSecondary }]}>
        request_status：{REQUEST_STATUS_LABELS[record.requestStatus]}
      </Text>
      <Text style={[styles.recordMeta, { color: theme.colors.textSecondary }]}>
        usage_source：{USAGE_SOURCE_LABELS[record.usageSource]}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  editorCard: {
    marginBottom: spacing.md,
  },
  editorBody: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  editorOpenButton: {
    marginTop: spacing.md,
  },
  editorLabel: {
    ...typography.footnote,
  },
  editorInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.body,
  },
  thresholdRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  thresholdInput: {
    flex: 1,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  editorError: {
    ...typography.footnote,
  },
  editorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  editorButton: {
    minWidth: 88,
  },
  toolbar: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  count: {
    ...typography.subheadline,
  },
  refreshButton: {
    marginLeft: 'auto',
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
  errorBlock: {
    gap: spacing.md,
  },
  progressBlock: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  hint: {
    ...typography.footnote,
  },
  note: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
  },
  sectionTitle: {
    ...typography.footnote,
    marginLeft: spacing.lg,
    textTransform: 'uppercase',
  },
  heroTop: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
  },
  heroBlock: {
    flexShrink: 1,
    gap: spacing.xs,
    minWidth: 0,
  },
  heroRight: {
    alignItems: 'flex-end',
    marginLeft: 'auto',
  },
  heroLabel: {
    ...typography.footnote,
    color: 'rgba(255, 255, 255, 0.82)',
  },
  heroAmount: {
    ...typography.largeTitle,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  heroBudget: {
    ...typography.title2,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  heroProgress: {
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  heroFoot: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroFootText: {
    ...typography.footnote,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  cardHeaderText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  cardTitle: {
    ...typography.title2,
    fontWeight: '600',
  },
  cardMeta: {
    ...typography.footnote,
  },
  trendCard: {
    gap: spacing.md,
  },
  trendEmpty: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  chartRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 120,
  },
  chartColumn: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.xs,
    minWidth: 0,
  },
  chartTrack: {
    alignItems: 'center',
    height: 88,
    justifyContent: 'flex-end',
    width: '100%',
  },
  chartBar: {
    borderRadius: radii.small,
    maxWidth: 32,
    width: '62%',
  },
  chartLabel: {
    ...typography.caption,
  },
  policyCard: {
    gap: spacing.sm,
  },
  policyRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 40,
    paddingTop: spacing.sm,
  },
  policyTitle: {
    ...typography.subheadline,
  },
  policyValue: {
    ...typography.subheadline,
    fontWeight: '600',
    marginLeft: 'auto',
  },
  recordList: {
    gap: spacing.sm,
  },
  recordCard: {
    gap: spacing.xs,
  },
  recordHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  tag: {
    borderRadius: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  tagText: {
    ...typography.caption,
    fontWeight: '600',
  },
  recordTime: {
    ...typography.caption,
    marginLeft: 'auto',
  },
  recordTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  recordTitle: {
    ...typography.subheadline,
    flexShrink: 1,
    fontWeight: '600',
    minWidth: 0,
  },
  recordCost: {
    ...typography.subheadline,
    fontWeight: '600',
    marginLeft: 'auto',
  },
  recordMeta: {
    ...typography.footnote,
    borderRadius: radii.small,
  },
  emptyAbnormal: {
    ...typography.subheadline,
  },
});
