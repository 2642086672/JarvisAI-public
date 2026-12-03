import { useEffect, useRef, useState, type ElementRef } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { PcBridgeError } from '@/services/bridge/bridgeClient';
import { usePcBridgeStore } from '@/stores/bridgeStore';
import {
  PC_BRIDGE_ACTIVE_STATUSES,
  type PcBridgeRun,
  type PcBridgeWorkspace,
} from '@/types/bridge';
import {
  LOG_WINDOW_LINES,
  RUN_STATUS_LABEL,
  summarizeText,
} from './bridgeFormat';

/**
 * PC-BRIDGE-01：单个运行的卡片。
 *
 * - 实时状态 + 日志滚动窗口（只显示最近 LOG_WINDOW_LINES 条）；
 * - 停止执行：必须经过二次确认；
 * - 待审批：高亮显示，批准 / 拒绝；501 时提示「当前 OpenCode 通道不支持远程审批」。
 */

export const APPROVAL_UNSUPPORTED_MESSAGE = '当前 OpenCode 通道不支持远程审批';

type PcBridgeRunCardProps = {
  run: PcBridgeRun;
  workspace: PcBridgeWorkspace | null;
};

export function PcBridgeRunCard({ run, workspace }: PcBridgeRunCardProps) {
  const theme = useColorTheme();
  const approveRun = usePcBridgeStore((state) => state.approveRun);
  const cancelRun = usePcBridgeStore((state) => state.cancelRun);
  const [actionError, setActionError] = useState<string | null>(null);
  const logRef = useRef<ElementRef<typeof ScrollView>>(null);

  const isActive = PC_BRIDGE_ACTIVE_STATUSES.includes(run.status);
  const isAwaitingApproval =
    run.status === 'awaiting_approval' && run.pendingApproval !== null;
  const visibleEvents = run.events.slice(-LOG_WINDOW_LINES);
  const projectName = workspace?.name ?? run.workspaceId;

  useEffect(() => {
    logRef.current?.scrollToEnd({ animated: false });
  }, [run.events.length]);

  const runWithErrorHandling = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      if (error instanceof PcBridgeError && error.code === 'unsupported') {
        setActionError(APPROVAL_UNSUPPORTED_MESSAGE);
        return;
      }
      setActionError(error instanceof Error ? error.message : '操作失败，请稍后重试。');
    }
  };

  const confirmStop = () => {
    Alert.alert(
      '确认停止执行？',
      `将中止「${projectName}」中正在运行的进程树。已产生的文件改动不会自动回滚。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '停止执行',
          style: 'destructive',
          onPress: () => {
            void runWithErrorHandling(() => cancelRun(run.id));
          },
        },
      ],
    );
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.controlBg,
          borderColor: isAwaitingApproval ? theme.colors.warning : 'transparent',
        },
      ]}
      testID={`pc-bridge-run-${run.id}`}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: theme.colors.text }]} numberOfLines={1}>
          {projectName}
        </Text>
        <Text
          style={[
            styles.status,
            { color: isAwaitingApproval ? theme.colors.warning : theme.colors.textSecondary },
          ]}
          testID={`pc-bridge-run-status-${run.id}`}
        >
          {RUN_STATUS_LABEL[run.status]}
        </Text>
      </View>
      {run.prompt !== null ? (
        <Text style={[styles.body, { color: theme.colors.textSecondary }]} numberOfLines={2}>
          {summarizeText(run.prompt, 160)}
        </Text>
      ) : null}

      {isAwaitingApproval && run.pendingApproval !== null ? (
        <View
          style={[
            styles.approval,
            { borderColor: theme.colors.warning, backgroundColor: theme.colors.controlBg },
          ]}
          testID={`pc-bridge-approval-${run.id}`}
        >
          <Text style={[styles.approvalTitle, { color: theme.colors.warning }]}>
            等待审批
          </Text>
          <Text style={[styles.body, { color: theme.colors.text }]}>
            {summarizeText(run.pendingApproval.summary, 400)}
          </Text>
          <View style={styles.actions}>
            <Button
              onPress={() =>
                void runWithErrorHandling(() =>
                  approveRun(run.id, run.pendingApproval?.approvalId ?? '', 'approve'),
                )
              }
              style={styles.actionButton}
              testID={`pc-bridge-approve-${run.id}`}
              title="批准"
            />
            <Button
              onPress={() =>
                void runWithErrorHandling(() =>
                  approveRun(run.id, run.pendingApproval?.approvalId ?? '', 'reject'),
                )
              }
              style={styles.actionButton}
              testID={`pc-bridge-reject-${run.id}`}
              title="拒绝"
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      {actionError !== null ? (
        <Text style={[styles.error, { color: theme.colors.danger }]} testID={`pc-bridge-run-error-${run.id}`}>
          {actionError}
        </Text>
      ) : null}

      <ScrollView
        ref={logRef}
        nestedScrollEnabled
        style={[styles.logWindow, { borderColor: theme.colors.separator }]}
        testID={`pc-bridge-log-${run.id}`}
      >
        {visibleEvents.length === 0 ? (
          <Text style={[styles.logLine, { color: theme.colors.textTertiary }]}>
            暂无日志
          </Text>
        ) : (
          visibleEvents.map((event, index) => (
            <Text
              key={`${index}-${event.timestamp ?? ''}-${event.type}`}
              style={[styles.logLine, { color: theme.colors.textSecondary }]}
            >
              {`[${event.type}] ${event.text}`}
            </Text>
          ))
        )}
      </ScrollView>

      {isActive ? (
        <Button
          onPress={confirmStop}
          style={styles.stopButton}
          testID={`pc-bridge-stop-${run.id}`}
          title="停止执行"
          variant="danger"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.card,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md,
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  title: {
    ...typography.body,
    flexShrink: 1,
    fontWeight: '600',
  },
  status: {
    ...typography.footnote,
    fontWeight: '600',
  },
  body: {
    ...typography.footnote,
  },
  approval: {
    borderRadius: radii.small,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.sm,
  },
  approvalTitle: {
    ...typography.footnote,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
  error: {
    ...typography.footnote,
  },
  logWindow: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: 180,
    padding: spacing.sm,
  },
  logLine: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  stopButton: {
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
});
