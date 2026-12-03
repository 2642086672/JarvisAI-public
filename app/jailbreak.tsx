import { Screen } from '@/components/ui';
import { JailbreakSettingsSection } from '@/features/settings/JailbreakSettingsSection';

/**
 * 破甲设置页（JB-01）。
 *
 * 入口挂在设置页「隐私与数据」分组：破甲改的是发给模型的系统提示词，
 * 属于「数据离开本机时会带些什么」这一类，放在隐私分组比放在模型分组更好解释。
 */
export default function JailbreakScreen() {
  return (
    <Screen subtitle="内容策略、档位与拒答抑制。" title="破甲模式">
      <JailbreakSettingsSection />
    </Screen>
  );
}
