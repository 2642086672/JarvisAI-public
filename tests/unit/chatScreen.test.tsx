import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { WELCOME_SUGGESTIONS } from '@/constants/welcome';
import { setJmeRuntime, type JmeRuntime } from '@/services/jme/jmeProvider';
import {
  createFakeChatEngine,
  FAKE_REPLY_TEXT,
} from './helpers/fakeChatEngine';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    push: jest.fn(),
    replace: jest.fn(),
  },
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('chat screen', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    setJmeRuntime(null);
    useChatStore.getState().reset();
    useChatStore.setState({ isHydrated: true });
  });

  afterEach(() => {
    cleanup();
    setChatEngine(null);
    setJmeRuntime(null);
    useChatStore.getState().reset();
  });

  it('shows the welcome state and sends a real message from a suggestion', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ChatScreen />
      </SafeAreaProvider>,
    );

    // 时间问候按本地时间变化，断言三种之一；不得写死人名或虚构称呼。
    expect(screen.getByText(/^(上午好|下午好|晚上好)，我是 Jarvis。$/)).toBeTruthy();
    expect(screen.getByText('有什么事情需要我协助处理？')).toBeTruthy();
    expect(screen.getByText(WELCOME_SUGGESTIONS[0]!)).toBeTruthy();

    // 真实状态概览：未读取到真实数据时显示「—」，当前未绑定项目为「通用模式」。
    expect(screen.getByTestId('welcome-status-card')).toBeTruthy();
    expect(screen.getByText('JMR 待审')).toBeTruthy();
    expect(screen.getByText('开发预算')).toBeTruthy();
    expect(screen.getByText('当前项目')).toBeTruthy();
    expect(screen.getByText('通用模式')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByText('帮我整理今天的工作计划'));

    await waitFor(() => {
      expect(screen.getByLabelText('发送消息')).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText('发送消息'));

    await waitFor(
      () => {
        expect(useChatStore.getState().isGenerating).toBe(false);
      },
      { interval: 20, timeout: 5000 },
    );

    const state = useChatStore.getState();
    const conversationId = state.currentConversationId;
    expect(conversationId).not.toBeNull();
    if (conversationId !== null) {
      const messages = state.messagesByConversation[conversationId] ?? [];
      expect(messages).toHaveLength(2);
      expect(messages[0]?.content).toBe('帮我整理今天的工作计划');
      expect(messages[1]?.status).toBe('done');
      expect(messages[1]?.content).toBe(FAKE_REPLY_TEXT);
    }

    expect(screen.getByText(new RegExp(FAKE_REPLY_TEXT))).toBeTruthy();
    expect(screen.queryByLabelText('停止生成')).toBeNull();
  });

  it('挂载时不请求项目目录，打开选择面板才按需拉取（P2-10）', async () => {
    const listProjects = jest.fn(async () => ({ data: [], total: 0 }));
    setJmeRuntime({
      client: { listProjects },
      tokenStore: { readJmeToken: async () => 'test-token' },
      retrieval: {},
      extraction: {},
      getSettings: async () => ({ enabled: true }),
    } as unknown as JmeRuntime);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ChatScreen />
      </SafeAreaProvider>,
    );

    expect(listProjects).not.toHaveBeenCalled();

    await userEvent.press(screen.getByTestId('project-scope-bar'));

    expect(listProjects).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('project-manual-input')).toBeTruthy();
  });
});
