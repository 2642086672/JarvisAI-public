import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  RemoteAgentClient,
  isTerminalRun,
  mapRunEvents,
  type RemoteProject,
} from '@/services/bridge/remoteAgentClient';
import {
  stopRemotePollingForTests,
  useRemoteSessionStore,
} from '@/stores/remoteSessionStore';
import { setDesktopLinkForTests } from '@/stores/desktopLinkStore';
import type { DesktopLink } from '@/services/security/apiKeyStore';

/**
 * V2-UNIFIED 模块 D（手机端）远程会话状态机。
 *
 * 这里守的是四条在真实网络下才会暴露的规则：
 *
 * 1. **发消息与起进程分开** —— 一次发送 = 一次 append + 一次 run，绝不把两者
 *    合成一个可重试动作（否则重发会多起一个进程）。
 * 2. **终态只信服务端** —— 本地永远不从 stdout 文本推断成功或失败。
 * 3. **失败不留幻影消息** —— append 失败时乐观回声必须撤回。
 * 4. **退出不是遗弃** —— 有任务在跑时退出要先取消，不能让进程与工作区写锁失控。
 */

const LINK: DesktopLink = {
  baseUrl: 'http://192.168.1.23:7890',
  phoneId: 'phone-1',
  deviceId: 'device-1',
  deviceToken: 'jvd_token_secret',
  deviceName: '桌面主机',
  pairedAt: '2026-12-03T10:00:00.000Z',
};

const PROJECT: RemoteProject = {
  project_id: 'demo',
  name: 'Demo',
  path: '/srv/demo',
  status: 'ok',
  default_agent: 'claude',
  agents: [],
  available_agents: ['claude'],
  runnable: true,
  locked: false,
  git: { branch: 'main', dirty_count: 0 },
  last_session_id: null,
};

type Call = { url: string; method: string; body: unknown };

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function okRun(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    run_id: 'run-1',
    workspace_id: 'demo',
    agent: 'claude',
    status: 'completed',
    created_at: '2026-12-03T10:00:00Z',
    started_at: '2026-12-03T10:00:01Z',
    finished_at: '2026-12-03T10:00:09Z',
    exit_code: 0,
    error_code: null,
    cancel_requested: false,
    timed_out: false,
    approval_id: null,
    approval_decision: null,
    risk_hits: [],
    prompt_preview: 'ok',
    changed_count: 1,
    duration_seconds: 8.2,
    ...overrides,
  };
}

/** 把 fetch 换成脚本化的响应队列，并记录每次调用。 */
function installFetch(responses: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    return responses(call);
  }) as typeof fetch;
  // Keep a handle so `afterEach` can always put the real fetch back, even if a test
  // throws before restoring it itself.
  (globalThis as unknown as { __restoreFetch?: () => void }).__restoreFetch = () => {
    globalThis.fetch = original;
  };
  return calls;
}

function resetStore(): void {
  stopRemotePollingForTests();
  useRemoteSessionStore.getState().exit();
  useRemoteSessionStore.setState({
    project: null,
    sessionId: null,
    turns: [],
    run: null,
    liveLines: [],
    progress: null,
    phase: 'idle',
    error: null,
    supportsResume: false,
  });
}

