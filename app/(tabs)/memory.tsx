import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  IconBadge,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { JmeMemoryCard } from '@/components/memory/JmeMemoryCard';
import { JmeMemoryEditModal } from '@/components/memory/JmeMemoryEditModal';
import { MemoryOverviewPanel } from '@/components/memory/MemoryOverviewPanel';
import { TYPE_LABELS } from '@/components/memory/memoryTypeMeta';
import { JmrWorkspace } from '@/features/jmr';
import { initializeJmeRuntime } from '@/services/jme/jmeProvider';
import { useJmeStore } from '@/stores/jmeStore';
import {
  useJmeManagementStore,
  type JmeMemorySummary,
} from '@/stores/jmeManagementStore';
import { useJmrStore } from '@/stores/jmrStore';
import type { JmeMemoryType } from '@/types/jme';

type MemoryTab = 'memories' | 'pending';

const TABS: readonly SegmentedControlOption<MemoryTab>[] = [
  { value: 'memories', label: '记忆' },
  { value: 'pending', label: '整理' },
];

export default function MemoryScreen() {
  const theme = useColorTheme();
  const settings = useJmeStore((state) => state.settings);
  const hydrateSettings = useJmeStore((state) => state.hydrate);
  const managementError = useJmeManagementStore((state) => state.error);
  const loading = useJmeManagementStore((state) => state.loading);
  const memories = useJmeManagementStore((state) => state.memories);
  const memoryTotal = useJmeManagementStore((state) => state.memoryTotal);
  const overview = useJmeManagementStore((state) => state.overview);
  const loadOverview = useJmeManagementStore((state) => state.loadOverview);
  const loadMemories = useJmeManagementStore((state) => state.loadMemories);
  const loadCandidates = useJmeManagementStore((state) => state.loadCandidates);
  const updateMemory = useJmeManagementStore((state) => state.updateMemory);
  const requestForget = useJmeManagementStore((state) => state.requestForget);
  const confirmForget = useJmeManagementStore((state) => state.confirmForget);
  const cancelForget = useJmeManagementStore((state) => state.cancelForget);
  const loadMemoryOverview = useJmeManagementStore(
    (state) => state.loadMemoryOverview,
  );
  const memoryOverview = useJmeManagementStore((state) => state.memoryOverview);
  const memoryOverviewLoading = useJmeManagementStore(
    (state) => state.memoryOverviewLoading,
  );
  const memoryOverviewRefreshing = useJmeManagementStore(
    (state) => state.memoryOverviewRefreshing,
  );
  const memoryOverviewError = useJmeManagementStore(
    (state) => state.memoryOverviewError,
  );
  const memoryOverviewOrganizing = useJmeManagementStore(
    (state) => state.memoryOverviewOrganizing,
  );
  const memoryOverviewOrganizeNote = useJmeManagementStore(
    (state) => state.memoryOverviewOrganizeNote,
  );
  const organizeMemoryOverview = useJmeManagementStore(
    (state) => state.organizeMemoryOverview,
  );
  const jmrPending = useJmrStore((state) => state.pendingTotal);
  const refreshJmr = useJmrStore((state) => state.refresh);

  const [tab, setTab] = useState<MemoryTab>('memories');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<JmeMemoryType | 'all'>('all');
  const [filtersVisible, setFiltersVisible] = useState(true);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<JmeMemorySummary | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  useEffect(() => {
    if (!settings.enabled) {
      return;
    }
    void (async () => {
      await initializeJmeRuntime();
      await Promise.all([
        loadOverview(),
        loadMemories(),
        loadCandidates(),
        refreshJmr(),
        loadMemoryOverview(),
      ]);
    })();
  }, [
    loadCandidates,
    loadMemories,
    loadMemoryOverview,
    loadOverview,
    refreshJmr,
    settings.enabled,
  ]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return memories.filter((item) => {
      const matchesType = typeFilter === 'all' || item.memory_type === typeFilter;
      const matchesQuery =
        normalized.length === 0 ||
        item.content.toLowerCase().includes(normalized) ||
        (item.summary ?? '').toLowerCase().includes(normalized);
      return matchesType && matchesQuery;
    });
  }, [memories, query, typeFilter]);

  const refresh = useCallback(() => {
    void Promise.all([
      loadOverview(),
      loadMemories(),
      loadCandidates(),
      refreshJmr(),
      loadMemoryOverview({ quiet: true }),
    ]);
  }, [loadCandidates, loadMemories, loadMemoryOverview, loadOverview, refreshJmr]);

  const beginForget = useCallback(
    (memory: JmeMemorySummary) => {
      void (async () => {
        const accepted = await requestForget(memory.id);
        if (!accepted) {
          return;
        }
        Alert.alert(
          '确认遗忘？',
          '确认后记忆会从检索中移除并保留审计记录；申请与执行都会记录。',
          [
            { text: '取消', style: 'cancel', onPress: cancelForget },
            {
              text: '确认遗忘',
              style: 'destructive',
              onPress: () => {
                void confirmForget(memory.id).then((ok) => {
                  if (ok) {
                    void loadOverview();
                  }
                });
              },
            },
          ],
          { cancelable: false },
        );
      })();
    },
    [cancelForget, confirmForget, loadOverview, requestForget],
  );

  const saveEdit = useCallback(
    (content: string) => {
      if (editTarget === null) {
        return;
      }
      setSaving(true);
      void updateMemory(editTarget.id, content).then((ok) => {
        setSaving(false);
        if (ok) {
          setEditTarget(null);
          void loadOverview();
        }
      });
    },
    [editTarget, loadOverview, updateMemory],
  );

  const openMemoryFromOverview = useCallback(
    (memoryId: string) => {
      const target = memories.find((item) => item.id === memoryId);
      if (target === undefined) {
        // 记忆可能在汇总生成后被遗忘或归档；不猜测内容，只提示并刷新。
        Alert.alert('这条记忆已变化', '它可能已被遗忘或归档，正在刷新列表。');
        void refresh();
        return;
      }
      setQuery('');
      setTypeFilter('all');
      setEditTarget(target);
    },
    [memories, refresh],
  );

  const typeOptions = useMemo(
    () => [
      { value: 'all' as const, label: '全部' },
      ...Object.entries(TYPE_LABELS).map(([value, label]) => ({
        value: value as JmeMemoryType,
        label,
      })),
    ],
    [],
  );

  const header = (
    <View style={styles.header}>
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchShell,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          <SymbolView
            name="magnifyingglass"
            size={18}
            tintColor={theme.colors.textTertiary}
          />
          <TextInput
            accessibilityLabel="搜索记忆"
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            onChangeText={setQuery}
            placeholder="搜索记忆内容"
            placeholderTextColor={theme.colors.textTertiary}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.colors.text }]}
            value={query}
          />
        </View>
        <Pressable
          accessibilityLabel={filtersVisible ? '收起记忆筛选' : '展开记忆筛选'}
          accessibilityRole="button"
          accessibilityState={{ expanded: filtersVisible }}
          onPress={() => setFiltersVisible((value) => !value)}
          style={({ pressed }) => [
            styles.filterButton,
            {
              backgroundColor: filtersVisible
                ? theme.colors.iconTones.blue.bg
                : theme.colors.card,
              borderColor: theme.colors.cardBorder,
              opacity: pressed ? 0.6 : 1,
            },
          ]}
        >
          <SymbolView
            name="line.3.horizontal.decrease"
            size={20}
            tintColor={
              filtersVisible
                ? theme.colors.iconTones.blue.fg
                : theme.colors.textSecondary
            }
          />
        </Pressable>
      </View>

      {filtersVisible ? (
        <SegmentedControl
          appearance="underline"
          onChange={setTypeFilter}
          options={typeOptions}
          value={typeFilter}
        />
      ) : null}

      <View style={styles.toolbar}>
        <Text style={[styles.count, { color: theme.colors.textSecondary }]}>
          {loading ? '正在读取…' : `${filtered.length} / ${memoryTotal} 条记忆`}
        </Text>
        <Button
          onPress={refresh}
          style={styles.reloadButton}
          title={loading ? '读取中…' : '刷新'}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => setOverviewOpen((open) => !open)}
        style={[
          styles.overviewToggle,
          {
            backgroundColor: theme.colors.bgElevated,
            borderColor: theme.colors.cardBorder,
          },
        ]}
        testID="memory-overview-toggle"
      >
        <Text style={[styles.overviewToggleText, { color: theme.colors.text }]}>
          记忆汇总
        </Text>
        <Text
          style={[
            styles.overviewToggleHint,
            { color: theme.colors.textSecondary },
          ]}
        >
          {overviewOpen ? '收起' : '展开'}
        </Text>
      </Pressable>

      {overviewOpen ? (
      <MemoryOverviewPanel
        enabled={settings.enabled}
        error={memoryOverviewError}
        loading={memoryOverviewLoading}
        onOpenMemory={openMemoryFromOverview}
        onOrganize={() => void organizeMemoryOverview()}
        onRefresh={() => void loadMemoryOverview({ quiet: true })}
        onRetry={() => void loadMemoryOverview()}
        organizeNote={memoryOverviewOrganizeNote}
        organizing={memoryOverviewOrganizing}
        overview={memoryOverview}
        refreshing={memoryOverviewRefreshing}
      />
      ) : null}

      <View style={styles.overviewGrid}>
        <OverviewCard
          label="记忆"
          value={formatCount(overview.activeMemories || memoryTotal)}
        />
        <OverviewCard label="自动保存" value={formatCount(overview.autoMemories)} />
        <OverviewCard
          label="待确认"
          value={jmrPending === null ? '—' : String(jmrPending)}
        />
      </View>

      {overview.sensitivePending > 0 ? (
        <Banner
          message={`${overview.sensitivePending} 条敏感信息已保护，未写入。到“整理”中查看。`}
          title="敏感信息保护"
          variant="warning"
        />
      ) : null}

      <Card onPress={() => router.push('/jkg')} style={styles.jkgCard}>
        <IconBadge icon="circle.grid.3x3.fill" tone="teal" />
        <View style={styles.jkgText}>
          <Text style={[styles.jkgTitle, { color: theme.colors.text }]}>
            知识图谱
          </Text>
          <Text
            style={[styles.jkgSubtitle, { color: theme.colors.textSecondary }]}
          >
            图谱概览，明细仅服务端接口提供
          </Text>
        </View>
        <Text style={[styles.chevron, { color: theme.colors.textTertiary }]}>
          ›
        </Text>
      </Card>
    </View>
  );

  return (
    <Screen scroll={false} subtitle="长期记忆与智能整理。" title="记忆">
      <SegmentedControl onChange={setTab} options={TABS} value={tab} />

      {!settings.enabled ? (
        <Banner
          message="JME 当前未启用。请在设置中填写服务地址和 API Token，并打开“启用 JME”。"
          title="长期记忆未连接"
          variant="warning"
        />
      ) : null}
      {managementError !== null ? (
        <Banner message={managementError} title="操作失败" variant="danger" />
      ) : null}

      {tab === 'pending' ? (
        <View style={styles.jmrShell}>
          <JmrWorkspace showHeader={false} />
        </View>
      ) : (
        <>
          <FlatList
            contentContainerStyle={styles.listContent}
            data={filtered}
            initialNumToRender={12}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            keyExtractor={(item) => item.id}
            ListEmptyComponent={
              loading && memories.length === 0 ? (
                <View style={styles.loading}>
                  <ActivityIndicator color={theme.colors.accent} />
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
                    正在读取 JME 记忆…
                  </Text>
                </View>
              ) : (
                <EmptyState
                  description={
                    settings.enabled
                      ? '没有匹配的记忆。对助手说“记住……”即可自动保存普通事实。'
                      : '启用 JME 后，普通记忆会自动显示在这里。'
                  }
                  icon="brain"
                  title="暂无记忆"
                />
              )
            }
            ListHeaderComponent={header}
            maxToRenderPerBatch={12}
            removeClippedSubviews
            renderItem={({ item }) => (
              <JmeMemoryCard
                memory={item}
                onEdit={() => setEditTarget(item)}
                onForget={() => beginForget(item)}
              />
            )}
            showsVerticalScrollIndicator={false}
            style={styles.list}
            windowSize={7}
          />
          <Button
            onPress={() => setTab('pending')}
            style={styles.primaryAction}
            testID="memory-primary-action"
            title="候选审批 / JMR 审核"
            variant="gradient"
          />
        </>
      )}

      <JmeMemoryEditModal
        initialContent={editTarget?.content ?? ''}
        onClose={() => setEditTarget(null)}
        onSave={saveEdit}
        saving={saving}
        visible={editTarget !== null}
      />
    </Screen>
  );
}

