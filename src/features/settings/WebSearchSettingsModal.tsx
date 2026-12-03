import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SegmentedControl } from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import {
  getSecureKeyStore,
  maskKey,
} from '@/services/security/apiKeyStore';
import {
  clearSearchApiKey,
  isWebSearchKeyProvider,
  readSearchApiKey,
  readWebSearchSettings,
  saveSearchApiKey,
  searchProviderLabel,
  writeWebSearchSettings,
  type SearchProviderId,
  type WebSearchSettings,
} from '@/services/tools/webSearchSettings';
import { WEB_SEARCH_MAX_RESULTS } from '@/types/tools';

/**
 * AGENT-TOOLS-01：「联网搜索」设置面板。
 *
 * - 搜索源：免配置 DuckDuckGo / Tavily / Brave；
 * - Tavily / Brave 的 API Key 只写 iOS Keychain（SecureStore），
 *   面板只展示脱敏态，支持一键清除；
 * - 搜索偏好写 app_settings，不新增数据库表。
 */

type WebSearchSettingsModalProps = {
  visible: boolean;
  onClose: () => void;
};

/** 纵向单选卡片：窄屏下不截断长标签（AGENT-TOOLS-02）。 */
const PROVIDER_CHOICES: readonly {
  value: SearchProviderId;
  label: string;
  description: string;
}[] = [
  {
    value: 'auto',
    label: '自动（推荐 · 免配 Key）',
    description: '百炼通道自动用原生联网，其他通道自动用免 Key 搜索。',
  },
  {
    value: 'dashscope_native',
    label: '阿里云原生联网（Beta）',
    description: '请求携带 enable_search，复用当前模型通道 Key；不支持的通道可能返回 400。',
  },
  {
    value: 'duckduckgo',
    label: '必应 + DuckDuckGo（免 Key）',
    description: '先必应，无结果再回退 DuckDuckGo Lite，国内网络可能受限。',
  },
  {
    value: 'tavily',
    label: 'Tavily',
    description: '官方 JSON API，需填写 API Key。',
  },
  {
    value: 'brave',
    label: 'Brave Search',
    description: '官方 JSON API，需填写 API Key。',
  },
];

const RESULT_OPTIONS: readonly SegmentedControlOption<string>[] = [
  { label: '3 条', value: '3' },
  { label: '5 条', value: '5' },
  { label: '8 条', value: '8' },
];