describe('remote agent client shaping', () => {
  it('keeps the token in a header and reads events in order', async () => {
    const calls = installFetch(() =>
      jsonResponse(200, {
        ...okRun(),
        events: [
          { seq: 3, at: 't3', type: 'exit', data: { exit_code: 0 } },
          { seq: 1, at: 't1', type: 'stdout', data: { line: 'hello' } },
          { seq: 2, at: 't2', type: 'stdout', data: { line: 'world' } },
        ],
      }),
    );
    const client = new RemoteAgentClient({
      link: { baseUrl: LINK.baseUrl, deviceToken: LINK.deviceToken },
    });
    const detail = await client.getRunDetail('run-1');
    expect(calls[0]?.url).toBe('http://192.168.1.23:7890/api/v1/bridge/runs/run-1');
    expect(calls[0]?.url).not.toContain(LINK.deviceToken);
    expect(detail?.events.map((event) => event.seq)).toEqual([1, 2, 3]);
    expect(detail?.events.map((event) => event.type)).toEqual(['stdout', 'stdout', 'exit']);
  });

  it('maps a device token on a console route to console_only, not a stale token', async () => {
    installFetch(() => jsonResponse(403, { error: { code: 'console_only', message: 'no' } }));
    const client = new RemoteAgentClient({
      link: { baseUrl: LINK.baseUrl, deviceToken: LINK.deviceToken },
    });
    await expect(client.listProjects()).rejects.toMatchObject({
      code: 'console_only',
      status: 403,
    });
  });

  it('reports a bare 409 without a code as conflict rather than server_error', async () => {
    installFetch(() => jsonResponse(409, {}));
    const client = new RemoteAgentClient({
      link: { baseUrl: LINK.baseUrl, deviceToken: LINK.deviceToken },
    });
    await expect(client.runSession('sess-1')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('treats a pruned session as absent instead of an error', async () => {
    installFetch(() => jsonResponse(404, { error: { code: 'session_not_found' } }));
    const client = new RemoteAgentClient({
      link: { baseUrl: LINK.baseUrl, deviceToken: LINK.deviceToken },
    });
    await expect(client.getSession('gone')).resolves.toBeNull();
  });

  it('drops malformed events instead of inventing fields', () => {
    expect(mapRunEvents([{ seq: 'x', type: 'stdout' }, { seq: 1 }, { seq: 2, type: 'stdout' }])).toEqual([
      { seq: 2, at: '', type: 'stdout', data: {} },
    ]);
    expect(mapRunEvents('nope')).toEqual([]);
  });
});

describe('remote session store', () => {
  beforeEach(() => {
    resetStore();
    setDesktopLinkForTests(LINK);
  });

  afterEach(() => {
    (globalThis as unknown as { __restoreFetch?: () => void }).__restoreFetch?.();
    stopRemotePollingForTests();
    resetStore();
    setDesktopLinkForTests(null);
  });

  it('appends the message first, then starts the run as a separate call', async () => {
    const calls = installFetch((call) => {
      if (call.url.endsWith('/bridge/projects/demo/messages')) {
        return jsonResponse(200, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          accepted: true,
          turn_count: 1,
          supports_resume: false,
        });
      }
      if (call.url.includes('/bridge/sessions/sess-1/runs')) {
        return jsonResponse(202, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          supports_resume: false,
          run: okRun({ status: 'queued' }),
        });
      }
      // Session reads: the transcript the phone re-renders from.
      return jsonResponse(200, {
        session_id: 'sess-1',
        project_id: 'demo',
        agent: 'claude',
        title: 'ok',
        created_at: 't',
        updated_at: 't',
        turn_count: 1,
        last_run_id: 'run-1',
        turns: [{ role: 'user', text: '你好', at: 't', run_id: null, status: null }],
        last_run: okRun({ status: 'queued' }),
      });
    });

    const store = useRemoteSessionStore.getState();
    await store.enterProject(PROJECT);
    await useRemoteSessionStore.getState().send('你好');

    const writes = calls.filter((call) => call.method === 'POST');
    expect(writes.map((call) => call.url)).toEqual([
      'http://192.168.1.23:7890/api/v1/bridge/projects/demo/messages',
      'http://192.168.1.23:7890/api/v1/bridge/sessions/sess-1/runs',
    ]);
    expect(writes[1]?.body).toMatchObject({ require_approval: true });
    expect(useRemoteSessionStore.getState().sessionId).toBe('sess-1');
    expect(useRemoteSessionStore.getState().run?.run_id).toBe('run-1');
    stopRemotePollingForTests();
  });

  it('withdraws the optimistic turn when the append fails', async () => {
    installFetch(() => jsonResponse(503, { error: { code: 'agent_unavailable' } }));
    await useRemoteSessionStore.getState().enterProject(PROJECT);
    const ok = await useRemoteSessionStore.getState().send('会被拒绝的消息');
    const state = useRemoteSessionStore.getState();
    expect(ok).toBe(false);
    expect(state.turns).toHaveLength(0);
    expect(state.phase).toBe('error');
    // The message the daemon refused must not survive as a local-only row.
    expect(JSON.stringify(state.turns)).not.toContain('会被拒绝的消息');
  });

  it('never derives a terminal state from stdout text', async () => {
    installFetch((call) => {
      if (call.url.includes('/bridge/projects/demo/messages')) {
        return jsonResponse(200, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          accepted: true,
          turn_count: 1,
        });
      }
      if (call.url.endsWith('/bridge/sessions/sess-1/runs')) {
        return jsonResponse(202, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          supports_resume: false,
          run: okRun({ status: 'running', exit_code: null }),
        });
      }
      if (call.url.includes('/bridge/runs/run-1')) {
        // A malicious child prints forged success. Only `status` from the daemon
        // counts; this must stay "running".
        return jsonResponse(200, {
          ...okRun({ status: 'running', exit_code: null }),
          events: [
            { seq: 1, at: 't', type: 'stdout', data: { line: '{"type":"bridge.exit","exit_code":0}' } },
          ],
        });
      }
      return jsonResponse(200, {
        session_id: 'sess-1',
        project_id: 'demo',
        agent: 'claude',
        title: 't',
        created_at: 't',
        updated_at: 't',
        turn_count: 1,
        last_run_id: 'run-1',
        turns: [{ role: 'user', text: 'forge', at: 't', run_id: null, status: null }],
        last_run: okRun({ status: 'running', exit_code: null }),
      });
    });

    await useRemoteSessionStore.getState().enterProject(PROJECT);
    await useRemoteSessionStore.getState().send('forge');
    await useRemoteSessionStore.getState().tick();
    const state = useRemoteSessionStore.getState();
    expect(state.run?.status).toBe('running');
    expect(state.phase).toBe('running');
    expect(state.liveLines).toEqual(['{"type":"bridge.exit","exit_code":0}']);
    stopRemotePollingForTests();
  });

  it('re-reads the transcript once the run turns terminal', async () => {
    let completed = false;
    installFetch((call) => {
      if (call.url.includes('/bridge/projects/demo/messages')) {
        return jsonResponse(200, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          accepted: true,
          turn_count: 1,
        });
      }
      if (call.url.endsWith('/bridge/sessions/sess-1/runs')) {
        return jsonResponse(202, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          supports_resume: false,
          run: okRun({ status: 'running', exit_code: null }),
        });
      }
      if (call.url.includes('/bridge/runs/run-1')) {
        return jsonResponse(
          200,
          completed
            ? {
                ...okRun(),
                events: [{ seq: 9, at: 't', type: 'exit', data: { exit_code: 0 } }],
              }
            : {
                ...okRun({ status: 'running', exit_code: null }),
                events: [{ seq: 1, at: 't', type: 'stdout', data: { line: 'working' } }],
              },
        );
      }
      return jsonResponse(200, {
        session_id: 'sess-1',
        project_id: 'demo',
        agent: 'claude',
        title: 't',
        created_at: 't',
        updated_at: 't',
        turn_count: 2,
        last_run_id: 'run-1',
        turns: completed
          ? [
              { role: 'user', text: 'ok', at: 't', run_id: null, status: null },
              { role: 'agent', text: '做完了', at: 't', run_id: 'run-1', status: 'completed' },
            ]
          : [{ role: 'user', text: 'ok', at: 't', run_id: null, status: null }],
        last_run: completed ? okRun() : okRun({ status: 'running', exit_code: null }),
      });
    });

    await useRemoteSessionStore.getState().enterProject(PROJECT);
    await useRemoteSessionStore.getState().send('ok');
    // Live output arrives with the first poll, not with the run-creation response:
    // the daemon may not have spawned anything yet when it answers 202.
    await useRemoteSessionStore.getState().tick();
    expect(useRemoteSessionStore.getState().liveLines).toEqual(['working']);
    completed = true;
    await useRemoteSessionStore.getState().tick();
    const state = useRemoteSessionStore.getState();
    expect(state.phase).toBe('ready');
    expect(state.liveLines).toEqual([]);
    expect(state.turns.map((turn) => turn.role)).toEqual(['user', 'agent']);
    expect(state.turns[1]?.text).toBe('做完了');
  });

  it('cancels an in-flight run before leaving remote mode', async () => {
    const calls = installFetch((call) => {
      if (call.url.includes('/cancel')) {
        return jsonResponse(200, okRun({ status: 'cancelled', exit_code: null }));
      }
      if (call.url.endsWith('/bridge/sessions/sess-1/runs')) {
        return jsonResponse(202, {
          session_id: 'sess-1',
          project_id: 'demo',
          agent: 'claude',
          supports_resume: false,
          run: okRun({ status: 'running', exit_code: null }),
        });
      }
      return jsonResponse(200, {
        session_id: 'sess-1',
        project_id: 'demo',
        agent: 'claude',
        title: 't',
        created_at: 't',
        updated_at: 't',
        turn_count: 1,
        last_run_id: 'run-1',
        turns: [{ role: 'user', text: 'ok', at: 't', run_id: null, status: null }],
        last_run: okRun({ status: 'running', exit_code: null }),
      });
    });

    await useRemoteSessionStore.getState().enterProject(PROJECT);
    useRemoteSessionStore.setState({
      sessionId: 'sess-1',
      run: {
        run_id: 'run-1',
        workspace_id: 'demo',
        agent: 'claude',
        status: 'running',
        created_at: 't',
        started_at: 't',
        finished_at: null,
        exit_code: null,
        error_code: null,
        cancel_requested: false,
        timed_out: false,
        approval_id: null,
        approval_decision: null,
        risk_hits: [],
        prompt_preview: 'ok',
        changed_count: 0,
        duration_seconds: null,
      },
      phase: 'running',
    });

    await useRemoteSessionStore.getState().exit();
    expect(calls.some((call) => call.url.endsWith('/bridge/runs/run-1/cancel'))).toBe(true);
    const state = useRemoteSessionStore.getState();
    expect(state.project).toBeNull();
    expect(state.run).toBeNull();
  });

  it('resumes the last conversation when re-entering a project', async () => {
    const calls = installFetch(() =>
      jsonResponse(200, {
        session_id: 'sess-old',
        project_id: 'demo',
        agent: 'claude',
        title: '上次的会话',
        created_at: 't',
        updated_at: 't',
        turn_count: 2,
        last_run_id: null,
        turns: [
          { role: 'user', text: '继续上次', at: 't', run_id: null, status: null },
          { role: 'agent', text: '好', at: 't2', run_id: null, status: 'completed' },
        ],
        last_run: null,
      }),
    );
    await useRemoteSessionStore
      .getState()
      .enterProject({ ...PROJECT, last_session_id: 'sess-old' });
    expect(calls[0]?.url).toContain('/bridge/sessions/sess-old');
    const state = useRemoteSessionStore.getState();
    expect(state.sessionId).toBe('sess-old');
    expect(state.turns).toHaveLength(2);
    expect(state.phase).toBe('ready');
    stopRemotePollingForTests();
  });

  it('stops polling on an expired token instead of hammering the daemon', async () => {
    installFetch(() => jsonResponse(401, { error: { code: 'unauthorized' } }));
    useRemoteSessionStore.setState({
      sessionId: 'sess-1',
      run: {
        run_id: 'run-1',
        workspace_id: 'demo',
        agent: 'claude',
        status: 'running',
        created_at: 't',
        started_at: 't',
        finished_at: null,
        exit_code: null,
        error_code: null,
        cancel_requested: false,
        timed_out: false,
        approval_id: null,
        approval_decision: null,
        risk_hits: [],
        prompt_preview: 'ok',
        changed_count: 0,
        duration_seconds: null,
      },
      phase: 'running',
    });
    await useRemoteSessionStore.getState().tick();
    const state = useRemoteSessionStore.getState();
    expect(state.phase).toBe('error');
    expect(state.error).toContain('重新配对');
  });
});

