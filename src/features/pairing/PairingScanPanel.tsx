import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { addEventListener, getInitialURL, type URLListener } from 'expo-linking';
import { router } from 'expo-router';
import { Banner, Button, GroupedSection, Row } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  applyPairingBundle,
  claimPairingBundle,
  parsePairingUri,
  PairingError,
  type ApplyResult,
  type PairingBundle,
} from '@/services/pairing/pairingClient';
import { useJmeStore } from '@/stores/jmeStore';
import { usePcBridgeStore } from '@/stores/bridgeStore';

/**
 * DESKTOP-WIN-QR-V1 §3：手机端扫码 / 粘贴配对。
 *
 * 本工程没有装 expo-camera，所以「扫码」走系统相机：二维码内容是
 * `jarvisai://pair?...`，系统识别后会用本 App 的 scheme 直接打开。这里负责
 * 兜底的两条路：
 *
 * 1. 粘贴链接 —— 从剪贴板读取，或手动输入；
 * 2. 从深链进入 —— 由 `usePairingDeepLink` 把 `jarvisai://` 传进来。
 *
 * 三条路都汇聚到同一个 `completePairing(raw)`：解析 → 换券 → 落盘 → 自检。
 * 令牌只在 `applyPairingBundle` 内部从内存进 Keychain，界面与日志都看不到原文。
 */

export const PAIRING_PASTE_PLACEHOLDER = 'jarvisai://pair?v=1&url=...&code=...';

type Phase = 'idle' | 'parsing' | 'claiming' | 'applying' | 'done' | 'error';

function messageOf(error: unknown): string {
  if (error instanceof PairingError) return error.message;
  if (error instanceof Error && error.message.length > 0) return error.message;
  return '配对失败，请重试。';
}

