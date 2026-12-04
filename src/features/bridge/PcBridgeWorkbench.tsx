import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, GroupedSection, Row } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { usePcBridgeStore } from '@/stores/bridgeStore';
import { PC_BRIDGE_ACTIVE_STATUSES, type PcBridgeWorkspace } from '@/types/bridge';
import { PcBridgeRunCard } from './PcBridgeRunCard';
import {
  CONNECTION_LABEL,
  CONTINUE_PROMPT_SUMMARY_CHARS,
  RECENT_RUN_LIMIT,
  summarizeText,
} from './bridgeFormat';

/**
 * PC-BRIDGE-01：电脑工作台页面主体。
 *
 * (a) 连接与项目卡片（在线状态、白名单项目、分支、脏文件数，可展开 diff stat）；
 * (b) 运行卡片（实时日志窗口、停止执行二次确认）；
 * (c) 待审批高亮（在运行卡片内）；
 * (d) 续跑指令：发送前必须二次确认，取消则不发起请求。
 */

type DiffState = {
  loading: boolean;
  text: string | null;
  error: string | null;
};

function connectionBanner(connection: string, errorMessage: string | null): string | null {
  switch (connection) {
    case 'not_configured':
      return '尚未配置电脑工作台。请到「设置 → 电脑工作台」填写地址与令牌。';
    case 'unauthorized':
      return '鉴权失败：令牌无效或已过期，请在设置中重新填写。';
    case 'unreachable':
      return '无法连接电脑 Bridge，下方显示的是上一次成功的快照。';
    default:
      return errorMessage;
  }
}

