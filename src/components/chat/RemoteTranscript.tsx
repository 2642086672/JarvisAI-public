/**
 * V2-UNIFIED 模块 D（手机端）：远程会话转录 + 运行中的实时输出。
 *
 * 与本地 `ChatList` 分开是必然的：本地消息是 `ChatMessage`（持久化、带记忆用量、
 * 带工具轨迹），远程轮次是 `RemoteTurnView`（电脑端持有、没有本地 id）。硬塞进
 * 同一个列表就得把两套语义压成一种，最后两边都失真。
 *
 * 运行中的输出单列成一块等宽区域，而不是插进对话气泡：CLI 的 stdout 不是「Agent
 * 说的话」，混排会让用户以为那是已经完成的回答。跑完由服务端折成一条正式轮次，
 * 这块区域随之清空 —— 界面上不会出现「同一句话说两遍」。
 */
import { useRef, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LoadingState } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { MarkdownText } from './MarkdownText';

export type RemoteTranscriptProps = {
  turns: readonly { id: string; role: 'user' | 'agent'; text: string; status: string | null }[];
  liveLines: readonly string[];
  loading: boolean;
  /** 空会话时的提示。 */
  emptyHint: string;
};

const MAX_LIVE_LINES = 400;

export function RemoteTranscript({ turns, liveLines, loading, emptyHint }: RemoteTranscriptProps) {
  const theme = useColorTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const visibleLines = liveLines.length > MAX_LIVE_LINES ? liveLines.slice(-MAX_LIVE_LINES) : liveLines;

  const scrollToLatest = () => {
    scrollRef.current?.scrollToEnd({ animated: false });
  };

  if (loading && turns.length === 0) {
    return <LoadingState label="正在读取电脑端的会话…" />;
  }

  if (turns.length === 0 && visibleLines.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>{emptyHint}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      onContentSizeChange={scrollToLatest}
      onLayout={scrollToLatest}
      ref={scrollRef}
      showsVerticalScrollIndicator={false}
      testID="remote-transcript"
    >
      {turns.map((turn) => {
        const isUser = turn.role === 'user';
        return (
          <View
            key={turn.id}
            style={[styles.row, isUser ? styles.rowUser : styles.rowAgent]}
          >
            <View
              style={[
                styles.bubble,
                isUser ? styles.userBubble : styles.agentBubble,
                isUser
                  ? { backgroundColor: theme.colors.userBubble }
                  : {
                      backgroundColor: theme.colors.aiBubble,
                      borderColor: theme.colors.cardBorder,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
              ]}
            >
              {isUser ? (
                <Text selectable style={[styles.plain, { color: theme.colors.userBubbleText }]}>
                  {turn.text}
                </Text>
              ) : (
                <MarkdownText content={turn.text} />
              )}
            </View>
            {!isUser && turn.status !== null && turn.status !== 'completed' ? (
              <Text style={[styles.status, { color: theme.colors.textTertiary }]}>
                {turn.status === 'failed' ? '这一轮失败' : turn.status === 'cancelled' ? '这一轮已取消' : turn.status}
              </Text>
            ) : null}
          </View>
        );
      })}

      {visibleLines.length > 0 ? (
        <View
          style={[
            styles.live,
            { backgroundColor: theme.colors.codeBg, borderColor: theme.colors.cardBorder },
          ]}
          testID="remote-live-output"
        >
          <Text style={[styles.liveLabel, { color: theme.colors.textTertiary }]}>
            电脑端实时输出
          </Text>
          {visibleLines.map((line, index) => (
            // Index-keyed on purpose: the same line can legitimately repeat, so a
            // content-derived key would collide and drop renders mid-stream.
            <Text
              key={`${index}`}
              style={[styles.liveLine, { color: theme.colors.textSecondary }]}
            >
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  agentBubble: {
    borderBottomLeftRadius: 6,
    maxWidth: '92%',
  },
  bubble: {
    borderRadius: radii.large,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  content: {
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
  },
  empty: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  emptyText: {
    ...typography.subheadline,
    lineHeight: 21,
    textAlign: 'center',
  },
  live: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  liveLabel: {
    ...typography.caption,
    marginBottom: spacing.xs,
  },
  liveLine: {
    fontFamily: 'Courier',
    fontSize: 12,
    lineHeight: 17,
  },
  plain: {
    ...typography.body,
  },
  row: {
    marginBottom: spacing.lg,
    width: '100%',
  },
  rowAgent: {
    alignItems: 'flex-start',
  },
  rowUser: {
    alignItems: 'flex-end',
  },
  status: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  userBubble: {
    borderBottomRightRadius: 6,
    maxWidth: '82%',
  },
});
