import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatMessage } from '@/types/chat';
import type { ToolCallTrace } from '@/types/tools';
import type { JaiExecutionTrace } from '@/services/jai/types';
import { formatClock } from '@/utils/format';
import { JaiPlanTraceCard } from '@/components/JaiPlanTraceCard';
import { JaiVisualChartCard } from '@/components/JaiVisualChartCard';
import {
  JaiVizPendingPlaceholder,
  JaiVizRenderer,
} from '@/components/viz/JaiVizRenderer';
import { splitContentWithViz } from '@/components/viz/vizSchema';
import { MarkdownText } from './MarkdownText';
import { ToolCallTraceBar } from './ToolCallTraceBar';

type MessageBubbleProps = {
  message: ChatMessage;
  onLongPress: (message: ChatMessage) => void;
  /** T1.7：错误消息内联重试（重新生成 = 新预算预留）。 */
  onRetry?: (message: ChatMessage) => void;
  /** JME-AUTO-GOVERNANCE-01: one short memory note under the answer. */
  memoryNote?: string;
  /**
   * JME-MEMORY-CONTEXT-01：本次回答使用的记忆条数。
   * undefined 表示未使用记忆；0 条也不显示，不做任何展示。
   */
  memoryCount?: number;
  /** 点击记忆条数时回调（打开详情面板）。 */
  onOpenMemory?: () => void;
  /** AGENT-TOOLS-01：本条回复的工具调用轨迹。 */
  toolTraces?: readonly ToolCallTrace[];
  /** JAI-01：智能中枢执行轨迹与待审批回调。 */
  jaiTrace?: JaiExecutionTrace;
  onApproveJai?: (requestId: string) => void;
  onRejectJai?: (requestId: string) => void;
};

function buildAccessibilityLabel(message: ChatMessage): string {
  const preview =
    message.content.length > 80
      ? `${message.content.slice(0, 80)}…`
      : message.content;
  const speaker = message.role === 'user' ? '你说' : 'Jarvis 回复';
  return `${speaker}：${preview.length > 0 ? preview : '空'}`;
}

