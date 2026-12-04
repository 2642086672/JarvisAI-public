/**
 * V2-UNIFIED 模块 D（手机端）：远程 Agent 会话状态。
 *
 * 一条会话在电脑端执行，手机只是一个终端。由此推出三条硬规则：
 *
 * 1. **转录不落本地聊天库。** 权威副本在电脑端的 `sessions.json`，续接靠它。
 *    把远程轮次混进本地 `messages` 表会产生两份互相矛盾的历史，而电脑端的
 *    `build_context_prompt` 只认自己那份 —— 于是下一轮的回答基于错误的上下文。
 *    所以远程模式有自己的转录视图，退出即丢弃（服务器还在）。
 * 2. **发消息与起进程分开。** `POST /messages` 便宜且可重试，`POST /runs` 贵且占
 *    工作区写锁。合并成一个动作时，一次网络重发就会多起一个 Agent 进程。这里
 *    也分开：`send()` 先追加，再起进程；起进程失败时消息仍在，用户可按「执行这一
 *    轮」重试。
 * 3. **不猜终态。** 运行是否成功只看服务端 `exit` 事件所携带的 `Popen.wait()`
 *    退出码。本层从不解析 stdout 文本 —— 那正是 PB-1 禁止的事，只不过换到了
 *    另一台机器上。
 *
 * 轮询而不是 SSE：Expo Go 的后台 `fetch` 保不住 SSE 流，Wi-Fi 休眠一次就断，
 * 重连风暴比丢几行日志更糟。电脑端本来就为迟到的订阅者缓冲事件，所以按
 * `GET /bridge/runs/{id}` 拉取能拿到同样有序的日志。
 */
import { create } from 'zustand';
import { logger } from '@/utils/logger';
import {
  isTerminalRun,
  RemoteError,
  type NativeSessionSummary,
  type RemoteAgentClient,
  type RemoteProject,
  type RemoteRun,
  type RemoteSessionTurn,
} from '@/services/bridge/remoteAgentClient';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';

export type RemotePhase =
  | 'idle'
  /** 正在读项目/会话。 */
  | 'loading'
  /** 会话就绪，没有在跑的任务。 */
  | 'ready'
  /** 正在追加消息。 */
  | 'sending'
  /** 有任务在跑（含等待审批）。 */
  | 'running'
  | 'error';

export interface RemoteTurnView {
  /** 稳定 key：来自服务端轮次序号，或本地乐观轮次的临时 id。 */
  id: string;
  role: 'user' | 'agent';
  text: string;
  status: string | null;
}

interface RemoteSessionState {
  project: RemoteProject | null;
  sessionId: string | null;
  nativeSessionId: string | null;
  nativeAgent: string | null;
  turns: readonly RemoteTurnView[];
  /** 当前/最近一次运行。 */
  run: RemoteRun | null;
  /** 运行中的 stdout 行（终态后清空，改由服务端折叠的轮次呈现）。 */
  liveLines: readonly string[];
  /** 最近一次进度事件的人类可读描述。 */
  progress: string | null;
  phase: RemotePhase;
  error: string | null;
  /** 该会话的 Agent 是否能自己续接（决定界面是否提示「折叠上下文」）。 */
  supportsResume: boolean;

  enterProject: (project: RemoteProject) => Promise<void>;
  startNewSession: (project: RemoteProject) => void;
  enterNativeSession: (project: RemoteProject, nativeSession: NativeSessionSummary) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  send: (text: string) => Promise<boolean>;
  runTurn: () => Promise<boolean>;
  cancel: () => Promise<void>;
  approve: (approvalId: string, decision: 'approve' | 'reject') => Promise<void>;
  /** 轮询一次并把结果写进 state（测试直接调它，不等计时器）。 */
  tick: () => Promise<void>;
  startPolling: () => void;
  stopPolling: () => void;
  exit: () => Promise<void>;
  clearError: () => void;
}

const POLL_INTERVAL_MS = 1200;

let timer: ReturnType<typeof setInterval> | null = null;
let ticker: (() => Promise<void>) | null = null;

async function resolveClient(): Promise<RemoteAgentClient | null> {
  return useDesktopLinkStore.getState().client();
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return '远程会话操作失败，请重试。';
}

function mapTurns(turns: readonly RemoteSessionTurn[]): RemoteTurnView[] {
  return turns.map((turn, index) => ({
    id: `${turn.at}:${index}:${turn.role}`,
    role: turn.role,
    text: turn.text,
    status: turn.status,
  }));
}

/** 把一组事件压成「该显示什么」。只为渲染服务，不参与任何成功判定。 */
function describeProgress(events: readonly { type: string; data: Record<string, unknown> }[]): string | null {
  let label: string | null = null;
  for (const event of events) {
    if (event.type === 'progress') {
      const stage = typeof event.data.stage === 'string' ? event.data.stage : '';
      const percent = typeof event.data.percent === 'number' ? event.data.percent : null;
      if (stage === 'started') label = '已启动，等待输出…';
      else if (stage === 'finished') label = '已结束';
      else if (stage) label = percent === null ? stage : `${stage} ${percent}%`;
    }
  }
  return label;
}

