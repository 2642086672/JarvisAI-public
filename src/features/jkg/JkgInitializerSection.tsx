import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Banner,
  Button,
  GroupedSection,
  LoadingState,
  ProgressBar,
  Row,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useJkgStore } from '@/stores/jkgStore';
import type {
  JkgInitFailure,
  JkgInitPreview,
  JkgInitTask,
  JkgInitTaskStatus,
} from '@/types/jkg';

/**
 * 历史建图入口（JKG-INT-05）：嵌在图谱面板的「概览」之后、「节点」之前。
 *
 * 驱动规则：
 * - 开始 / 继续 / 重试后，由本组件**顺序**驱动：每次只请求一批（store 固定
 *   `max_batches=1`），收到 RUNNING 就再调一次，直到任何非 RUNNING 状态。
 *   不用 setInterval；`runningRef` 保证同一时刻最多一个在途循环。
 * - 卸载后，循环在当前请求返回时停止，不再发起新请求。
 * - 每次停下（暂停 / 完成 / 失败 / 取消）都刷新预览与图谱看板，避免停在旧数字。
 */

const BATCH_SIZE = 20;
const FAILURE_PREVIEW_COUNT = 5;

const TASK_STATUS_LABELS: Record<JkgInitTaskStatus, string> = {
  PENDING: '等待开始',
  RUNNING: '建图中',
  PAUSED: '已暂停',
  COMPLETED: '已完成',
  FAILED: '失败',
  CANCELLED: '已取消',
};

const PHASE_LABELS: Record<string, string> = {
  scanning: '扫描历史记忆',
  finalizing: '收尾整理',
  retrying: '重试失败项',
  completed: '已完成',
};

const ENTITY_LABELS: Record<string, string> = {
  PERSON: '人物',
  PROJECT: '项目',
  EVENT: '事件',
};

const PREDICATE_LABELS: Record<string, string> = {
  WORKS_ON: '参与',
  ATTENDS: '出席',
  BELONGS_TO: '属于',
  KNOWS: '认识',
};

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value;
}

