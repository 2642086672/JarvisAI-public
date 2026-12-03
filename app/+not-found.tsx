import { router, Stack } from 'expo-router';
import { EmptyState, Screen } from '@/components/ui';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '页面不存在' }} />
      <Screen title="页面不存在">
        <EmptyState
          actionLabel="回到对话"
          description="该路由不存在，或页面尚未创建。"
          icon="questionmark.circle"
          onAction={() => router.replace('/')}
          title="404"
        />
      </Screen>
    </>
  );
}
