import { describe, expect, it } from '@jest/globals';
import {
  buildChatContext,
  estimateTokens,
} from '@/services/ai/contextBuilder';
import type { ChatMessage } from '@/types/chat';

function message(
  id: string,
  role: 'user' | 'assistant',
  content: string,
  status: ChatMessage['status'] = 'done',
): ChatMessage {
  return {
    id,
    conversationId: 'conv_1',
    role,
    content,
    status,
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('上下文构建', () => {
  it('system prompt 在最前，角色顺序保持历史顺序', () => {
    const result = buildChatContext({
      systemPrompt: '你是 Jarvis。',
      history: [
        message('m1', 'user', '你好'),
        message('m2', 'assistant', '你好，有什么可以帮你？'),
        message('m3', 'user', '讲个笑话'),
      ],
      contextWindowTokens: 8192,
      maxOutputTokens: 1024,
    });
    expect(result.messages[0]).toEqual({ role: 'system', content: '你是 Jarvis。' });
    expect(result.messages.slice(1).map((item) => item.role)).toEqual([
      'user',
      'assistant',
      'user',
    ]);
    expect(result.includedMessages).toBe(3);
    expect(result.droppedMessages).toBe(0);
  });

  it('跳过空内容与仍在流式的 assistant 占位', () => {
    const result = buildChatContext({
      systemPrompt: null,
      history: [
        message('m1', 'user', '问题'),
        message('m2', 'assistant', '', 'streaming'),
        message('m3', 'assistant', '  ', 'done'),
        message('m4', 'assistant', '上一个回复'),
      ],
      contextWindowTokens: 8192,
      maxOutputTokens: 512,
    });
    expect(result.messages).toEqual([
      { role: 'user', content: '问题' },
      { role: 'assistant', content: '上一个回复' },
    ]);
  });

  it('超出上下文预算时从最旧的消息开始丢弃', () => {
    const longText = '长'.repeat(4000); // ≈4400 tokens（保守估算）
    const result = buildChatContext({
      systemPrompt: '系统提示',
      history: [
        message('m1', 'user', longText),
        message('m2', 'assistant', longText),
        message('m3', 'user', '最近的问题'),
      ],
      contextWindowTokens: 8192,
      maxOutputTokens: 2048,
    });
    expect(result.messages[result.messages.length - 1]).toEqual({
      role: 'user',
      content: '最近的问题',
    });
    expect(result.droppedMessages).toBeGreaterThan(0);
  });

  it('至少保留最后一条消息（即使单条超预算）', () => {
    const result = buildChatContext({
      systemPrompt: null,
      history: [message('m1', 'user', '超'.repeat(20_000))],
      contextWindowTokens: 4096,
      maxOutputTokens: 1024,
    });
    expect(result.messages).toHaveLength(1);
  });

  it('估算函数对 CJK 高于等长英文', () => {
    expect(estimateTokens('你好世界')).toBeGreaterThan(
      estimateTokens('abcd'),
    );
    expect(estimateTokens('')).toBe(0);
  });
});
