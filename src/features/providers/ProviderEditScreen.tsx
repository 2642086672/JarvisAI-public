import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import {
  Banner,
  Button,
  GroupedSection,
  Row,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { Id } from '@/types/jarvis-contracts';
import type {
  ModelConfig,
  NewPriceInput,
  PriceCurrency,
  VendorPreset,
} from '@/types/provider';
import { formatMicroCny } from '@/services/budget/budgetGuard';
import {
  formatModelMetaLine,
} from '@/utils/modelMetadataFormat';
import {
  getCatalogEntry,
  type PresetModel,
} from '@/services/providers/providerCatalog';
import type { ServiceType } from '@/types/provider';
import { validateProviderConfig } from '@/services/providers/providerValidator';
import type { NewModelInput } from '@/types/provider';
import { useProviderStore } from '@/stores/providerStore';
import { FormTextField, SwitchRow } from './components';

/** 表单模型输入：新建时无 id，编辑时带 id。 */
type ModelFormInput = NewModelInput & { id?: Id };

type ApiProtocol = 'openai' | 'anthropic' | 'gemini';

const API_PROTOCOL_OPTIONS: readonly SegmentedControlOption<ApiProtocol>[] = [
  { value: 'openai', label: 'OpenAI 兼容' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
];


const CURRENCY_OPTIONS: readonly SegmentedControlOption<PriceCurrency>[] = [
  { value: 'CNY', label: '人民币（¥）' },
  { value: 'USD', label: '美元（$）' },
];

const SERVICE_TYPE_OPTIONS: readonly SegmentedControlOption<ServiceType>[] = [
  { value: 'pay_as_you_go', label: '按量付费' },
  { value: 'subscription', label: '订阅' },
  { value: 'custom', label: '自定义' },
];

function presetModelPriceLabel(preset: PresetModel): string {
  const price = preset.price;
  if (price === null) {
    return '价格待填写';
  }
  const symbol = price.currency === 'USD' ? '$' : '¥';
  const status =
    price.status === 'documented'
      ? '已核实'
      : price.status === 'unverified'
        ? '未核实'
        : price.status === 'subscription'
          ? '订阅内'
          : '未知';
  return `${symbol}${price.inputPerMtok}/${symbol}${price.outputPerMtok} · ${status}`;
}

const EMPTY_MODEL_FORM = {
  displayName: '',
  apiModelId: '',
  contextWindowTokens: '32768',
  maxOutputTokens: '2048',
  currency: 'CNY' as PriceCurrency,
  inputPrice: '',
  outputPrice: '',
  cachePrice: '',
  enabled: true,
};

/**
 * 选择器兜底必须是模块级稳定引用：`?? []` 会在每次 getSnapshot 时
 * 创建新数组，触发 Zustand/React 的无限渲染（新建页 routeId='new'
 * 时 modelsByProvider 没有该键，必然命中）。
 */
const EMPTY_MODELS: readonly ModelConfig[] = [];

export function ProviderEditScreen() {
  const theme = useColorTheme();
  const params = useLocalSearchParams<{
    id?: string;
    preset?: string;
    baseUrl?: string;
  }>();
  const routeId = typeof params.id === 'string' ? params.id : 'new';
  const isCreate = routeId === 'new';
  const presetParamKey =
    typeof params.preset === 'string' ? params.preset : null;
  const catalogEntry = useMemo(
    () => getCatalogEntry(presetParamKey),
    [presetParamKey],
  );

  const provider = useProviderStore((state) =>
    state.providers.find((item) => item.id === routeId),
  );
  const models = useProviderStore(
    (state) => state.modelsByProvider[routeId] ?? EMPTY_MODELS,
  );
  const pricesByModel = useProviderStore((state) => state.pricesByModel);
  const keyStatus = useProviderStore((state) => state.keyStatus[routeId]);
  const defaultProviderId = useProviderStore((state) => state.defaultProviderId);
  const isTesting = useProviderStore((state) => state.isTesting[routeId] ?? false);
  const lastTest = useProviderStore((state) => state.lastTest[routeId]);
  const isSaving = useProviderStore((state) => state.isSaving);
  const storeError = useProviderStore((state) => state.error);

  const hydrate = useProviderStore((state) => state.hydrate);
  const createProviderAction = useProviderStore((state) => state.createProvider);
  const updateProviderAction = useProviderStore((state) => state.updateProvider);
  const deleteProviderAction = useProviderStore((state) => state.deleteProvider);
  const setDefaultProviderAction = useProviderStore(
    (state) => state.setDefaultProvider,
  );
  const saveModelAction = useProviderStore((state) => state.saveModel);
  const deleteModelAction = useProviderStore((state) => state.deleteModel);
  const importCatalogModelsAction = useProviderStore(
    (state) => state.importCatalogModels,
  );
  const testConnectionAction = useProviderStore((state) => state.testConnection);

  const [name, setName] = useState('');
  const [apiProtocol, setApiProtocol] = useState<ApiProtocol>('openai');
  const [vendorPreset, setVendorPreset] = useState<VendorPreset>('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [chatPath, setChatPath] = useState('/chat/completions');
  const [modelsPath, setModelsPath] = useState('/models');
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [editingApiKey, setEditingApiKey] = useState(false);
  const [modelForm, setModelForm] = useState(EMPTY_MODEL_FORM);
  const [editingModelId, setEditingModelId] = useState<Id | null>(null);
  const [modelFormVisible, setModelFormVisible] = useState(false);
  const [showModelAdvanced, setShowModelAdvanced] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [serviceType, setServiceType] = useState<ServiceType>('pay_as_you_go');
  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedPresetModelIds, setSelectedPresetModelIds] = useState<
    string[]
  >([]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // 创建页：按目录预设铺底（名称/地址/路径/计费类型/预设模型）。
  useEffect(() => {
    if (!isCreate || catalogEntry === null) {
      return;
    }
    const paramBaseUrl =
      typeof params.baseUrl === 'string' && params.baseUrl.length > 0
        ? params.baseUrl
        : null;
    setName(catalogEntry.displayName);
    setVendorPreset(catalogEntry.vendorPreset);
    setBaseUrl(paramBaseUrl ?? catalogEntry.baseUrl ?? 'https://');
    setChatPath(catalogEntry.chatCompletionsPath);
    setModelsPath(catalogEntry.modelsPath ?? '/models');
    setServiceType(catalogEntry.serviceType);
    setPresetKey(catalogEntry.key);
    setSelectedPresetModelIds(
      catalogEntry.models.map((presetModel) => presetModel.modelId),
    );
    // 未验证/自定义预设没有地址，直接展开高级设置供填写。
    if (paramBaseUrl === null && catalogEntry.baseUrl === null) {
      setShowAdvanced(true);
    }
  }, [isCreate, catalogEntry, params.baseUrl]);

  useEffect(() => {
    if (isCreate) {
      return;
    }
    if (provider !== undefined) {
      setName(provider.name);
      setVendorPreset(provider.vendorPreset);
      setBaseUrl(provider.baseUrl);
      setChatPath(provider.chatCompletionsPath);
      setModelsPath(provider.modelsPath);
      setAllowInsecureHttp(provider.allowInsecureHttp);
      setServiceType(provider.serviceType);
      setPresetKey(provider.presetKey);
      if (provider.chatCompletionsPath.includes('messages')) {
        setApiProtocol('anthropic');
      } else if (provider.baseUrl.includes('generativelanguage.googleapis.com')) {
        setApiProtocol('gemini');
      } else {
        setApiProtocol('openai');
      }
    }
  }, [isCreate, provider]);

  const handleSelectProtocol = (protocol: ApiProtocol) => {
    setApiProtocol(protocol);
    if (protocol === 'anthropic') {
      setVendorPreset('custom');
      setChatPath('/v1/messages');
    } else if (protocol === 'gemini') {
      setVendorPreset('custom');
      setChatPath('/chat/completions');
    } else {
      setVendorPreset('openai');
      setChatPath('/chat/completions');
    }
  };

  const openModelForm = (modelId: Id | null) => {
    if (modelId === null) {
      setEditingModelId(null);
      setModelForm(EMPTY_MODEL_FORM);
      setShowModelAdvanced(false);
      setModelFormVisible(true);
      return;
    }
    const model = models.find((item) => item.id === modelId);
    const price = model === undefined ? null : pricesByModel[model.id] ?? null;
    if (model === undefined) {
      return;
    }
    setEditingModelId(model.id);
    setModelForm({
      displayName: model.displayName,
      apiModelId: model.apiModelId,
      contextWindowTokens: String(model.contextWindowTokens),
      maxOutputTokens: String(model.maxOutputTokens),
      currency: price?.currency ?? 'CNY',
      inputPrice: price === null ? '' : String(price.inputPerMtok),
      outputPrice: price === null ? '' : String(price.outputPerMtok),
      cachePrice:
        price === null || price.cacheHitPerMtok === null
          ? ''
          : String(price.cacheHitPerMtok),
      enabled: model.enabled,
    });
    setShowModelAdvanced(false);
    setModelFormVisible(true);
  };

  const buildModelInput = (): ModelFormInput | null => {
    const context = Number(modelForm.contextWindowTokens);
    const maxOut = Number(modelForm.maxOutputTokens);
    const trimmedModelId = modelForm.apiModelId.trim();
    const trimmedDisplayName = modelForm.displayName.trim() || trimmedModelId;
    if (
      trimmedModelId.length === 0 ||
      !Number.isFinite(context) ||
      context <= 0 ||
      !Number.isFinite(maxOut) ||
      maxOut < 1
    ) {
      setFormError('模型配置无效：Model ID 不能为空，且上下文与最大输出须为正数。');
      return null;
    }
    return {
      id: editingModelId ?? undefined,
      providerId: routeId,
      apiModelId: trimmedModelId,
      displayName: trimmedDisplayName,
      roleTag: null,
      enabled: modelForm.enabled,
      contextWindowTokens: Math.floor(context),
      maxOutputTokens: Math.floor(maxOut),
      maxTokensField: 'max_tokens',
      thinkingMode: 'omit',
      supportsTemperature: true,
      firstReplyDelayMs: 60000,
      idleTimeoutMs: 45000,
    };
  };

  const buildPriceInput = (): NewPriceInput | null => {
    const inputPrice = Number(modelForm.inputPrice);
    const outputPrice = Number(modelForm.outputPrice);
    if (!Number.isFinite(inputPrice) || inputPrice < 0 || !Number.isFinite(outputPrice) || outputPrice < 0) {
      setFormError('价格必须为非负数字；价格未知时不能发起真实请求。');
      return null;
    }
    if (inputPrice === 0 && outputPrice === 0) {
      setFormError('输入/输出价格不能同时为 0；价格未知时不能发起真实请求。');
      return null;
    }
    const cacheRaw = modelForm.cachePrice.trim();
    const cachePrice = cacheRaw.length === 0 ? null : Number(cacheRaw);
    if (cachePrice !== null && (!Number.isFinite(cachePrice) || cachePrice < 0)) {
      setFormError('缓存价格必须为非负数字或留空。');
      return null;
    }
    const model = editingModelId ?? null;
    return {
      modelId: model ?? '',
      currency: modelForm.currency,
      inputPerMtok: inputPrice,
      outputPerMtok: outputPrice,
      cacheHitPerMtok: cachePrice,
      effectiveFrom: Date.now(),
      sourceType: 'manual',
      sourceNote: null,
    };
  };

  const persistProvider = async (): Promise<boolean> => {
    // 配置校验（HTTPS 默认强制，HTTP 需允许开关）。
    const draft = {
      name,
      baseUrl: baseUrl.trim(),
      chatCompletionsPath: chatPath.trim() || '/chat/completions',
      allowInsecureHttp,
    };
    const issues = validateProviderConfig(draft);
    if (issues.length > 0) {
      setFormError(issues.map((issue) => issue.message).join(' '));
      return false;
    }
    if (isCreate && apiKeyInput.trim().length === 0) {
      setFormError('请填写 API Key。');
      return false;
    }
    if (isCreate) {
      const createdId = await createProviderAction(
        {
          name: draft.name.trim(),
          vendorPreset,
          baseUrl: draft.baseUrl,
          chatCompletionsPath: draft.chatCompletionsPath,
          modelsPath: modelsPath.trim() || '/models',
          enabled: true,
          allowInsecureHttp,
          serviceType,
          presetKey,
        },
        editingApiKey ? null : apiKeyInput.length > 0 ? apiKeyInput : null,
      );
      if (createdId === null) {
        return false;
      }
      // 预设模型（含价格）随 Provider 一并导入；用户可再增删改。
      if (
        presetKey !== null &&
        selectedPresetModelIds.length > 0 &&
        catalogEntry !== null
      ) {
        await importCatalogModelsAction(
          createdId,
          presetKey,
          selectedPresetModelIds,
        );
      }
      router.replace(`/providers/${createdId}`);
      return true;
    }

    const updateOk = await updateProviderAction(
      {
        id: routeId,
        name: draft.name.trim(),
        vendorPreset,
        baseUrl: draft.baseUrl,
        chatCompletionsPath: draft.chatCompletionsPath,
        modelsPath: modelsPath.trim() || '/models',
        enabled: provider?.enabled ?? true,
        allowInsecureHttp,
        serviceType,
      },
      editingApiKey || apiKeyInput.trim().length === 0
        ? null
        : apiKeyInput.trim(),
    );
    return updateOk;
  };

  const saveModelForm = async () => {
    setFormError(null);
    if (!isCreate && provider === undefined) {
      setFormError('请先保存服务商配置，再添加模型。');
      return;
    }
    if (!isCreate) {
      // 编辑已有服务商时确保元数据先落库，模型外键才有效。
      const persisted = await persistProvider();
      if (!persisted) {
        return;
      }
    }
    const modelInput = buildModelInput();
    if (modelInput === null) {
      return;
    }
    if (isCreate) {
      // 新服务商没有落库 id，模型应先保存服务商。
      setFormError('新服务商请先点击“保存配置”，再添加模型。');
      return;
    }
    const price =
      modelForm.inputPrice === '' && modelForm.outputPrice === ''
        ? null
        : buildPriceInput();
    if (price !== null && price.modelId.length === 0 && editingModelId !== null) {
      price.modelId = editingModelId;
    }
    const ok = await saveModelAction(modelInput, price);
    if (ok) {
      setModelForm(EMPTY_MODEL_FORM);
      setEditingModelId(null);
      setModelFormVisible(false);
    }
  };

  const runConnectionTest = async () => {
    setFormError(null);
    const targetModel = models.find((item) => pricesByModel[item.id] !== null) ?? models[0];
    if (targetModel === undefined) {
      setFormError('请先添加一个模型，再执行连接测试。');
      return;
    }
    if (isCreate) {
      setFormError('请先保存配置，再执行连接测试。');
      return;
    }
    await persistProvider();
    await testConnectionAction(routeId, targetModel.id);
  };

  const confirmDelete = () => {
    if (isCreate) {
      return;
    }
    Alert.alert(
      '删除服务商',
      `删除 ${name}？模型、价格配置一并删除；对应 API Key 将同步从 Keychain 清除。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void deleteProviderAction(routeId).then(() => {
              router.back();
            });
          },
        },
      ],
    );
  };

  const testBanner = (() => {
    if (isTesting) {
      return (
        <Banner
          message="正在发起一次极短真实请求（已先做预算预留）…"
          title="连接测试中"
          variant="info"
        />
      );
    }
    if (lastTest === undefined || lastTest.state === 'running') {
      return null;
    }
    if (lastTest.state === 'success') {
      const usageText =
        lastTest.usage === null
          ? '供应商未返回 usage，成本按估算入账（estimated）。'
          : `输入 ${lastTest.usage.inputTokens} / 输出 ${lastTest.usage.outputTokens}${
              lastTest.usage.cachedInputTokens > 0
                ? ` / 缓存 ${lastTest.usage.cachedInputTokens}`
                : ''
            } tokens（官方 usage）。`;
      return (
        <Banner
          message={`连接成功，延迟 ${lastTest.latencyMs}ms，成本 ${formatMicroCny(
            lastTest.costMicroCny,
          )}。${usageText} 计入开发预算。`}
          title="连接成功"
          variant="success"
        />
      );
    }
    return (
      <Banner
        message={`${lastTest.message}${
          lastTest.providerCode !== null ? `（厂商代码：${lastTest.providerCode}）` : ''
        }${
          lastTest.httpStatus !== null ? `（HTTP ${lastTest.httpStatus}）` : ''
        } 失败请求已按估算结算，同样占用预算。`}
        title="连接失败"
        variant="danger"
      />
    );
  })();

  return (
    <>
      <Stack.Screen
        options={{ title: isCreate ? '添加服务商' : provider?.name ?? '编辑服务商' }}
      />
      <Screen
        title={isCreate ? '添加服务商' : provider?.name ?? '编辑服务商'}
        subtitle="纯手动自定义配置，密钥加密保存在本机钥匙串。"
      >
        {formError !== null ? (
          <Banner message={formError} title="无法保存" variant="warning" />
        ) : null}
        {storeError !== null && formError === null ? (
          <Banner message={storeError} title="提示" variant="warning" />
        ) : null}

        <GroupedSection title="服务商信息">
          <FormTextField
            label="名称"
            onChangeText={setName}
            placeholder="必填，如 OpenAI / DeepSeek / 本地代理"
            value={name}
          />
          <View style={styles.segmentWrap}>
            <Text style={[styles.segmentLabel, { color: theme.colors.textSecondary }]}>
              API 类型 / 协议
            </Text>
            <SegmentedControl
              onChange={handleSelectProtocol}
              options={API_PROTOCOL_OPTIONS}
              value={apiProtocol}
            />
          </View>
          <FormTextField
            label="Base URL"
            onChangeText={setBaseUrl}
            placeholder="必填，https://api.example.com/v1"
            value={baseUrl}
          />
          <Row
            onPress={() => setShowAdvanced((current) => !current)}
            title="高级选项（选填）"
            value={showAdvanced ? '收起' : '展开'}
          />
          {showAdvanced ? (
            <>
              <View style={styles.segmentWrap}>
                <Text style={[styles.segmentLabel, { color: theme.colors.textSecondary }]}>
                  计费类型
                </Text>
                <SegmentedControl
                  onChange={setServiceType}
                  options={SERVICE_TYPE_OPTIONS}
                  value={serviceType}
                />
              </View>
              <FormTextField
                label="Chat Completions 路径"
                onChangeText={setChatPath}
                placeholder="/chat/completions"
                value={chatPath}
              />
              <SwitchRow
                hint="仅限本机开发联调（如本机网关）；正式配置默认拒绝 HTTP。"
                label="允许 HTTP（非 HTTPS）"
                onValueChange={setAllowInsecureHttp}
                value={allowInsecureHttp}
              />
            </>
          ) : null}
        </GroupedSection>

        <GroupedSection
          footer={
            provider === undefined
              ? '密钥在保存配置时写入 iOS Keychain（SecureStore），SQLite 只保存引用。'
              : `密钥保存在 SecureStore。${keyStatus?.saved === true ? `当前：${keyStatus.maskedTail ?? '已保存'}` : '当前尚未保存密钥。'}`
          }
          title="API Key"
        >
          {keyStatus?.saved === true && !editingApiKey ? (
            <>
              <Row
                onPress={() => setEditingApiKey(true)}
                title={`已保存（${keyStatus.maskedTail ?? '••••'}）`}
                value="更换"
              />
            </>
          ) : (
            <>
              <FormTextField
                hint="保存后只显示脱敏尾部。不会写入 SQLite、状态或日志。"
                keyboardType="default"
                label="API Key"
                onChangeText={setApiKeyInput}
                placeholder="粘贴厂商控制台生成的密钥"
                secure
                value={apiKeyInput}
              />
              {keyStatus?.saved === true ? (
                <Row
                  onPress={() => {
                    setEditingApiKey(false);
                    setApiKeyInput('');
                  }}
                  title="取消更换"
                  value="保留原密钥"
                />
              ) : null}
            </>
          )}
        </GroupedSection>

        {isCreate && catalogEntry !== null && catalogEntry.models.length > 0
          ? (() => {
              const toggle = (modelId: string) => {
                setSelectedPresetModelIds((current) =>
                  current.includes(modelId)
                    ? current.filter((item) => item !== modelId)
                    : [...current, modelId],
                );
              };
              return (
                <GroupedSection
                  footer="价格来自目录预设：未核实价格会标注；留空的价格需稍后补填才能发起真实请求。"
                  title={`预设模型（已选 ${selectedPresetModelIds.length}/${catalogEntry.models.length}）`}
                >
                  {catalogEntry.models.map((presetModel) => (
                    <Row
                      key={presetModel.modelId}
                      onPress={() => toggle(presetModel.modelId)}
                      title={`${presetModel.displayName}`}
                      value={presetModelPriceLabel(presetModel)}
                      right={
                        <Switch
                          accessibilityLabel={`选择 ${presetModel.displayName}`}
                          onValueChange={() => toggle(presetModel.modelId)}
                          value={selectedPresetModelIds.includes(
                            presetModel.modelId,
                          )}
                        />
                      }
                    />
                  ))}
                </GroupedSection>
              );
            })()
          : null}

        {!isCreate ? (
          <GroupedSection
            footer={`共 ${models.length} 个模型；点击已有模型可编辑，或直接点击“+ 添加模型”。`}
            title={`模型（${models.length}）`}
          >
            {models.map((model) => {
              const price = pricesByModel[model.id] ?? null;
              return (
                <Row
                  key={model.id}
                  onPress={() => openModelForm(model.id)}
                  subtitle={formatModelMetaLine(model, price)}
                  title={`${model.displayName}${price === null ? '' : ''}`}
                />
              );
            })}
            <Row
              onPress={() => openModelForm(null)}
              title="＋ 添加模型"
              value={modelFormVisible && editingModelId === null ? '已展开' : '手动添加'}
            />
          </GroupedSection>
        ) : null}

        {!isCreate && modelFormVisible ? (
          <GroupedSection title={editingModelId === null ? '添加模型' : '编辑模型'}>
            <FormTextField
              label="Model ID"
              onChangeText={(value) => setModelForm((form) => ({ ...form, apiModelId: value }))}
              placeholder="必填，如 gpt-4o / deepseek-chat"
              value={modelForm.apiModelId}
            />
            <FormTextField
              label="显示名称（选填）"
              onChangeText={(value) => setModelForm((form) => ({ ...form, displayName: value }))}
              placeholder="留空默认同 Model ID"
              value={modelForm.displayName}
            />
            <Row
              onPress={() => setShowModelAdvanced((current) => !current)}
              title="高级选项（选填）"
              value={showModelAdvanced ? '收起' : '展开'}
            />
            {showModelAdvanced ? (
              <>
                <FormTextField
                  keyboardType="number-pad"
                  label="上下文窗口（Token）"
                  onChangeText={(value) => setModelForm((form) => ({ ...form, contextWindowTokens: value }))}
                  value={modelForm.contextWindowTokens}
                />
                <FormTextField
                  keyboardType="number-pad"
                  label="最大输出（Token）"
                  onChangeText={(value) => setModelForm((form) => ({ ...form, maxOutputTokens: value }))}
                  value={modelForm.maxOutputTokens}
                />
                <SwitchRow
                  hint="停用的模型不会出现在聊天模型选择器里。"
                  label="启用该模型"
                  onValueChange={(enabled) =>
                    setModelForm((form) => ({ ...form, enabled }))
                  }
                  value={modelForm.enabled}
                />
                <View style={styles.segmentWrap}>
                  <Text style={[styles.segmentLabel, { color: theme.colors.textSecondary }]}>
                    价格币种
                  </Text>
                  <SegmentedControl
                    onChange={(currency) => setModelForm((form) => ({ ...form, currency }))}
                    options={CURRENCY_OPTIONS}
                    value={modelForm.currency}
                  />
                </View>
                <FormTextField
                  keyboardType="decimal-pad"
                  label="输入价（原币种 / 百万 token）"
                  onChangeText={(value) => setModelForm((form) => ({ ...form, inputPrice: value }))}
                  placeholder="如 2 或 0.27"
                  value={modelForm.inputPrice}
                />
                <FormTextField
                  keyboardType="decimal-pad"
                  label="输出价（原币种 / 百万 token）"
                  onChangeText={(value) => setModelForm((form) => ({ ...form, outputPrice: value }))}
                  placeholder="如 8 或 1.10"
                  value={modelForm.outputPrice}
                />
                <FormTextField
                  hint="留空表示未配置缓存价，按输入价保守计费。"
                  keyboardType="decimal-pad"
                  label="缓存命中价（可选）"
                  onChangeText={(value) => setModelForm((form) => ({ ...form, cachePrice: value }))}
                  value={modelForm.cachePrice}
                />
              </>
            ) : null}
            <View style={styles.buttonRow}>
              <Button
                disabled={isSaving}
                onPress={() => {
                  void saveModelForm();
                }}
                title={editingModelId === null ? '保存模型' : '保存修改'}
                variant="secondary"
              />
              <Button
                onPress={() => {
                  setModelFormVisible(false);
                  setEditingModelId(null);
                  setModelForm(EMPTY_MODEL_FORM);
                }}
                title="取消"
                variant="secondary"
              />
              {editingModelId !== null ? (
                <Button
                  onPress={() => {
                    void deleteModelAction(routeId, editingModelId).then(() => {
                      setEditingModelId(null);
                      setModelForm(EMPTY_MODEL_FORM);
                      setModelFormVisible(false);
                    });
                  }}
                  title="删除"
                  variant="danger"
                />
              ) : null}
            </View>
          </GroupedSection>
        ) : null}

        {testBanner}

        <GroupedSection
          footer={
            isCreate
              ? '保存配置后可执行连接测试；测试使用真实官方 API 并计入开发预算。'
              : `连接状态：${provider?.health.status ?? 'unknown'}${
                  provider?.health.checkedAt !== null && provider?.health.checkedAt !== undefined
                    ? ` · 最近测试 ${new Date(provider.health.checkedAt).toLocaleString()}`
                    : ''
                }${
                  provider?.health.latencyMs !== null && provider?.health.latencyMs !== undefined
                    ? ` · ${provider.health.latencyMs}ms`
                    : ''
                }`
          }
          title="连接测试"
        >
          <View style={styles.buttonRow}>
            <Button
              disabled={isTesting || isSaving}
              onPress={() => {
                void runConnectionTest();
              }}
              title={isTesting ? '测试中…' : '测试连接（消耗真实预算）'}
              variant="secondary"
            />
          </View>
        </GroupedSection>

        <GroupedSection title="维护">
          {!isCreate && provider !== undefined ? (
            <Row
              title="设为默认服务商"
              onPress={() => {
                void setDefaultProviderAction(
                  defaultProviderId === provider.id ? null : provider.id,
                );
              }}
              value={defaultProviderId === provider.id ? '当前默认（点击取消）' : '设为默认'}
            />
          ) : null}
          <Button
            onPress={() => {
              void persistProvider();
            }}
            style={styles.saveButton}
            title={isCreate ? '保存配置' : '保存修改'}
          />
          {!isCreate ? (
            <Button
              onPress={confirmDelete}
              style={styles.saveButton}
              title="删除服务商"
              variant="danger"
            />
          ) : null}
        </GroupedSection>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  segmentLabel: {
    ...typography.footnote,
    textTransform: 'uppercase',
  },
  rowHint: {
    ...typography.footnote,
  },
  recognitionBlock: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  saveButton: {
    marginHorizontal: spacing.lg,
    marginVertical: spacing.xs,
  },
});
