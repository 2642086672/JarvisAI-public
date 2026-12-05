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
import { TYPE_LABELS } from '@/components/memory/memoryTypeMeta';
import type { UnifiedMemory } from '@/services/memory/types';
import type { JmeMemorySummary } from '@/stores/jmeManagementStore';
import { useUnifiedMemoryStore } from '@/stores/unifiedMemoryStore';
import type { JmeMemoryType } from '@/types/jme';

type MemoryTab = 'memories' | 'pending';

const TABS: readonly SegmentedControlOption<MemoryTab>[] = [
  { value: 'memories', label: '记忆' },
  { value: 'pending', label: '整理' },
];

const KNOWN_TYPES = new Set<string>([
  'PROFILE',
  'SEMANTIC',
  'EPISODIC',
  'PROJECT',
  'WORKING',
  'REFLECTION',
]);

function toMemorySummary(item: UnifiedMemory): JmeMemorySummary {
  const memoryType = KNOWN_TYPES.has(item.memoryType)
    ? (item.memoryType as JmeMemoryType)
    : 'SEMANTIC';
  const status =
    item.status === 'ACTIVE' ||
    item.status === 'ARCHIVED' ||
    item.status === 'FORGOTTEN' ||
    item.status === 'MERGED' ||
    item.status === 'EXPIRED'
      ? item.status
      : 'ACTIVE';
  return {
    id: item.id,
    memory_type: memoryType,
    content: item.content,
    summary: item.summary,
    importance: item.importance,
    confidence: item.confidence,
    status,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    metadata: item.pendingSync ? { pending_sync: true } : null,
  };
}

