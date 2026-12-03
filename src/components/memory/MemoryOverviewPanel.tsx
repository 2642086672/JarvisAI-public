import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';

/** ISO-8601 → 本地 `YYYY-MM-DD HH:mm`。无法解析时返回原始文本。 */
export function formatUpdatedAt(value: string): string {
  if (!value) {
    return '尚未加载';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const pad = (input: number) => (input < 10 ? `0${input}` : String(input));
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

const REASON_LABELS: Record<string, string> = {
  credential: '凭据类',
  pii: '个人信息类',
  personal_sensitive: '受保护类别',
  expired: '已过期',
  empty: '空内容',
};

type MemoryOverviewPanelProps = {
  overview: JmeOverview | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  enabled: boolean;
  /** AI 整理进行中 / 结果说明（JME-MEMORY-OVERVIEW-01）。 */
  organizing: boolean;
  organizeNote: string | null;
  /** 点击摘要跳转到对应原始记忆。 */
  onOpenMemory: (memoryId: string) => void;
  onRefresh: () => void;
  onRetry: () => void;
  onOrganize: () => void;
};

/**
 * 记忆汇总（JME-MEMORY-OVERVIEW-01）。
 *
 * 位置：记忆 / 整理切换栏下方、统计卡片上方。
 * 展示的全部是 JME 真实 ACTIVE 记忆的抽取式摘录，每项可点击跳回原始记忆。
 * 该组件不写入任何数据，也不缓存到持久化存储。
 */
export function MemoryOverviewPanel({
  overview,
  loading,
  refreshing,
  error,
  enabled,
  organizing,
  organizeNote,
  onOpenMemory,
  onRefresh,
  onRetry,
  onOrganize,
}: MemoryOverviewPanelProps) {
  const theme = useColorTheme();
  const [expanded, setExpanded] = useState(false);

  const visibleCategories = useMemo(
    () => (overview?.categories ?? []).filter((item) => item.available),
    [overview],
  );
  const hiddenCategories = useMemo(
    () => (overview?.categories ?? []).filter((item) => !item.available),
    [overview],
  );

  const updatedLabel = overview
    ? formatUpdatedAt(overview.generated_at)
    : '尚未加载';
  const excludedCount = overview?.excluded_count ?? 0;

  // R2/B-3：整理来源必须如实显示，不能把本地整理说成服务端整理。
  const aiSourceLabel = useMemo(() => {
    if (overview === null || !overview.ai_enhanced) {
      return null;
    }
    const model = overview.ai_model ?? null;
    if (overview.ai_state === 'current' && model !== null) {
      return `由本地模型整理（${model}）`;
    }
    return '由本地模型整理';
  }, [overview]);

  return (
    <Card style={[styles.card, { backgroundColor: theme.colors.bgElevated }]}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.colors.text }]}>记忆汇总</Text>
          <Text
            style={[styles.subtitle, { color: theme.colors.textSecondary }]}
            testID="memory-overview-updated"
          >
            {loading && overview === null
              ? '正在汇总真实记忆…'
              : `最近更新：${updatedLabel}`}
          </Text>
          {overview?.ai_state === 'stale' ? (
            <Text
              style={[styles.subtitle, { color: theme.colors.warning }]}
              testID="memory-overview-stale"
            >
              记忆已有更新，旧摘要已隐藏，可点「重新整理」
            </Text>
          ) : null}
          {overview?.ai_enhanced ? (
            <Text
              style={[styles.subtitle, { color: theme.colors.textTertiary }]}
              testID="memory-overview-ai-model"
            >
              {aiSourceLabel}
            </Text>
          ) : null}
          {overview?.ai_enhanced ? (
            <Text
              style={[styles.disclaimer, { color: theme.colors.warning }]}
              testID="memory-overview-ai-disclaimer"
            >
              AI 整理内容，可能存在误差，请以原始记忆为准
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityLabel="刷新记忆汇总"
          accessibilityRole="button"
          disabled={refreshing || loading || !enabled}
          onPress={onRefresh}
          style={({ pressed }) => [
            styles.refreshButton,
            {
              backgroundColor: theme.colors.controlBg,
              opacity: pressed || refreshing ? 0.6 : 1,
            },
          ]}
        >
          <Text style={[styles.refreshText, { color: theme.colors.accent }]}>
            {refreshing ? '汇总刷新中…' : '刷新汇总'}
          </Text>
        </Pressable>
      </View>

      {enabled && overview !== null && (overview.eligible_count ?? 0) > 0 ? (
        <View style={styles.organizeRow}>
          <Pressable
            accessibilityLabel="重新整理记忆汇总"
            accessibilityRole="button"
            disabled={organizing}
            onPress={onOrganize}
            style={({ pressed }) => [
              styles.organizeButton,
              {
                backgroundColor: theme.colors.controlBg,
                opacity: pressed || organizing ? 0.6 : 1,
              },
            ]}
          >
            <Text style={[styles.refreshText, { color: theme.colors.accent }]}>
              {organizing ? '重新整理中…' : '重新整理'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {organizeNote !== null && enabled ? (
        <Text
          style={[styles.hint, { color: theme.colors.textSecondary }]}
          testID="memory-overview-organize-note"
        >
          {organizeNote}
        </Text>
      ) : null}

      {!enabled ? (
        <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
          启用 JME 后，这里会显示基于真实记忆的汇总。
        </Text>
      ) : null}

      {enabled && error !== null && overview === null ? (
        <View style={styles.errorBox}>
          <Text style={[styles.hint, { color: theme.colors.danger }]}>{error}</Text>
          <Pressable
            accessibilityLabel="重试加载记忆汇总"
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [
              styles.retryButton,
              { backgroundColor: theme.colors.controlBg, opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Text style={[styles.refreshText, { color: theme.colors.accent }]}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {enabled && error !== null && overview !== null ? (
        <Text style={[styles.hint, { color: theme.colors.warning }]}>
          刷新失败，当前显示的是上次成功结果：{error}
        </Text>
      ) : null}

      {enabled && overview != null && (overview.eligible_count ?? 0) === 0 ? (
        <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
          暂无可用于汇总的记忆。对助手说“记住……”即可开始积累。
        </Text>
      ) : null}

      {enabled && overview != null && (overview.eligible_count ?? 0) > 0 && visibleCategories.length === 0 ? (
        <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
          现有记忆都涉及受保护类别，因此没有可展示的摘要。
        </Text>
      ) : null}

      {visibleCategories.length > 0 ? (
        <View style={styles.categoryList}>
          {(expanded ? visibleCategories : visibleCategories.slice(0, 3)).map((category) => (
            <CategoryBlock
              category={category}
              expanded={expanded}
              key={category.key}
              onOpenMemory={onOpenMemory}
            />
          ))}
        </View>
      ) : null}

      {visibleCategories.length > 3 ? (
        <Pressable
          accessibilityLabel={expanded ? '收起记忆汇总' : '展开全部记忆汇总'}
          accessibilityRole="button"
          onPress={() => setExpanded((value) => !value)}
          style={({ pressed }) => [
            styles.expandButton,
            { backgroundColor: theme.colors.controlBg, opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Text style={[styles.expandText, { color: theme.colors.accent }]}>
            {expanded
              ? '收起'
              : `展开全部 ${visibleCategories.length} 个分类`}
          </Text>
        </Pressable>
      ) : null}

      {overview != null && visibleCategories.length > 0 ? (
        <Text style={[styles.footer, { color: theme.colors.textTertiary }]}>
          {`基于 ${overview.eligible_count} 条生效记忆，摘要为原文摘录。`}
          {excludedCount > 0 ? `已排除 ${excludedCount} 条受保护或失效记忆。` : ''}
          {hiddenCategories.length > 0
            ? `暂无内容：${hiddenCategories.map((item) => item.title).join('、')}。`
            : ''}
        </Text>
      ) : null}
    </Card>
  );
}

function CategoryBlock({
  category,
  expanded,
  onOpenMemory,
}: {
  category: JmeOverviewCategory;
  expanded: boolean;
  onOpenMemory: (memoryId: string) => void;
}) {
  const theme = useColorTheme();
  const items = expanded ? category.items : category.items.slice(0, 2);

  return (
    <View style={styles.category}>
      <View style={styles.categoryHeader}>
        <Text style={[styles.categoryTitle, { color: theme.colors.text }]}>
          {category.title}
        </Text>
        <Text style={[styles.categoryCount, { color: theme.colors.textTertiary }]}>
          {`${category.item_count} 条`}
        </Text>
      </View>
      {category.summary.length > 0 || (category.ai_summary ?? '').length > 0 ? (
        <Text
          style={[styles.categorySummary, { color: theme.colors.textSecondary }]}
          testID={`memory-overview-summary-${category.key}`}
        >
          {category.ai_summary ?? category.summary}
        </Text>
      ) : null}
      {category.uncertain ? (
        <Text
          style={[styles.uncertain, { color: theme.colors.warning }]}
          testID={`memory-overview-uncertain-${category.key}`}
        >
          {category.conflicts[0]?.note ?? '这一主题存在不一致的记忆，未做取舍。'}
        </Text>
      ) : null}
      {items.map((item) => (
        <Pressable
          accessibilityHint="查看这条摘要对应的原始记忆"
          accessibilityLabel={`查看原始记忆：${item.excerpt}`}
          accessibilityRole="button"
          key={item.memory_id}
          onPress={() => onOpenMemory(item.memory_id)}
          style={({ pressed }) => [
            styles.item,
            { backgroundColor: theme.colors.controlBg, opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Text
            numberOfLines={2}
            style={[styles.itemText, { color: theme.colors.text }]}
          >
            {item.excerpt}
          </Text>
          <Text style={[styles.itemLink, { color: theme.colors.accent }]}>
            查看原始记忆
          </Text>
        </Pressable>
      ))}
      {category.truncated && !expanded ? (
        <Text style={[styles.truncated, { color: theme.colors.textTertiary }]}>
          {`还有 ${Math.max(0, category.item_count - items.length)} 条未展示`}
        </Text>
      ) : null}
    </View>
  );
}

/** 供外部复用的排除原因文案（不包含任何记忆内容）。 */
export function describeExcludedReasons(
  reasons: Readonly<Record<string, number>>,
): string {
  return Object.entries(reasons)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${REASON_LABELS[key] ?? key} ${count} 条`)
    .join('，');
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  headerRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...typography.title2,
    fontWeight: '600',
  },
  subtitle: {
    ...typography.footnote,
  },
  refreshButton: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  refreshText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  organizeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  organizeButton: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  disclaimer: {
    ...typography.caption,
  },
  aiTag: {
    ...typography.caption,
  },
  hint: {
    ...typography.footnote,
  },
  errorBox: {
    gap: spacing.xs,
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  categoryList: {
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  category: {
    gap: spacing.xs,
  },
  categoryHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  categoryTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  categoryCount: {
    ...typography.caption,
  },
  categorySummary: {
    ...typography.footnote,
  },
  uncertain: {
    ...typography.footnote,
  },
  item: {
    borderRadius: radii.small,
    gap: 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  itemText: {
    ...typography.footnote,
  },
  itemLink: {
    ...typography.caption,
    fontWeight: '600',
  },
  truncated: {
    ...typography.caption,
  },
  expandButton: {
    alignItems: 'center',
    borderRadius: radii.small,
    marginTop: spacing.xs,
    paddingVertical: spacing.sm,
  },
  expandText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  footer: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
});
