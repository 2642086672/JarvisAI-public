import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatMemoryUsageRecord } from '@/stores/chatStore';

/**
 * 记忆来源详情（JME-MEMORY-CONTEXT-01）。
 *
 * 聊天流里只在时间那一行显示「· 记忆 N」；详情收进这个底部面板，避免每条
 * 回答下面挂一块卡片。只展示本次回答真实注入的记忆：`usage === null` 时
 * 面板不渲染内容，也不会显示“使用了记忆”。
 */

const TYPE_LABELS: Record<string, string> = {
  PROFILE: '用户事实',
  PROJECT: '项目上下文',
  EPISODIC: '历史经历',
  SEMANTIC: '通用认知',
  WORKING: '工作记忆',
  REFLECTION: '反思总结',
};

const SOURCE_LABELS: Record<string, string> = {
  user_memory: '正式记忆',
  reflection: '反思总结',
  // MCE-01A：项目上下文重建的真实来源（superseded 不会注入）。
  project_decision: '项目决策',
  project_decision_tentative: '待确认决策',
  project_tentative: '待确认事项',
  project_stage: '项目阶段',
  project_next_step: '下一步',
  project_risk: '项目风险',
  project_completed: '已完成事项',
  project_note: '项目笔记',
  project_knowledge: '相关知识',
};

type MemoryUsageSheetProps = {
  /** 当前要展示的记忆记录；null 表示关闭。 */
  usage: ChatMemoryUsageRecord | null;
  onClose: () => void;
  /** 打开原始记忆管理页；不传时不显示入口。 */
  onOpenMemory?: () => void;
};

export function MemoryUsageSheet({
  usage,
  onClose,
  onOpenMemory,
}: MemoryUsageSheetProps) {
  const theme = useColorTheme();
  const visible = usage !== null;

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      transparent={false}
      visible={visible}
    >
      <SafeAreaView
        edges={['top', 'left', 'right', 'bottom']}
        style={[styles.safe, { backgroundColor: theme.colors.bgElevated }]}
      >
        <View style={[styles.header, { borderBottomColor: theme.colors.separator }]}>
          <Text style={[styles.title, { color: theme.colors.text }]}>
            {usage === null ? '记忆' : `使用了 ${usage.items.length} 条记忆`}
          </Text>
          <Pressable
            accessibilityLabel="关闭记忆详情"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onClose}
            style={styles.close}
          >
            <Text style={[styles.closeText, { color: theme.colors.accent }]}>完成</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {usage !== null ? (
            <Text
              maxFontSizeMultiplier={1.3}
              testID="memory-usage-scope"
              style={[styles.scope, { color: theme.colors.textSecondary }]}
            >
              {usage.projectScope !== null &&
              usage.projectScope !== undefined &&
              usage.projectScope.projectId.length > 0
                ? `本次召回范围：项目上下文 · ${
                    usage.projectScope.projectName ??
                    usage.projectScope.projectId
                  }`
                : '本次召回范围：通用记忆'}
            </Text>
          ) : null}

          {usage?.items.map((item) => (
            <View
              key={item.memoryId}
              style={[styles.row, { borderColor: theme.colors.separator }]}
            >
              <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
                {TYPE_LABELS[item.memoryType] ?? '记忆'} ·{' '}
                {SOURCE_LABELS[item.source] ?? item.source} · 相关度{' '}
                {(item.relevance * 100).toFixed(0)}%
              </Text>
              {item.source.startsWith('project_') ? (
                <Text
                  selectable
                  style={[styles.provenance, { color: theme.colors.textTertiary }]}
                >
                  来源记忆：{item.memoryId}
                </Text>
              ) : null}
              <Text selectable style={[styles.body, { color: theme.colors.text }]}>
                {item.content}
              </Text>
            </View>
          ))}

          <Text style={[styles.footnote, { color: theme.colors.textTertiary }]}>
            记忆仅作为参考上下文发送给当前模型；它可能过期或错误，不代表已确认事实。
            {usage?.truncated === true ? ' 部分记忆因长度限制被截断。' : ''}
            {usage !== null && usage.tokens > 0
              ? ` 本次约占用 ${usage.tokens} tokens。`
              : ''}
          </Text>

          {onOpenMemory !== undefined ? (
            <Pressable
              accessibilityLabel="查看原始记忆"
              accessibilityRole="button"
              onPress={onOpenMemory}
              style={styles.openRow}
            >
              <Text style={[styles.openText, { color: theme.colors.accent }]}>
                进入记忆管理
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: spacing.page,
  },
  title: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  close: {
    position: 'absolute',
    right: spacing.page,
    padding: spacing.xs,
  },
  closeText: {
    ...typography.body,
    fontWeight: '600',
  },
  content: {
    padding: spacing.page,
  },
  scope: {
    ...typography.caption,
    marginBottom: spacing.sm,
  },
  row: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  meta: {
    ...typography.caption,
  },
  body: {
    ...typography.body,
  },
  provenance: {
    ...typography.caption,
  },
  footnote: {
    ...typography.caption,
    paddingTop: spacing.sm,
  },
  openRow: {
    paddingVertical: spacing.md,
  },
  openText: {
    ...typography.body,
    fontWeight: '600',
  },
});
