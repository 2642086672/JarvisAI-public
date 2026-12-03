import { Screen } from '@/components/ui';
import { JkgWorkspace } from '@/features/jkg/JkgWorkspace';

/**
 * 知识图谱路由页（JKG-INT-03）。
 *
 * 只读查看；可用性由服务端 `/status` 决定，页面本身不提供启用开关。
 */
export default function JkgScreen() {
  return (
    <Screen subtitle="图谱概览；明细不在手机端提供。" title="知识图谱">
      <JkgWorkspace />
    </Screen>
  );
}
