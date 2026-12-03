import { router, Stack } from 'expo-router';
import { Banner, EmptyState, Screen } from '@/components/ui';

export default function BackupScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '备份与恢复' }} />
      <Screen subtitle="备份、加密与恢复将在 P6 实现。" title="备份与恢复">
        <Banner
          message="P1 不创建备份文件、不读写 SecureStore、不接入加密流程。"
          title="P6 阶段开放"
          variant="info"
        />
        <EmptyState
          actionLabel="返回"
          description="后续阶段将在此提供默认加密的备份导出与恢复。"
          icon="externaldrive"
          onAction={() =>
            router.canGoBack() ? router.back() : router.replace('/settings')
          }
          title="备份功能尚未开放"
        />
      </Screen>
    </>
  );
}
