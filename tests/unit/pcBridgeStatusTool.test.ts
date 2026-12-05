import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createDefaultToolRegistry } from '@/services/tools/defaultRegistry';
import {
  createPcBridgeStatusTool,
  PC_BRIDGE_STATUS_TOOL_NAME,
  resolvePcBridgeConnection,
} from '@/services/tools/pcBridgeStatusTool';
import {
  PcBridgeTokenStore,
  setPcBridgeTokenStore,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';
import type { ProviderRepository } from '@/services/repositories/contracts';
import { ToolExecutionError, toolLabelFor, type ToolExecutionContext } from '@/types/tools';

const BASE = 'http://192.168.1.10:8788';
const TOKEN = 'status-token-SECRET-7777';
const CONTEXT = { signal: new AbortController().signal, timeoutMs: 8000 } as ToolExecutionContext;

class MemoryBackend implements SecureKeyValueStore {
  readonly storage = new Map<string, string>();
  async getItemAsync(key: string) {
    return this.storage.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string) {
    this.storage.set(key, value);
  }
  async deleteItemAsync(key: string) {
    this.storage.delete(key);
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const SECRET_PROMPT = 'do-not-leak-this-prompt';

function okFetch() {
  return jest.fn(async (url: string) => {
    if (url.endsWith('/api/v1/bridge/workspaces')) {
      return jsonResponse(200, {
        workspaces: [{ id: 'ws1', name: 'JarvisAI', branch: 'main', dirty_count: 4 }],
      });
    }
    if (url.endsWith('/api/v1/bridge/runs')) {
      return jsonResponse(200, {
        runs: [
          {
            id: 'run1',
            workspace_id: 'ws1',
            status: 'running',
            prompt: SECRET_PROMPT,
            events: [{ type: 'text', text: 'log line' }],
          },
        ],
      });
    }
    return jsonResponse(404, {});
  });
}

describe('pc_bridge_status 只读工具', () => {
  afterEach(() => {
    setPcBridgeTokenStore(null);
  });

  it('only issues GET requests to /workspaces and /runs', async () => {
    const fetchImpl = okFetch();
    const tool = createPcBridgeStatusTool({ baseUrl: BASE, token: TOKEN, fetchImpl });

    await tool.execute({}, CONTEXT);

    const methods = fetchImpl.mock.calls.map(
      (call) => ((call as unknown[])[1] as RequestInit | undefined)?.method,
    );
    const urls = fetchImpl.mock.calls.map((call) => (call as unknown[])[0]);
    expect(methods).toEqual(['GET', 'GET']);
    expect(urls).toEqual([
      `${BASE}/api/v1/bridge/workspaces`,
      `${BASE}/api/v1/bridge/runs`,
    ]);
  });

  it('returns a trimmed, untrusted-wrapped summary without prompts, logs or the token', async () => {
    const tool = createPcBridgeStatusTool({ baseUrl: BASE, token: TOKEN, fetchImpl: okFetch() });

    const result = await tool.execute({}, CONTEXT);

    expect(result.content.startsWith('<pc-bridge-status>')).toBe(true);
    expect(result.content).toContain('JarvisAI');
    expect(result.content).toContain('未提交文件 4');
    expect(result.content).toContain('run1');
    expect(result.content).not.toContain(SECRET_PROMPT);
    expect(result.content).not.toContain('log line');
    expect(result.content).not.toContain(TOKEN);
  });

  it('exposes no parameters and no write capability', () => {
    const tool = createPcBridgeStatusTool({ baseUrl: BASE, token: TOKEN });
    expect(tool.name).toBe(PC_BRIDGE_STATUS_TOOL_NAME);
    expect(tool.parameters.properties).toEqual({});
    expect(tool.parameters.additionalProperties).toBe(false);
  });

  it('surfaces upstream failures as ToolExecutionError without the token', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(401, {}));
    const tool = createPcBridgeStatusTool({ baseUrl: BASE, token: TOKEN, fetchImpl });

    const error = await tool.execute({}, CONTEXT).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ToolExecutionError);
    expect((error as ToolExecutionError).code).toBe('upstream_error');
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it('is registered only when both address and token are configured', () => {
    const repo = {} as ProviderRepository;
    const keyStore = {} as never;

    const without = createDefaultToolRegistry({ providerRepo: repo, keyStore });
    expect(without.has(PC_BRIDGE_STATUS_TOOL_NAME)).toBe(false);

    const withBridge = createDefaultToolRegistry({
      providerRepo: repo,
      keyStore,
      pcBridge: { baseUrl: BASE, token: TOKEN },
    });
    expect(withBridge.has(PC_BRIDGE_STATUS_TOOL_NAME)).toBe(true);
    expect(withBridge.list().map((tool) => tool.name).sort()).toEqual(
      ['pc_bridge_status', 'web_fetch', 'web_search'],
    );
  });

  it('resolves a connection only when config and token both exist', async () => {
    setPcBridgeTokenStore(new PcBridgeTokenStore(new MemoryBackend()));

    const empty = { getPcBridgeConfig: async () => null } as unknown as ProviderRepository;
    expect(await resolvePcBridgeConnection(empty)).toBeNull();

    const configOnly = {
      getPcBridgeConfig: async () => ({ baseUrl: BASE }),
    } as unknown as ProviderRepository;
    expect(await resolvePcBridgeConnection(configOnly)).toBeNull();

    const store = new PcBridgeTokenStore(new MemoryBackend());
    await store.savePcBridgeToken(TOKEN);
    setPcBridgeTokenStore(store);
    expect(await resolvePcBridgeConnection(configOnly)).toEqual({ baseUrl: BASE, token: TOKEN });
  });

  it('maps pc_bridge_status to a human-readable Chinese label', () => {
    expect(toolLabelFor(PC_BRIDGE_STATUS_TOOL_NAME)).toBe('读取电脑状态');
  });
});
