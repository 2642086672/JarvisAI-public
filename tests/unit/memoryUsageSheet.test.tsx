import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { MemoryUsageSheet } from '@/components/chat/MemoryUsageSheet';
import { ChatList } from '@/components/chat/ChatList';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { useChatStore, type ChatMemoryUsageRecord } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { createFakeChatEngine } from './helpers/fakeChatEngine';
import type { ChatMessage } from '@/types/chat';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

/**
 * JME-MEMORY-CONTEXT-01：记忆来源展示（收进元信息行）。
 *
 * 聊天流里只允许出现「· 记忆 N」；完整内容放在底部面板。没有注入记忆时
 * 不显示任何痕迹，避免把“没检索到”伪装成“用过了”。
 */

const usage: ChatMemoryUsageRecord = {
  items: [
    {
      memoryId: 'm1',
      memoryType: 'PROFILE',
      content: '用户喜欢喝手冲咖啡',
      relevance: 0.92,
      updatedAt: '2026-11-01T00:00:00Z',
      source: 'user_memory',
    },
  ],
  tokens: 48,
  dropped: 0,
  truncated: false,
};

const message: ChatMessage = {
  id: 'msg_a1',
  conversationId: 'conv_1',
  role: 'assistant',
  content: '手冲咖啡比较适合你。',
  status: 'done',
  isMock: false,
  createdAt: 1,
  updatedAt: 2,
};

afterEach(() => {
  cleanup();
});

describe('MessageBubble 记忆条数', () => {
  it('有记忆时只在元信息行显示条数，不展开正文', async () => {
    await render(
      <MessageBubble
        memoryCount={1}
        message={message}
        onLongPress={() => undefined}
        onOpenMemory={() => undefined}
      />,
    );
    expect(screen.getByText('· 记忆 1')).toBeTruthy();
    expect(screen.queryByText('用户喜欢喝手冲咖啡')).toBeNull();
  });

  it('没有记忆时不显示任何记忆痕迹', async () => {
    await render(
      <MessageBubble message={message} onLongPress={() => undefined} />,
    );
    expect(screen.queryByText(/记忆/)).toBeNull();
  });

  it('条数为 0 时也不显示', async () => {
    await render(
      <MessageBubble
        memoryCount={0}
        message={message}
        onLongPress={() => undefined}
      />,
    );
    expect(screen.queryByText(/记忆 0/)).toBeNull();
  });

  it('点击条数调用打开详情回调', async () => {
    const onOpenMemory = jest.fn();
    await render(
      <MessageBubble
        memoryCount={2}
        message={message}
        onLongPress={() => undefined}
        onOpenMemory={onOpenMemory}
      />,
    );
    await fireEvent.press(screen.getByLabelText('使用了 2 条记忆，查看详情'));
    expect(onOpenMemory).toHaveBeenCalledTimes(1);
  });

  it('用户消息从不显示记忆条数', async () => {
    await render(
      <MessageBubble
        memoryCount={3}
        message={{ ...message, role: 'user', content: '我喜欢喝什么咖啡' }}
        onLongPress={() => undefined}
      />,
    );
    expect(screen.queryByText(/记忆 3/)).toBeNull();
  });
});

describe('MemoryUsageSheet', () => {
  it('关闭状态不渲染内容', async () => {
    await render(
      <MemoryUsageSheet onClose={() => undefined} usage={null} />,
    );
    expect(screen.queryByText('用户喜欢喝手冲咖啡')).toBeNull();
  });

  it('打开后显示原始记忆、类型、相关度与“不是指令”的说明', async () => {
    await render(
      <MemoryUsageSheet onClose={() => undefined} usage={usage} />,
    );
    expect(screen.getByText('使用了 1 条记忆')).toBeTruthy();
    expect(screen.getByText('用户喜欢喝手冲咖啡')).toBeTruthy();
    expect(screen.getByText(/用户事实/)).toBeTruthy();
    expect(screen.getByText(/相关度 92%/)).toBeTruthy();
    expect(screen.getByText(/不代表已确认事实/)).toBeTruthy();
  });

  it('提供进入记忆管理的入口', async () => {
    const onOpenMemory = jest.fn();
    await render(
      <MemoryUsageSheet
        onClose={() => undefined}
        onOpenMemory={onOpenMemory}
        usage={usage}
      />,
    );
    await fireEvent.press(screen.getByLabelText('查看原始记忆'));
    expect(onOpenMemory).toHaveBeenCalledTimes(1);
  });
});

