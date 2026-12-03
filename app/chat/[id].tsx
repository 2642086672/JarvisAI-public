import { useEffect } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useChatStore } from '@/stores/chatStore';

export default function ChatRoute() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const selectConversation = useChatStore((state) => state.selectConversation);
  const createConversation = useChatStore((state) => state.createConversation);
  const isHydrated = useChatStore((state) => state.isHydrated);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    if (rawId !== undefined && rawId !== 'new') {
      if (!selectConversation(rawId)) {
        createConversation();
      }
      return;
    }

    createConversation();
  }, [
    createConversation,
    isHydrated,
    rawId,
    selectConversation,
  ]);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ChatScreen standalone />
    </>
  );
}
