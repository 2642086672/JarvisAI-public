import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { MessageBubble } from '@/components/chat/MessageBubble';
import type { ChatMessage } from '@/types/chat';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

const base: ChatMessage = {
  id: 'msg_1',
  conversationId: 'conv_1',
  role: 'assistant',
  content: '生成失败：网络连接失败',
  status: 'error',
  isMock: false,
  errorCode: 'network',
  createdAt: 1,
  updatedAt: 2,
};

afterEach(() => {
  cleanup();
});

describe('消息气泡错误重试（T1.7）', () => {
  it('error 状态显示重试并回调', async () => {
    const onRetry = jest.fn();
    const view = await render(
      <MessageBubble message={base} onLongPress={() => undefined} onRetry={onRetry} />,
    );
    await fireEvent.press(view.getByLabelText('重试生成'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('done 状态不显示重试；无 onRetry 时不渲染', async () => {
    const done = await render(
      <MessageBubble
        message={{ ...base, status: 'done', content: '正常回复' }}
        onLongPress={() => undefined}
        onRetry={() => undefined}
      />,
    );
    expect(done.queryByLabelText('重试生成')).toBeNull();
    cleanup();

    const withoutHandler = await render(
      <MessageBubble message={base} onLongPress={() => undefined} />,
    );
    expect(withoutHandler.queryByLabelText('重试生成')).toBeNull();
  });
});
