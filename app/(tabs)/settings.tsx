import { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Button, GroupedSection, Row, Screen, SegmentedControl } from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import type { ThemePreference } from '@/types/settings';
import { DesktopLinkSection } from '@/features/desktop/DesktopLinkSection';
import { JAILBREAK_LEVEL_LABELS } from '@/types/jailbreak';
import { useJailbreakStore } from '@/stores/jailbreakStore';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useAuthStore } from '@/stores/authStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useJkgStore } from '@/stores/jkgStore';
import { usePersonaStore } from '@/stores/personaStore';
import { useProviderStore } from '@/stores/providerStore';
import { getAppInfo } from '@/services/appInfo';
import { WebSearchSettingsModal } from '@/features/settings/WebSearchSettingsModal';

/**
 * 设置页（按产品截图重排）。
 *
 * 结构：头部账户卡 → 账户 / 权限 / 通知 / 外观 / 语言
 *      → 成本 / 记忆 / 关于 / 帮助 → 退出登录。
 * 所有二级入口只指向真实存在的页面；未接入的能力显示「未配置」，不伪造数据。
 */

const LANGUAGE_LABEL = '简体中文';

const THEME_OPTIONS: SegmentedControlOption<ThemePreference>[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
];

export default function SettingsScreen() {
  const theme = useColorTheme();
  const appInfo = getAppInfo();

  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const authHydrate = useAuthStore((state) => state.hydrate);
  const logout = useAuthStore((state) => state.logout);

  const themePreference = useSettingsStore((state) => state.themePreference);
  const setThemePreference = useSettingsStore((state) => state.setThemePreference);
  const jaiEnabled = useSettingsStore((state) => state.jaiEnabled);
  const setJaiEnabled = useSettingsStore((state) => state.setJaiEnabled);
  const jaiFastModelRef = useSettingsStore((state) => state.jaiFastModelRef);
  const setJaiFastModelRef = useSettingsStore((state) => state.setJaiFastModelRef);
  const jailbreakLevel = useJailbreakStore((state) => state.profile.level);
  const hydratePersonas = usePersonaStore((state) => state.hydrate);
  const hydrateProviders = useProviderStore((state) => state.hydrate);
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore((state) => state.modelsByProvider);
  const activePersonaId = usePersonaStore((state) => state.activePersonaId);
  const personas = usePersonaStore((state) => state.personas);
  const jkgPhase = useJkgStore((state) => state.phase);
  const [webSearchOpen, setWebSearchOpen] = useState(false);
  const [jaiModelPickerOpen, setJaiModelPickerOpen] = useState(false);

  useEffect(() => {
    void authHydrate();
    void hydratePersonas();
    void hydrateProviders();
  }, [authHydrate, hydratePersonas, hydrateProviders]);

  const personaName =
    personas.find((persona) => persona.id === activePersonaId)?.name ?? null;

  const fastModelOptions = providers
    .filter((provider) => provider.enabled)
    .flatMap((provider) =>
      (modelsByProvider[provider.id] ?? [])
        .filter((model) => model.enabled)
        .map((model) => ({
          id: model.id,
          label: `${provider.name} · ${model.displayName}`,
        })),
    );
  const fastModelLabel =
    jaiFastModelRef === null
      ? '跟随主力模型'
      : (fastModelOptions.find((item) => item.id === jaiFastModelRef)?.label ??
          jaiFastModelRef);

  const showPrivacy = () => {
    Alert.alert(
      '隐私说明',
      'JarvisAI 是本地优先助手。数据默认保存在本机；模型请求会把必要上下文发送给所选服务商。API Key 只写入 iOS Keychain。',
    );
  };

  const confirmLogout = () => {
    Alert.alert('退出登录', '确定要退出当前账户吗？', [
      { text: '取消', style: 'cancel' },
      { text: '退出登录', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  return (
    <Screen onBack={() => router.navigate('/(tabs)')} scroll title="设置">
      <Pressable
        onPress={() => router.push('/account')}
        style={[styles.profile, { backgroundColor: theme.colors.bgElevated }]}
        testID="settings-profile"
      >
        <View
          style={[styles.avatar, { backgroundColor: theme.colors.bgSecondary }]}
        >
          <SymbolView
            name="person.crop.circle.fill"
            size={44}
            tintColor={theme.colors.textSecondary}
          />
        </View>
        <View style={styles.profileText}>
          <Text style={[styles.name, { color: theme.colors.text }]}>
            {user?.name ?? (authStatus === 'loading' ? '…' : '未登录')}
          </Text>
          <Text style={[styles.id, { color: theme.colors.textSecondary }]}>
            {user !== null ? `ID: ${user.id}` : '登录后可同步账户设置'}
          </Text>
        </View>
        <SymbolView
          name="chevron.right"
          size={14}
          tintColor={theme.colors.textSecondary}
        />
      </Pressable>

      <GroupedSection>
        <Row
          icon={{ name: 'lock.shield.fill', tone: 'blue' }}
          onPress={() => router.push('/account')}
          title="账户与安全"
        />
        <Row
          icon={{ name: 'checkmark.seal.fill', tone: 'purple' }}
          onPress={() => router.push('/users')}
          title="权限管理"
        />
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'bell.fill', tone: 'blue' }}
          title="通知设置"
          value="未配置"
        />
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>外观与主题</Text>
          <SegmentedControl
            onChange={setThemePreference}
            options={THEME_OPTIONS}
            value={themePreference}
          />
        </View>
        <Row
          icon={{ name: 'globe', tone: 'purple' }}
          title="语言设置"
          value={LANGUAGE_LABEL}
        />
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'dollarsign.circle.fill', tone: 'green' }}
          onPress={() => router.navigate('/(tabs)/budget')}
          title="成本控制设置"
        />
        <Row
          icon={{ name: 'books.vertical.fill', tone: 'purple' }}
          onPress={() => router.navigate('/(tabs)/memory')}
          title="记忆"
        />
        <Row
          icon={{ name: 'info.circle.fill', tone: 'blue' }}
          onPress={() => router.push('/about')}
          title="关于 JarvisAI"
          value={appInfo.version ?? '未提供'}
        />
        <Row
          icon={{ name: 'questionmark.circle.fill', tone: 'blue' }}
          title="开源许可"
          onPress={() => router.push('/licenses')}
        />
        <Row
          icon={{ name: 'questionmark.circle.fill', tone: 'blue' }}
          title="帮助与支持"
          value="未配置"
        />
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'person.crop.circle', tone: 'purple' }}
          onPress={() => router.push('/personas')}
          title="当前人格"
          value={personaName ?? '未设置'}
        />
        <Row
          icon={{ name: 'server.rack', tone: 'blue' }}
          onPress={() => router.push('/providers')}
          title="Provider 管理"
        />
        <Row
          icon={{ name: 'point.3.connected.trianglepath.dotted', tone: 'teal' }}
          onPress={() => router.push('/jkg')}
          title="知识图谱"
          value={JKG_LABEL[jkgPhase]}
        />
        <Row
          icon={{ name: 'globe', tone: 'blue' }}
          onPress={() => setWebSearchOpen(true)}
          title="联网搜索"
        />
      </GroupedSection>

      {user !== null ? (
        <View style={styles.logoutWrap}>
          <Button
            onPress={confirmLogout}
            testID="settings-logout"
            title="退出登录"
            variant="secondary"
          />
        </View>
      ) : null}

      <GroupedSection title="智能中枢（JAI）">
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>
            启用智能中枢（JAI）
          </Text>
          <Switch
            onValueChange={setJaiEnabled}
            testID="settings-jai-enabled"
            value={jaiEnabled}
          />
        </View>
        <Row
          icon={{ name: 'hare.fill', tone: 'teal' }}
          onPress={() => setJaiModelPickerOpen(true)}
          title="轻量推理模型（省钱路由）"
          value={fastModelLabel}
        />
      </GroupedSection>

      <GroupedSection title="高级">
        <Row
          icon={{ name: 'lock.slash.fill', tone: 'orange' }}
          onPress={() => router.push('/jailbreak')}
          title="破甲模式"
          value={JAILBREAK_LEVEL_LABELS[jailbreakLevel]}
        />
        <Row
          icon={{ name: 'hand.raised.fill', tone: 'red' }}
          onPress={showPrivacy}
          title="隐私说明"
          value="查看"
        />
      </GroupedSection>

      <DesktopLinkSection />

      <WebSearchSettingsModal
        onClose={() => setWebSearchOpen(false)}
        visible={webSearchOpen}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => setJaiModelPickerOpen(false)}
        transparent
        visible={jaiModelPickerOpen}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bgElevated },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              选择轻量推理模型
            </Text>
            <ScrollView style={styles.modalList}>
              <Pressable
                onPress={() => {
                  setJaiFastModelRef(null);
                  setJaiModelPickerOpen(false);
                }}
                style={[
                  styles.modalItem,
                  { borderBottomColor: theme.colors.separator },
                ]}
              >
                <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                  跟随主力模型（默认）
                </Text>
              </Pressable>
              {fastModelOptions.map((option) => (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    setJaiFastModelRef(option.id);
                    setJaiModelPickerOpen(false);
                  }}
                  style={[
                    styles.modalItem,
                    { borderBottomColor: theme.colors.separator },
                  ]}
                >
                  <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              onPress={() => setJaiModelPickerOpen(false)}
              title="关闭"
              variant="secondary"
            />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const JKG_LABEL = {
  idle: '未检测',
  disabled: '未启用',
  schema_not_ready: '未就绪',
  ready: '已连接',
  error: '连接失败',
} as const;

const styles = StyleSheet.create({
  profile: {
    alignItems: 'center',
    borderRadius: 16,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  avatar: {
    alignItems: 'center',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
  profileText: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.title2,
    fontWeight: '700',
  },
  id: {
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
  logoutWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '65%',
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.title2,
    fontWeight: '600',
  },
  modalList: {
    maxHeight: 300,
  },
  modalItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.md,
  },
  modalItemText: {
    ...typography.body,
  },
});