export default function MemoryScreen() {
  const theme = useColorTheme();

  const backend = useUnifiedMemoryStore((state) => state.backend);
  const degraded = useUnifiedMemoryStore((state) => state.degraded);
  const memoryCount = useUnifiedMemoryStore((state) => state.memoryCount);
  const pendingSyncCount = useUnifiedMemoryStore((state) => state.pendingSyncCount);
  const unifiedItems = useUnifiedMemoryStore((state) => state.items);
  const memoryTotal = useUnifiedMemoryStore((state) => state.total);
  const loading = useUnifiedMemoryStore((state) => state.loading);
  const syncing = useUnifiedMemoryStore((state) => state.syncing);
  const storeError = useUnifiedMemoryStore((state) => state.error);
  const lastSyncedAt = useUnifiedMemoryStore((state) => state.lastSyncedAt);
  const refreshUnified = useUnifiedMemoryStore((state) => state.refresh);
  const createUnifiedMemory = useUnifiedMemoryStore((state) => state.createMemory);
  const updateUnifiedMemory = useUnifiedMemoryStore((state) => state.updateMemory);
  const deleteUnifiedMemory = useUnifiedMemoryStore((state) => state.deleteMemory);
  const syncUnifiedNow = useUnifiedMemoryStore((state) => state.syncNow);

  const [tab, setTab] = useState<MemoryTab>('memories');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<JmeMemoryType | 'all'>('all');
  const [filtersVisible, setFiltersVisible] = useState(true);
  const [editTarget, setEditTarget] = useState<JmeMemorySummary | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void refreshUnified();
  }, [refreshUnified]);

  const memories = useMemo(
    () => unifiedItems.map(toMemorySummary),
    [unifiedItems],
  );

  const activeCount = useMemo(
    () => memories.filter((item) => item.status === 'ACTIVE').length,
    [memories],
  );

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
    void refreshUnified(query.trim() || undefined);
  }, [query, refreshUnified]);

  const beginForget = useCallback(
    (memory: JmeMemorySummary) => {
      Alert.alert(
        '确认删除记忆？',
        '删除后该记忆将从当前记忆库移除，并在下次连上桌面端时自动同步。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '确认删除',
            style: 'destructive',
            onPress: () => {
              void deleteUnifiedMemory(memory.id);
            },
          },
        ],
        { cancelable: false },
      );
    },
    [deleteUnifiedMemory],
  );

  const saveEdit = useCallback(
    (content: string) => {
      if (editTarget === null) {
        return;
      }
      setSaving(true);
      void updateUnifiedMemory(editTarget.id, { content }).then((ok) => {
        setSaving(false);
        if (ok) {
          setEditTarget(null);
        }
      });
    },
    [editTarget, updateUnifiedMemory],
  );

  const saveCreate = useCallback(
    (content: string) => {
      setSaving(true);
      void createUnifiedMemory(content).then((ok) => {
        setSaving(false);
        if (ok) {
          setCreateVisible(false);
        }
      });
    },
    [createUnifiedMemory],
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

  const modeTitle =
    backend === 'remote_desktop' ? '桌面端 JME' : '本地离线 JME';
  const modeMessage =
    backend === 'remote_desktop'
      ? `当前已连接桌面端内置 JME（共 ${memoryCount} 条记忆）。`
      : degraded
        ? `桌面端暂不可达，已无缝切换为本地离线 JME（待同步 ${pendingSyncCount} 条）。`
        : `当前使用 App 本地离线 JME（待同步 ${pendingSyncCount} 条）。`;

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
        <View style={styles.toolbarActions}>
          <Button
            onPress={() => setCreateVisible(true)}
            style={styles.reloadButton}
            title="新增"
          />
          <Button
            onPress={refresh}
            style={styles.reloadButton}
            title={loading ? '读取中…' : '刷新'}
          />
        </View>
      </View>

      <View style={styles.overviewGrid}>
        <OverviewCard
          label="长期记忆"
          value={formatCount(memoryCount || memoryTotal)}
        />
        <OverviewCard
          label="活跃记忆"
          value={formatCount(activeCount)}
        />
        <OverviewCard
          label="待同步"
          value={formatCount(pendingSyncCount)}
        />
      </View>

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
    <Screen
      onBack={() => router.navigate('/(tabs)')}
      scroll={false}
      subtitle="长期记忆与智能整理。"
      title="记忆"
    >
      <SegmentedControl onChange={setTab} options={TABS} value={tab} />

      <Banner
        message={modeMessage}
        title={modeTitle}
        variant={backend === 'remote_desktop' ? 'info' : 'warning'}
      />

      {storeError !== null ? (
        <Banner message={storeError} title="操作提示" variant="danger" />
      ) : null}

      {tab === 'pending' ? (
        <View style={styles.organizeShell}>
          <View style={styles.overviewGrid}>
            <OverviewCard
              label="长期记忆总数"
              value={formatCount(memoryCount || memoryTotal)}
            />
            <OverviewCard
              label="自动保存 / 活跃"
              value={formatCount(activeCount)}
            />
            <OverviewCard
              label="待同步变更"
              value={formatCount(pendingSyncCount)}
            />
            <OverviewCard label="待确认项" value="0" />
          </View>

          <Card style={styles.organizeCard}>
            <Text style={[styles.organizeTitle, { color: theme.colors.text }]}>
              {modeTitle} · 整理与同步状态
            </Text>
            <Text
              style={[
                styles.organizeDesc,
                { color: theme.colors.textSecondary },
              ]}
            >
              {backend === 'remote_desktop'
                ? '当前直接读写桌面端内置 JME（embedded.db），记忆无需审批即可即时生效。'
                : '当前处于本地离线模式，所有新增、编辑与删除都会保存在本机并进入待同步队列。'}
            </Text>
            {lastSyncedAt !== null ? (
              <Text
                style={[
                  styles.organizeMeta,
                  { color: theme.colors.textTertiary },
                ]}
              >
                最近同步：{lastSyncedAt}
              </Text>
            ) : null}
            <View style={styles.organizeActions}>
              <Button
                disabled={syncing}
                onPress={() => void syncUnifiedNow()}
                title={syncing ? '同步中…' : '立即同步'}
                variant="gradient"
              />
              <Button
                disabled={loading}
                onPress={refresh}
                title={loading ? '刷新中…' : '刷新状态'}
              />
            </View>
          </Card>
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
                    正在读取记忆…
                  </Text>
                </View>
              ) : (
                <EmptyState
                  description="没有匹配的记忆。可点击“新增”记录，或对助手说“记住……”自动保存。"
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
            title="整理与同步状态"
            variant="gradient"
          />
        </>
      )}

      {editTarget !== null ? (
        <JmeMemoryEditModal
          initialContent={editTarget.content}
          onClose={() => setEditTarget(null)}
          onSave={saveEdit}
          saving={saving}
          visible
        />
      ) : null}

      {createVisible ? (
        <JmeMemoryEditModal
          initialContent=""
          onClose={() => setCreateVisible(false)}
          onSave={saveCreate}
          saving={saving}
          visible
        />
      ) : null}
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
  header: {gap: spacing.lg, paddingBottom: spacing.md},
  organizeShell: {flex: 1, gap: spacing.lg, paddingTop: spacing.md},
  organizeCard: {gap: spacing.md, padding: spacing.lg},
  organizeTitle: {...typography.subheadline, fontWeight: '600'},
  organizeDesc: {...typography.footnote, lineHeight: 20},
  organizeMeta: {...typography.footnote},
  organizeActions: {flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs},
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
  toolbar: {alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm},
  toolbarActions: {flexDirection: 'row', gap: spacing.xs},
  count: {...typography.subheadline},
  reloadButton: {minHeight: 40, paddingVertical: spacing.sm},
  list: {flex: 1},
  listContent: {paddingBottom: spacing.xl},
  separator: {height: spacing.md},
  loading: {alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl},
  hint: {...typography.subheadline},
  primaryAction: {marginTop: spacing.sm},
});
