import { useEffect, useState } from 'react';
import type { CcSwitchSyncSettings } from '@/types/ccSwitchUsage';
import { CostSyncSettingsCard } from './CostSyncSettingsCard';
import { validateUsdToCnyRate } from './costAmounts';

/**
 * 电脑端同步设置区（状态容器）。
 *
 * - 汇率输入本地校验 0 < rate <= 20，非法只提示、绝不落库；
 * - 保存走 store 的 saveSettings：null 成功、中文字符串失败；
 * - 「计入预算预警」只改变预警展示口径，不参与任何硬停判定。
 */

type SettingsMessage = {
  text: string;
  tone: 'success' | 'danger';
};

type CostSettingsSectionProps = {
  settings: CcSwitchSyncSettings;
  saveSettings: (patch: Partial<CcSwitchSyncSettings>) => Promise<string | null>;
  onOpenLedger: () => void;
};

export function CostSettingsSection({
  settings,
  saveSettings,
  onOpenLedger,
}: CostSettingsSectionProps) {
  const [rateText, setRateText] = useState(() => String(settings.usdToCnyRate));
  const [alertsEnabled, setAlertsEnabled] = useState(settings.includeInAlerts);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<SettingsMessage | null>(null);

  useEffect(() => {
    setRateText(String(settings.usdToCnyRate));
  }, [settings.usdToCnyRate]);

  useEffect(() => {
    setAlertsEnabled(settings.includeInAlerts);
  }, [settings.includeInAlerts]);

  const saveRate = async () => {
    const checked = validateUsdToCnyRate(rateText);
    if (!checked.ok) {
      setMessage({ text: checked.message, tone: 'danger' });
      return;
    }
    setSaving(true);
    const error = await saveSettings({ usdToCnyRate: checked.rate });
    setSaving(false);
    if (error !== null) {
      setMessage({ text: error, tone: 'danger' });
      setRateText(String(settings.usdToCnyRate));
      return;
    }
    setMessage({
      text: `已保存：1 USD = ${checked.rate} CNY`,
      tone: 'success',
    });
  };

  const toggleAlerts = async (next: boolean) => {
    setAlertsEnabled(next);
    const error = await saveSettings({ includeInAlerts: next });
    if (error !== null) {
      setAlertsEnabled(!next);
      setMessage({ text: error, tone: 'danger' });
      return;
    }
    setMessage({
      text: next
        ? '已开启：预警展示会包含电脑端折算金额'
        : '已关闭：预警只统计手机端花费',
      tone: 'success',
    });
  };

  return (
    <CostSyncSettingsCard
      includeInAlerts={alertsEnabled}
      message={message?.text ?? null}
      messageTone={message?.tone ?? 'success'}
      onOpenLedger={onOpenLedger}
      onRateTextChange={(text) => {
        setRateText(text);
        setMessage(null);
      }}
      onSave={() => void saveRate()}
      onToggleAlerts={(next) => void toggleAlerts(next)}
      rateText={rateText}
      saving={saving}
    />
  );
}