function formatCount(value: number): string {
  return String(Math.max(0, value));
}

function OverviewCard({ label, value }: { label: string; value: string }) {
  const theme = useColorTheme();
  return (
    <Card style={styles.overviewCard}>
      <Text style={[styles.overviewValue, { color: theme.colors.accent }]}>{value}</Text>
      <Text style={[styles.overviewLabel, { color: theme.colors.textSecondary }]}>
        {label}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  overviewToggle: {
    alignItems: 'center',
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  overviewToggleText: {
    ...typography.body,
    fontWeight: '600',
  },
  overviewToggleHint: {
    ...typography.footnote,
  },
  header: {gap: spacing.lg, paddingBottom: spacing.md},
  jmrShell: {flex: 1},
  searchRow: {alignItems: 'center', flexDirection: 'row', gap: spacing.sm},
  searchShell: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  searchInput: {...typography.body, flex: 1, minHeight: 44, paddingVertical: spacing.sm},
  filterButton: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  overviewGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm},
  overviewCard: {flexGrow: 1, flexBasis: '45%', gap: spacing.xs, padding: spacing.md},
  overviewValue: {...typography.title2, fontWeight: '700'},
  overviewLabel: {...typography.footnote},
  jkgCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  jkgText: {flexShrink: 1, gap: 2, minWidth: 0},
  jkgTitle: {...typography.subheadline, fontWeight: '600'},
  jkgSubtitle: {...typography.footnote},
  chevron: {...typography.title2, fontWeight: '300'},
  toolbar: {alignItems: 'center', flexDirection: 'row', gap: spacing.sm},
  count: {...typography.subheadline},
  reloadButton: {marginLeft: 'auto', minHeight: 40, paddingVertical: spacing.sm},
  list: {flex: 1},
  listContent: {paddingBottom: spacing.xl},
  separator: {height: spacing.md},
  loading: {alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl},
  hint: {...typography.subheadline},
  primaryAction: {marginTop: spacing.sm},
});
