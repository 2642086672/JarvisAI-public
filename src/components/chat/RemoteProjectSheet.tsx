/**
 * V2-UNIFIED 模块 D（手机端）：远程项目选择器。
 *
 * 这里的每一项都是电脑端**已授权工作区**的投影：手机看不到电脑的文件系统，只能
 * 从操作者事先登记过的项目里挑。`runnable === false` 的项目照样列出来但不可选 ——
 * 藏起来会让用户以为项目丢了，可选则会让用户点了才发现没有 Agent。
 *
 * 选中后立即进入远程模式，聊天页不再走本地模型：这一条会话的每一步都在电脑上跑。
 * 所以选择器把「将要发生什么」直接写在每个项目下面（用哪个 Agent、会不会占用工作区），
 * 而不是等用户按下发送才解释。
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { RemoteProject } from '@/services/bridge/remoteAgentClient';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';

type RemoteProjectSheetProps = {
  visible: boolean;
  currentProjectId: string | null;
  onClose: () => void;
  onSelect: (project: RemoteProject) => void;
  /** 打开本机记忆范围选择（旧的 MCE 项目作用域）。 */
  onOpenMemoryScope: () => void;
};

function agentSummary(project: RemoteProject): string {
  if (project.status === 'unavailable') {
    return project.reason ?? '工作区当前不可用';
  }
  if (project.available_agents.length === 0) {
    return '电脑端没有可用的 Agent';
  }
  const primary = project.default_agent ?? project.available_agents[0] ?? '电脑端 Agent';
  const extra = project.available_agents.length - 1;
  return extra > 0 ? `${primary} 等 ${project.available_agents.length} 个` : primary;
}

export function RemoteProjectSheet({
  visible,
  currentProjectId,
  onClose,
  onSelect,
  onOpenMemoryScope,
}: RemoteProjectSheetProps) {
  const theme = useColorTheme();
  const paired = useDesktopLinkStore((state) => state.paired);
  const deviceName = useDesktopLinkStore((state) => state.deviceName);
  const projects = useDesktopLinkStore((state) => state.projects);
  const loading = useDesktopLinkStore((state) => state.projectsLoading);
  const error = useDesktopLinkStore((state) => state.projectsError);
  const phase = useDesktopLinkStore((state) => state.phase);
  const refreshProjects = useDesktopLinkStore((state) => state.refreshProjects);
  const [refreshing, setRefreshing] = useState(false);

  // Open-time refresh only when we have nothing cached: an already-warm list must
  // appear instantly, and re-probing every agent on each open costs seconds.
  useEffect(() => {
    if (!visible || !paired) return;
    if (projects.length > 0) return;
    void refreshProjects(false);
  }, [paired, projects.length, refreshProjects, visible]);

  const reload = useCallback(() => {
    setRefreshing(true);
    void refreshProjects(true).finally(() => setRefreshing(false));
  }, [refreshProjects]);

  return (
    <Modal animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet" visible={visible}>
      <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: theme.colors.bgElevated }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.colors.text }]}>远程项目</Text>
          <Pressable accessibilityLabel="关闭远程项目选择" onPress={onClose} style={styles.close}>
            <Text style={{ color: theme.colors.accent }}>完成</Text>
          </Pressable>
        </View>

        {!paired ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>还没有连接电脑端</Text>
            <Text style={[styles.emptyBody, { color: theme.colors.textSecondary }]}>
              到「设置 → 接受服务端连接」打开开关，在电脑上确认 6 位数字后，这里会列出那台电脑上已授权的项目。
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.hostRow}>
              <Text numberOfLines={1} style={[styles.host, { color: theme.colors.textSecondary }]}>
                {deviceName ?? '电脑端'} · {projects.length} 个项目
              </Text>
              {refreshing || loading ? (
                <ActivityIndicator color={theme.colors.textTertiary} size="small" />
              ) : (
                <Pressable accessibilityLabel="刷新远程项目" hitSlop={8} onPress={reload}>
                  <Text style={[styles.refresh, { color: theme.colors.accent }]}>刷新</Text>
                </Pressable>
              )}
            </View>

            {error !== null ? (
              <Text style={[styles.error, { color: theme.colors.danger }]}>{error}</Text>
            ) : null}

            <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
              {projects.length === 0 && !loading ? (
                <Text style={[styles.emptyBody, { color: theme.colors.textSecondary }]}>
                  这台电脑上还没有登记可执行的项目。请在电脑端的设置里添加工作区（授权目录）后刷新。
                </Text>
              ) : null}

              {projects.map((project) => {
                const selected = project.project_id === currentProjectId;
                const disabled = !project.runnable;
                return (
                  <Pressable
                    accessibilityLabel={`远程项目 ${project.name}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled, selected }}
                    disabled={disabled}
                    key={project.project_id}
                    onPress={() => onSelect(project)}
                    style={({ pressed }) => [
                      styles.card,
                      {
                        backgroundColor: selected ? theme.colors.bgSecondary : theme.colors.card,
                        borderColor: selected ? theme.colors.accent : theme.colors.cardBorder,
                        opacity: disabled ? 0.55 : 1,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text numberOfLines={1} style={[styles.cardTitle, { color: theme.colors.text }]}>
                      {project.name}
                    </Text>
                    <Text numberOfLines={1} style={[styles.cardPath, { color: theme.colors.textTertiary }]}>
                      {project.path}
                    </Text>
                    <Text numberOfLines={1} style={[styles.cardMeta, { color: theme.colors.textSecondary }]}>
                      {agentSummary(project)}
                      {project.git != null
                        ? ` · ${project.git.branch}${project.git.dirty_count > 0 ? ` · 改动 ${project.git.dirty_count}` : ''}`
                        : ''}
                    </Text>
                    {project.locked === true ? (
                      <Text style={[styles.cardWarn, { color: theme.colors.warning }]}>
                        正在执行另一个任务，结束后才能开始新一轮。
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            {phase === 'offline' ? (
              <Text style={[styles.error, { color: theme.colors.warning }]}>
                连不上电脑端，显示的是上次读到的列表。
              </Text>
            ) : null}
          </>
        )}

        <View style={styles.footer}>
          <Button onPress={onOpenMemoryScope} title="设置会话的记忆范围…" variant="secondary" />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  cardMeta: {
    ...typography.footnote,
    marginTop: 2,
  },
  cardPath: {
    ...typography.caption,
  },
  cardTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  cardWarn: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  close: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  emptyBody: {
    ...typography.subheadline,
    lineHeight: 21,
  },
  emptyTitle: {
    ...typography.body,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  emptyWrap: {
    gap: spacing.xs,
    padding: spacing.lg,
  },
  error: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  footer: {
    borderTopColor: 'transparent',
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.md,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  host: {
    ...typography.footnote,
    flex: 1,
  },
  hostRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  list: {
    gap: spacing.md,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.xs,
  },
  pressed: {
    opacity: 0.75,
  },
  refresh: {
    ...typography.footnote,
    fontWeight: '600',
  },
  safe: {
    flex: 1,
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
});
