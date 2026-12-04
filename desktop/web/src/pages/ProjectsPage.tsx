/**
 * 远程项目页（V2-UNIFIED 模块 B/D 的电脑端）。
 *
 * 手机上的「远程项目」看到的就是这一页的数据：授权的项目 → 每个项目能跑的
 * Agent → 一段可续接的会话。这一页在电脑端同样可用，原因很实际 —— 手机派人
 * 干活之后，人往往回到电脑前想看完整对话与真实退出码，而不是在 6 寸屏上读。
 *
 * 设计上的两个取舍：
 *
 * 1. **发消息与执行是两步。** 先把话追加进会话（便宜、可重试），再点「执行这一轮」
 *    （贵、有写锁）。这样断网重发不会意外多起一个进程。
 * 2. **不会伪造上下文。** 适配器声明能 `--resume` 就直接发原文；不能就由服务端
 *    把最近几轮折进 prompt。界面把「续接方式」明确写出来，避免让人以为
 *    CLI 真的记得上一轮。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, isActiveStatus } from "../api/client";
import type {
  RemoteProject,
  RunEvent,
  RunSnapshot,
  SessionDetail,
  SessionSummary,
} from "../api/types";
import { useApp } from "../context";
import { useAsync, usePolling, shortTime } from "../hooks";
import {
  Badge,
  Banner,
  Card,
  Empty,
  Progress,
  RunStatusBadge,
  Spinner,
} from "../components/ui";

export default function ProjectsPage() {
  const { client, notify } = useApp();
  const projectsQuery = useAsync(() => client.remoteProjects(), []);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [agentDraft, setAgentDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [streamState, setStreamState] = useState<"idle" | "live" | "closed" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  const projects: RemoteProject[] = projectsQuery.data?.projects ?? [];
  const project = useMemo(
    () => projects.find((item) => item.project_id === projectId) ?? null,
    [projects, projectId],
  );

  // Default the picker to the first runnable project (a dead one would be a trap).
  useEffect(() => {
    if (projectId || projects.length === 0) return;
    const runnable = projects.find((item) => item.runnable) ?? projects[0];
    setProjectId(runnable.project_id);
  }, [projectId, projects]);

  useEffect(() => {
    if (!project) return;
    setAgentDraft((current) => {
      if (current && project.available_agents.includes(current)) return current;
      return project.default_agent ?? project.available_agents[0] ?? "";
    });
  }, [project]);

  const sessionsQuery = useAsync<{ sessions: SessionSummary[]; count: number }>(
    () => client.sessions(projectId ?? undefined, 20),
    [projectId],
    { immediate: Boolean(projectId) },
  );

  const sessions = sessionsQuery.data?.sessions ?? [];
  const activeRun: RunSnapshot | null = session?.last_run ?? null;
  const runIsActive = activeRun ? isActiveStatus(activeRun.status) : false;

  // Follow the newest message.
  useEffect(() => {
    const node = transcriptRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [session?.turns.length, events.length]);

  const loadSession = useCallback(
    async (id: string) => {
      try {
        setSession(await client.session(id));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setSession(null);
          setSessionId(null);
          sessionsQuery.reload();
          return;
        }
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client],
  );

  useEffect(() => {
    if (!sessionId) {
      setSession(null);
      setEvents([]);
      setStreamState("idle");
      return;
    }
    void loadSession(sessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // SSE for the live turn. ``lastEventId`` is what makes a reconnect resume instead of
  // replaying the whole log.
  useEffect(() => {
    const runId = session?.last_run?.run_id;
    if (!runId) {
      setStreamState("idle");
      return;
    }
    if (session?.last_run && !isActiveStatus(session.last_run.status)) {
      setStreamState("closed");
      return;
    }
    setStreamState("live");
    const lastSeq = events.length ? events[events.length - 1].seq : 0;
    const abort = client.streamRun(runId, {
      lastEventId: lastSeq || undefined,
      onEvent: (event) => {
        if (event.type === "heartbeat") return;
        setEvents((current) =>
          mergeEvents(current, [
            {
              seq: event.id ?? (current.length ? current[current.length - 1].seq + 1 : 1),
              at: new Date().toISOString(),
              type: event.type as RunEvent["type"],
              data: event.data as RunEvent["data"],
            },
          ]),
        );
      },
      onDone: () => {
        setStreamState("closed");
        if (sessionId) void loadSession(sessionId);
      },
      onError: (err) => {
        setStreamState("error");
        notify("error", `事件流中断：${err.message}`);
      },
    });
    return () => abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.last_run?.run_id, session?.last_run?.status, client]);

  // While a turn runs, keep the transcript honest even if SSE is asleep.
  usePolling(
    () => {
      if (sessionId) void loadSession(sessionId);
    },
    3000,
    Boolean(sessionId) && runIsActive,
  );

  const send = useCallback(async () => {
    if (!project || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const result = await client.sendProjectMessage(project.project_id, {
        message: draft.trim(),
        session_id: sessionId ?? undefined,
        agent: sessionId ? undefined : agentDraft || undefined,
      });
      setDraft("");
      setSessionId(result.session_id);
      await loadSession(result.session_id);
      sessionsQuery.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }, [client, project, draft, sessionId, agentDraft, loadSession, sessionsQuery]);

  const startTurn = useCallback(async () => {
    if (!sessionId) return;
    setStarting(true);
    setError(null);
    try {
      const result = await client.runSession(sessionId, { require_approval: true });
      setEvents([]);
      await loadSession(sessionId);
      if (result.run.status === "awaiting_approval") {
        notify("info", "这一步触发了风险检查，等待审批后才会真正执行");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }, [client, sessionId, loadSession, notify]);

  const decide = useCallback(
    async (decision: "approve" | "reject") => {
      const run = session?.last_run;
      if (!run?.approval_id) return;
      try {
        await client.approve(run.run_id, run.approval_id, decision);
        if (sessionId) await loadSession(sessionId);
        if (decision === "reject") notify("info", "已拒绝，本次任务不会执行");
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [client, session, sessionId, loadSession, notify],
  );

  const dropSession = useCallback(
    async (id: string) => {
      try {
        await client.deleteSession(id);
        if (sessionId === id) setSessionId(null);
        sessionsQuery.reload();
      } catch (err) {
        notify("error", err instanceof Error ? err.message : String(err));
      }
    },
    [client, sessionId, sessionsQuery, notify],
  );

  const resumeMode = useMemo(() => {
    if (!session) return null;
    const agent = project?.agents.find((item) => item.name === session.agent);
    return agent?.supports_resume ? "cli_resume" : "transcript";
  }, [session, project]);

  return (
    <div className="stack">
      {projectsQuery.error && (
        <Banner kind="error" action={<button className="btn btn-sm" onClick={projectsQuery.reload}>重试</button>}>
          {projectsQuery.error}
        </Banner>
      )}
      {error && <Banner kind="error">{error}</Banner>}

      <Card
        title="项目"
        hint="只有电脑端登记过的工作区才会出现在这里 —— 手机看到的就是这份清单"
        actions={
          <button className="btn btn-sm" onClick={() => { projectsQuery.reload(); sessionsQuery.reload(); }}>
            刷新
          </button>
        }
      >
        {projectsQuery.loading && !projectsQuery.data && <Spinner />}
        {projectsQuery.data && projects.length === 0 && (
          <Empty>还没有登记工作区。到「电脑桥接」页把项目加入白名单后再回来。</Empty>
        )}
        {projects.length > 0 && (
          <div className="project-grid">
            {projects.map((item) => (
              <button
                key={item.project_id}
                className={`project-card ${item.project_id === projectId ? "project-card-active" : ""}`}
                onClick={() => {
                  setProjectId(item.project_id);
                  setSessionId(null);
                  setEvents([]);
                }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{item.name}</strong>
                  {item.runnable ? (
                    <Badge kind="ok" dot>
                      可执行
                    </Badge>
                  ) : (
                    <Badge kind="warn">无可用 Agent</Badge>
                  )}
                </div>
                <div className="mono faint" style={{ fontSize: 11 }}>
                  {item.project_id}
                  {item.git?.branch ? ` · ${item.git.branch}` : ""}
                  {typeof item.git?.dirty_count === "number" && item.git.dirty_count > 0
                    ? ` · ${item.git.dirty_count} 个改动`
                    : ""}
                </div>
                <div className="faint" style={{ fontSize: 12 }}>
                  {item.source === "discovered" && item.source_agents?.length
                    ? `来源：${item.source_agents.join(" / ")} · `
                    : ""}
                  {item.available_agents.length
                    ? `Agent：${item.available_agents.join(" / ")}`
                    : "本机未安装可用的 Agent CLI"}
                </div>
                {item.locked && (
                  <Badge kind="accent" dot>
                    正在执行
                  </Badge>
                )}
              </button>
            ))}
          </div>
        )}
      </Card>

      {project && (
        <div className="project-layout">
          <Card
            title="会话"
            hint="每条会话绑定一个项目与一个 Agent，不能中途换"
            actions={
              <button className="btn btn-sm" onClick={() => { setSessionId(null); setDraft(""); }}>
                新会话
              </button>
            }
          >
            {sessionsQuery.loading && !sessionsQuery.data && <Spinner />}
            {sessionsQuery.data && sessions.length === 0 && (
              <Empty>还没有会话。在右边输入第一条消息即可开始。</Empty>
            )}
            <div className="session-list">
              {sessions.map((item) => (
                <div
                  key={item.session_id}
                  className={`session-row ${item.session_id === sessionId ? "session-row-active" : ""}`}
                >
                  <button className="session-main" onClick={() => setSessionId(item.session_id)}>
                    <div className="session-title">{item.title || "未命名会话"}</div>
                    <div className="faint" style={{ fontSize: 11 }}>
                      {item.agent} · {item.turn_count} 条 · {shortTime(item.updated_at)}
                    </div>
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    title="删除该会话"
                    onClick={() => dropSession(item.session_id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title={session ? session.title || "会话" : "新会话"}
            hint={
              project.runnable
                ? `项目 ${project.name} · Agent ${
                    session?.agent ?? agentDraft ?? "—"
                  }${
                    resumeMode === "cli_resume"
                      ? " · CLI 自己续接上下文"
                      : resumeMode === "transcript"
                        ? " · 服务端把最近几轮折进提示词"
                        : ""
                  }`
                : "这个项目没有可用的 Agent，无法执行"
            }
            actions={
              session ? (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={starting || runIsActive || !project.runnable}
                  onClick={startTurn}
                  title="执行会话里最新的一条用户消息"
                >
                  {starting ? "提交中…" : runIsActive ? "正在执行…" : "执行这一轮"}
                </button>
              ) : (
                !sessionId && (
                  <select
                    className="select-inline"
                    value={agentDraft}
                    onChange={(event) => setAgentDraft(event.target.value)}
                    disabled={project.available_agents.length === 0}
                  >
                    {project.agents.map((item) => (
                      <option key={item.name} value={item.name} disabled={!item.available}>
                        {item.label}
                        {item.available ? "" : "（未安装）"}
                      </option>
                    ))}
                  </select>
                )
              )
            }
          >
            <div className="transcript" ref={transcriptRef}>
              {!session && <Empty>输入第一条消息开始一段新会话。</Empty>}
              {session?.turns.map((turn, index) => (
                <div key={`${turn.at}-${index}`} className={`bubble bubble-${turn.role}`}>
                  <div className="bubble-meta">
                    {turn.role === "user" ? "你" : session.agent} · {shortTime(turn.at)}
                  </div>
                  <div className="bubble-text">{turn.text}</div>
                </div>
              ))}
              {events
                .filter((event) => event.type === "stdout" || event.type === "stderr")
                .slice(-200)
                .map((event) => (
                  <pre
                    key={`${event.seq}-${event.type}`}
                    className={`log-line ${event.type === "stderr" ? "err" : ""}`}
                  >
                    {event.data.line ?? ""}
                  </pre>
                ))}
            </div>

            {activeRun && (
              <div className="run-strip">
                <RunStatusBadge status={activeRun.status} />
                {activeRun.duration_seconds != null && (
                  <span className="faint" style={{ fontSize: 12 }}>
                    {activeRun.duration_seconds.toFixed(1)}s
                  </span>
                )}
                {activeRun.exit_code != null && (
                  <span className="mono" style={{ fontSize: 12 }}>
                    exit {activeRun.exit_code}
                  </span>
                )}
                <span className="faint" style={{ fontSize: 12 }}>
                  {streamState === "live" ? "实时" : streamState === "error" ? "事件流中断" : "已结束"}
                </span>
                {activeRun.status === "completed" && <Progress percent={100} />}
              </div>
            )}

            {activeRun?.status === "awaiting_approval" && (
              <Banner
                kind="warn"
                action={
                  <div className="row">
                    <button className="btn btn-sm" onClick={() => decide("reject")}>
                      拒绝
                    </button>
                    <button className="btn btn-primary btn-sm" onClick={() => decide("approve")}>
                      批准执行
                    </button>
                  </div>
                }
              >
                这一步命中了风险规则：{activeRun.risk_hits.join("、")}。批准前不会启动任何进程。
              </Banner>
            )}

            <div className="composer">
              <textarea
                className="composer-input"
                rows={3}
                placeholder={
                  project.runnable
                    ? "描述你要它做的事…（Ctrl+Enter 发送）"
                    : "该项目没有可用的 Agent，无法发送"
                }
                value={draft}
                disabled={!project.runnable}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint" style={{ fontSize: 12 }}>
                  发送只追加消息；点「执行这一轮」才会真正跑 Agent
                </span>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={sending || !draft.trim() || !project.runnable}
                  onClick={() => void send()}
                >
                  {sending ? "发送中…" : "发送"}
                </button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function mergeEvents(current: RunEvent[], incoming: RunEvent[]): RunEvent[] {
  const seen = new Set(current.map((event) => event.seq));
  const merged = [...current];
  for (const event of incoming) {
    if (seen.has(event.seq)) continue;
    seen.add(event.seq);
    merged.push(event);
  }
  merged.sort((left, right) => left.seq - right.seq);
  return merged;
}
