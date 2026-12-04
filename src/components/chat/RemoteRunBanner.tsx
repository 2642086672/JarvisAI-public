/**
 * V2-UNIFIED 模块 D（手机端）：远程执行状态横幅。
 *
 * 这一条横幅的作用不是「装饰性地说明当前在远程模式」，而是让用户随时能回答两个
 * 问题：**进程在谁的机器上跑**、**怎么让它停下来**。
 *
 * 所以它始终显示项目名与状态，运行中显示「退出」，等待审批时把风险条目摊开 ——
 * 审批是一次真正的执行闸门（服务端在任何进程存在之前就停在那里等），用一句
 * 「任务需要确认」把它藏起来等于把闸门变成装饰。
 *
 * `退出` 与 `取消` 是两个不同的动作：
 * - 取消：停掉这一轮，会话还在，可以接着聊；
 * - 退出：离开远程模式，回到本地聊天。若仍有任务在跑，会先请用户确认再取消，
 *   因为一个在跑的 Agent 占着工作区写锁并烧真实配额。
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Banner } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { RemoteRun } from '@/services/bridge/remoteAgentClient';
import type { RemotePhase } from '@/stores/remoteSessionStore';

const STATUS_LABELS: Record<string, string> = {
  queued: '已排队',
  running: '执行中',
  awaiting_approval: '等待确认',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export type RemoteRunBannerProps = {
  projectName: string;
  deviceName: string | null;
  phase: RemotePhase;
  run: RemoteRun | null;
  progress: string | null;
  onRunTurn: () => void;
  onCancel: () => void;
  onExit: () => void;
  onApprove: (approvalId: string, decision: 'approve' | 'reject') => void;
};

function isActive(run: RemoteRun | null): boolean {
  if (run === null) return false;
  return run.status === 'queued' || run.status === 'running' || run.status === 'awaiting_approval';
}

export function RemoteRunBanner({
  projectName,
  deviceName,
  phase,
  run,
  progress,
  onRunTurn,
  onCancel,
  onExit,
  onApprove,
}: RemoteRunBannerProps) {
  const theme = useColorTheme();
  const active = isActive(run);
  const awaiting = run !== null && run.status === 'awaiting_approval';
  const statusLabel =
    run === null ? (phase === 'sending' ? '发送中' : '待开始') : STATUS_LABELS[run.status] ?? run.status;
  const duration =
    run !== null && run.duration_seconds !== null ? ` · ${run.duration_seconds.toFixed(1)}s` : '';
  const exitLabel =
    run !== null && run.exit_code !== null && phase !== 'running' ? ` · 退出码 ${run.exit_code}` : '';

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.cardBorder },
      ]}
      testID="remote-run-banner"
    >
      <View style={styles.topRow}>
        <View style={styles.topText}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.colors.text }]}>
            远程 · {projectName}
          </Text>
          <Text numberOfLines={1} style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
            {deviceName ?? '电脑端'} · {statusLabel}
            {duration}
            {exitLabel}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="退出远程模式"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onExit}
          style={({ pressed }) => [
            styles.exitButton,
            { borderColor: theme.colors.separator },
            pressed && styles.pressed,
          ]}
          testID="remote-exit"
        >
          <Text style={[styles.exitText, { color: theme.colors.textSecondary }]}>退出</Text>
        </Pressable>
      </View>

      {awaiting && run !== null && run.approval_id !== null ? (
        <View style={styles.approval}>
          <Banner
            message={
              run.risk_hits.length > 0
                ? `这一步被判定为高风险：${run.risk_hits.join('、')}。批准后电脑端会真正启动进程。`
                : '这一步需要你在电脑上明确批准后才会启动进程。'
            }
            title="等待你的确认"
            variant="warning"
          />
          <View style={styles.approvalActions}>
            <Pressable
              accessibilityLabel="拒绝执行"
              accessibilityRole="button"
              onPress={() => onApprove(run.approval_id as string, 'reject')}
              style={({ pressed }) => [
                styles.action,
                styles.rejectAction,
                { borderColor: theme.colors.separator },
                pressed && styles.pressed,
              ]}
            >
              <Text style={{ color: theme.colors.text }}>拒绝</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="批准执行"
              accessibilityRole="button"
              onPress={() => onApprove(run.approval_id as string, 'approve')}
              style={({ pressed }) => [
                styles.action,
                { backgroundColor: theme.colors.warning },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.approveText, { color: theme.colors.primaryFillText }]}>
                批准执行
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {active && !awaiting ? (
        <View style={styles.liveRow}>
          <Text numberOfLines={1} style={[styles.progress, { color: theme.colors.textTertiary }]}>
            {progress ?? '正在读取输出…'}
          </Text>
          <Pressable
            accessibilityLabel="取消本轮执行"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onCancel}
          >
            <Text style={[styles.cancel, { color: theme.colors.danger }]}>取消</Text>
          </Pressable>
        </View>
      ) : null}

      {run === null && phase === 'ready' ? (
        <Pressable
          accessibilityLabel="在电脑上执行这一轮"
          accessibilityRole="button"
          onPress={onRunTurn}
          style={({ pressed }) => [
            styles.action,
            styles.runAction,
            { backgroundColor: theme.colors.primaryFill },
            pressed && styles.pressed,
          ]}
          testID="remote-run-turn"
        >
          <Text style={[styles.approveText, { color: theme.colors.primaryFillText }]}>
            在电脑上执行
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    alignItems: 'center',
    borderRadius: radii.small,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  approval: {
    gap: spacing.sm,
  },
  approvalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  approveText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  cancel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  container: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  exitButton: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  exitText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  liveRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  progress: {
    ...typography.caption,
    flex: 1,
  },
  rejectAction: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  runAction: {
    flex: 0,
  },
  subtitle: {
    ...typography.caption,
  },
  title: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  topRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  topText: {
    flex: 1,
    minWidth: 0,
  },
});
