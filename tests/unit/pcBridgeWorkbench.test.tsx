import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PcBridgeWorkbench } from '@/features/bridge/PcBridgeWorkbench';
import { usePcBridgeStore } from '@/stores/bridgeStore';

const BASE = 'http://192.168.1.10:8788';
const TOKEN = 'wb-token-SECRET-999999';

const mockRepo = {
  getPcBridgeConfig: jest.fn(async () => ({ baseUrl: BASE })),
  setPcBridgeConfig: jest.fn(async () => undefined),
};

const mockTokenStore = {
  readPcBridgeToken: jest.fn(async () => TOKEN),
  hasPcBridgeToken: jest.fn(async () => true),
  savePcBridgeToken: jest.fn(async () => undefined),
  deletePcBridgeToken: jest.fn(async () => undefined),
};

jest.mock('@/services/repositories/providerRepositoryProvider', () => ({
  getProviderRepository: () => mockRepo,
  initializeProviderRepository: async () => mockRepo,
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  getPcBridgeTokenStore: async () => mockTokenStore,
}));

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => false },
}));

type Reply = { status: number; body?: unknown };
type Handler = (method: string, path: string, body: Record<string, unknown> | undefined) => Reply;

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const WORKSPACE = { id: 'ws1', name: 'JarvisAI', branch: 'main', dirty_count: 2 };

function runningRun(): Record<string, unknown> {
  return {
    run_id: 'run1',
    workspace_id: 'ws1',
    status: 'running',
    prompt: 'fix tests',
    session_id: 'sess-1',
    events: [{ type: 'step_start', timestamp: 't1', text: 'started' }],
    pending_approval: null,
  };
}

function awaitingRun(): Record<string, unknown> {
  return {
    ...runningRun(),
    status: 'awaiting_approval',
    pending_approval: { approval_id: 'ap1', summary: 'run npm test' },
  };
}

function installFetch(handler: Handler) {
  const mock = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(`${BASE}/api/v1/bridge`, '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
    const reply = handler(method, path, body);
    return jsonResponse(reply.status, reply.body ?? {});
  });
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

function postCalls(mock: ReturnType<typeof installFetch>) {
  return mock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
}

function pressAlertButton(label: string) {
  const alertMock = Alert.alert as unknown as jest.Mock;
  const buttons = alertMock.mock.calls[alertMock.mock.calls.length - 1]?.[2] as
    | { text: string; onPress?: () => void }[]
    | undefined;
  const button = buttons?.find((item) => item.text === label);
  expect(button).toBeDefined();
  button?.onPress?.();
}

async function typeDraft(text: string) {
  await fireEvent.changeText(screen.getByLabelText('续跑指令'), text);
  await waitFor(() =>
    expect(screen.getByTestId('pc-bridge-send').props.accessibilityState?.disabled).toBe(false),
  );
}

const originalFetch = globalThis.fetch;

