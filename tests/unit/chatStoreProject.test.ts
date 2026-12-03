import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { waitFor } from '@testing-library/react-native';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { setJmeRuntime, type JmeRuntime } from '@/services/jme/jmeProvider';
import { DEFAULT_JME_SETTINGS, type JmeAutoRememberReceipt } from '@/types/jme';
import { createFakeChatEngine } from './helpers/fakeChatEngine';

/**
 * MCE-01B：会话项目绑定 + projectId 透传 + 待审候选提示。
 *
 * 关注点：
 * - 绑定 / 切换 / 解绑的 action 语义（空字符串 = 解绑）；
 * - 发送时 projectId 透传到引擎与 auto-remember；
 * - PENDING_REVIEW 只表示「已捕获待审」，不得显示成已保存；
 * - 422 / 网络异常静默降级，不阻塞聊天、不产生候选提示。
 */

function makeRuntime(autoRemember: JmeRuntime['client']['autoRemember']): JmeRuntime {
  return {
    client: { autoRemember } as unknown as JmeRuntime['client'],
    tokenStore: {
      readJmeToken: async () => 'test-token',
    } as JmeRuntime['tokenStore'],
    retrieval: {} as JmeRuntime['retrieval'],
    extraction: { schedule: jest.fn() } as unknown as JmeRuntime['extraction'],
    getSettings: async () => ({ ...DEFAULT_JME_SETTINGS, enabled: true }),
  };
}

function receipt(
  status: JmeAutoRememberReceipt['status'],
  overrides: Partial<JmeAutoRememberReceipt> = {},
): JmeAutoRememberReceipt {
  return {
    status,
    code: status === 'PENDING_REVIEW' ? 'candidate_pending_review' : 'auto_saved',
    message: '测试回执',
    candidate_id: null,
    memory_id: null,
    content: null,
    memory_type: null,
    sensitive_categories: [],
    merged_ids: [],
    error_type: null,
    ...overrides,
  };
}

async function waitForGenerationToFinish(): Promise<void> {
  await waitFor(
    () => {
      expect(useChatStore.getState().isGenerating).toBe(false);
    },
    { interval: 20, timeout: 5000 },
  );
}

describe('chatStore 会话项目绑定（MCE-01B）', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    useChatStore.getState().reset();
    // 默认：后端判定无记忆意图，不产生任何回执副作用。
    setJmeRuntime(
      makeRuntime(jest.fn(async () => receipt('NO_INTENT'))),
    );
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
    setJmeRuntime(null);
  });

  it('绑定项目并写入会话模型', () => {
    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });

    const conversation = useChatStore
      .getState()
      .conversations.find((item) => item.id === id);
    expect(conversation?.projectId).toBe('proj-1');
    expect(conversation?.projectName).toBe('Jarvis AI');
  });

  it('切换项目会覆盖旧绑定', () => {
    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-2',
      projectName: 'MCE',
    });

    const conversation = useChatStore
      .getState()
      .conversations.find((item) => item.id === id);
    expect(conversation?.projectId).toBe('proj-2');
    expect(conversation?.projectName).toBe('MCE');
  });

  it('空字符串视为解绑，clearConversationProject 切回通用模式', () => {
    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });

    useChatStore.getState().setConversationProject(id, { projectId: '   ' });
    expect(
      useChatStore.getState().conversations.find((item) => item.id === id)
        ?.projectId,
    ).toBeNull();

    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-2',
      projectName: 'MCE',
    });
    useChatStore.getState().clearConversationProject(id);
    const conversation = useChatStore
      .getState()
      .conversations.find((item) => item.id === id);
    expect(conversation?.projectId).toBeNull();
    expect(conversation?.projectName).toBeNull();
  });

  it('发送消息时把当前会话的 projectId 透传给引擎', async () => {
    const engine = createFakeChatEngine();
    const run = jest.spyOn(engine, 'run');
    setChatEngine(engine);

    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });

    const result = await useChatStore.getState().sendMessage('项目进展如何');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();

    expect(run.mock.calls[0]?.[0].projectId).toBe('proj-1');
  });

  it('未绑定项目时透传 null，保持通用模式', async () => {
    const engine = createFakeChatEngine();
    const run = jest.spyOn(engine, 'run');
    setChatEngine(engine);

    await useChatStore.getState().sendMessage('通用模式的问题');
    await waitForGenerationToFinish();

    expect(run.mock.calls[0]?.[0].projectId).toBeNull();
  });

  it('带 projectId 触发 capture，并只创建待审候选提示', async () => {
    const autoRemember = jest.fn(
      async (_token: string, _input: { projectId?: string | null }) =>
        receipt('PENDING_REVIEW', { candidate_id: 'candidate-1' }),
    );
    setJmeRuntime(makeRuntime(autoRemember));

    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });

    const result = await useChatStore
      .getState()
      .sendMessage('我们的部署流水线改成 GitHub Actions 了');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    await waitFor(() => {
      expect(autoRemember).toHaveBeenCalledTimes(1);
    });

    const call = autoRemember.mock.calls[0]?.[1] as { projectId?: string | null };
    expect(call.projectId).toBe('proj-1');

    const state = useChatStore.getState();
    const assistant = (state.messagesByConversation[id] ?? []).find(
      (item) => item.role === 'assistant',
    );
    expect(assistant).toBeDefined();
    // 待审提示：明确写「候选」，绝不写成已保存。
    expect(state.captureNotice?.conversationId).toBe(id);
    expect(state.captureNotice?.count).toBe(1);
    expect(state.captureNotice?.projectId).toBe('proj-1');
    expect(state.memoryNotes[assistant?.id ?? '']).toBe('已捕获待审核');
  });

  it('422 / 网络异常静默降级：聊天完成、无候选提示', async () => {
    const autoRemember = jest.fn(async () => {
      throw Object.assign(new Error('422 Unprocessable Entity'), {
        name: 'JmeHttpError',
      });
    });
    setJmeRuntime(makeRuntime(autoRemember));

    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-422',
      projectName: '坏项目',
    });

    const result = await useChatStore.getState().sendMessage('这条会触发 422');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    await waitFor(() => {
      expect(autoRemember).toHaveBeenCalledTimes(1);
    });

    const state = useChatStore.getState();
    expect(state.captureNotice).toBeNull();
    expect(state.lastChatError).toBeNull();
  });

  it('删除会话后其候选提示一并失效，避免串味', async () => {
    const id = useChatStore.getState().createConversation();
    useChatStore.getState().setConversationProject(id, {
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });
    useChatStore.setState({
      captureNotice: {
        conversationId: id,
        count: 1,
        projectId: 'proj-1',
        projectName: 'Jarvis AI',
      },
    });

    useChatStore.getState().deleteConversation(id);
    expect(useChatStore.getState().captureNotice).toBeNull();
  });

  it('clearCaptureNotice 关闭提示条', () => {
    useChatStore.setState({
      captureNotice: {
        conversationId: 'conv_1',
        count: 2,
        projectId: null,
        projectName: null,
      },
    });
    useChatStore.getState().clearCaptureNotice();
    expect(useChatStore.getState().captureNotice).toBeNull();
  });
});