export function PcBridgeWorkbench() {
  const theme = useColorTheme();
  const config = usePcBridgeStore((state) => state.config);
  const connection = usePcBridgeStore((state) => state.connection);
  const errorMessage = usePcBridgeStore((state) => state.errorMessage);
  const workspaces = usePcBridgeStore((state) => state.workspaces);
  const runs = usePcBridgeStore((state) => state.runs);
  const hydrate = usePcBridgeStore((state) => state.hydrate);
  const refresh = usePcBridgeStore((state) => state.refresh);
  const stopPolling = usePcBridgeStore((state) => state.stopPolling);
  const fetchDiffStat = usePcBridgeStore((state) => state.fetchDiffStat);
  const createRun = usePcBridgeStore((state) => state.createRun);

  const [diffs, setDiffs] = useState<Record<string, DiffState>>({});
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void hydrate().then(() => refresh());
    return () => stopPolling();
  }, [hydrate, refresh, stopPolling]);

  useEffect(() => {
    if (workspaces.length === 0) {
      setSelectedWorkspaceId(null);
      return;
    }
    if (!workspaces.some((item) => item.id === selectedWorkspaceId)) {
      setSelectedWorkspaceId(workspaces[0]?.id ?? null);
    }
  }, [selectedWorkspaceId, workspaces]);

  const workspaceById = useMemo(() => {
    const map = new Map<string, PcBridgeWorkspace>();
    for (const item of workspaces) {
      map.set(item.id, item);
    }
    return map;
  }, [workspaces]);

  const visibleRuns = useMemo(() => {
    const active = runs.filter((run) => PC_BRIDGE_ACTIVE_STATUSES.includes(run.status));
    const recent = runs
      .filter((run) => !PC_BRIDGE_ACTIVE_STATUSES.includes(run.status))
      .slice(0, RECENT_RUN_LIMIT);
    return [...active, ...recent];
  }, [runs]);

  const selectedWorkspace =
    selectedWorkspaceId === null ? null : workspaceById.get(selectedWorkspaceId) ?? null;

  const toggleDiff = async (workspace: PcBridgeWorkspace) => {
    if (diffs[workspace.id] !== undefined) {
      setDiffs((current) => {
        const next = { ...current };
        delete next[workspace.id];
        return next;
      });
      return;
    }
    setDiffs((current) => ({
      ...current,
      [workspace.id]: { loading: true, text: null, error: null },
    }));
    try {
      const text = await fetchDiffStat(workspace.id);
      setDiffs((current) => ({
        ...current,
        [workspace.id]: { loading: false, text: text.trim().length > 0 ? text : '（无改动）', error: null },
      }));
    } catch (error) {
      setDiffs((current) => ({
        ...current,
        [workspace.id]: {
          loading: false,
          text: null,
          error: error instanceof Error ? error.message : 'diff 读取失败。',
        },
      }));
    }
  };

  const latestSessionIdFor = (workspaceId: string): string | null => {
    const match = runs.find(
      (run) => run.workspaceId === workspaceId && run.sessionId !== null,
    );
    return match?.sessionId ?? null;
  };

  const sendContinuation = async () => {
    if (selectedWorkspace === null) {
      return;
    }
    const prompt = draft.trim();
    setSending(true);
    setComposerError(null);
    try {
      await createRun({
        workspaceId: selectedWorkspace.id,
        prompt,
        sessionId: latestSessionIdFor(selectedWorkspace.id),
      });
      setDraft('');
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : '发送失败，请稍后重试。');
    } finally {
      setSending(false);
    }
  };

  const confirmSend = () => {
    if (selectedWorkspace === null || draft.trim().length === 0) {
      return;
    }
    Alert.alert(
      '确认发送续跑指令？',
      `项目：${selectedWorkspace.name}\n指令：${summarizeText(draft, CONTINUE_PROMPT_SUMMARY_CHARS)}`,
      [
        { text: '取消', style: 'cancel' },
        { text: '发送', onPress: () => void sendContinuation() },
      ],
    );
  };

  const banner = connectionBanner(connection, errorMessage);
  const notConfigured = config === null || connection === 'not_configured';

  return (
    <>
      {banner !== null ? (
        <Text
          style={[styles.banner, { color: theme.colors.warning }]}
          testID="pc-bridge-banner"
        >
          {banner}
        </Text>
      ) : null}

      <GroupedSection
        footer={
          connection === 'online' || connection === 'unknown'
            ? undefined
            : '离线时保留上一次快照；恢复连接后自动刷新。'
        }
        title="连接与项目"
      >
        <Row
          title="连接状态"
          value={CONNECTION_LABEL[connection]}
        />
        {notConfigured ? (
          <Row
            onPress={() => router.push('/pair')}
            title="扫码同步电脑设置"
            value="用电脑上的二维码自动填写"
          />
        ) : null}
        {notConfigured ? (
          <Row
            onPress={() => router.back()}
            title="前往设置"
            value="手动填写地址与令牌"
          />
        ) : null}
        {workspaces.length === 0 ? (
          <Row title="白名单项目" value="暂无" />
        ) : (
          workspaces.map((workspace) => {
            const diff = diffs[workspace.id];
            return (
              <View key={workspace.id} style={styles.workspace}>
                <View style={styles.workspaceHeader}>
                  <View style={styles.workspaceText}>
                    <Text style={[styles.title, { color: theme.colors.text }]}>
                      {workspace.name}
                    </Text>
                    <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
                      {`分支 ${workspace.branch ?? '未知'} · 未提交文件 ${workspace.dirtyCount}`}
                    </Text>
                  </View>
                  <Button
                    onPress={() => void toggleDiff(workspace)}
                    style={styles.smallButton}
                    testID={`pc-bridge-diff-toggle-${workspace.id}`}
                    title={diff === undefined ? '查看 diff' : '收起'}
                    variant="secondary"
                  />
                </View>
                {diff !== undefined ? (
                  <View
                    style={[styles.diffBox, { backgroundColor: theme.colors.controlBg }]}
                    testID={`pc-bridge-diff-${workspace.id}`}
                  >
                    {diff.loading ? (
                      <Text style={[styles.body, { color: theme.colors.textTertiary }]}>
                        读取中…
                      </Text>
                    ) : diff.error !== null ? (
                      <Text style={[styles.body, { color: theme.colors.danger }]}>
                        {diff.error}
                      </Text>
                    ) : (
                      <Text style={[styles.body, { color: theme.colors.text }]} selectable>
                        {diff.text}
                      </Text>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </GroupedSection>

      <GroupedSection title="任务与审批">
        {visibleRuns.length === 0 ? (
          <Row title="运行记录" value="暂无" />
        ) : (
          <View style={styles.runList}>
            {visibleRuns.map((run) => (
              <PcBridgeRunCard
                key={run.id}
                run={run}
                workspace={workspaceById.get(run.workspaceId) ?? null}
              />
            ))}
          </View>
        )}
      </GroupedSection>

      <GroupedSection
        footer="指令将在所选电脑项目中执行。发送前会再次确认项目与指令内容。"
        title="续跑指令"
      >
        <View style={styles.composer}>
          {workspaces.length === 0 ? (
            <Text style={[styles.body, { color: theme.colors.textTertiary }]}>
              暂无可用项目。
            </Text>
          ) : (
            <View style={styles.chips}>
              {workspaces.map((workspace) => {
                const selected = workspace.id === selectedWorkspaceId;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={workspace.id}
                    onPress={() => setSelectedWorkspaceId(workspace.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: selected ? theme.colors.accent : theme.colors.controlBg,
                      },
                    ]}
                    testID={`pc-bridge-project-${workspace.id}`}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? theme.colors.brandText : theme.colors.text },
                      ]}
                    >
                      {workspace.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <TextInput
            accessibilityLabel="续跑指令"
            multiline
            onChangeText={setDraft}
            placeholder="输入要在电脑项目中继续执行的指令"
            placeholderTextColor={theme.colors.textTertiary}
            style={[
              styles.input,
              { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
            ]}
            value={draft}
          />
          {composerError !== null ? (
            <Text style={[styles.body, { color: theme.colors.danger }]} testID="pc-bridge-composer-error">
              {composerError}
            </Text>
          ) : null}
          <Button
            disabled={selectedWorkspace === null || draft.trim().length === 0 || sending}
            onPress={confirmSend}
            testID="pc-bridge-send"
            title={sending ? '发送中…' : '发送'}
          />
        </View>
      </GroupedSection>
    </>
  );
}

const styles = StyleSheet.create({
  banner: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  title: {
    ...typography.body,
    fontWeight: '600',
  },
  body: {
    ...typography.footnote,
  },
  workspace: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  workspaceHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  workspaceText: {
    flexShrink: 1,
    gap: 2,
  },
  smallButton: {
    minHeight: 36,
    paddingVertical: spacing.xs,
  },
  diffBox: {
    borderRadius: radii.small,
    padding: spacing.sm,
  },
  runList: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  composer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radii.medium,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  input: {
    ...typography.body,
    borderRadius: radii.small,
    minHeight: 88,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    textAlignVertical: 'top',
  },
});