export const useRemoteSessionStore = create<RemoteSessionState>((set, get) => {
  /** 拉取当前会话的权威转录 + 运行快照。任何错误都不清空已显示的内容。 */
  const refreshFromServer = async (): Promise<void> => {
    const sessionId = get().sessionId;
    if (sessionId === null) return;
    const client = await resolveClient();
    if (client === null) {
      set({ phase: 'error', error: '还没有连接电脑端，无法继续远程会话。' });
      return;
    }
    const detail = await client.getSession(sessionId);
    if (detail === null) {
      // The daemon prunes old sessions; that is a normal end, not a failure banner.
      set({ sessionId: null, turns: [], run: null, phase: 'idle', liveLines: [], progress: null });
      return;
    }
    const run = detail.last_run;
    const terminal = run === null || isTerminalRun(run.status);
    set({
      turns: mapTurns(detail.turns),
      run,
      // A terminal run is already folded into `turns` by the server on read.
      liveLines: terminal ? [] : get().liveLines,
      progress: terminal ? null : get().progress,
      phase: run !== null && !terminal ? 'running' : 'ready',
      error: null,
    });
  };

  const pollRun = async (): Promise<void> => {
    const run = get().run;
    if (run === null) return;
    const client = await resolveClient();
    if (client === null) return;
    const detail = await client.getRunDetail(run.run_id);
    if (detail === null) {
      // The engine prunes runs; fall back to the session view, which knows the truth.
      await refreshFromServer();
      return;
    }
    const lines = detail.events
      .filter((event) => event.type === 'stdout')
      .map((event) => (typeof event.data.line === 'string' ? event.data.line : ''))
      .filter((line) => line.length > 0);
    const terminal = isTerminalRun(detail.status);
    set({
      run: detail,
      liveLines: terminal ? [] : lines,
      progress: terminal ? null : describeProgress(detail.events),
      phase: terminal ? 'ready' : 'running',
    });
    if (terminal) {
      // The server folds the finished answer into the transcript on read, so this
      // also replaces our local echo with the canonical turn.
      get().stopPolling();
      await refreshFromServer();
    }
  };

  return {
    project: null,
    sessionId: null,
    nativeSessionId: null,
    nativeAgent: null,
    turns: [],
    run: null,
    liveLines: [],
    progress: null,
    phase: 'idle',
    error: null,
    supportsResume: false,

    enterProject: async (project) => {
      get().stopPolling();
      set({
        project,
        sessionId: null,
        nativeSessionId: null,
        nativeAgent: null,
        turns: [],
        run: null,
        liveLines: [],
        progress: null,
        phase: 'loading',
        error: null,
      });
      // Resume the last conversation instead of starting a new one on every entry:
      // "come back to what I was doing" is the whole point of a remote project.
      if (project.last_session_id !== null) {
        try {
          await get().selectSession(project.last_session_id);
          return;
        } catch {
          /* fall through to an empty conversation */
        }
      }
      set({ phase: 'ready' });
    },

    startNewSession: (project) => {
      get().stopPolling();
      set({
        project,
        sessionId: null,
        nativeSessionId: null,
        nativeAgent: project.default_agent ?? project.available_agents[0] ?? null,
        turns: [],
        run: null,
        liveLines: [],
        progress: null,
        phase: 'ready',
        error: null,
        supportsResume: false,
      });
    },

    enterNativeSession: async (project, nativeSession) => {
      get().stopPolling();
      set({
        project,
        sessionId: null,
        nativeSessionId: nativeSession.native_session_id,
        nativeAgent: nativeSession.agent,
        turns: [],
        run: null,
        liveLines: [],
        progress: null,
        phase: 'loading',
        error: null,
        supportsResume: true,
      });
      const client = await resolveClient();
      if (client === null) {
        set({ phase: 'error', error: '还没有连接电脑端，无法读取历史会话。' });
        return;
      }
      try {
        const result = await client.getNativeSessionMessages(
          nativeSession.agent,
          nativeSession.native_session_id,
          50,
        );
        set({
          turns: mapTurns(
            result.messages.map((m) => ({
              role: m.role,
              text: m.text,
              at: m.at,
              run_id: null,
              status: null,
            })),
          ),
          phase: 'ready',
          error: null,
        });
      } catch (error) {
        set({ phase: 'error', error: messageOf(error) });
      }
    },

    selectSession: async (sessionId) => {
      get().stopPolling();
      set({ sessionId, turns: [], run: null, liveLines: [], progress: null, phase: 'loading', error: null });
      try {
        await refreshFromServer();
        const phase = get().phase;
        if (phase === 'running') get().startPolling();
      } catch (error) {
        set({ phase: 'error', error: messageOf(error) });
      }
    },

    send: async (text) => {
      const project = get().project;
      const trimmed = text.trim();
      if (project === null || trimmed.length === 0) return false;
      const client = await resolveClient();
      if (client === null) {
        set({ phase: 'error', error: '还没有连接电脑端，请在设置里开启「接受服务端连接」。' });
        return false;
      }
      const previous = get().turns;
      // Optimistic echo: the composer clears immediately, and a failed append is
      // removed again below, so no phantom message survives an error.
      set({
        phase: 'sending',
        error: null,
        turns: [
          ...previous,
          { id: `local:${Date.now()}`, role: 'user', text: trimmed, status: null },
        ],
      });
      try {
        const currentSessionId = get().sessionId;
        const currentNativeId = get().nativeSessionId;
        const currentNativeAgent = get().nativeAgent;
        const result = await client.sendMessage(project.project_id, {
          message: trimmed,
          ...(currentSessionId === null ? {} : { sessionId: currentSessionId }),
          ...(currentSessionId === null && currentNativeAgent ? { agent: currentNativeAgent } : {}),
          ...(currentNativeId ? { nativeSessionId: currentNativeId } : {}),
        });
        set({
          sessionId: result.session_id,
          nativeSessionId: result.native_session_id ?? currentNativeId,
          phase: 'ready',
          supportsResume: result.supports_resume ?? get().supportsResume,
        });
        if (currentSessionId !== null || currentNativeId === null) {
          await refreshFromServer();
        }
      } catch (error) {
        set({ turns: previous, phase: 'error', error: messageOf(error) });
        return false;
      }
      return get().runTurn();
    },

    runTurn: async () => {
      const sessionId = get().sessionId;
      if (sessionId === null) {
        set({ error: '还没有会话，请先发送一条消息。' });
        return false;
      }
      const client = await resolveClient();
      if (client === null) return false;
      const nativeSessionId = get().nativeSessionId;
      set({ phase: 'running', error: null, liveLines: [], progress: null });
      try {
        const result = await client.runSession(
          sessionId,
          nativeSessionId ? { nativeSessionId } : {},
        );
        set({
          run: result.run,
          supportsResume: result.supports_resume,
          phase: isTerminalRun(result.run.status) ? 'ready' : 'running',
        });
        if (!isTerminalRun(result.run.status)) get().startPolling();
        else await refreshFromServer();
        return true;
      } catch (error) {
        set({ phase: 'error', error: messageOf(error) });
        return false;
      }
    },

    cancel: async () => {
      const run = get().run;
      if (run === null) return;
      const client = await resolveClient();
      if (client === null) return;
      try {
        const next = await client.cancelRun(run.run_id);
        if (next !== null) set({ run: next });
        // Do not assert the run stopped: the server settles asynchronously, and the
        // next poll is what reports the real terminal state.
        get().startPolling();
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    approve: async (approvalId, decision) => {
      const run = get().run;
      if (run === null) return;
      const client = await resolveClient();
      if (client === null) return;
      try {
        const next = await client.approve(run.run_id, approvalId, decision);
        if (next !== null) set({ run: next });
        if (decision === 'approve') get().startPolling();
        else await refreshFromServer();
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },

    tick: async () => {
      const phase = get().phase;
      if (phase !== 'running') return;
      try {
        await pollRun();
      } catch (error) {
        // A dropped poll on a sleeping phone is normal; keep the last known state and
        // let the next tick recover. Only an auth failure is worth surfacing.
        if (error instanceof RemoteError && error.code === 'unauthorized') {
          set({ phase: 'error', error: error.message });
          get().stopPolling();
        } else {
          logger.warn('远程运行轮询失败，将重试', {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    },

    startPolling: () => {
      if (timer !== null) return;
      ticker = () => get().tick();
      timer = setInterval(() => {
        void ticker?.();
      }, POLL_INTERVAL_MS);
    },

    stopPolling: () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      ticker = null;
    },

    exit: async () => {
      get().stopPolling();
      // A run in flight is the operator's compute and a held workspace lock. Leaving
      // the screen must not abandon it silently; the UI asks first and then lands here.
      const run = get().run;
      if (run !== null && !isTerminalRun(run.status)) {
        try {
          const client = await resolveClient();
          await client?.cancelRun(run.run_id);
        } catch (error) {
          logger.warn('退出远程模式时取消运行失败', {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      set({
        project: null,
        sessionId: null,
        nativeSessionId: null,
        nativeAgent: null,
        turns: [],
        run: null,
        liveLines: [],
        progress: null,
        phase: 'idle',
        error: null,
      });
    },

    clearError: () => set({ error: null }),
  };
});

/** 仅测试使用：让计时器不再挂住 Jest 进程。 */
export function stopRemotePollingForTests(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  ticker = null;
}
