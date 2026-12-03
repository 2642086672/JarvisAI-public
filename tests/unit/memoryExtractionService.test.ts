import { describe, expect, it, jest } from '@jest/globals';
import { MemoryExtractionService } from '@/services/jme/memoryExtractionService';
import { JmeClientError, type JmeClient } from '@/services/jme/jmeClient';
import { DEFAULT_JME_SETTINGS, type JmeSettings } from '@/types/jme';

function settings(overrides: Partial<JmeSettings> = {}): JmeSettings {
  return { ...DEFAULT_JME_SETTINGS, ...overrides };
}

function fakeClient(extract: jest.Mock | JmeClient['extractMemories']): JmeClient {
  return { extractMemories: extract } as unknown as JmeClient;
}

const EXTRACT_RESPONSE = {
  conversation_id: 'conv_1',
  engine: 'local',
  candidates: [],
  counts: { PENDING: 0, APPROVED: 0, REJECTED: 0 },
};

const INPUT = {
  dedupeKey: 'msg_1',
  conversationId: 'conv_1',
  userMessage: '我最近在做哪个项目？请帮我回顾一下进度。',
  assistantMessage: '你正在做 JME 长期记忆项目。',
};

function makeService(options: {
  extract: jest.Mock | JmeClient['extractMemories'];
  token?: string | null;
  settings?: JmeSettings;
}) {
  const extract = options.extract;
  const service = new MemoryExtractionService({
    client: fakeClient(extract),
    getToken: async () => options.token === undefined ? 'token' : options.token,
    getSettings: () => options.settings ?? settings({ enabled: true, autoExtractionEnabled: true }),
  });
  return { service, extract };
}

describe('MemoryExtractionService', () => {
  it('自动提取关闭时不调用 JME', async () => {
    const extract = jest.fn() as unknown as jest.Mock;
    const { service } = makeService({
      extract,
      settings: settings({ enabled: true, autoExtractionEnabled: false }),
    });
    service.schedule(INPUT);
    await service.flush();
    expect(extract).not.toHaveBeenCalled();
  });

  it('JME 未启用时不调用提取接口', async () => {
    const extract = jest.fn() as unknown as jest.Mock;
    const { service } = makeService({
      extract,
      settings: settings({ enabled: false, autoExtractionEnabled: true }),
    });
    service.schedule(INPUT);
    await service.flush();
    expect(extract).not.toHaveBeenCalled();
  });

  it('短消息跳过提取', async () => {
    const extract = jest.fn() as unknown as jest.Mock;
    const { service } = makeService({
      extract,
      settings: settings({ enabled: true, autoExtractionEnabled: true, minExtractLength: 20 }),
    });
    service.schedule({ ...INPUT, userMessage: '你好', dedupeKey: 'short' });
    await service.flush();
    expect(extract).not.toHaveBeenCalled();
  });

  it('缺少 Token 时不调用提取接口', async () => {
    const extract = jest.fn() as unknown as jest.Mock;
    const { service } = makeService({ extract, token: null });
    expect(service.schedule(INPUT)).toBe(true);
    await service.flush();
    expect(extract).not.toHaveBeenCalled();
  });

  it('成功后调用提取接口一次', async () => {
    const extract = jest.fn(async () => EXTRACT_RESPONSE) as unknown as jest.Mock;
    const { service } = makeService({ extract });
    expect(service.schedule(INPUT)).toBe(true);
    await service.flush();
    expect(extract).toHaveBeenCalledTimes(1);
    const payload = (extract.mock.calls[0] as unknown[])[1] as {
      conversationId: string;
      mode: string;
    };
    expect(payload.conversationId).toBe('conv_1');
    expect(payload.mode).toBe('local');
  });

  it('同一消息重复提交只提取一次', async () => {
    const extract = jest.fn(async () => EXTRACT_RESPONSE) as unknown as jest.Mock;
    const { service } = makeService({ extract });
    expect(service.schedule(INPUT)).toBe(true);
    expect(service.schedule(INPUT)).toBe(false);
    await service.flush();
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('不同消息分别提取', async () => {
    const extract = jest.fn(async () => EXTRACT_RESPONSE) as unknown as jest.Mock;
    const { service } = makeService({ extract });
    service.schedule(INPUT);
    service.schedule({ ...INPUT, dedupeKey: 'msg_2' });
    await service.flush();
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('提取失败被吞掉，不影响聊天', async () => {
    const extract = jest.fn(async () => {
      throw new JmeClientError('服务器异常', 'server', 500);
    }) as unknown as jest.Mock;
    const { service } = makeService({ extract });
    expect(service.schedule(INPUT)).toBe(true);
    await expect(service.flush()).resolves.toBeUndefined();
    expect(extract).toHaveBeenCalledTimes(1);
  });
});
