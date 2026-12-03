import { Stack, router } from 'expo-router';
import { Banner, GroupedSection, Row, Screen } from '@/components/ui';
import { VENDOR_PRESET_LABELS } from '@/services/providers/presets';
import { useProviderStore } from '@/stores/providerStore';

export default function ModelsScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '模型与服务商' }} />
      <Screen
        subtitle="Provider 与模型的真实配置入口（T1.5/T1.6）。"
        title="模型与服务商"
      >
        <ModelOverview />
      </Screen>
    </>
  );
}


function ModelOverview() {
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore((state) => state.modelsByProvider);
  const defaultModelId = useProviderStore((state) => state.defaultModelId);
  const enabledModels = providers.flatMap((provider) =>
    (modelsByProvider[provider.id] ?? []).filter((model) => model.enabled),
  );
  const defaultModel = enabledModels.find((model) => model.id === defaultModelId);

  return (
    <>
      <Banner
        message="API Key 保存在 iOS Keychain（SecureStore）；真实请求受开发预算约束。"
        title="真实模型已接入"
        variant="info"
      />
      <GroupedSection
        footer="预设只用于填表，任何字段都可以修改。"
        title={`服务商（${providers.length}）`}
      >
        {providers.map((provider) => (
          <Row
            key={provider.id}
            onPress={() => router.push(`/providers/${provider.id}`)}
            title={provider.name}
            value={`${VENDOR_PRESET_LABELS[provider.vendorPreset]} · ${
              provider.enabled ? '启用' : '停用'
            }`}
          />
        ))}
        <Row
          onPress={() => router.push('/providers/new')}
          title="添加服务商"
          value="＋"
        />
      </GroupedSection>
      <GroupedSection
        footer="聊天页顶部可随时切换当前会话使用的模型。"
        title="模型"
      >
        <Row
          onPress={() => router.push('/model-picker')}
          title="选择对话模型"
          value={`${enabledModels.length} 个可用`}
        />
        <Row
          title="默认模型"
          value={defaultModel?.displayName ?? '未设置'}
        />
      </GroupedSection>
    </>
  );
}
