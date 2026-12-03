import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { waitFor } from '@testing-library/react-native';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import type { ChatMessage } from '@/types/chat';
import {
  createFakeChatEngine,
  FAKE_REPLY_TEXT,
} from './helpers/fakeChatEngine';

async function waitForGenerationToFinish(): Promise<void> {
  await waitFor(
    () => {
      expect(useChatStore.getState().isGenerating).toBe(false);
    },
    { interval: 20, timeout: 5000 },
  );
}

function messagesOf(conversationId: string): readonly ChatMessage[] {
  return useChatStore.getState().messagesByConversation[conversationId] ?? [];
}

describe('chatStore', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    useChatStore.getState().reset();
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
  });

  it('creates a conversation and reuses an empty current conversation', () => {
    const conversationId = useChatStore.getState().createConversation();

    expect(useChatStore.getState().currentConversationId).toBe(conversationId);
    expect(useChatStore.getState().conversations).toHaveLength(1);

    const reusedId = useChatStore.getState().createConversation();
    expect(reusedId).toBe(conversationId);
    expect(useChatStore.getState().conversations).toHaveLength(1);
  });

  it('思考强度默认 default，可切换且 reset 后回到默认', () => {
    expect(useChatStore.getState().reasoningEffort).toBe('default');

    useChatStore.getState().setReasoningEffort('high');
    expect(useChatStore.getState().reasoningEffort).toBe('high');

    useChatStore.getState().setReasoningEffort('medium');
    expect(useChatStore.getState().reasoningEffort).toBe('medium');

    useChatStore.getState().reset();
    expect(useChatStore.getState().reasoningEffort).toBe('default');
  });

  it('sendMessage / regenerateMessage 把当前思考强度传给引擎', async () => {
    const engine = createFakeChatEngine();
    setChatEngine(engine);

    useChatStore.getState().setReasoningEffort('low');
    const result = await useChatStore.getState().sendMessage('第一轮');
    expect(result.ok).toBe(true);
    await waitFor(() => {
      expect(engine.lastReasoningEffort).toBe('low');
    });
    await waitForGenerationToFinish();
    if (!result.ok) {
      return;
    }

    const assistant = messagesOf(result.conversationId)[1];
    expect(assistant).toBeDefined();
    if (assistant === undefined) {
      return;
    }

    useChatStore.getState().setReasoningEffort('high');
    expect(useChatStore.getState().regenerateMessage(assistant.id)).toBe(true);
    await waitFor(() => {
      expect(engine.lastReasoningEffort).toBe('high');
    });
    await waitForGenerationToFinish();
  });

  it('switches and deletes conversations without losing other messages', async () => {
    const firstResult = await useChatStore
      .getState()
      .sendMessage('帮我整理今天的工作计划');
    expect(firstResult.ok).toBe(true);
    const firstId = firstResult.ok ? firstResult.conversationId : '';
    await waitForGenerationToFinish();

    const secondId = useChatStore.getState().createConversation();
    expect(useChatStore.getState().currentConversationId).toBe(secondId);
    expect(useChatStore.getState().conversations).toHaveLength(2);

    expect(useChatStore.getState().selectConversation(firstId)).toBe(true);
    expect(useChatStore.getState().currentConversationId).toBe(firstId);
    expect(messagesOf(firstId)).toHaveLength(2);

    useChatStore.getState().deleteConversation(firstId);
    expect(useChatStore.getState().currentConversationId).toBe(secondId);
    expect(messagesOf(firstId)).toHaveLength(0);
    expect(useChatStore.getState().conversations).toHaveLength(1);

    useChatStore.getState().deleteConversation(secondId);
    expect(useChatStore.getState().currentConversationId).toBeNull();
    expect(useChatStore.getState().conversations).toHaveLength(0);
  });

  it('sends a user message, blocks duplicates, and generates a real reply', async () => {
    const result = await useChatStore
      .getState()
      .sendMessage('  帮我整理今天的工作计划  ');

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    const state = useChatStore.getState();
    const messages = messagesOf(result.conversationId);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('user');
    expect(messages[0]?.content).toBe('帮我整理今天的工作计划');
    expect(messages[1]?.role).toBe('assistant');
    expect(messages[1]?.isMock).toBe(false);
    expect(messages[1]?.status).toBe('streaming');
    expect(state.isGenerating).toBe(true);
    expect(state.conversations[0]?.title).toBe('帮我整理今天的工作计划');

    const duplicate = await useChatStore.getState().sendMessage('第二条消息');
    expect(duplicate).toEqual({ ok: false, reason: 'busy' });

    await waitForGenerationToFinish();
    const completed = messagesOf(result.conversationId);
    expect(completed[1]?.status).toBe('done');
    expect(completed[1]?.content).toBe(FAKE_REPLY_TEXT);
  });

  it('rejects empty messages without creating a conversation', async () => {
    const result = await useChatStore.getState().sendMessage('   \n  ');

    expect(result).toEqual({ ok: false, reason: 'empty' });
    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(useChatStore.getState().isGenerating).toBe(false);
  });

  it('streams the engine content into the assistant message', async () => {
    const result = await useChatStore
      .getState()
      .sendMessage('帮我分析一份工作报告');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    await waitForGenerationToFinish();
    const assistant = messagesOf(result.conversationId)[1];
    expect(assistant?.status).toBe('done');
    expect(assistant?.content).toBe(FAKE_REPLY_TEXT);
    expect(assistant?.errorCode).toBeNull();
  });

  it('stops generation and keeps the streamed content', async () => {
    const result = await useChatStore.getState().sendMessage('测试停止生成');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(useChatStore.getState().isGenerating).toBe(true);
    useChatStore.getState().stopGeneration();

    const stopped = messagesOf(result.conversationId)[1];
    expect(stopped?.status).toBe('stopped');
    expect(useChatStore.getState().isGenerating).toBe(false);

    await new Promise<void>((resolve) => setTimeout(resolve, 220));
    const afterWait = messagesOf(result.conversationId)[1];
    expect(afterWait?.status).toBe('stopped');
    expect(afterWait?.content).toBe(stopped?.content ?? '');
  });

  it('regenerates an assistant reply using only the earlier context', async () => {
    const first = await useChatStore
      .getState()
      .sendMessage('帮我整理今天的工作计划');
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    await waitForGenerationToFinish();
    const firstAssistant = messagesOf(first.conversationId)[1];
    expect(firstAssistant).toBeDefined();
    if (firstAssistant === undefined) {
      return;
    }

    const second = await useChatStore.getState().sendMessage('帮我解决一个技术问题');
    expect(second.ok).toBe(true);
    await waitForGenerationToFinish();
    expect(messagesOf(first.conversationId)).toHaveLength(4);

    const regenerated = useChatStore
      .getState()
      .regenerateMessage(firstAssistant.id);
    expect(regenerated).toBe(true);
    expect(messagesOf(first.conversationId)).toHaveLength(2);
    expect(useChatStore.getState().isGenerating).toBe(true);

    await waitForGenerationToFinish();
    const messages = messagesOf(first.conversationId);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.content).toBe('帮我整理今天的工作计划');
    expect(messages[1]?.id).not.toBe(firstAssistant.id);
    expect(messages[1]?.content).toBe(FAKE_REPLY_TEXT);
  });

  it('deletes messages and resets the title when no user message remains', async () => {
    const result = await useChatStore.getState().sendMessage('帮我总结一段文字');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForGenerationToFinish();

    const messages = messagesOf(result.conversationId);
    const assistant = messages[1];
    expect(assistant).toBeDefined();
    if (assistant === undefined) {
      return;
    }

    useChatStore.getState().deleteMessage(assistant.id);
    expect(messagesOf(result.conversationId)).toHaveLength(1);
    expect(messagesOf(result.conversationId)[0]?.role).toBe('user');

    const user = messagesOf(result.conversationId)[0];
    expect(user).toBeDefined();
    if (user === undefined) {
      return;
    }

    useChatStore.getState().deleteMessage(user.id);
    expect(messagesOf(result.conversationId)).toHaveLength(0);
    expect(
      useChatStore.getState().conversations[0]?.title,
    ).toBe('新对话');
  });
});
