import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

/**
 * Provider 新建/编辑页回归测试。
 * 覆盖 T1.6.1 真机崩溃：新建页 routeId='new' 时
 * `modelsByProvider[routeId] ?? []` 曾每次返回新数组，导致
 * getSnapshot 无限循环（Maximum update depth exceeded）。
 * 若回归，本文件的渲染会超时或抛 max-depth 错误。
 */

jest.mock('expo-router', () => {
  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  };
  return {
    Stack: { Screen: () => null },
    router,
    useLocalSearchParams: () =>
      (globalThis as { __routeParams?: Record<string, string> })
        .__routeParams ?? {},
  };
});

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

import { router as mockedRouter } from 'expo-router';
import { migrate } from '@/services/database/migrate';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { SecureKeyStore, setSecureKeyStore } from '@/services/security/apiKeyStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { useProviderStore } from '@/stores/providerStore';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { createFakeChatEngine } from './helpers/fakeChatEngine';
import { ProviderEditScreen } from '@/features/providers/ProviderEditScreen';

const routerMock = mockedRouter as unknown as {
  push: jest.Mock;
  replace: jest.Mock;
  back: jest.Mock;
};

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

let db: NodeSqlDb;
let repository: SqliteProviderRepository;
let keyBackend: Map<string, string>;

function setRouteParams(params: Record<string, string>): void {
  (globalThis as { __routeParams?: Record<string, string> }).__routeParams =
    params;
}

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);
  keyBackend = new Map();
  setSecureKeyStore(
    new SecureKeyStore({
      async getItemAsync(key) {
        return keyBackend.get(key) ?? null;
      },
      async setItemAsync(key, value) {
        keyBackend.set(key, value);
      },
      async deleteItemAsync(key) {
        keyBackend.delete(key);
      },
    }),
  );
  setChatEngine(createFakeChatEngine());
  useProviderStore.getState().resetStoreForTest();
  setRouteParams({});
});

afterEach(async () => {
  cleanup();
  setChatEngine(null);
  setProviderRepository(null);
  setSecureKeyStore(null);
  useProviderStore.getState().resetStoreForTest();
  setRouteParams({});
  await db.closeAsync();
});

