import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import {
  Banner,
  Button,
  GroupedSection,
  Row,
  Screen,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  PROVIDER_CATALOG,
  serviceTypeLabel,
  type ProviderCatalogEntry,
} from '@/services/providers/providerCatalog';
import {
  recognizeProviderUrl,
  type RecognitionResult,
} from '@/services/providers/urlRecognizer';
import { FormTextField } from './components';
import { fuzzySearch } from '@/utils/fuzzySearch';

/**
 * 添加服务商（T1.6.2）：预设优先。
 * 先选服务商 → 表单只留填写 Key / 确认地址 / 选模型 / 保存。
 */

function modelCountLabel(entry: ProviderCatalogEntry): string {
  if (entry.models.length === 0) {
    return entry.verification === 'unverified'
      ? '未验证 · 需手动填写地址与模型'
      : '模型需手动添加';
  }
  return `${entry.models.length} 个预设模型 · ${serviceTypeLabel(entry.serviceType)}`;
}

function openCreate(entry: ProviderCatalogEntry, baseUrl?: string): void {
  const query = new URLSearchParams({ preset: entry.key });
  if (baseUrl !== undefined && baseUrl.length > 0) {
    query.set('baseUrl', baseUrl);
  }
  router.push(`/providers/create?${query.toString()}`);
}

export function ProviderCatalogScreen() {
  const theme = useColorTheme();
  const [urlInput, setUrlInput] = useState('');
  const [query, setQuery] = useState('');
  const [recognition, setRecognition] = useState<RecognitionResult | null>(null);

  const searchedEntries = useMemo(() => {
    const matches = fuzzySearch(PROVIDER_CATALOG, query, (entry) => [
      entry.displayName,
      entry.vendorLabel,
      entry.key,
      ...entry.aliases,
      ...entry.models.flatMap((model) => [
        model.displayName,
        model.modelId,
        ...model.aliases,
      ]),
    ]).map((result) => result.item);
    return matches.length > 0 ? matches : [...PROVIDER_CATALOG];
  }, [query]);
  const searchedGroups = useMemo(() => ({
    subscription: searchedEntries.filter((entry) => entry.serviceType === 'subscription'),
    payAsYouGo: searchedEntries.filter((entry) => entry.serviceType === 'pay_as_you_go'),
    custom: searchedEntries.filter((entry) => entry.serviceType === 'custom'),
  }), [searchedEntries]);

  const runRecognition = () => {
    if (urlInput.trim().length === 0) {
      setRecognition(null);
      return;
    }
    setRecognition(recognizeProviderUrl(urlInput));
  };

  const renderEntryRow = (entry: ProviderCatalogEntry) => (
    <Row
      key={entry.key}
      onPress={() => openCreate(entry)}
      title={entry.displayName}
      value={modelCountLabel(entry)}
    />
  );

  return (
    <>
      <Stack.Screen options={{ title: '添加服务商' }} />
      <Screen
        subtitle="选择服务商后只需填写 API Key、确认地址并选模型。"
        title="添加服务商"
      >
        <Banner
          message="预设整理自各厂商公开文档，未在本机实测；模型 ID 与价格可能变动，保存前请以官方文档核对。未验证服务商不预填端点与模型。"
          title="关于预设"
          variant="info"
        />

        <GroupedSection
          footer="支持中文、英文、品牌别名与模型系列，如 小米 / xiaomi / mimo / xiaomi mimo。"
          title="搜索厂商"
        >
          <FormTextField
            label="厂商名称"
            onChangeText={setQuery}
            placeholder="搜索厂商或模型"
            value={query}
          />
          {query.trim().length > 0 && searchedEntries.length === 0 ? (
            <View style={styles.resultBlock}>
              <Text style={[styles.suggestionLabel, { color: theme.colors.textSecondary }]}>
                没有匹配的厂商，可使用下方自定义服务商。
              </Text>
            </View>
          ) : null}
        </GroupedSection>

        <GroupedSection
          footer="输入官方 API 地址可自动匹配预设；本机/代理地址会按自定义处理。"
          title="按 API 地址识别"
        >
          <FormTextField
            keyboardType="url"
            label="API Base URL"
            onChangeText={setUrlInput}
            placeholder="https://api.deepseek.com"
            value={urlInput}
          />
          <View style={styles.buttonRow}>
            <Button
              disabled={urlInput.trim().length === 0}
              onPress={runRecognition}
              title="识别服务商"
              variant="secondary"
            />
          </View>
          {recognition === null && query.trim().length > 0 ? (
            <View style={styles.resultBlock}>
              <Text style={[styles.suggestionLabel, { color: theme.colors.textSecondary }]}>匹配厂商</Text>
              {searchedEntries.slice(0, 4).map((entry) => (
                <Row
                  key={`match-${entry.key}`}
                  onPress={() => openCreate(entry)}
                  title={entry.displayName}
                  value={serviceTypeLabel(entry.serviceType)}
                />
              ))}
            </View>
          ) : null}
          {recognition !== null ? (
            <View style={styles.resultBlock}>
              <Banner
                message={recognition.notes.join(' ')}
                title={
                  recognition.status === 'recognized'
                    ? '已识别'
                    : recognition.status === 'possible'
                      ? '可能识别'
                      : '未识别'
                }
                variant={
                  recognition.status === 'recognized'
                    ? 'success'
                    : recognition.status === 'possible'
                      ? 'warning'
                      : 'info'
                }
              />
              {recognition.candidates.map((item) => (
                <Row
                  key={item.presetKey}
                  onPress={() => {
                    const entry = PROVIDER_CATALOG.find(
                      (candidate) => candidate.key === item.presetKey,
                    );
                    if (entry !== undefined) {
                      openCreate(entry, recognition.normalizedUrl);
                    }
                  }}
                  title={`使用「${item.displayName}」`}
                  value={item.reason}
                />
              ))}
            </View>
          ) : null}
        </GroupedSection>

        <GroupedSection
          footer="订阅型服务按订阅计费，不写入 Token 按量账本。"
          title={`订阅服务（${searchedGroups.subscription.length}）`}
        >
          {searchedGroups.subscription.map(renderEntryRow)}
        </GroupedSection>

        <GroupedSection
          footer="按量付费服务共用开发预算与 Token 流水。"
          title={`按量付费（${searchedGroups.payAsYouGo.length}）`}
        >
          {searchedGroups.payAsYouGo.map(renderEntryRow)}
        </GroupedSection>

        <GroupedSection title={`自定义（${searchedGroups.custom.length}）`}>
          {searchedGroups.custom.map(renderEntryRow)}
        </GroupedSection>

        <Text style={[styles.footerNote, { color: theme.colors.textTertiary }]}>
          未列出的服务商用“自定义 OpenAI-compatible”，自己填写地址、模型与价格。
        </Text>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  buttonRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  resultBlock: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  suggestionLabel: {
    ...typography.footnote,
    fontWeight: '600',
    paddingHorizontal: spacing.lg,
  },
  footerNote: {
    ...typography.footnote,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.md,
  },
});
