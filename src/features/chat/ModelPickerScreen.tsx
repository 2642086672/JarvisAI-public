import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import {
  Banner,
  GroupedSection,
  LoadingState,
  Row,
  Screen,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { Id } from '@/types/jarvis-contracts';
import type { ModelConfig, ProviderConfig, ServiceType } from '@/types/provider';
import { formatMicroCny } from '@/services/budget/budgetGuard';
import { serviceTypeLabel, getCatalogEntry } from '@/services/providers/providerCatalog';
import { useChatStore } from '@/stores/chatStore';
import { useProviderStore } from '@/stores/providerStore';
import { FormTextField } from '@/features/providers/components';
import { fuzzySearch } from '@/utils/fuzzySearch';

/**
 * 聊天模型选择面板（T1.6.2，GPT 风格）。
 *
 * 分组：最近使用 / 订阅服务 / 按量付费 / 全部模型（支持搜索）。
 * 选择后写入当前会话 model_id 与默认模型；历史消息与既有费用流水不变。
 */

interface SelectableModel {
  provider: ProviderConfig;
  model: ModelConfig;
  hasPrice: boolean;
  capabilities: string[];
}

function capabilitiesOf(
  provider: ProviderConfig,
  model: ModelConfig,
): string[] {
  const entry = getCatalogEntry(provider.presetKey);
  const preset = entry?.models.find(
    (item) => item.modelId === model.apiModelId,
  );
  if (preset === undefined) {
    return [];
  }
  const tags: string[] = [];
  if (preset.supportsImages) {
    tags.push('图像');
  }
  if (preset.supportsTools) {
    tags.push('工具');
  }
  if (preset.reasoning) {
    tags.push('推理');
  }
  return tags;
}

export function ModelPickerScreen() {
  const theme = useColorTheme();
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore(
    (state) => state.modelsByProvider,
  );
  const pricesByModel = useProviderStore((state) => state.pricesByModel);
  const defaultModelId = useProviderStore((state) => state.defaultModelId);
  const recentModelIds = useProviderStore((state) => state.recentModelIds);
  const isLoaded = useProviderStore((state) => state.isLoaded);
  const isLoading = useProviderStore((state) => state.isLoading);
  const hydrate = useProviderStore((state) => state.hydrate);
  const setDefaultModel = useProviderStore((state) => state.setDefaultModel);
  const loadRecents = useProviderStore((state) => state.loadRecents);
  const budget = useProviderStore((state) => state.budget);

  const currentConversation = useChatStore((state) =>
    state.conversations.find(
      (conversation) => conversation.id === state.currentConversationId,
    ),
  );
  const selection = useChatStore((state) => state.selection);
  const setPreferredModel = useChatStore((state) => state.setPreferredModel);

  const [query, setQuery] = useState('');

  useEffect(() => {
    void hydrate();
    void loadRecents();
  }, [hydrate, loadRecents]);

  const allModels = useMemo<SelectableModel[]>(() => {
    const result: SelectableModel[] = [];
    for (const provider of providers) {
      if (!provider.enabled) {
        continue;
      }
      for (const model of modelsByProvider[provider.id] ?? []) {
        if (!model.enabled) {
          continue;
        }
        result.push({
          provider,
          model,
          hasPrice: (pricesByModel[model.id] ?? null) !== null,
          capabilities: capabilitiesOf(provider, model),
        });
      }
    }
    return result;
  }, [providers, modelsByProvider, pricesByModel]);

  const filtered = useMemo(
    () =>
      fuzzySearch(allModels, query, (item) => {
        const entry = getCatalogEntry(item.provider.presetKey);
        const preset = entry?.models.find(
          (candidate) => candidate.modelId === item.model.apiModelId,
        );
        return [
          item.provider.name,
          item.provider.vendorPreset,
          ...(entry?.aliases ?? []),
          item.model.displayName,
          item.model.apiModelId,
          ...(preset?.aliases ?? []),
        ];
      }).map((result) => result.item),
    [allModels, query],
  );

  const recents = useMemo(() => {
    const byModelId = new Map<Id, SelectableModel>(
      allModels.map((item) => [item.model.id, item]),
    );
    return recentModelIds
      .map((id) => byModelId.get(id))
      .filter((item): item is SelectableModel => item !== undefined);
  }, [allModels, recentModelIds]);

  const byServiceType = (serviceType: ServiceType): SelectableModel[] =>
    filtered.filter((item) => item.provider.serviceType === serviceType);

  const choose = (modelId: Id): void => {
    void setPreferredModel(modelId)
      .then(async () => {
        await setDefaultModel(modelId);
        await loadRecents();
      })
      .then(() => {
        router.back();
      });
  };

  const renderRow = (item: SelectableModel) => {
    const isCurrent = currentConversation?.modelId === item.model.id;
    const meta = [
      item.provider.name,
      serviceTypeLabel(item.provider.serviceType),
      item.hasPrice ? null : '未配置价格',
      item.capabilities.length > 0 ? item.capabilities.join('/') : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Row
        key={`${item.provider.id}:${item.model.id}`}
        onPress={() => choose(item.model.id)}
        title={`${isCurrent ? '✓ ' : ''}${item.model.displayName}${
          defaultModelId === item.model.id ? '（默认）' : ''
        }`}
        value={meta}
      />
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: '选择模型' }} />
      <Screen
        subtitle="切换只影响后续消息；历史与已产生费用不变。所有按量请求共用开发预算。"
        title="选择模型"
      >
        {selection !== null ? (
          <Banner
            message={`${selection.modelName} · ${selection.providerName} · ${serviceTypeLabel(
              selection.serviceType,
            )}`}
            title="当前模型"
            variant="info"
          />
        ) : (
          <Banner
            message="还没有可用的模型。请先配置并启用 Provider，再添加带价格的模型。"
            title="未配置模型"
            variant="warning"
          />
        )}

        <GroupedSection title="搜索">
          <FormTextField
            label="按模型或服务商搜索"
            onChangeText={setQuery}
            placeholder="例如 deepseek / 通义"
            value={query}
          />
        </GroupedSection>

        {!isLoaded && isLoading ? (
          <LoadingState label="正在加载模型配置…" />
        ) : null}

        {recents.length > 0 && query.trim().length === 0 ? (
          <GroupedSection title="最近使用">
            {recents.map(renderRow)}
          </GroupedSection>
        ) : null}

        {byServiceType('subscription').length > 0 ? (
          <GroupedSection title="订阅服务">
            {byServiceType('subscription').map(renderRow)}
          </GroupedSection>
        ) : null}

        {byServiceType('pay_as_you_go').length > 0 ? (
          <GroupedSection
            footer="按量计费请求会写入 Token 流水并受开发预算约束（上限与硬停可在「成本」中设置）。"
            title="按量付费"
          >
            {byServiceType('pay_as_you_go').map(renderRow)}
          </GroupedSection>
        ) : null}

        {byServiceType('custom').length > 0 ? (
          <GroupedSection title="自定义">
            {byServiceType('custom').map(renderRow)}
          </GroupedSection>
        ) : null}

        {filtered.length > 0 ? (
          <GroupedSection title={`全部模型（${filtered.length}）`}>
            {filtered.map(renderRow)}
          </GroupedSection>
        ) : (
          isLoaded &&
          query.trim().length > 0 && (
            <GroupedSection title="搜索结果">
              <View style={styles.empty}>
                <Text
                  style={[styles.emptyText, { color: theme.colors.textSecondary }]}
                >
                  没有匹配的模型。换个关键词，或去 Provider 管理里添加模型。
                </Text>
              </View>
            </GroupedSection>
          )
        )}

        <GroupedSection
          footer={
            budget === null
              ? undefined
              : `剩余预算 ${formatMicroCny(budget.remainingMicroCny)}（本次提供方共用账本）`
          }
          title="管理"
        >
          <Row
            onPress={() => router.push('/providers')}
            title="Provider 与模型管理"
            value="打开"
          />
          <Row
            onPress={() => {
              if (defaultModelId !== null) {
                void setDefaultModel(null).then(() => {
                  Alert.alert('已清除默认模型', '新会话将使用第一个可用模型。');
                });
              } else {
                Alert.alert('无默认模型', '在列表中选择模型即会设为默认。');
              }
            }}
            title="默认模型"
            value={defaultModelId === null ? '未设置' : '已设置（可清除）'}
          />
        </GroupedSection>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  empty: {
    padding: spacing.lg,
  },
  emptyText: {
    ...typography.body,
  },
});
