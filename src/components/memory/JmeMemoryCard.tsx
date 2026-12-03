import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, IconBadge } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JmeMemorySummary } from '@/stores/jmeManagementStore';
import { formatDate } from '@/utils/format';
import {
  TYPE_ICONS,
  TYPE_LABELS,
  TYPE_TONES,
} from './memoryTypeMeta';

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: '生效',
  ARCHIVED: '已归档',
  DELETED: '已遗忘',
  MERGED: '已合并',
};

type JmeMemoryCardProps = {
  memory: JmeMemorySummary;
  onEdit: () => void;
  onForget: () => void;
};

/**
 * 单条真实 JME 记忆卡片：类型徽章 + 内容 + 摘要 + 日期。
 * 只读展示与既有修改/两步遗忘入口，不提供直接写入或审批。
 */
export function JmeMemoryCard({
  memory,
  onEdit,
  onForget,
}: JmeMemoryCardProps) {
  const theme = useColorTheme();
  const auto =
    memory.metadata !== null &&
    memory.metadata !== undefined &&
    memory.metadata.engine === 'auto-memory';
  const dateSource = memory.updated_at ?? memory.created_at;
  const parsedDate = Date.parse(dateSource);

  return (
    <Card style={styles.card} testID={`memory-card-${memory.id}`}>
      <View style={styles.header}>
        <IconBadge
          icon={TYPE_ICONS[memory.memory_type]}
          tone={TYPE_TONES[memory.memory_type]}
        />
        <View style={styles.headerText}>
          <Text
            style={[styles.typeLabel, { color: theme.colors.textSecondary }]}
          >
            {TYPE_LABELS[memory.memory_type]}
          </Text>
          {auto ? (
            <Text style={[styles.autoText, { color: theme.colors.accent }]}>
              自动写入
            </Text>
          ) : null}
        </View>
        <Text style={[styles.status, { color: theme.colors.textTertiary }]}>
          {STATUS_LABELS[memory.status] ?? memory.status}
        </Text>
      </View>

      <Text style={[styles.content, { color: theme.colors.text }]}>
        {memory.content}
      </Text>
      {memory.summary !== null && memory.summary !== undefined ? (
        <Text style={[styles.summary, { color: theme.colors.textSecondary }]}>
          {memory.summary}
        </Text>
      ) : null}

      <View style={[styles.footer, { borderTopColor: theme.colors.separator }]}>
        <Text style={[styles.date, { color: theme.colors.textTertiary }]}>
          {Number.isNaN(parsedDate) ? '日期未知' : formatDate(parsedDate)}
        </Text>
        <Pressable
          accessibilityLabel={`修改记忆：${memory.content}`}
          accessibilityRole="button"
          onPress={onEdit}
          style={styles.action}
        >
          <Text style={[styles.actionText, { color: theme.colors.accent }]}>
            修改
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel={`遗忘记忆：${memory.content}`}
          accessibilityRole="button"
          onPress={onForget}
          style={styles.action}
        >
          <Text style={[styles.actionText, { color: theme.colors.danger }]}>
            遗忘
          </Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  headerText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  typeLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  autoText: {
    ...typography.caption,
    fontWeight: '600',
  },
  status: {
    ...typography.caption,
    marginLeft: 'auto',
  },
  content: {
    ...typography.body,
  },
  summary: {
    ...typography.footnote,
  },
  footer: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
  },
  date: {
    ...typography.caption,
    marginRight: 'auto',
  },
  action: {
    justifyContent: 'center',
    minHeight: 36,
  },
  actionText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
});