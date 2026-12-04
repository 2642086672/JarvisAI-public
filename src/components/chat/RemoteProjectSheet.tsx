/**
 * V2-UNIFIED 模块 D（手机端）：远程项目与原生历史会话选择器。
 *
 * 1. 打开后直接展示电脑端「自动发现 + 手工配置」的项目列表及来源 Agent 标签；
 * 2. 点进项目后支持「新建对话」或点击任意「历史会话」，直接拉取电脑端历史消息并续聊。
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
import type {
  NativeSessionSummary,
  RemoteProject,
} from '@/services/bridge/remoteAgentClient';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';
import { useRemoteSessionStore } from '@/stores/remoteSessionStore';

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
  const sourceLabel =
    project.source === 'discovered' && project.source_agents && project.source_agents.length > 0
      ? `来自 ${project.source_agents.join(' / ')} · `
      : '';
  const primary = project.default_agent ?? project.available_agents[0] ?? '电脑端 Agent';
  const extra = project.available_agents.length - 1;
  const agentPart = extra > 0 ? `${primary} 等 ${project.available_agents.length} 个` : primary;
  return `${sourceLabel}${agentPart}`;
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
  const getClient = useDesktopLinkStore((state) => state.client);

  const startNewSession = useRemoteSessionStore((state) => state.startNewSession);
  const enterNativeSession = useRemoteSessionStore((state) => state.enterNativeSession);

  const [refreshing, setRefreshing] = useState(false);
  const [pickedProject, setPickedProject] = useState<RemoteProject | null>(null);
  const [nativeSessions, setNativeSessions] = useState<NativeSessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPickedProject(null);
      setNativeSessions([]);
      setSessionsError(null);
      return;
    }
    if (!paired || projects.length > 0) return;
    void refreshProjects(false);
  }, [paired, projects.length, refreshProjects, visible]);

  const reload = useCallback(() => {
    setRefreshing(true);
    void refreshProjects(true).finally(() => setRefreshing(false));
  }, [refreshProjects]);

  const openProjectSessions = useCallback(
    async (project: RemoteProject) => {
      setPickedProject(project);
      setNativeSessions([]);
      setSessionsError(null);
      setSessionsLoading(true);
      try {
        const client = await getClient();
        if (!client) {
          setSessionsError('还没有连接电脑端');
          return;
        }
        const list = await client.listNativeSessions(project.project_id, 30);
        setNativeSessions(list);
      } catch (err) {
        setSessionsError(err instanceof Error ? err.message : '读取历史会话失败');
      } finally {
        setSessionsLoading(false);
      }
    },
    [getClient],
  );

  const handleStartNew = useCallback(() => {
    if (!pickedProject) return;
    if (typeof startNewSession === 'function') {
      startNewSession(pickedProject);
      onClose();
    } else {
      onSelect(pickedProject);
    }
  }, [onClose, onSelect, pickedProject, startNewSession]);

  const handlePickNativeSession = useCallback(
    (session: NativeSessionSummary) => {
      if (!pickedProject) return;
      onClose();
      void enterNativeSession(pickedProject, session);
    },
    [enterNativeSession, onClose, pickedProject],
  );

  return (
    <Modal animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet" visible={visible}>
      <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: theme.colors.bgElevated }]}>
        <View style={styles.header}>
          {pickedProject ? (
            <Pressable
              accessibilityLabel="返回项目列表"
              onPress={() => setPickedProject(null)}
              style={styles.close}
            >
              <Text style={{ color: theme.colors.accent }}>‹ 返回</Text>
            </Pressable>
          ) : null}
          <Text numberOfLines={1} style={[styles.title, { color: theme.colors.text }]}>
            {pickedProject ? pickedProject.name : '远程项目'}
          </Text>
          <Pressable accessibilityLabel="关闭远程项目选择" onPress={onClose} style={styles.close}>
            <Text style={{ color: theme.colors.accent }}>完成</Text>
          </Pressable>
        </View>

        {!paired ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>还没有连接电脑端</Text>
            <Text style={[styles.emptyBody, { color: theme.colors.textSecondary }]}>
              到「设置 → 接受服务端连接」打开开关，在电脑上确认 6 位数字后，这里会自动列出电脑上发现的项目与历史会话。
            </Text>
          </View>
        ) : pickedProject ? (
          <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            <Button onPress={handleStartNew} title="+ 新建对话" variant="gradient" />

            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary }]}>
              历史会话（选择后可直接在首页续聊）
            </Text>

            {sessionsLoading ? (
              <ActivityIndicator color={theme.colors.textTertiary} size="small" />
            ) : sessionsError !== null ? (
              <Text style={[styles.error, { color: theme.colors.danger }]}>{sessionsError}</Text>
            ) : nativeSessions.length === 0 ? (
              <Text style={[styles.emptyBody, { color: theme.colors.textSecondary }]}>
                该项目暂无原生历史会话，点击上方「+ 新建对话」即可开始。
              </Text>
            ) : (
              nativeSessions.map((session) => (
                <Pressable
                  accessibilityLabel={`历史会话 ${session.title}`}
                  accessibilityRole="button"
                  key={`${session.agent}:${session.native_session_id}`}
                  onPress={() => handlePickNativeSession(session)}
                  style={({ pressed }) => [
                    styles.card,
                    {
                      backgroundColor: theme.colors.card,
                      borderColor: theme.colors.cardBorder,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text numberOfLines={1} style={[styles.cardTitle, { color: theme.colors.text }]}>
                    {session.title}
                  </Text>
                  <Text numberOfLines={1} style={[styles.cardMeta, { color: theme.colors.textSecondary }]}>
                    {session.agent} · {session.message_count} 条消息 · {session.updated_at.slice(0, 16).replace('T', ' ')}
                  </Text>
                </Pressable>
              ))
            )}
          </ScrollView>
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
                  电脑端暂未发现可执行的项目。请确认电脑端已安装并运行过 OpenCode / Claude / Codex，或在电脑端添加工作区后刷新。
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
                    onPress={() => void openProjectSessions(project)}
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
    gap: spacing.sm,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  pressed: {
    opacity: 0.72,
  },
  refresh: {
    ...typography.footnote,
    fontWeight: '600',
  },
  safe: {
    flex: 1,
  },
  sectionLabel: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.sm,
  },
  title: {
    ...typography.body,
    flex: 1,
    fontWeight: '600',
    textAlign: 'center',
  },
});