export function JkgInitializerSection() {
  const theme = useColorTheme();
  const preview = useJkgStore((state) => state.initPreview);
  const task = useJkgStore((state) => state.initTask);
  const failures = useJkgStore((state) => state.initFailures);
  const loading = useJkgStore((state) => state.initLoading);
  const error = useJkgStore((state) => state.initError);

  const loadInitPreview = useJkgStore((state) => state.loadInitPreview);
  const loadInitTasks = useJkgStore((state) => state.loadInitTasks);
  const loadInitFailures = useJkgStore((state) => state.loadInitFailures);
  const createInitTask = useJkgStore((state) => state.createInitTask);
  const runInitTask = useJkgStore((state) => state.runInitTask);
  const pauseInitTask = useJkgStore((state) => state.pauseInitTask);
  const resumeInitTask = useJkgStore((state) => state.resumeInitTask);
  const cancelInitTask = useJkgStore((state) => state.cancelInitTask);
  const retryInitTask = useJkgStore((state) => state.retryInitTask);
  const retryFailedInitTask = useJkgStore((state) => state.retryFailedInitTask);
  const loadOverview = useJkgStore((state) => state.loadOverview);
  const loadNodes = useJkgStore((state) => state.loadNodes);
  const loadEdges = useJkgStore((state) => state.loadEdges);

  const mountedRef = useRef(false);
  const runningRef = useRef(false);
  const [driving, setDriving] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadInitPreview();
    void loadInitTasks();
  }, [loadInitPreview, loadInitTasks]);

  const taskId = task?.taskId ?? null;
  const status = task?.status ?? null;
  const failedTotal = task?.failedTotal ?? 0;

  // 失败明细只在任务停下后读取；运行中的失败计数已经在进度里。
  useEffect(() => {
    if (taskId === null || status === null || status === 'RUNNING' || failedTotal === 0) {
      return;
    }
    void loadInitFailures(taskId);
  }, [taskId, status, failedTotal, loadInitFailures]);

  async function drive(id: string) {
    if (runningRef.current) {
      return;
    }
    runningRef.current = true;
    setDriving(true);
    try {
      let next = await runInitTask(id);
      while (next !== null && next.status === 'RUNNING' && mountedRef.current) {
        next = await runInitTask(id);
      }
    } finally {
      runningRef.current = false;
      if (mountedRef.current) {
        setDriving(false);
      }
    }
    void loadInitPreview();
    void loadOverview();
    void loadNodes({ page: 1 });
    void loadEdges({ page: 1 });
  }

  async function onStart() {
    const created = await createInitTask(BATCH_SIZE);
    if (created !== null) {
      void drive(created.taskId);
    }
  }

  async function onContinue(current: JkgInitTask) {
    if (current.status === 'PAUSED') {
      const resumed = await resumeInitTask(current.taskId);
      if (resumed === null) {
        return;
      }
    }
    void drive(current.taskId);
  }

  async function onRetryTask(current: JkgInitTask) {
    const retried = await retryInitTask(current.taskId);
    if (retried !== null) {
      void drive(retried.taskId);
    }
  }

  async function onRetryFailed(current: JkgInitTask) {
    const retried = await retryFailedInitTask(current.taskId);
    if (retried !== null) {
      void drive(retried.taskId);
    }
  }

  function onReload() {
    void loadInitPreview();
    void loadInitTasks();
  }

  const active = status === 'PENDING' || status === 'RUNNING' || status === 'PAUSED';
  const p1Available = preview?.p1Available ?? false;
  const canStart = preview !== null && p1Available && !active && !driving;
  const showStart = status === null || status === 'COMPLETED' || status === 'CANCELLED';
  const canContinue = task !== null && active && !driving;
  const showRetryTask = status === 'FAILED';
  const showRetryFailed = status === 'COMPLETED' && failedTotal > 0;
  const showFailures =
    task !== null && failedTotal > 0 && status !== 'RUNNING' && status !== 'PENDING';
  const hasActions = showStart || canContinue || active || showRetryTask || showRetryFailed;

  return (
    <>
      <GroupedSection
        footer={
          preview !== null && preview.snapshotAt.length > 0
            ? `快照时间：${preview.snapshotAt}`
            : undefined
        }
        title="从历史记忆建图"
      >
        {error !== null ? (
          <Banner
            actionLabel="重试"
            message={error}
            onAction={onReload}
            title="建图出错"
            variant="danger"
          />
        ) : null}
        {preview !== null && !p1Available ? (
          <Banner
            message="P1 任务表未安装，暂不能建图。"
            title="暂不能建图"
            variant="warning"
          />
        ) : null}
        {preview === null && loading ? (
          <LoadingState label="正在读取建图预览…" />
        ) : null}
        {preview !== null ? <PreviewRows preview={preview} /> : null}
        {task !== null ? <TaskRows task={task} /> : null}
        {driving ? (
          <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
            正在逐批建图，每批完成后刷新进度；可随时暂停。
          </Text>
        ) : null}
        {hasActions ? (
          <View style={styles.actions}>
            {showStart ? (
              <Button
                onPress={canStart ? () => void onStart() : undefined}
                title="开始建图"
                variant="primary"
              />
            ) : null}
            {canContinue && task !== null ? (
              <Button
                onPress={() => void onContinue(task)}
                title="继续"
                variant="primary"
              />
            ) : null}
            {task !== null && status === 'RUNNING' ? (
              <Button
                onPress={() => void pauseInitTask(task.taskId)}
                title="暂停"
                variant="secondary"
              />
            ) : null}
            {task !== null && active ? (
              <Button
                onPress={() => void cancelInitTask(task.taskId)}
                title="取消"
                variant="danger"
              />
            ) : null}
            {task !== null && showRetryTask ? (
              <Button
                onPress={() => void onRetryTask(task)}
                title="重试"
                variant="primary"
              />
            ) : null}
            {task !== null && showRetryFailed ? (
              <Button
                onPress={() => void onRetryFailed(task)}
                title="重试失败项"
                variant="secondary"
              />
            ) : null}
          </View>
        ) : null}
      </GroupedSection>

      {task !== null && showFailures ? (
        <FailureSection failedTotal={task.failedTotal} failures={failures} />
      ) : null}
    </>
  );
}

