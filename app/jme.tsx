import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Banner,
  EmptyState,
  GroupedSection,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useJmeStore } from '@/stores/jmeStore';
import {
  useJmeManagementStore,
  type CandidateStatusFilter,
  type JmeMemorySummary,
  type MemoryStatusFilter,
} from '@/stores/jmeManagementStore';
import type { JmeCandidate } from '@/types/jme';
import {
  getJmeRuntime,
  initializeJmeRuntime,
} from '@/services/jme/jmeProvider';

/**
 * JME 记忆管理页（JME-6）。
 *
 * 候选审批：PENDING 候选可批准（写入正式记忆）或拒绝；
 * 记忆管理：按状态查看、归档、恢复、删除（软删除，JME 保留审计）。
 * 所有操作通过 JME HTTP API，Token 只在每次请求时从 SecureStore 读取。
 */

type Tab = 'candidates' | 'memories';

const TAB_OPTIONS: readonly SegmentedControlOption<Tab>[] = [
  { value: 'candidates', label: '候选审批' },
  { value: 'memories', label: '记忆列表' },
];

const CANDIDATE_FILTERS: readonly CandidateStatusFilter[] = [
  'all',
  'PENDING',
  'PENDING_AUTHORIZATION',
  'APPROVED',
  'REJECTED',
];

const MEMORY_FILTERS: readonly MemoryStatusFilter[] = [
  'ACTIVE',
  'ARCHIVED',
  'DELETED',
  'all',
];

const STATUS_LABELS: Record<string, string> = {
  PENDING: '待审批',
  PENDING_AUTHORIZATION: '敏感待授权',
  APPROVED: '已批准',
  REJECTED: '已拒绝',
  ACTIVE: '生效',
  ARCHIVED: '已归档',
  DELETED: '已遗忘',
};