export function PairingScanPanel(props: {
  /** 深链传入的原始 URI；变化时自动尝试一次。 */
  incomingUri?: string | null;
  onPaired?: (result: ApplyResult) => void;
}) {
  const theme = useColorTheme();
  const [draft, setDraft] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [bundle, setBundle] = useState<PairingBundle | null>(null);
  // A one-shot code is gone after the first claim. Without this guard a re-render (or
  // the deep link arriving twice) would fire a second claim and surface a confusing 410
  // on top of a pairing that actually succeeded.
  const handledUri = useRef<string | null>(null);
  const onPaired = props.onPaired;

  const completePairing = useCallback(
    async (raw: string) => {
      setMessage(null);
      setResult(null);
      setPhase('parsing');
      let parsed;
      try {
        parsed = parsePairingUri(raw);
      } catch (error) {
        setPhase('error');
        setMessage(messageOf(error));
        return;
      }

      setPhase('claiming');
      let claimed: PairingBundle;
      try {
        claimed = await claimPairingBundle(parsed);
      } catch (error) {
        setPhase('error');
        setMessage(messageOf(error));
        return;
      }
      setBundle(claimed);

      setPhase('applying');
      try {
        const applied = await applyPairingBundle(claimed);
        setResult(applied);
        setPhase('done');
        setMessage(
          `已同步 ${applied.applied.join(' / ')}（${applied.deviceName || '电脑'}）。`,
        );
        onPaired?.(applied);
        // The stores were hydrated before pairing; refresh so the screens show the
        // addresses/tokens that were just written instead of the stale ones.
        void refreshAfterPairing();
      } catch (error) {
        setPhase('error');
        setMessage(messageOf(error));
      }
    },
    [onPaired],
  );

  // 深链只处理一次：同一个 URI 不能再触发一次 claim（码已用掉）。
  useEffect(() => {
    const incoming = props.incomingUri?.trim();
    if (!incoming) return;
    if (handledUri.current === incoming) return;
    handledUri.current = incoming;
    void completePairing(incoming);
  }, [completePairing, props.incomingUri]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await Clipboard.getStringAsync();
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        setMessage('剪贴板是空的。');
        return;
      }
      setDraft(trimmed);
      await completePairing(trimmed);
    } catch {
      setMessage('读取剪贴板失败，请手动粘贴链接。');
    }
  }, [completePairing]);

  const submitDraft = useCallback(async () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setMessage('请先粘贴电脑端提供的配对链接。');
      return;
    }
    await completePairing(trimmed);
  }, [completePairing, draft]);

  const explaining = phase === 'claiming' || phase === 'applying';
  const canSubmit = draft.trim().length > 0 && !explaining;

  return (
    <GroupedSection
      footer="二维码 180 秒内有效且只能使用一次。令牌只写入本机 Keychain，不写入日志或数据库。"
      title="扫码同步电脑设置"
    >
      <View style={styles.block}>
        <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
          用系统相机扫描电脑控制台的二维码即可自动打开本页；也可以把电脑上的配对链接复制过来。
        </Text>
        <View style={styles.actions}>
          <Button
            onPress={() => void pasteFromClipboard()}
            testID="pairing-paste-clipboard"
            title="从剪贴板读取"
            variant="secondary"
          />
        </View>
      </View>

      <View style={styles.block}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>配对链接</Text>
        <TextInput
          accessibilityLabel="配对链接"
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          onChangeText={setDraft}
          placeholder={PAIRING_PASTE_PLACEHOLDER}
          placeholderTextColor={theme.colors.textTertiary}
          style={[
            styles.input,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          testID="pairing-input"
          value={draft}
        />
        <View style={styles.actions}>
          <Button
            disabled={!canSubmit}
            onPress={() => void submitDraft()}
            testID="pairing-submit"
            title={explaining ? '配对中…' : '开始配对'}
          />
          {explaining ? <ActivityIndicator color={theme.colors.accent} /> : null}
        </View>
      </View>

      {message !== null ? (
        <View style={styles.block}>
          <Banner
            message={message}
            variant={phase === 'done' ? 'success' : phase === 'error' ? 'danger' : 'info'}
          />
        </View>
      ) : null}

      {result !== null ? (
        <GroupedSection title="已写入本机">
          <Row title="设备" value={result.deviceName || '电脑'} />
          <Row title="平台" value={result.platform || '—'} />
          <Row title="已同步" value={result.applied.join(' / ')} />
          <Row
            onPress={() => router.push('/pc-bridge')}
            title="打开电脑工作台"
            value="验证连接"
          />
        </GroupedSection>
      ) : null}

      {bundle !== null && result !== null ? (
        <View style={styles.block}>
          <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
            配对码已作废；如果某些服务连接不上，请确认手机与电脑在同一网络，并在电脑防火墙放行对应端口。
          </Text>
        </View>
      ) : null}
    </GroupedSection>
  );
}

/**
 * 从深链取配对 URI。`getInitialURL()` 覆盖冷启动，
 * `addEventListener('url')` 覆盖 App 已在前台时被扫码拉起。
 */
export function usePairingDeepLink(): string | null {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const accept = (candidate: string | null | undefined) => {
      if (!mounted || typeof candidate !== 'string') return;
      // 只接受 pair 入口，其他 scheme 深链交给原有路由处理。
      if (!candidate.toLowerCase().startsWith('jarvisai://pair')) return;
      setUri(candidate);
    };

    void getInitialURL()
      .then((initial) => accept(initial))
      .catch(() => undefined);

    let subscription: { remove: () => void } | null = null;
    try {
      const handler: URLListener = (event) => accept(event.url);
      subscription = addEventListener('url', handler);
    } catch {
      // 深链不可用（如 web 预览）：粘贴路径仍然有效。
      subscription = null;
    }

    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, []);

  return uri;
}

/** 配对成功后把两个 store 的界面状态刷新到新的配置。 */
export async function refreshAfterPairing(): Promise<void> {
  await Promise.all([
    useJmeStore.getState().hydrate(),
    usePcBridgeStore.getState().hydrate(),
  ]);
  await Promise.all([
    useJmeStore.getState().refreshHealth(),
    usePcBridgeStore.getState().testConnection(),
  ]);
}

export function confirmPairingReset(hasExisting: boolean, onConfirm: () => void): void {
  if (!hasExisting) {
    onConfirm();
    return;
  }
  Alert.alert('覆盖现有配置？', '配对会覆盖当前的电脑工作台地址与 JME 地址，令牌也会被替换。', [
    { text: '取消', style: 'cancel' },
    { text: '覆盖', style: 'destructive', onPress: onConfirm },
  ]);
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  body: {
    ...typography.subheadline,
  },
  label: {
    ...typography.footnote,
    fontWeight: '600',
  },
  hint: {
    ...typography.footnote,
  },
  input: {
    ...typography.footnote,
    borderRadius: radii.small,
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    textAlignVertical: 'top',
  },
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
});

export default PairingScanPanel;
