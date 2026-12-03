import { router, Stack } from 'expo-router';
import { Banner, EmptyState, Screen } from '@/components/ui';

export default function LedgerScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '流水明细' }} />
      <Screen subtitle="账本与流水将在 P4 实现。" title="流水明细">
        <Banner
          message="P1 不创建账本、不写入任何金额数据。"
          title="P4 阶段开放"
          variant="info"
        />
        <EmptyState
          actionLabel="返回"
          description="后续阶段将在此展示真实 usage、预留与结算流水。"
          icon="list.bullet.rectangle"
          onAction={() =>
            router.canGoBack() ? router.back() : router.replace('/budget')
          }
          title="还没有流水"
        />
      </Screen>
    </>
  );
}
