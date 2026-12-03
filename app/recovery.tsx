import { router, Stack } from 'expo-router';
import { Banner, EmptyState, Screen } from '@/components/ui';

export default function RecoveryScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '恢复' }} />
      <Screen
        subtitle="数据库迁移失败时的恢复入口将在 P2 实现。"
        title="恢复"
      >
        <Banner
          message="P1 不创建数据库、不执行迁移，因此没有可恢复的数据。"
          title="占位页面"
          variant="warning"
        />
        <EmptyState
          actionLabel="返回"
          description="数据库就绪门禁与迁移恢复流程将在 P2 接入。"
          icon="arrow.counterclockwise"
          onAction={() =>
            router.canGoBack() ? router.back() : router.replace('/settings')
          }
          title="没有需要恢复的数据"
        />
      </Screen>
    </>
  );
}