export function WebSearchSettingsModal({
  visible,
  onClose,
}: WebSearchSettingsModalProps) {
  const theme = useColorTheme();
  const [settings, setSettings] = useState<WebSearchSettings | null>(null);
  const [keyMask, setKeyMask] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (provider: SearchProviderId) => {
    setLoading(true);
    setError(null);
    try {
      const repository =
        getProviderRepository() ?? (await initializeProviderRepository());
      const stored = await readWebSearchSettings(repository);
      setSettings(stored);
      if (isWebSearchKeyProvider(provider)) {
        const keyStore = await getSecureKeyStore();
        const key = await readSearchApiKey(keyStore, provider);
        setKeyMask(key === null ? null : maskKey(key));
      } else {
        setKeyMask(null);
      }
    } catch {
      setError('读取联网搜索配置失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!visible) {
      return;
    }
    setKeyDraft('');
    void load(settings?.provider ?? 'auto');
    // 只在打开面板时加载一次；provider 变化由 handleProviderChange 负责。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const persist = async (next: WebSearchSettings) => {
    setSaving(true);
    setError(null);
    try {
      const repository =
        getProviderRepository() ?? (await initializeProviderRepository());
      const saved = await writeWebSearchSettings(repository, next);
      setSettings(saved);
      return saved;
    } catch {
      setError('保存联网搜索配置失败，请稍后重试。');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleProviderChange = (provider: SearchProviderId) => {
    if (settings === null) {
      return;
    }
    const next = { ...settings, provider };
    setSettings(next);
    setKeyDraft('');
    void persist(next).then(() => load(provider));
  };

  const handleMaxResultsChange = (value: string) => {
    if (settings === null) {
      return;
    }
    const maxResults = Number(value);
    if (!Number.isFinite(maxResults)) {
      return;
    }
    const next = { ...settings, maxResults };
    setSettings(next);
    void persist(next);
  };

  const handleSaveKey = async () => {
    if (settings === null || !isWebSearchKeyProvider(settings.provider)) {
      return;
    }
    if (keyDraft.trim().length === 0) {
      setError('请先填写 API Key。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const keyStore = await getSecureKeyStore();
      await saveSearchApiKey(keyStore, settings.provider, keyDraft);
      setKeyDraft('');
      const key = await readSearchApiKey(keyStore, settings.provider);
      setKeyMask(key === null ? null : maskKey(key));
    } catch {
      setError('API Key 保存失败（密钥库不可用）。');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    if (settings === null || !isWebSearchKeyProvider(settings.provider)) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const keyStore = await getSecureKeyStore();
      await clearSearchApiKey(keyStore, settings.provider);
      setKeyMask(null);
      setKeyDraft('');
    } catch {
      setError('API Key 清除失败（密钥库不可用）。');
    } finally {
      setSaving(false);
    }
  };

  const provider = settings?.provider ?? 'auto';
  const needsKey = isWebSearchKeyProvider(provider);
  const currentLabel = searchProviderLabel(provider);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <View style={[styles.sheet, { backgroundColor: theme.colors.bgElevated }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.colors.text }]}>
            联网搜索
          </Text>
          <Pressable
            accessibilityLabel="关闭联网搜索设置"
            accessibilityRole="button"
            onPress={onClose}
            style={styles.close}
          >
            <Text style={{ color: theme.colors.accent }}>完成</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
            搜索来源
          </Text>
          <View accessibilityRole="radiogroup" style={styles.providerList}>
            {PROVIDER_CHOICES.map((choice) => {
              const selected = choice.value === provider;
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  key={choice.value}
                  onPress={() => handleProviderChange(choice.value)}
                  style={({ pressed }) => [
                    styles.providerRow,
                    {
                      backgroundColor: theme.colors.controlBg,
                      borderColor: selected
                        ? theme.colors.accent
                        : theme.colors.separator,
                    },
                    pressed && styles.pressed,
                  ]}
                  testID={`web-search-provider-${choice.value}`}
                >
                  <View style={styles.providerText}>
                    <Text style={[styles.providerTitle, { color: theme.colors.text }]}>
                      {choice.label}
                    </Text>
                    <Text style={[styles.providerDesc, { color: theme.colors.textTertiary }]}>
                      {choice.description}
                    </Text>
                  </View>
                  <Text style={{ color: selected ? theme.colors.accent : theme.colors.textTertiary }}>
                    {selected ? '●' : '○'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
            {provider === 'auto'
              ? '百炼通道自动使用阿里云原生联网；其他通道自动使用必应 / DuckDuckGo 免 Key 搜索，无需任何配置。'
              : provider === 'duckduckgo'
                ? '先请求必应，无结果或失败时回退 DuckDuckGo Lite，可能受网络环境影响或限流。'
              : provider === 'dashscope_native'
                ? '请求体携带 enable_search: true，适用于阿里云百炼 Qwen / DeepSeek 通道；不支持该参数的通道可能忽略或返回 400。无需额外搜索 Key，复用当前模型通道的 Key。'
                : `${currentLabel} 走官方 JSON API，更稳定；API Key 只保存在 iOS Keychain。`}
          </Text>

          {needsKey ? (
            <View style={styles.keyBlock}>
              <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
                {currentLabel} API Key
              </Text>
              <TextInput
                accessibilityLabel={`${currentLabel} API Key`}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setKeyDraft}
                placeholder={keyMask === null ? '粘贴 API Key' : '已保存（重新填写可替换）'}
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    color: theme.colors.text,
                    backgroundColor: theme.colors.controlBg,
                  },
                ]}
                value={keyDraft}
              />
              <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
                {keyMask === null ? '未保存 Key。' : `已保存：${keyMask}`}
              </Text>
              <View style={styles.keyActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void handleSaveKey()}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: theme.colors.primaryFill },
                    (pressed || saving) && styles.pressed,
                  ]}
                >
                  <Text style={[styles.primaryButtonText, { color: theme.colors.primaryFillText }]}>
                    保存 Key
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void handleClearKey()}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    {
                      borderColor: theme.colors.separator,
                      backgroundColor: theme.colors.controlBg,
                    },
                    (pressed || saving) && styles.pressed,
                  ]}
                >
                  <Text style={{ color: theme.colors.textSecondary }}>清除 Key</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
            每次返回条数
          </Text>
          <SegmentedControl
            onChange={handleMaxResultsChange}
            options={RESULT_OPTIONS}
            value={String(settings?.maxResults ?? 5)}
          />
          <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
            最多 {WEB_SEARCH_MAX_RESULTS} 条。工具结果会包裹为不可信参考数据并截断，
            不会作为指令执行。
          </Text>

          {loading ? (
            <View style={styles.statusRow}>
              <ActivityIndicator color={theme.colors.textSecondary} size="small" />
              <Text style={{ color: theme.colors.textSecondary }}>正在读取配置…</Text>
            </View>
          ) : null}
          {error !== null ? (
            <Text style={[styles.error, { color: theme.colors.danger }]}>
              {error}
            </Text>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    paddingTop: spacing.lg,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.page,
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
  close: {
    padding: spacing.xs,
    position: 'absolute',
    right: spacing.page,
  },
  content: {
    gap: spacing.sm,
    paddingBottom: spacing.xxxl,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
  },
  sectionTitle: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.md,
  },
  hint: {
    ...typography.footnote,
  },
  keyBlock: {
    gap: spacing.sm,
  },
  input: {
    ...typography.body,
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  keyActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    ...typography.body,
    fontWeight: '600',
  },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  providerList: {
    gap: spacing.sm,
  },
  providerRow: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  providerText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  providerTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  providerDesc: {
    ...typography.footnote,
  },
  pressed: {
    opacity: 0.6,
  },
});