export function MessageBubble({
  message,
  onLongPress,
  onRetry,
  memoryNote,
  memoryCount,
  onOpenMemory,
  toolTraces,
  jaiTrace,
  onApproveJai,
  onRejectJai,
}: MessageBubbleProps) {
  const theme = useColorTheme();
  const isUser = message.role === 'user';
  const isStreaming = message.status === 'streaming';
  const showMemoryCount =
    !isUser && memoryCount !== undefined && memoryCount > 0;

  return (
    <View
      style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}
    >
      {!isUser && jaiTrace !== undefined && jaiTrace.intent !== 'direct_chat' ? (
        <JaiPlanTraceCard
          onApprove={onApproveJai}
          onReject={onRejectJai}
          trace={jaiTrace}
        />
      ) : null}
      {!isUser && jaiTrace?.vizSpecs !== undefined && jaiTrace.vizSpecs.length > 0 ? (
        <View style={{ width: '100%', maxWidth: '94%' }}>
          {jaiTrace.vizSpecs.map((spec, idx) => (
            <JaiVizRenderer key={`trace-viz-${idx}`} spec={spec} />
          ))}
        </View>
      ) : !isUser && jaiTrace?.visualData !== undefined && jaiTrace.visualData !== null ? (
        <JaiVisualChartCard data={jaiTrace.visualData} />
      ) : null}
      {!isUser && toolTraces !== undefined && toolTraces.length > 0 ? (
        <ToolCallTraceBar traces={toolTraces} />
      ) : null}
      <Pressable
        accessibilityHint="长按打开复制、重新生成和删除菜单"
        accessibilityLabel={buildAccessibilityLabel(message)}
        accessibilityRole="text"
        delayLongPress={280}
        onLongPress={() => onLongPress(message)}
        style={[
          styles.bubble,
          isUser ? styles.userBubble : styles.assistantBubble,
          isUser
            ? { backgroundColor: theme.colors.userBubble }
            : {
                backgroundColor: theme.colors.aiBubble,
                borderColor: theme.colors.cardBorder,
                borderWidth: StyleSheet.hairlineWidth,
                ...theme.cardShadow,
              },
        ]}
      >
        {isStreaming && message.content.length === 0 ? (
          <View style={styles.generating}>
            <ActivityIndicator color={theme.colors.textSecondary} size="small" />
            <Text
              style={[
                styles.plainText,
                { color: theme.colors.aiBubbleText },
              ]}
            >
              正在生成…
            </Text>
          </View>
        ) : message.content.length > 0 ? (
          isUser ? (
            <Text
              selectable
              style={[styles.plainText, { color: theme.colors.userBubbleText }]}
            >
              {message.content}
            </Text>
          ) : (
            <View style={{ gap: 6 }}>
              {splitContentWithViz(message.content).map((seg, idx) => {
                if (seg.kind === 'markdown') {
                  return <MarkdownText content={seg.text} key={`md-${idx}`} />;
                }
                if (seg.kind === 'viz') {
                  return <JaiVizRenderer key={`viz-${idx}`} spec={seg.spec} />;
                }
                return <JaiVizPendingPlaceholder key={`pend-${idx}`} />;
              })}
            </View>
          )
        ) : (
          <Text
            style={[styles.plainText, { color: theme.colors.textSecondary }]}
          >
            {message.status === 'stopped'
              ? '已停止生成'
              : message.status === 'error'
                ? '生成失败，请长按消息重新生成。'
                : '这条消息没有内容'}
          </Text>
        )}
      </Pressable>

      <View
        style={[
          styles.metaRow,
          isUser ? styles.metaRowUser : styles.metaRowAssistant,
        ]}
      >
        <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
          {formatClock(message.createdAt)}
        </Text>
        {!isUser && memoryNote !== undefined ? (
          <Text
            accessibilityLabel={`记忆状态：${memoryNote}`}
            style={[styles.meta, { color: theme.colors.textTertiary }]}
          >
            · {memoryNote}
          </Text>
        ) : null}
        {showMemoryCount ? (
          <Pressable
            accessibilityLabel={`使用了 ${memoryCount} 条记忆，查看详情`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onOpenMemory}
          >
            <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
              · 记忆 {memoryCount}
            </Text>
          </Pressable>
        ) : null}
        {!isUser ? (
          <>
            {message.isMock ? (
              <View
                style={[
                  styles.mockTag,
                  { borderColor: theme.colors.separator },
                ]}
              >
                <Text
                  style={[styles.mockTagText, { color: theme.colors.textTertiary }]}
                >
                  模拟
                </Text>
              </View>
            ) : null}
            {message.status === 'stopped' ? (
              <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
                已停止
              </Text>
            ) : message.status === 'error' ? (
              <Text style={[styles.meta, { color: theme.colors.danger }]}>
                失败
              </Text>
            ) : isStreaming ? (
              <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
                生成中
              </Text>
            ) : null}
            {message.status === 'error' && onRetry !== undefined ? (
              <Pressable
                accessibilityLabel="重试生成"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => onRetry(message)}
              >
                <Text style={[styles.retryText, { color: theme.colors.accent }]}>
                  重试
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
        <Pressable
          accessibilityLabel="消息操作"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => onLongPress(message)}
          style={({ pressed }) => [
            styles.moreButton,
            pressed && styles.moreButtonPressed,
          ]}
        >
          <Text style={[styles.moreText, { color: theme.colors.textTertiary }]}>
            ⋯
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginBottom: spacing.lg,
    width: '100%',
  },
  rowUser: {
    alignItems: 'flex-end',
    alignSelf: 'flex-end',
  },
  rowAssistant: {
    alignItems: 'flex-start',
    alignSelf: 'flex-start',
  },
  bubble: {
    borderRadius: radii.large,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  userBubble: {
    borderBottomRightRadius: 6,
    maxWidth: '82%',
  },
  assistantBubble: {
    borderBottomLeftRadius: 6,
    maxWidth: '92%',
  },
  plainText: {
    ...typography.body,
  },
  generating: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  metaRowUser: {
    justifyContent: 'flex-end',
  },
  metaRowAssistant: {
    justifyContent: 'flex-start',
  },
  meta: {
    ...typography.caption,
  },
  moreButton: {
    alignItems: 'center',
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  moreButtonPressed: {
    opacity: 0.5,
  },
  retryText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  moreText: {
    ...typography.subheadline,
    fontWeight: '700',
    lineHeight: 18,
  },
  mockTag: {
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  mockTagText: {
    ...typography.caption,
    fontSize: 10,
    lineHeight: 12,
  },
});
