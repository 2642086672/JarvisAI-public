import { useMemo } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useChatStore } from '@/stores/chatStore';
import type { ChatMessage, Conversation } from '@/types/chat';
import { formatConversationTime } from '@/utils/format';

type ConversationRow = {
  conversation: Conversation;
  lastMessage: ChatMessage | null;
  messageCount: number;
};

export default function ConversationsScreen() {
  const theme = useColorTheme();
  const conversations = useChatStore((state) => state.conversations);
  const messagesByConversation = useChatStore(
    (state) => state.messagesByConversation,
  );
  const currentConversationId = useChatStore(
    (state) => state.currentConversationId,
  );
  const selectConversation = useChatStore((state) => state.selectConversation);
  const deleteConversation = useChatStore((state) => state.deleteConversation);
  const createConversation = useChatStore((state) => state.createConversation);

  const rows = useMemo<ConversationRow[]>(
    () =>
      [...conversations]
        .sort((left, right) => right.updatedAt - left.updatedAt)
        .map((conversation) => {
          const messages = messagesByConversation[conversation.id] ?? [];
          return {
            conversation,
            lastMessage: messages[messages.length - 1] ?? null,
            messageCount: messages.length,
          };
        }),
    [conversations, messagesByConversation],
  );

  const close = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleNew = () => {
    createConversation();
    close();
  };

  const handleSelect = (conversationId: string) => {
    selectConversation(conversationId);
    close();
  };

  const handleDelete = (row: ConversationRow) => {
    Alert.alert(
      '删除会话？',
      `“${row.conversation.title}”及其中的 ${row.messageCount} 条消息将被删除，且无法恢复。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => deleteConversation(row.conversation.id),
        },
      ],
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              accessibilityLabel="新建会话"
              accessibilityRole="button"
              hitSlop={8}
              onPress={handleNew}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Text
                style={[styles.headerAction, { color: theme.colors.accent }]}
              >
                新建
              </Text>
            </Pressable>
          ),
          title: '会话',
        }}
      />
      <SafeAreaView
        edges={['bottom', 'left', 'right']}
        style={[styles.safe, { backgroundColor: theme.colors.bg }]}
      >
        <FlatList
          contentContainerStyle={[
            styles.listContent,
            rows.length === 0 && styles.emptyContent,
          ]}
          data={rows}
          ItemSeparatorComponent={() => (
            <View
              style={[
                styles.separator,
                { backgroundColor: theme.colors.separator },
              ]}
            />
          )}
          keyExtractor={(item) => item.conversation.id}
          ListEmptyComponent={
            <EmptyState
              actionLabel="开始新对话"
              description="新建会话后即可输入消息。会话和消息会保存在本机 SQLite 数据库中。"
              icon="bubble.left.and.bubble.right"
              onAction={handleNew}
              title="还没有会话"
            />
          }
          renderItem={({ item }) => {
            const selected =
              item.conversation.id === currentConversationId;
            return (
              <View style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleSelect(item.conversation.id)}
                  style={({ pressed }) => [
                    styles.rowMain,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.rowTitleLine}>
                    {selected ? (
                      <SymbolView
                        fallback={
                          <Text
                            style={[
                              styles.checkFallback,
                              { color: theme.colors.accent },
                            ]}
                          >
                            ✓
                          </Text>
                        }
                        name="checkmark"
                        size={14}
                        tintColor={theme.colors.accent}
                      />
                    ) : null}
                    <Text
                      numberOfLines={1}
                      style={[styles.rowTitle, { color: theme.colors.text }]}
                    >
                      {item.conversation.title}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.preview,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {item.lastMessage?.content.replace(/\s+/g, ' ').trim() ||
                      '空会话'}
                  </Text>
                  <Text
                    style={[
                      styles.meta,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    {formatConversationTime(item.conversation.updatedAt)} ·{' '}
                    {item.messageCount} 条消息
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityLabel={`删除会话 ${item.conversation.title}`}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => handleDelete(item)}
                  style={({ pressed }) => [
                    styles.deleteButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <SymbolView
                    fallback={
                      <Text
                        style={[
                          styles.deleteFallback,
                          { color: theme.colors.danger },
                        ]}
                      >
                        删
                      </Text>
                    }
                    name="trash"
                    size={19}
                    tintColor={theme.colors.danger}
                  />
                </Pressable>
              </View>
            );
          }}
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  emptyContent: {
    justifyContent: 'center',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 88,
  },
  rowMain: {
    flex: 1,
    gap: 3,
    justifyContent: 'center',
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.md,
  },
  rowTitleLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  rowTitle: {
    ...typography.body,
    flexShrink: 1,
    fontWeight: '600',
  },
  preview: {
    ...typography.subheadline,
  },
  meta: {
    ...typography.caption,
  },
  checkFallback: {
    fontSize: 14,
    lineHeight: 18,
  },
  deleteButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    marginRight: spacing.sm,
    width: 44,
  },
  deleteFallback: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.page,
  },
  headerAction: {
    ...typography.body,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.55,
  },
});
