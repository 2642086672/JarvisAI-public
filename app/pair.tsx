import { useMemo } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Screen } from '@/components/ui';
import { PairingScanPanel, usePairingDeepLink } from '@/features/pairing/PairingScanPanel';

/**
 * DESKTOP-WIN-QR-V1 §3：扫码配对专用页面。
 *
 * 手机系统相机识别到电脑控制台的二维码后，会用本 App 的 scheme 打开
 * `jarvisai://pair?v=1&url=...&code=...`；expo-router 把它路由到这里。
 *
 * 参数有两条来源，优先级从高到低：
 * 1. 深链直达时 `usePairingDeepLink()` 拿到完整的原始 URI；
 * 2. 路由参数（`useLocalSearchParams`）用于某些平台把 query 拆开传递的情况。
 *
 * 两者都只用于构造 URI，不落盘、不写日志。配对码一次性，页面重放不会再兑现。
 */
export default function PairRoute() {
  const params = useLocalSearchParams<{
    v?: string;
    url?: string;
    code?: string;
  }>();
  const deepLink = usePairingDeepLink();

  const fromParams = useMemo(() => {
    const url = typeof params.url === 'string' ? params.url : '';
    const code = typeof params.code === 'string' ? params.code : '';
    const version = typeof params.v === 'string' ? params.v : '1';
    if (url.length === 0 || code.length === 0) {
      return null;
    }
    return `jarvisai://pair?v=${encodeURIComponent(version)}&url=${encodeURIComponent(
      url,
    )}&code=${encodeURIComponent(code)}`;
  }, [params.code, params.url, params.v]);

  return (
    <Screen subtitle="二维码 180 秒内有效，且只能使用一次。" title="扫码配对">
      <PairingScanPanel incomingUri={deepLink ?? fromParams} />
    </Screen>
  );
}