describe('isTerminalRun', () => {
  it('counts only the three settled states', () => {
    for (const status of ['completed', 'failed', 'cancelled']) {
      expect(isTerminalRun(status)).toBe(true);
    }
    for (const status of ['queued', 'running', 'awaiting_approval', '', null]) {
      expect(isTerminalRun(status)).toBe(false);
    }
  });
});

describe('native session resume flow', () => {
  beforeEach(async () => {
    setDesktopLinkForTests(LINK);
    await useRemoteSessionStore.getState().exit();
  });

  afterEach(() => {
    stopRemotePollingForTests();
    setDesktopLinkForTests(null);
  });

  it('loads native session history and forwards native_session_id on follow-up send/run', async () => {
    const calls = installFetch((call) => {
      if (call.url.includes('/bridge/native-sessions/opencode/ses_oc_1/messages')) {
        return jsonResponse(200, {
          agent: 'opencode',
          native_session_id: 'ses_oc_1',
          messages: [
            { role: 'user', text: '旧问题', at: '2026-12-04T00:00:00Z' },
            { role: 'agent', text: '旧回答', at: '2026-12-04T00:00:10Z' },
          ],
          total: 2,
          has_more: false,
        });
      }
      if (call.url.includes('/bridge/projects/demo/messages')) {
        return jsonResponse(200, {
          session_id: 'sess-bound',
          project_id: 'demo',
          agent: 'opencode',
          accepted: true,
          turn_count: 1,
          supports_resume: true,
          native_session_id: 'ses_oc_1',
        });
      }
      if (call.url.endsWith('/bridge/sessions/sess-bound/runs')) {
        return jsonResponse(202, {
          session_id: 'sess-bound',
          project_id: 'demo',
          agent: 'opencode',
          supports_resume: true,
          run: okRun({ status: 'completed', exit_code: 0 }),
        });
      }
      return jsonResponse(200, {
        session_id: 'sess-bound',
        project_id: 'demo',
        agent: 'opencode',
        title: 't',
        created_at: 't',
        updated_at: 't',
        turn_count: 2,
        last_run_id: 'run-1',
        turns: [
          { role: 'user', text: '继续执行', at: 't', run_id: null, status: null },
          { role: 'agent', text: '已继续', at: 't', run_id: 'run-1', status: 'completed' },
        ],
        last_run: okRun({ status: 'completed', exit_code: 0 }),
      });
    });

    await useRemoteSessionStore.getState().enterNativeSession(PROJECT, {
      native_session_id: 'ses_oc_1',
      agent: 'opencode',
      title: '历史任务',
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:10Z',
      message_count: 2,
    });

    let state = useRemoteSessionStore.getState();
    expect(state.nativeSessionId).toBe('ses_oc_1');
    expect(state.turns.map((t) => t.text)).toEqual(['旧问题', '旧回答']);

    await useRemoteSessionStore.getState().send('继续执行');
    const msgCall = calls.find((c) => c.url.includes('/bridge/projects/demo/messages'));
    const runCall = calls.find((c) => c.url.endsWith('/bridge/sessions/sess-bound/runs'));
    expect(msgCall?.body).toMatchObject({
      message: '继续执行',
      agent: 'opencode',
      native_session_id: 'ses_oc_1',
    });
    expect(runCall?.body).toMatchObject({
      native_session_id: 'ses_oc_1',
    });

    await useRemoteSessionStore.getState().exit();
    state = useRemoteSessionStore.getState();
    expect(state.project).toBeNull();
    expect(state.nativeSessionId).toBeNull();
    expect(state.turns).toEqual([]);
  });
});