describe('电脑工作台 页面交互', () => {
  beforeEach(() => {
    usePcBridgeStore.getState().reset();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    usePcBridgeStore.getState().reset();
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('续跑指令发送前必须二次确认，取消则不发起任何 POST', async () => {
    const fetchMock = installFetch((method, path) => {
      if (method === 'GET' && path === '/workspaces') return { status: 200, body: { workspaces: [WORKSPACE] } };
      if (method === 'GET' && path === '/runs') return { status: 200, body: { runs: [] } };
      return { status: 500 };
    });

    render(<PcBridgeWorkbench />);
    await waitFor(() => expect(screen.getByTestId('pc-bridge-project-ws1')).toBeTruthy());

    await typeDraft('run the tests');
    await fireEvent.press(screen.getByTestId('pc-bridge-send'));

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const [title, message] = (Alert.alert as unknown as jest.Mock).mock.calls[0] as [string, string];
    expect(title).toBe('确认发送续跑指令？');
    expect(message).toContain('项目：JarvisAI');
    expect(message).toContain('run the tests');

    // 用户点击「取消」：Alert 的 cancel 按钮没有 onPress，因此不会发请求。
    expect(postCalls(fetchMock)).toHaveLength(0);
  });

  it('确认「发送」后才向 POST /runs 发起续跑，并带上 session_id', async () => {
    const fetchMock = installFetch((method, path) => {
      if (method === 'GET' && path === '/workspaces') return { status: 200, body: { workspaces: [WORKSPACE] } };
      if (method === 'GET' && path === '/runs') return { status: 200, body: { runs: [{ ...runningRun(), status: 'completed' }] } };
      if (method === 'POST' && path === '/runs') return { status: 200, body: { run_id: 'run2', workspace_id: 'ws1', status: 'queued', events: [] } };
      return { status: 500 };
    });

    render(<PcBridgeWorkbench />);
    await waitFor(() => expect(screen.getByTestId('pc-bridge-project-ws1')).toBeTruthy());

    await typeDraft('run the tests');
    await fireEvent.press(screen.getByTestId('pc-bridge-send'));
    expect(postCalls(fetchMock)).toHaveLength(0);

    pressAlertButton('发送');

    await waitFor(() => expect(postCalls(fetchMock)).toHaveLength(1));
    const [url, init] = postCalls(fetchMock)[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/v1/bridge/runs`);
    expect(JSON.parse(init.body as string)).toEqual({
      workspace_id: 'ws1',
      prompt: 'run the tests',
      session_id: 'sess-1',
    });
  });

  it('停止执行需要二次确认，取消不请求，确认后才 POST cancel', async () => {
    const fetchMock = installFetch((method, path) => {
      if (method === 'GET' && path === '/workspaces') return { status: 200, body: { workspaces: [WORKSPACE] } };
      if (method === 'GET' && path === '/runs') return { status: 200, body: { runs: [runningRun()] } };
      if (method === 'POST' && path === '/runs/run1/cancel') return { status: 200, body: { ...runningRun(), status: 'cancelled' } };
      return { status: 500 };
    });

    render(<PcBridgeWorkbench />);
    await waitFor(() => expect(screen.getByTestId('pc-bridge-stop-run1')).toBeTruthy());

    fireEvent.press(screen.getByTestId('pc-bridge-stop-run1'));
    expect(Alert.alert).toHaveBeenCalledWith(
      '确认停止执行？',
      expect.stringContaining('JarvisAI'),
      expect.any(Array),
    );
    expect(postCalls(fetchMock)).toHaveLength(0);

    pressAlertButton('停止执行');
    await waitFor(() => expect(postCalls(fetchMock)).toHaveLength(1));
    expect((postCalls(fetchMock)[0] as [string])[0]).toBe(`${BASE}/api/v1/bridge/runs/run1/cancel`);
  });

  it('待审批状态高亮展示，批准按钮发送 approve 决定', async () => {
    const fetchMock = installFetch((method, path) => {
      if (method === 'GET' && path === '/workspaces') return { status: 200, body: { workspaces: [WORKSPACE] } };
      if (method === 'GET' && path === '/runs') return { status: 200, body: { runs: [awaitingRun()] } };
      if (method === 'POST' && path === '/runs/run1/approve') return { status: 200, body: { ...runningRun(), status: 'running' } };
      return { status: 500 };
    });

    render(<PcBridgeWorkbench />);
    await waitFor(() => expect(screen.getByTestId('pc-bridge-approval-run1')).toBeTruthy());
    expect(screen.getByText('run npm test')).toBeTruthy();

    fireEvent.press(screen.getByTestId('pc-bridge-approve-run1'));

    await waitFor(() => expect(postCalls(fetchMock)).toHaveLength(1));
    const [, init] = postCalls(fetchMock)[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ approval_id: 'ap1', decision: 'approve' });
    await waitFor(() => expect(screen.queryByTestId('pc-bridge-approval-run1')).toBeNull());
  });

  it('远程审批返回 501 时显示「当前 OpenCode 通道不支持远程审批」', async () => {
    installFetch((method, path) => {
      if (method === 'GET' && path === '/workspaces') return { status: 200, body: { workspaces: [WORKSPACE] } };
      if (method === 'GET' && path === '/runs') return { status: 200, body: { runs: [awaitingRun()] } };
      if (method === 'POST' && path === '/runs/run1/approve') return { status: 501, body: { error: { code: 'approval_channel_unsupported' } } };
      return { status: 500 };
    });

    render(<PcBridgeWorkbench />);
    await waitFor(() => expect(screen.getByTestId('pc-bridge-reject-run1')).toBeTruthy());

    fireEvent.press(screen.getByTestId('pc-bridge-reject-run1'));

    expect(await screen.findByText('当前 OpenCode 通道不支持远程审批')).toBeTruthy();
    expect(screen.getByTestId('pc-bridge-approval-run1')).toBeTruthy();
  });
});
