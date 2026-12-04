import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import {
  GradientCard,
  GroupedSection,
  Row,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { getAppInfo } from '@/services/appInfo';
import { usePersonaStore } from '@/stores/personaStore';
import { useProviderStore } from '@/stores/providerStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useJmeStore, type JmeHealthState } from '@/stores/jmeStore';
import { useJkgStore, type JkgPhase } from '@/stores/jkgStore';
import { useJailbreakStore } from '@/stores/jailbreakStore';
import { JmeSettingsSection } from '@/features/jme/JmeSettingsSection';
import { PcBridgeSettingsSection } from '@/features/bridge/PcBridgeSettingsSection';
import { PairingScanPanel, usePairingDeepLink } from '@/features/pairing/PairingScanPanel';
import { WebSearchSettingsModal } from '@/features/settings/WebSearchSettingsModal';
import type { ThemePreference } from '@/types/settings';
import { JAILBREAK_LEVEL_LABELS } from '@/types/jailbreak';

/**
 * 设置页。
 *
 * 只做真实入口与真实状态：
 * - 头部状态卡展示本地真实状态（当前人格、JME / JKG 连接、默认模型），未知一律「未检测 / 未设置」；
 * - 分组只承接真实存在的页面，不提供任何假入口或假账号。
 */

const THEME_OPTIONS: SegmentedControlOption<ThemePreference>[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
];

const JME_STATUS: Record<JmeHealthState, string> = {
  unknown: '未检测',
  ok: '已连接',
  unreachable: '无法连接',
  unauthorized: '鉴权失败',
  missing_token: '缺少 Token',
  disabled: '已关闭',
};

const JKG_STATUS: Record<JkgPhase, string> = {
  idle: '未检测',
  disabled: '未启用',
  schema_not_ready: '图谱未就绪',
  ready: '已连接',
  error: '连接失败',
};

export default function SettingsScreen() {
  const theme = useColorTheme();
  const themePreference = useSettingsStore((state) => state.themePreference);
  const setThemePreference = useSettingsStore(
    (state) => state.setThemePreference,
  );
  const appInfo = getAppInfo();
  const [webSearchOpen, setWebSearchOpen] = useState(false);
  // DESKTOP-WIN-QR-V1：系统相机扫到 `jarvisai://pair?...` 会直接打开本 App，
  // 这里把该深链接住并交给配对面板自动兑现（码只能用一次，重放会 410）。
  const pairingUri = usePairingDeepLink();

  const hydratePersonas = usePersonaStore((state) => state.hydrate);
  const hydrateProviders = useProviderStore((state) => state.hydrate);
  useEffect(() => {
    // hydrate 内部有 isLoading / isLoaded 守卫，重复挂载是幂等的；
    // 不触发的话，冷启动直接进入设置页会把人格与默认模型误显示为「未设置」。
    void hydratePersonas();
    void hydrateProviders();
  }, [hydratePersonas, hydrateProviders]);

  const personas = usePersonaStore((state) => state.personas);
  const activePersonaId = usePersonaStore((state) => state.activePersonaId);
  const personaName = useMemo(
    () => personas.find((persona) => persona.id === activePersonaId)?.name ?? null,
    [activePersonaId, personas],
  );

  const jmeHealth = useJmeStore((state) => state.health);
  const jkgPhase = useJkgStore((state) => state.phase);

  // JB-01：入口右侧直接显示当前档位，不用点进去才知道破甲开没开。
  const jailbreakProfile = useJailbreakStore((state) => state.profile);
  const hydrateJailbreak = useJailbreakStore((state) => state.hydrate);
  useEffect(() => {
    void hydrateJailbreak();
  }, [hydrateJailbreak]);

  const defaultModelId = useProviderStore((state) => state.defaultModelId);
  const modelsByProvider = useProviderStore((state) => state.modelsByProvider);
  const defaultModelName = useMemo(() => {
    if (defaultModelId === null) {
      return null;
    }
    for (const models of Object.values(modelsByProvider)) {
      const found = models.find((model) => model.id === defaultModelId);
      if (found !== undefined) {
        return found.displayName;
      }
    }
    return null;
  }, [defaultModelId, modelsByProvider]);

  const showPrivacy = () => {
    Alert.alert(
      '隐私说明',
      [
        'JarvisAI 是个人自用的本地优先助手。数据默认保存在本机；模型请求会把必要上下文发送给所选服务商。',
        'Provider 管理：会话、消息和 Provider 配置保存在本机 SQLite；API Key 只写入 iOS Keychain（SecureStore），不写入 SQLite、日志或明文文件，也无法通过普通导出功能导出。',
        '连接测试会调用厂商官方 API，全程受预算约束（默认 50%/80%/90% 预警，100% 硬停止，可在「成本」页自定义）。',
      ].join('\n\n'),
    );
  };

  return (
    <Screen subtitle="偏好、记忆与运行信息。" title="设置">
      <GroupedSection>
        <View style={styles.headerTop} testID="settings-status-header">
          <GradientCard
            padding={spacing.sm}
            style={styles.headerLogo}
            testID="settings-logo"
          >
            <SymbolView
              fallback={
                <Text
                  style={[
                    styles.headerLogoFallback,
                    { color: theme.colors.brandText },
                  ]}
                >
                  ✦
                </Text>
              }
              name="sparkles"
              size={18}
              tintColor={theme.colors.brandText}
            />
          </GradientCard>
          <View style={styles.headerTitleBlock}>
            <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
              本地优先状态
            </Text>
            <Text
              style={[
                styles.headerSubtitle,
                { color: theme.colors.textSecondary },
              ]}
            >
              真实模型 · OpenAI-compatible
            </Text>
          </View>
        </View>
        <Row
          icon={{ name: 'person.crop.circle.fill', tone: 'purple' }}
          title="当前人格"
          value={personaName ?? '未设置'}
        />
        <Row
          icon={{ name: 'server.rack', tone: 'blue' }}
          title="JME"
          value={JME_STATUS[jmeHealth]}
        />
        <Row
          icon={{ name: 'point.3.connected.trianglepath.dotted', tone: 'teal' }}
          title="JKG"
          value={JKG_STATUS[jkgPhase]}
        />
        <Row
          icon={{ name: 'cpu', tone: 'orange' }}
          title="默认模型"
          value={defaultModelName ?? '未设置'}
        />
      </GroupedSection>

      <GroupedSection title="模型与助理">
        <Row
          icon={{ name: 'person.crop.circle', tone: 'purple' }}
          onPress={() => router.push('/personas')}
          title="人格管理"
          value="JARVIS / 自定义"
        />
        <Row
          icon={{ name: 'server.rack', tone: 'blue' }}
          onPress={() => router.push('/providers')}
          title="Provider 管理"
          value="官方 API · 多厂商"
        />
        <Row
          icon={{ name: 'cpu', tone: 'orange' }}
          onPress={() => router.push('/model-picker')}
          title="选择对话模型"
          value="切换"
        />
        <Row title="运行模式" value="真实模型" />
      </GroupedSection>

      <JmeSettingsSection />

      <PcBridgeSettingsSection />

      <PairingScanPanel incomingUri={pairingUri} />

      <GroupedSection
        footer="工具结果会包裹为不可信参考数据并截断。Tavily / Brave 的 API Key 只写入 iOS Keychain，不写入 SQLite、日志或导出文件。"
        title="联网搜索"
      >
        <Row
          icon={{ name: 'globe', tone: 'blue' }}
          onPress={() => setWebSearchOpen(true)}
          title="搜索来源与 API Key"
          value="DuckDuckGo / Tavily / Brave"
        />
      </GroupedSection>

      <GroupedSection
        footer="主题偏好保存在本机 SQLite，重启应用后保持。"
        title="外观"
      >
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>
            主题
          </Text>
          <SegmentedControl
            onChange={setThemePreference}
            options={THEME_OPTIONS}
            value={themePreference}
          />
        </View>
      </GroupedSection>

      <GroupedSection title="隐私与数据">
        <Row
          icon={{ name: 'hand.raised.fill', tone: 'red' }}
          onPress={showPrivacy}
          title="隐私说明"
          value="查看"
        />
        <Row
          icon={{ name: 'lock.slash.fill', tone: 'orange' }}
          onPress={() => router.push('/jailbreak')}
          title="破甲模式"
          value={JAILBREAK_LEVEL_LABELS[jailbreakProfile.level]}
        />
        <Row title="数据存储" value="会话/消息/Provider 配置：SQLite" />
        <Row title="对话用量" value="api_usage_logs（含价格快照）" />
        <Row title="JME 设置" value="SQLite · Token: SecureStore" />
        <Row title="API Key" value="SecureStore（iOS Keychain）" />
        <Row
          icon={{ name: 'point.3.connected.trianglepath.dotted', tone: 'teal' }}
          onPress={() => router.push('/jkg')}
          title="知识图谱"
          value="查看知识节点与关系"
        />
      </GroupedSection>

      <WebSearchSettingsModal
        onClose={() => setWebSearchOpen(false)}
        visible={webSearchOpen}
      />

      <GroupedSection title="关于">
        {[
          <Row
            icon={{ name: 'info.circle.fill', tone: 'blue' }}
            key="about"
            onPress={() => router.push('/about')}
            title="关于 JarvisAI"
            value="查看"
          />,
          <Row
            icon={{ name: 'doc.text.fill', tone: 'teal' }}
            key="licenses"
            onPress={() => router.push('/licenses')}
            title="开源许可"
            value="查看"
          />,
          ...(appInfo.version !== null
            ? [
                <Row
                  key="version"
                  title="应用版本"
                  value={appInfo.version}
                />,
              ]
            : []),
          ...(appInfo.buildNumber !== null
            ? [
                <Row
                  key="build"
                  title="Build 编号"
                  value={appInfo.buildNumber}
                />,
              ]
            : []),
          <Row key="runtime" title="运行方式" value={appInfo.runtimeLabel} />,
        ]}
      </GroupedSection>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerLogo: {
    alignItems: 'center',
    borderRadius: 14,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  headerLogoFallback: {
    fontSize: 15,
    lineHeight: 18,
  },
  headerTitleBlock: {
    flexShrink: 1,
    gap: 2,
  },
  headerTitle: {
    ...typography.title2,
    fontWeight: '700',
  },
  headerSubtitle: {
    ...typography.footnote,
  },
  themeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  themeLabel: {
    ...typography.body,
    flexShrink: 1,
  },
});