export default function JmeScreen() {
  const theme = useColorTheme();
  const health = useJmeStore((state) => state.health);
  const refreshHealth = useJmeStore((state) => state.refreshHealth);
  const hydrate = useJmeStore((state) => state.hydrate);
  const settings = useJmeStore((state) => state.settings);
  const [tab, setTab] = useState<Tab>('candidates');
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const candidates = useJmeManagementStore((state) => state.candidates);
  const candidateTotal = useJmeManagementStore((state) => state.candidateTotal);
  const candidateStatus = useJmeManagementStore((state) => state.candidateStatus);
  const setCandidateStatus = useJmeManagementStore(
    (state) => state.setCandidateStatus,
  );
  const loadCandidates = useJmeManagementStore((state) => state.loadCandidates);
  const reviewCandidate = useJmeManagementStore(
    (state) => state.reviewCandidate,
  );

  const memories = useJmeManagementStore((state) => state.memories);
  const memoryTotal = useJmeManagementStore((state) => state.memoryTotal);
  const memoryStatus = useJmeManagementStore((state) => state.memoryStatus);
  const setMemoryStatus = useJmeManagementStore((state) => state.setMemoryStatus);
  const loadMemories = useJmeManagementStore((state) => state.loadMemories);
  const archiveMemory = useJmeManagementStore((state) => state.archiveMemory);
  const restoreMemory = useJmeManagementStore((state) => state.restoreMemory);
  const requestForget = useJmeManagementStore((state) => state.requestForget);
  const confirmForget = useJmeManagementStore((state) => state.confirmForget);
  const cancelForget = useJmeManagementStore((state) => state.cancelForget);
  const forgetPhase = useJmeManagementStore((state) => state.forgetPhase);
  const forgetMessage = useJmeManagementStore((state) => state.forgetMessage);
  const loading = useJmeManagementStore((state) => state.loading);
  const error = useJmeManagementStore((state) => state.error);

  /**
   * 冷启动串行装配：hydrate → 确认启用 → initializeJmeRuntime → 确认模块级
   * Runtime → 健康检查 → 标记 ready。健康检查和记忆加载都排在初始化之后，
   * 不再各自抢先触发初始化。
   */
  useEffect(() => {
    let cancelled = false;

    const ensureRuntime = async (): Promise<boolean> => {
      // 只在极端竞态（初始化期间发生了 refresh）下补一次，最多两次构建。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await initializeJmeRuntime();
        if (getJmeRuntime() !== null) {
          return true;
        }
        if (cancelled) {
          return false;
        }
      }
      return false;
    };

    const boot = async (): Promise<void> => {
      try {
        await hydrate();
        if (cancelled) {
          return;
        }
        if (!useJmeStore.getState().settings.enabled) {
          setInitError(null);
          setReady(false);
          return;
        }
        if (!(await ensureRuntime()) || cancelled) {
          if (!cancelled) {
            setInitError('JME 初始化失败，请检查设置后重试。');
            setReady(false);
          }
          return;
        }
        await refreshHealth();
        if (cancelled) {
          return;
        }
        setInitError(null);
        setReady(true);
      } catch {
        // 不把底层异常文本写入页面状态，避免 Token / 地址等信息落到普通状态。
        if (!cancelled) {
          setReady(false);
          setInitError('JME 初始化失败，请检查设置后重试。');
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [hydrate, refreshHealth]);

  /** 只有 ready 之后才请求候选/记忆；卸载或切换后不再发起新的加载。 */
  useEffect(() => {
    if (!ready || !settings.enabled) {
      return;
    }
    let cancelled = false;
    const load = async (): Promise<void> => {
      if (cancelled) {
        return;
      }
      if (tab === 'candidates') {
        await loadCandidates();
      } else {
        await loadMemories();
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [loadCandidates, loadMemories, ready, settings.enabled, tab]);

  /**
   * 两步遗忘（JW-01）：
   *   第一步「遗忘」→ 提交遗忘申请（不删除任何东西）
   *   第二步「确认遗忘」→ 携带一次性令牌批准并执行
   *
   * 关键约束：申请成功 ≠ 遗忘成功。只有 confirmForget 返回 true
   * （服务端 memory_forgotten=true）才提示"已遗忘"。
   */
  const beginForget = useCallback(
    (memory: JmeMemorySummary) => {
      void (async () => {
        const accepted = await requestForget(memory.id);
        if (!accepted) {
          return; // 失败提示已由 store 写入 error。
        }
        Alert.alert(
          '确认遗忘？',
          '确认后将立即执行遗忘：记忆变为已遗忘并从检索中移除，申请与执行都会留审计。',
          [
            {
              text: '取消',
              style: 'cancel',
              // 纯前端取消：丢弃暂存凭据，零网络请求。
              onPress: () => cancelForget(),
            },
            {
              text: '确认遗忘',
              style: 'destructive',
              onPress: () => void confirmForget(memory.id),
            },
          ],
          { cancelable: false },
        );
      })();
    },
    [cancelForget, confirmForget, requestForget],
  );

  return (
    <Screen
      subtitle="通过本机 JME 服务管理长期记忆与提取候选。"
      title="长期记忆"
    >
      <Banner
        message={
          settings.enabled
            ? `连接状态：${
                health === 'ok'
                  ? '已连接'
                  : health === 'unauthorized'
                    ? '鉴权失败，请检查 Token'
                    : health === 'missing_token'
                      ? '缺少 Token，请在设置中填写'
                      : health === 'unreachable'
                        ? '无法连接，请检查服务地址与 JME 是否运行'
                        : '检测中…'
              }`
            : 'JME 当前处于关闭状态，开启后才会检索与注入记忆。'
        }
        title={`JME · ${settings.baseUrl}`}
        variant={settings.enabled && health === 'ok' ? 'info' : 'warning'}
      />
      {error !== null || initError !== null ? (
        <Banner
          message={error ?? initError ?? ''}
          title={error !== null ? '操作失败' : '初始化失败'}
          variant="danger"
        />
      ) : null}

      {/*
        遗忘进度提示（JW-01）。刻意区分三种语义：
        - forgotten：服务端确认执行完成，记忆真的被遗忘；
        - pending / unknown：申请已受理但结果未确认，不算遗忘成功；
        - failed：明确失败，记忆保持不变。
      */}
      {forgetMessage !== null ? (
        <Banner
          message={forgetMessage}
          title={
            forgetPhase === 'forgotten'
              ? '遗忘完成'
              : forgetPhase === 'failed'
                ? '遗忘失败'
                : forgetPhase === 'unknown'
                  ? '结果未知'
                  : '待确认'
          }
          variant={
            forgetPhase === 'forgotten'
              ? 'success'
              : forgetPhase === 'failed'
                ? 'danger'
                : 'warning'
          }
        />
      ) : null}

      <SegmentedControl onChange={setTab} options={TAB_OPTIONS} value={tab} />

      {tab === 'candidates' ? (
        <>
          <FilterChips
            filters={CANDIDATE_FILTERS}
            labels={STATUS_LABELS}
            selected={candidateStatus}
            onSelect={(value) => void setCandidateStatus(value as CandidateStatusFilter)}
          />
          <GroupedSection
            footer={`共 ${candidateTotal} 条候选。批准会写入正式记忆；拒绝不会删除记录。`}
            title="提取候选"
          >
            {loading ? (
              <ActivityIndicator color={theme.colors.accent} />
            ) : (
              <FlatList
                data={candidates}
                initialNumToRender={10}
                keyExtractor={(item) => item.id}
                maxToRenderPerBatch={10}
                ListEmptyComponent={
                  <EmptyState
                    description="没有符合条件的候选。聊天后自动提取会在此生成候选。"
                    icon="brain"
                    title="暂无候选"
                  />
                }
                renderItem={({ item }) => (
                  <CandidateRow
                    candidate={item}
                    onApprove={() => void reviewCandidate(item.id, 'approve')}
                    onReject={() => void reviewCandidate(item.id, 'reject')}
                  />
                )}
                scrollEnabled={false}
              />
            )}
          </GroupedSection>
        </>
      ) : (
        <>
          <FilterChips
            filters={MEMORY_FILTERS}
            labels={STATUS_LABELS}
            selected={memoryStatus}
            onSelect={(value) => void setMemoryStatus(value as MemoryStatusFilter)}
          />
          <GroupedSection
            footer={`共 ${memoryTotal} 条记忆。遗忘为软删除，可从审计中追溯。`}
            title="记忆列表"
          >
            {loading ? (
              <ActivityIndicator color={theme.colors.accent} />
            ) : (
              <FlatList
                data={memories}
                initialNumToRender={10}
                keyExtractor={(item) => item.id}
                maxToRenderPerBatch={10}
                ListEmptyComponent={
                  <EmptyState
                    description="没有符合条件的记忆。JME 检索与注入只使用生效记忆。"
                    icon="brain"
                    title="暂无记忆"
                  />
                }
                renderItem={({ item }) => (
                  <MemoryRow
                    memory={item}
                    onArchive={() => void archiveMemory(item.id)}
                    onDelete={() => beginForget(item)}
                    onRestore={() => void restoreMemory(item.id)}
                  />
                )}
                scrollEnabled={false}
              />
            )}
          </GroupedSection>
        </>
      )}
    </Screen>
  );
}

function FilterChips<T extends string>({
  filters,
  labels,
  selected,
  onSelect,
}: {
  filters: readonly T[];
  labels: Record<string, string>;
  selected: T;
  onSelect: (value: T) => void;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.chips}>
      {filters.map((filter) => {
        const active = filter === selected;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            key={filter}
            onPress={() => onSelect(filter)}
            style={[
              styles.chip,
              {
                backgroundColor: active
                  ? theme.colors.accent
                  : theme.colors.controlBg,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: active
                    ? theme.colors.userBubbleText
                    : theme.colors.textSecondary,
                },
              ]}
            >
              {labels[filter] ?? filter}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function CandidateRow({
  candidate,
  onApprove,
  onReject,
}: {
  candidate: JmeCandidate;
  onApprove: () => void;
  onReject: () => void;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={[styles.badge, { color: theme.colors.accent }]}>
          {candidate.memory_type}
        </Text>
        <Text style={[styles.status, { color: theme.colors.textSecondary }]}>
          {STATUS_LABELS[candidate.status] ?? candidate.status}
        </Text>
      </View>
      <Text style={[styles.content, { color: theme.colors.text }]}>
        {candidate.content}
      </Text>
      {candidate.reject_reason !== null ? (
        <Text style={[styles.reason, { color: theme.colors.textTertiary }]}>
          原因：{candidate.reject_reason}
        </Text>
      ) : null}
      {candidate.status === 'PENDING' ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={onApprove}
            style={[styles.action, { backgroundColor: theme.colors.accent }]}
          >
            <Text
              style={[styles.actionText, { color: theme.colors.userBubbleText }]}
            >
              批准
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onReject}
            style={[styles.action, { backgroundColor: theme.colors.controlBg }]}
          >
            <Text style={[styles.actionText, { color: theme.colors.text }]}>
              拒绝
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function MemoryRow({
  memory,
  onArchive,
  onRestore,
  onDelete,
}: {
  memory: JmeMemorySummary;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={[styles.badge, { color: theme.colors.accent }]}>
          {memory.memory_type}
        </Text>
        <Text style={[styles.status, { color: theme.colors.textSecondary }]}>
          {STATUS_LABELS[memory.status] ?? memory.status}
        </Text>
      </View>
      <Text style={[styles.content, { color: theme.colors.text }]}>
        {memory.content}
      </Text>
      <View style={styles.actions}>
        {memory.status === 'ACTIVE' ? (
          <Pressable
            accessibilityRole="button"
            onPress={onArchive}
            style={[styles.action, { backgroundColor: theme.colors.controlBg }]}
          >
            <Text style={[styles.actionText, { color: theme.colors.text }]}>
              归档
            </Text>
          </Pressable>
        ) : null}
        {memory.status === 'ARCHIVED' ? (
          <Pressable
            accessibilityRole="button"
            onPress={onRestore}
            style={[styles.action, { backgroundColor: theme.colors.controlBg }]}
          >
            <Text style={[styles.actionText, { color: theme.colors.text }]}>
              恢复
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onDelete}
          style={[styles.action, { backgroundColor: theme.colors.danger }]}
        >
          <Text
            style={[styles.actionText, { color: theme.colors.userBubbleText }]}
          >
            遗忘
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  card: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  badge: {
    ...typography.footnote,
    fontWeight: '700',
  },
  status: {
    ...typography.footnote,
  },
  content: {
    ...typography.body,
  },
  reason: {
    ...typography.footnote,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  action: {
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  actionText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
});
         