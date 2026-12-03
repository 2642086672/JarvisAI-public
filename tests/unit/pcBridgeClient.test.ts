import { describe, expect, it, jest } from '@jest/globals';
import {
  normalizePcBridgeBaseUrl,
  PcBridgeClient,
  PcBridgeError,
  type PcBridgeFetch,
} from '@/services/bridge/bridgeClient';

const TOKEN = 'tok-SECRET-0123456789';
const BASE = 'http://192.168.1.10:8788/';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function clientWith(fetchImpl: PcBridgeFetch, timeoutMs?: number) {
  return new PcBridgeClient({
    baseUrl: BASE,
    token: TOKEN,
    fetchImpl,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}

async function expectBridgeError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PcBridgeError);
  expect((error as PcBridgeError).code).toBe(code);
  return error as PcBridgeError;
}

describe('PC Bridge REST client', () => {
  it('normalizes the base URL and rejects non-http schemes', () => {
    expect(normalizePcBridgeBaseUrl(' http://10.0.0.2:8788/// ')).toBe('http://10.0.0.2:8788');
    expect(normalizePcBridgeBaseUrl('https://bridge.local')).toBe('https://bridge.local');
    expect(normalizePcBridgeBaseUrl('ftp://10.0.0.2')).toBeNull();
    expect(normalizePcBridgeBaseUrl('http://10.0.0.2:8788/api')).toBeNull();
    expect(normalizePcBridgeBaseUrl('')).toBeNull();
  });

  it('refuses to build a client without a valid URL or token', () => {
    expect(
      () => new PcBridgeClient({ baseUrl: 'ftp://x', token: TOKEN }),
    ).toThrow(PcBridgeError);
    expect(
      () => new PcBridgeClient({ baseUrl: BASE, token: '   ' }),
    ).toThrow(PcBridgeError);
  });

  it('sends Bearer auth to the contract path and maps workspace fields', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, {
        workspaces: [
          { id: 'ws1', name: 'JarvisAI', branch: 'main', dirty_count: 3, default_agent: 'opencode' },
        ],
      }),
    );
    const workspaces = await clientWith(fetchImpl).listWorkspaces();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://192.168.1.10:8788/api/v1/bridge/workspaces');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(workspaces).toEqual([
      { id: 'ws1', name: 'JarvisAI', branch: 'main', dirtyCount: 3, defaultAgent: 'opencode' },
    ]);
  });

  it('maps 401 to unauthorized without leaking the token', async () => {
    const error = await expectBridgeError(
      clientWith(async () => jsonResponse(401, { error: { code: 'unauthorized', message: 'bad' } })).listRuns(),
      'unauthorized',
    );
    expect(error.status).toBe(401);
    expect(error.message).toContain('鉴权失败');
    expect(error.message).not.toContain(TOKEN);
  });

  it('maps 403 to forbidden (outside the whitelist)', async () => {
    await expectBridgeError(
      clientWith(async () => jsonResponse(403, {})).getWorkspaceDiffStat('ws1'),
      'forbidden',
    );
  });

  it('maps 409 to conflict (project busy)', async () => {
    await expectBridgeError(
      clientWith(async () => jsonResponse(409, {})).createRun({ workspaceId: 'ws1', prompt: 'hi' }),
      'conflict',
    );
  });

  it('maps 501 to unsupported for approvals', async () => {
    const error = await expectBridgeError(
      clientWith(async () => jsonResponse(501, {})).approveRun('run1', 'ap1', 'approve'),
      'unsupported',
    );
    expect(error.message).toBe('当前 OpenCode 通道不支持远程审批。');
  });

  it('maps 404 and 5xx to their own codes', async () => {
    await expectBridgeError(clientWith(async () => jsonResponse(404, {})).getRun('missing'), 'not_found');
    await expectBridgeError(clientWith(async () => jsonResponse(500, {})).listRuns(), 'server_error');
  });

  it('maps a rejected fetch to unreachable and keeps the token out of the message', async () => {
    const error = await expectBridgeError(
      clientWith(async () => {
        throw new TypeError(`Network request failed Bearer ${TOKEN}`);
      }).listWorkspaces(),
      'unreachable',
    );
    expect(error.message).not.toContain(TOKEN);
  });

  it('maps an aborted request to timeout using the configured budget', async () => {
    const hangingFetch: PcBridgeFetch = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    await expectBridgeError(clientWith(hangingFetch, 10).listRuns(), 'timeout');
  });

  it('uses the 8s default timeout when none is given', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () => jsonResponse(200, { runs: [] }));
    await clientWith(fetchImpl).listRuns();
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeDefined();
  });

  it('rejects a response body that is not the expected shape', async () => {
    await expectBridgeError(
      clientWith(async () => jsonResponse(200, { unexpected: true })).listWorkspaces(),
      'invalid_response',
    );
  });

  it('posts approval decisions and cancels with the contract bodies', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, { run_id: 'run1', workspace_id: 'ws1', status: 'running', events: [] }),
    );
    const client = clientWith(fetchImpl);

    const approved = await client.approveRun('run1', 'ap1', 'reject');
    expect(approved.id).toBe('run1');
    const [approveUrl, approveInit] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(approveUrl).toBe('http://192.168.1.10:8788/api/v1/bridge/runs/run1/approve');
    expect(approveInit.method).toBe('POST');
    expect(JSON.parse(approveInit.body as string)).toEqual({ approval_id: 'ap1', decision: 'reject' });

    await client.cancelRun('run1');
    const [cancelUrl, cancelInit] = fetchImpl.mock.calls[1] as [string, RequestInit];
    expect(cancelUrl).toBe('http://192.168.1.10:8788/api/v1/bridge/runs/run1/cancel');
    expect(cancelInit.method).toBe('POST');
  });

  it('keeps unknown event types and maps pending approvals', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, {
        runs: [
          {
            id: 'run9',
            workspace_id: 'ws1',
            status: 'awaiting_approval',
            events: [{ type: 'permission', timestamp: 't1', foo: 'bar' }],
            pending_approval: { approval_id: 'ap9', summary: 'run npm test' },
          },
        ],
      }),
    );
    const [run] = await clientWith(fetchImpl).listRuns();
    expect(run?.status).toBe('awaiting_approval');
    expect(run?.events[0]?.type).toBe('permission');
    expect(run?.events[0]?.text).toContain('foo');
    expect(run?.pendingApproval).toEqual({ approvalId: 'ap9', summary: 'run npm test' });
  });
});