function PreviewRows({ preview }: { preview: JkgInitPreview }) {
  const theme = useColorTheme();
  return (
    <>
      <Row title="可建图记忆数" value={String(preview.eligibleMemories)} />
      <Row title="当前节点" value={String(preview.graph.nodes)} />
      <Row title="当前关系" value={String(preview.graph.edges)} />
      <Row title="当前来源" value={String(preview.graph.sources)} />
      <Row
        title="规则版本"
        value={preview.rulesVersion.length > 0 ? preview.rulesVersion : '—'}
      />
      <Row
        subtitle={
          preview.attributesSupported ? undefined : '本次只建立实体与关系，不写入属性。'
        }
        title="属性"
        value={preview.attributesSupported ? '支持' : '暂不支持'}
      />
      {preview.supportedEntityTypes.length > 0 ? (
        <Row
          title="支持的实体"
          value={preview.supportedEntityTypes
            .map((type) => labelOf(ENTITY_LABELS, type))
            .join('、')}
          valueLines={2}
        />
      ) : null}
      {preview.supportedRelations.length > 0 ? (
        <Row
          title="支持的关系"
          value={preview.supportedRelations
            .map((relation) => labelOf(PREDICATE_LABELS, relation))
            .join('、')}
          valueLines={2}
        />
      ) : null}
      {preview.notes.map((note) => (
        <Text key={note} style={[styles.note, { color: theme.colors.textSecondary }]}>
          {note}
        </Text>
      ))}
    </>
  );
}

function TaskRows({ task }: { task: JkgInitTask }) {
  const { progress } = task;
  const percent = Math.min(100, Math.max(0, progress.percent));
  return (
    <>
      <Row title="建图状态" value={TASK_STATUS_LABELS[task.status]} />
      {progress.phase !== null ? (
        <Row title="阶段" value={labelOf(PHASE_LABELS, progress.phase)} />
      ) : null}
      <View style={styles.progress}>
        <ProgressBar
          label={`${percent}%（已扫描 ${progress.scanned} / ${progress.total}）`}
          value={percent / 100}
        />
      </View>
      <Row title="已处理" value={String(progress.processed)} />
      <Row title="已跳过" value={String(progress.skipped)} />
      <Row title="治理拒绝" value={String(progress.governanceRejected)} />
      <Row title="失败" value={String(progress.failed)} />
      <Row title="新增节点" value={String(progress.nodesAdded)} />
      <Row title="新增关系" value={String(progress.edgesAdded)} />
      <Row title="新增来源" value={String(progress.sourcesAdded)} />
      {task.errorCode.length > 0 ? (
        <Row title="错误代码" value={task.errorCode} />
      ) : null}
    </>
  );
}

function FailureSection({
  failedTotal,
  failures,
}: {
  failedTotal: number;
  failures: readonly JkgInitFailure[];
}) {
  const theme = useColorTheme();
  const shown = failures.slice(0, FAILURE_PREVIEW_COUNT);
  return (
    <GroupedSection
      footer={`共 ${failedTotal} 条失败。服务端最多保留 100 条，这里显示前 ${FAILURE_PREVIEW_COUNT} 条；记录只含记忆编号与错误码，不含正文。`}
      title="失败记录"
    >
      {shown.length === 0 ? (
        <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
          正在读取失败记录…
        </Text>
      ) : null}
      {shown.map((failure, index) => (
        <Row
          key={`${failure.memoryId}-${index}`}
          subtitle={failure.errorType.length > 0 ? failure.errorType : undefined}
          title={failure.memoryId.length > 0 ? failure.memoryId : '（未知记忆）'}
          value={failure.errorCode.length > 0 ? failure.errorCode : '—'}
        />
      ))}
    </GroupedSection>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  body: {
    ...typography.body,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  note: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  progress: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
