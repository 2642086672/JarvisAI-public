import { Screen } from '@/components/ui';
import { PcBridgeWorkbench } from '@/features/bridge/PcBridgeWorkbench';

/**
 * PC-BRIDGE-01：电脑工作台页面。
 * 项目、任务与审批都在电脑端执行；这里只展示状态并发起受控操作。
 */
export default function PcBridgeScreen() {
  return (
    <Screen subtitle="项目、任务与审批都在电脑端执行。" title="电脑工作台">
      <PcBridgeWorkbench />
    </Screen>
  );
}
