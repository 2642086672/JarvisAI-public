import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

/**
 * 模型选择器渲染与选择动作测试（内存 SQLite + 无网络）。
 */

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: {
    push: jest.fn(),
    back: jest.fn(),
    replace: jest.fn(),
  },
  useLocalSearchParams: () => ({}),
}));

import { router as mockedRouter } from 'expo-router';

const routerMock = mockedRouter as unknown as {
  push: jest.Mock;
  back: jest.Mock;
  replace: jest.Mock;
};

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

import { migrate } from '@/services/database/migrate';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { SecureKeyStore, setSecureKeyStore } from '@/services/security/apiKeyStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { useProviderStore } from '@/stores/providerStore';
import { useChatStore } from '@/stores/chatStore';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { createFakeChatEngine } from './helpers/fakeChatEngine';
import { ModelPickerScreen } from '@/features/chat/ModelPickerScreen';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('模型选择器', () => {
  let db: NodeSqlDb;
  let repository: SqliteProviderRepository;
  let modelId: string;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    repository = new SqliteProviderRepository(db);
    setProviderRepository(repository);
    setSecureKeyStore(
      new SecureKeyStore({
        async getItemAsync() {
          return null;
        },
        async setItemAsync() {
          return undefined;
        },
        async deleteItemAsync() {
          return undefined;
        },
      }),
    );
    setChatEngine(createFakeChatEngine());
    useProviderStore.getState().resetStoreForTest();
    useChatStore.getState().reset();

    const provider = await repository.createProvider({
      name: 'DeepSeek 官方',
      vendorPreset: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    const model = await repository.createModel({
      providerId: provider.id,
      apiModelId: 'deepseek-chat',
      displayName: '对话模型',
      roleTag: null,
      enabled: true,
      contextWindowTokens: 65536,
      maxOutputTokens: 4096,
      maxTokensField: 'max_tokens',
      thinkingMode: 'omit',
      supportsTemperature: true,
      firstReplyDelayMs: 60000,
      idleTimeoutMs: 45000,
    });
    modelId = model.id;
    await repository.appendPrice({
      modelId,
      currency: 'CNY',
      inputPerMtok: 2,
      outputPerMtok: 8,
      cacheHitPerMtok: null,
      effectiveFrom: Date.now(),
      sourceType: 'manual',
      sourceNote: null,
    });
  });

  afterEach(async () => {
    cleanup();
    setChatEngine(null);
    setProviderRepository(null);
    setSecureKeyStore(null);
    useProviderStore.getState().resetStoreForTest();
    useChatStore.getState().reset();
    await db.closeAsync();
  });

  it('列出启用 Provider 的模型与价格，点击后设为默认并返回', async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ModelPickerScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() =>
      expect(useProviderStore.getState().isLoaded).toBe(true),
    );
    // GPT 风格面板：按量付费分组 + 全部模型都会出现同一模型。
    expect(view.getAllByText(/对话模型/).length).toBeGreaterThan(0);
    expect(view.getByText('按量付费')).toBeTruthy();
    expect(view.getAllByText(/DeepSeek 官方 · 按量付费/).length).toBeGreaterThan(0);

    await fireEvent.press(view.getAllByText(/对话模型/)[0]!);
    await waitFor(() => {
      expect(useProviderStore.getState().defaultModelId).toBe(modelId);
    });
    expect(await repository.getDefaultModelId()).toBe(modelId);
    // 最近使用被记录（app_settings JSON，无新迁移）。
    await waitFor(() => {
      expect(useProviderStore.getState().recentModelIds).toContain(modelId);
    });
    expect(await repository.getRecentModelIds()).toContain(modelId);
    expect(routerMock.back).toHaveBeenCalled();
  });

  it('订阅服务与按量付费分组展示，搜索可按服务商过滤', async () => {
    const subscriptionProvider = await repository.createProvider({
      name: 'OpenCode Go',
      vendorPreset: 'custom',
      baseUrl: 'https://api.opencode.example',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
      serviceType: 'subscription',
      presetKey: 'opencode_go',
    });
    const subscriptionModel = await repository.createModel({
      providerId: subscriptionProvider.id,
      apiModelId: 'opencode-coder',
      displayName: '订阅模型',
      roleTag: null,
      enabled: true,
      contextWindowTokens: 32768,
      maxOutputTokens: 4096,
      maxTokensField: 'max_tokens',
      thinkingMode: 'omit',
      supportsTemperature: true,
      firstReplyDelayMs: 60000,
      idleTimeoutMs: 45000,
    });
    useProviderStore.getState().resetStoreForTest();
    await useProviderStore.getState().hydrate();

    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ModelPickerScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() =>
      expect(useProviderStore.getState().isLoaded).toBe(true),
    );
    expect(view.getByText('订阅服务')).toBeTruthy();
    expect(view.getByText('按量付费')).toBeTruthy();
    expect(view.getAllByText(/订阅模型/).length).toBeGreaterThan(0);

    await fireEvent.changeText(
      view.getByLabelText('按模型或服务商搜索'),
      '订阅模型',
    );
    expect(view.getAllByText(/OpenCode Go · 订阅服务/).length).toBeGreaterThan(0);

    await fireEvent.changeText(
      view.getByLabelText('按模型或服务商搜索'),
      '不存在的模型',
    );
    expect(
      view.getByText('没有匹配的模型。换个关键词，或去 Provider 管理里添加模型。'),
    ).toBeTruthy();
    expect(subscriptionModel.id.length).toBeGreaterThan(0);
  });

  it('没有 Provider 时给出配置入口', async () => {
    await repository.deleteProvider(
      (await repository.listProviders())[0]!.id,
    );
    useProviderStore.getState().resetStoreForTest();

    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ModelPickerScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() =>
      expect(
        view.getByText(
          '还没有可用的模型。请先配置并启用 Provider，再添加带价格的模型。',
        ),
      ).toBeTruthy(),
    );
    await fireEvent.press(view.getByText('Provider 与模型管理'));
    expect(routerMock.push).toHaveBeenCalledWith('/providers');
  });
});