describe('MemoryUsageSheet project sources（MCE-01A）', () => {
  const projectUsage: ChatMemoryUsageRecord = {
    items: [
      {
        memoryId: 'p-stage',
        memoryType: 'PROJECT',
        content: '处于开发阶段',
        relevance: 0.9,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_stage',
      },
      {
        memoryId: 'p-decision',
        memoryType: 'PROJECT',
        content: '项目使用 SQLite 存储',
        relevance: 0.88,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_decision',
      },
      {
        memoryId: 'p-tentative-decision',
        memoryType: 'PROJECT',
        content: '可能改用 Postgres',
        relevance: 0.8,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_decision_tentative',
      },
      {
        memoryId: 'p-tentative',
        memoryType: 'PROJECT',
        content: '可能增加桌面端',
        relevance: 0.7,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_tentative',
      },
      {
        memoryId: 'p-next',
        memoryType: 'PROJECT',
        content: '补充离线测试',
        relevance: 0.7,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_next_step',
      },
      {
        memoryId: 'p-risk',
        memoryType: 'PROJECT',
        content: '同步延迟',
        relevance: 0.6,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_risk',
      },
      {
        memoryId: 'p-done',
        memoryType: 'PROJECT',
        content: '完成登录页',
        relevance: 0.6,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_completed',
      },
      {
        memoryId: 'p-note',
        memoryType: 'PROJECT',
        content: '团队两人',
        relevance: 0.5,
        updatedAt: '2026-11-01T00:00:00Z',
        source: 'project_note',
      },
    ],
    tokens: 160,
    dropped: 0,
    truncated: false,
  };

  it('渲染项目类别来源标签，而不是原始 source 字符串', async () => {
    await render(
      <MemoryUsageSheet onClose={() => undefined} usage={projectUsage} />,
    );
    expect(screen.getByText(/项目阶段/)).toBeTruthy();
    expect(screen.getByText(/项目决策/)).toBeTruthy();
    expect(screen.getByText(/待确认决策/)).toBeTruthy();
    expect(screen.getByText(/待确认事项/)).toBeTruthy();
    expect(screen.getByText(/下一步/)).toBeTruthy();
    expect(screen.getByText(/项目风险/)).toBeTruthy();
    expect(screen.getByText(/已完成事项/)).toBeTruthy();
    expect(screen.getByText(/项目笔记/)).toBeTruthy();
    expect(screen.getByText(/来源记忆：p-decision/)).toBeTruthy();
    expect(screen.queryByText(/project_stage/)).toBeNull();
  });

  it('不展示已被取代的决策（未注入项不进入面板）', async () => {
    await render(
      <MemoryUsageSheet onClose={() => undefined} usage={projectUsage} />,
    );
    expect(screen.queryByText(/旧方案使用 JSON 文件/)).toBeNull();
    expect(screen.queryByText(/已被取代/)).toBeNull();
  });
});