describe('Provider 新建/编辑页', () => {
  it('新建页（routeId=new）可渲染但不产生 getSnapshot 循环', async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );

    // 若选择器不稳定，这里会出现 "Maximum update depth exceeded"。
    expect(view.getAllByText('添加服务商').length).toBeGreaterThan(0);
    expect(view.getByLabelText('API Key')).toBeTruthy();

    await fireEvent.changeText(view.getByLabelText('名称'), '测试服务商');
    await fireEvent.changeText(
      view.getByLabelText('Base URL'),
      'https://api.example.com/v1',
    );
    expect(view.getByLabelText('名称').props.value).toBe('测试服务商');

    // 输入不会引发无限更新：状态稳定后 Provider 列表仍为空。
    expect(useProviderStore.getState().providers).toHaveLength(0);
  });

  it('新建页保存：创建 Provider 后跳转到编辑页', async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );
    await fireEvent.changeText(view.getByLabelText('名称'), '新服务商');
    await fireEvent.changeText(
      view.getByLabelText('Base URL'),
      'https://api.example.com/v1',
    );
    await fireEvent.changeText(
      view.getByLabelText('API Key'),
      'sk-test-new-provider',
    );
    await fireEvent.press(view.getByText('保存配置'));

    await waitFor(() => {
      expect(useProviderStore.getState().providers).toHaveLength(1);
    });
    const created = useProviderStore.getState().providers[0];
    expect(created?.name).toBe('新服务商');
    expect(routerMock.replace).toHaveBeenCalledWith(
      `/providers/${created?.id}`,
    );
  });

  it('编辑页（带 id）预填配置且保存不崩溃', async () => {
    const provider = await repository.createProvider({
      name: '已有服务商',
      vendorPreset: 'deepseek',
      baseUrl: 'https://api.deepseek.example',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    await useProviderStore.getState().hydrate();
    setRouteParams({ id: provider.id });

    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(view.getByLabelText('名称').props.value).toBe('已有服务商');
    });
    expect(view.getByLabelText('Base URL').props.value).toBe(
      'https://api.deepseek.example',
    );

    await fireEvent.changeText(view.getByLabelText('名称'), '改名后的服务商');
    await fireEvent.press(view.getByText('保存修改'));

    await waitFor(async () => {
      const updated = await repository.getProvider(provider.id);
      expect(updated?.name).toBe('改名后的服务商');
    });
  });

  it('带预设创建：预填名称/地址，保存后导入预设模型与价格', async () => {
    (globalThis as { __routeParams?: Record<string, string> }).__routeParams = {
      preset: 'deepseek',
    };
    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );

    expect(view.getByLabelText('名称').props.value).toBe('DeepSeek 官方');
    expect(view.getByText(/预设模型（已选 2\/2）/)).toBeTruthy();
    expect(view.getByText('DeepSeek Chat')).toBeTruthy();

    await fireEvent.changeText(
      view.getByLabelText('API Key'),
      'sk-test-deepseek',
    );
    await fireEvent.press(view.getByText('保存配置'));
    await waitFor(() => {
      expect(useProviderStore.getState().providers).toHaveLength(1);
    });
    const created = useProviderStore.getState().providers[0];
    expect(created?.serviceType).toBe('pay_as_you_go');
    expect(created?.presetKey).toBe('deepseek');
    expect(created?.baseUrl).toBe('https://api.deepseek.com');

    await waitFor(() => {
      expect(
        useProviderStore.getState().modelsByProvider[created?.id ?? ''],
      ).toHaveLength(2);
    });
    expect(routerMock.replace).toHaveBeenCalledWith(
      `/providers/${created?.id}`,
    );
  });

  it('手动添加模型：仅填 Model ID 即可保存，显示名称默认同 Model ID', async () => {
    const provider = await repository.createProvider({
      name: '自定义 OpenAI',
      vendorPreset: 'openai',
      baseUrl: 'https://api.example.com/v1',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    await useProviderStore.getState().hydrate();
    setRouteParams({ id: provider.id });

    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(view.getByText('＋ 添加模型')).toBeTruthy();
    });
    // 页面上不再有同步元数据或拉取模型列表按钮
    expect(view.queryByText('同步模型元数据')).toBeNull();
    expect(view.queryByText('获取模型列表（真实请求）')).toBeNull();

    await fireEvent.press(view.getByText('＋ 添加模型'));
    await fireEvent.changeText(view.getByLabelText('Model ID'), 'gpt-4o-mini');
    await fireEvent.press(view.getByText('保存模型'));

    await waitFor(() => {
      const models = useProviderStore.getState().modelsByProvider[provider.id];
      expect(models).toHaveLength(1);
      expect(models?.[0]?.apiModelId).toBe('gpt-4o-mini');
      expect(models?.[0]?.displayName).toBe('gpt-4o-mini');
    });
  });

  it('API Key 通过 SecureStore 保存，不进入 Provider 列表状态', async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProviderEditScreen />
      </SafeAreaProvider>,
    );
    await fireEvent.changeText(view.getByLabelText('名称'), '带密钥的服务商');
    await fireEvent.changeText(
      view.getByLabelText('Base URL'),
      'https://api.example.com/v1',
    );
    await fireEvent.changeText(
      view.getByLabelText('API Key'),
      'sk-test-editpage012345',
    );
    await fireEvent.press(view.getByText('保存配置'));

    await waitFor(() => {
      expect(useProviderStore.getState().providers).toHaveLength(1);
    });
    const created = useProviderStore.getState().providers[0];
    expect(created).toBeDefined();
    const storedKey = keyBackend.get(`jarvisai.apikey.${created?.id}`);
    expect(storedKey).toBe('sk-test-editpage012345');

    // 密钥不得进入 Provider 状态（包括列表与 keyStatus 展示）。
    const serialized = JSON.stringify(useProviderStore.getState().providers);
    expect(serialized).not.toContain('sk-test-editpage012345');
    expect(
      useProviderStore.getState().keyStatus[created?.id ?? ''],
    ).toEqual({ saved: true, maskedTail: '•••• 2345' });
  });
});
