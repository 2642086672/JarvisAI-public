import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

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
    useLocalSearchParams: () => ({}),
  };
});

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-clipboard', () => ({
  setStringAsync: async () => true,
}));

import { router as mockedRouter } from 'expo-router';
import { migrate } from '@/services/database/migrate';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { setChatRepository } from '@/services/repositories/chatRepositoryProvider';
import { SecureKeyStore, setSecureKeyStore } from '@/services/security/apiKeyStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { useProviderStore } from '@/stores/providerStore';
import { useChatStore } from '@/stores/chatStore';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { createFakeChatEngine } from './helpers/fakeChatEngine';
import { ChatScreen } from '@/features/chat/ChatScreen';

const routerMock = mockedRouter as unknown as { push: jest.Mock };

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

let db: NodeSqlDb;
let providerRepository: SqliteProviderRepository;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  providerRepository = new SqliteProviderRepository(db);
  setProviderRepository(providerRepository);
  setChatRepository(new SqliteChatRepository(db));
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
  setChatEngine(createFakeChatEngine({ chunkDelayMs: 1 }));

  const provider = await providerRepository.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    serviceType: 'pay_as_you_go',
    presetKey: 'deepseek',
  });
  const model = await providerRepository.createModel({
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
  await providerRepository.appendPrice({
    modelId: model.id,
    currency: 'CNY',
    inputPerMtok: 2,
    outputPerMtok: 8,
    cacheHitPerMtok: null,
    effectiveFrom: Date.now(),
    sourceType: 'manual',
    sourceNote: null,
  });

  useProviderStore.getState().resetStoreForTest();
  await useProviderStore.getState().hydrate();
  useChatStore.getState().reset();
  useChatStore.setState({ isHydrated: true });
  routerMock.push.mockClear();
});

afterEach(async () => {
  cleanup();
  setChatEngine(null);
  setProviderRepository(null);
  setChatRepository(null);
  setSecureKeyStore(null);
  useProviderStore.getState().resetStoreForTest();
  useChatStore.getState().reset();
  await db.closeAsync();
});

function renderChat() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <ChatScreen />
    </SafeAreaProvider>,
  );
}

describe('聊天页快捷切换（T1.7）', () => {
  it('点击标题打开会话菜单，可搜索并新建会话', async () => {
    const firstId = useChatStore.getState().createConversation();
    await waitFor(() => {
      expect(useChatStore.getState().conversations).toHaveLength(1);
    });
    useChatStore.setState({ currentConversationId: firstId });

    const view = await renderChat();
    await fireEvent.press(view.getByLabelText('切换会话'));
    await waitFor(() => {
      expect(view.getByText('切换会话')).toBeTruthy();
    });
    expect(view.getByText(/新建会话/)).toBeTruthy();

    await fireEvent.press(view.getByText(/新建会话/));
    await waitFor(() => {
      expect(view.queryByText(/新建会话/)).toBeNull();
    });
    expect(useChatStore.getState().currentConversationId).not.toBeNull();
  });

  it('会话菜单支持按标题/内容模糊搜索', async () => {
    const conversationA = useChatStore.getState().createConversation();
    await waitFor(() => expect(conversationA.length).toBeGreaterThan(0));

    const view = await renderChat();
    await fireEvent.press(view.getByLabelText('切换会话'));
    await waitFor(() => expect(view.getByLabelText('搜索历史会话')).toBeTruthy());

    await fireEvent.changeText(view.getByLabelText('搜索历史会话'), '不存在的会话');
    await waitFor(() => {
      expect(view.getByText('没有匹配的会话')).toBeTruthy();
    });
  });

  it('点击模型胶囊打开既有模型选择页（ModelPickerScreen）', async () => {
    const view = await renderChat();
    // 假引擎的 preflight 返回固定 selection，只验证胶囊接线。
    await waitFor(() => {
      expect(useChatStore.getState().selection).not.toBeNull();
    });

    await fireEvent.press(view.getByLabelText('切换模型'));
    expect(routerMock.push).toHaveBeenCalledWith('/model-picker');
  });
});