describe('ChatList memory usage wiring', () => {
  it('把条数入口挂在对应的助手消息上，点击后打开面板', async () => {
    await render(
      <ChatList
        memoryUsage={{ msg_a1: usage }}
        messages={[message]}
        onLongPressMessage={() => undefined}
      />,
    );
    expect(screen.queryByText('用户喜欢喝手冲咖啡')).toBeNull();

    await fireEvent.press(screen.getByLabelText('使用了 1 条记忆，查看详情'));

    expect(screen.getByText('用户喜欢喝手冲咖啡')).toBeTruthy();
  });

  it('没有记录的消息不显示入口', async () => {
    await render(
      <ChatList messages={[message]} onLongPressMessage={() => undefined} />,
    );
    expect(screen.queryByText(/记忆/)).toBeNull();
  });
});

describe('chatStore memory usage', () => {
  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
  });

  it('只在引擎返回真实注入项时记录', async () => {
    const engine = createFakeChatEngine();
    const originalRun = engine.run.bind(engine);
    engine.run = async (input) => {
      const result = await originalRun(input);
      if (result.ok) {
        return {
          ...result,
          memoryUsage: {
            items: [
              {
                memoryId: 'm1',
                memoryType: 'PROFILE',
                content: '用户喜欢喝手冲咖啡',
                summary: null,
                relevance: 0.9,
                updatedAt: '2026-11-01T00:00:00Z',
                source: 'user_memory',
              },
            ],
            tokens: 40,
            dropped: 0,
            truncated: false,
          },
        };
      }
      return result;
    };

    setChatEngine(engine);
    useChatStore.getState().reset();

    await useChatStore.getState().sendMessage('我喜欢喝什么咖啡');
    await waitFor(
      () => {
        expect(useChatStore.getState().isGenerating).toBe(false);
      },
      { interval: 20, timeout: 5000 },
    );

    const state = useChatStore.getState();
    const conversationId = state.currentConversationId ?? '';
    const assistant = (state.messagesByConversation[conversationId] ?? []).find(
      (item) => item.role === 'assistant',
    );
    expect(assistant).toBeDefined();
    expect(state.memoryUsage[assistant?.id ?? '']?.items).toHaveLength(1);
    expect(state.memoryUsage[assistant?.id ?? '']?.tokens).toBe(40);
  });

  it('引擎未返回记忆时不记录任何来源', async () => {
    setChatEngine(createFakeChatEngine());
    useChatStore.getState().reset();

    await useChatStore.getState().sendMessage('今天天气如何');
    await waitFor(
      () => {
        expect(useChatStore.getState().isGenerating).toBe(false);
      },
      { interval: 20, timeout: 5000 },
    );
    expect(Object.keys(useChatStore.getState().memoryUsage)).toHaveLength(0);
  });

  it('删除消息后同时丢弃该消息的记忆来源记录', async () => {
    const engine = createFakeChatEngine();
    const originalRun = engine.run.bind(engine);
    engine.run = async (input) => {
      const result = await originalRun(input);
      if (result.ok) {
        return {
          ...result,
          memoryUsage: {
            items: [
              {
                memoryId: 'm1',
                memoryType: 'PROFILE',
                content: '用户喜欢喝手冲咖啡',
                summary: null,
                relevance: 0.9,
                updatedAt: '2026-11-01T00:00:00Z',
                source: 'user_memory',
              },
            ],
            tokens: 40,
            dropped: 0,
            truncated: false,
          },
        };
      }
      return result;
    };
    setChatEngine(engine);
    useChatStore.getState().reset();

    await useChatStore.getState().sendMessage('我喜欢喝什么咖啡');
    await waitFor(
      () => {
        expect(useChatStore.getState().isGenerating).toBe(false);
      },
      { interval: 20, timeout: 5000 },
    );

    const state = useChatStore.getState();
    const conversationId = state.currentConversationId ?? '';
    const assistant = (state.messagesByConversation[conversationId] ?? []).find(
      (item) => item.role === 'assistant',
    );
    expect(state.memoryUsage[assistant?.id ?? '']).toBeDefined();

    useChatStore.getState().deleteMessage(assistant?.id ?? '');
    expect(useChatStore.getState().memoryUsage[assistant?.id ?? '']).toBeUndefined();
  });
});
