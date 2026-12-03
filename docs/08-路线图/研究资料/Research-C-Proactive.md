# Research-C-Proactive：主动智能源码研究（Agent C）

> 研究对象：`openclaw/openclaw`、`n8n-io/nod`、`LowEntropyAI/awesome-proactive-agent`
> 任务性质：只读源码研究。未修改 D:/JarvisAI 下任何生产代码、数据库、环境变量、Git 状态。

---

## 0. 取证方法、通道与标注体系

### 0.1 实测通道状态 [实测结果]

| 通道 | 状态 | 用途 |
|---|---|---|
| `api.github.com/repos/<r>` 等元信息端点 | 限流前返回 200，取得仓库元信息 | 分支、license、release、tag、commit SHA、size |
| `api.github.com` 未认证配额 | **耗尽**：`core limit 60 / used 60 / remaining 0`，reset 时间戳 `1794476813` → 本地 `2026-11-12 17:46:53` | 无法再走 API contents |
| 环境 GitHub PAT | 无 `GITHUB_TOKEN` / `GH_TOKEN` / `GH_PAT` | 无法提额 [实测结果] |
| `codeload.github.com/n8n-io/nod/tar.gz/refs/heads/main` | 可访问但极慢：240s 仅收到 `11,930,395` bytes 后超时，tar 部分解压得到 210 个文件（不完整） | 放弃整包路线 [实测结果] |
| `raw.githubusercontent.com` | 主 Agent 已实测超时，未使用 | — |
| `data.jsdelivr.com/v1/package/gh/<r>@main` | **可用**，返回完整文件树（OpenClaw 4519 文件、Nod 1407 文件） | 路径定位 [实测结果] |
| `cdn.jsdelivr.net/gh/<r>@main/<path>` | **可用**，返回单文件原文，逐行编号后作为行号依据 | 源码/文档取证 [实测结果] |
| `WebFetch https://github.com/<r>` | 可用（OpenClaw 根目录页、WakeGate README） | 交叉验证 [实测结果] |
| **认证 `api.github.com`**（本机 `gh auth token`，Bearer） | **限流已解除**：`/rate_limit` 实测 `limit 5000 / used 23 / remaining 4977` | 精确元信息、目录树、单文件 base64、锁定 commit SHA 复核 [实测结果] |

取证方法：`curl` 取回单文件原文后由 Python 逐行编号，行号即文件内真实行号；源码摘录均为原文复制，未改写。GitHub URL 统一写作 `https://github.com/<r>/blob/main/<path>#L<a>-L<b>`。**认证通道恢复后已用 `contents/<path>?ref=<commit-sha>` 锁定 SHA 复核全部关键行号，详见「附录 A」** [实测结果]。token 仅在 shell 变量 `TOKEN="$(gh auth token)"` / 进程环境 `GH_TOKEN` 中流转，未打印、未写入任何文件、未进入本报告 [实测结果]。

### 0.2 [风险] 通道局限（影响证据强度）

1. 初版单文件正文来自 **jsdelivr CDN 的 `@main` 镜像**，其与 GitHub `main` 分支某一精确 commit 的对应关系当时无法验证；**认证 API 恢复后已用 `?ref=<sha>` 锁定版本逐条复核 16 处关键摘录，其中 15 处行号与内容一致、1 处因 commit 变化出现实现重构（见附录 A.6）** [实测结果][风险]。
2. **已更正**：jsdelivr 文件树列出的 `docs/automation/cron-vs-heartbeat.md`、`src/cron/service/timer.ts`、`src/cron/service/ops.ts`、`src/infra/heartbeat-runner.scheduler.test.ts` 经认证 API `contents/<path>?ref=4eb318d5eea7` 核实为 **`404 Not Found`，即 main 该 commit 中不存在**（jsdelivr 树索引滞后）；`src/cron/service/state.ts` 与 `src/cron/service.ts` 则**已成功取到正文**（690 行 / 324 行），不再是 [未验证]。详见附录 A.4 [实测结果][风险]。
3. OpenClaw HEAD 是**高频推进的时间序列**，非单一值：限流前匿名 `7ad0c95ab6c3`（08:51:03Z）→ WebFetch 页面 `db964b78f69cb4892dd2bf71584e86b2dde74940` → 主 Agent 认证实测 `4eb318d5eea7`（09:04Z）→ 本次认证 API `/commits/main` `7c36f1a9d92cfa921f94bfd515c3ac7eba628df7`（09:13:13Z）。本报告所有锁定 SHA 取证统一用 `4eb318d5eea7`，并在附录 A.2 记录完整序列 [实测结果][风险]。
4. `github.com` 网页在 `curl` 直连下超时（`http=000`），仅 WebFetch 可用 [实测结果]。
5. **OpenClaw 认证 `git/trees/main?recursive=1` 超时**：150s 仅收到 `6,230,603 / 17,249,359` bytes，JSON 未闭合（`JSONDecodeError: Unterminated string starting at: line 1 column 6230591`）。故「目录结构」改用认证非递归 tree（100 条顶层）+ 分目录 `contents/<dir>` 取证，真实回显与下一条可复现命令见附录 A.3 [实测结果][风险]。
6. **jsdelivr 树与认证 API 树不完全一致**：jsdelivr 列 OpenClaw 4519 blob / Nod 1407 blob；认证 API 列 Nod `truncated: false, entries: 1541, blobs: 1414`。结论：凡涉及精确路径存在性，一律以认证 API 为准 [实测结果][风险]。
7. **同一行号在不同 commit 内容可变**：Nod `src/server/schedules.ts:315` 在早期快照为 `OR (u.status='waiting' AND NOT ${supersededSql(...)})`，锁定 `f4fe0e317425` 后为 `OR (${waitingTurnSql('u')}))`（对应 HEAD commit `fix(tasks): dispatch planned checks under the thread lock (#745)`）。防重复调度语义未变，但逐字摘录须绑定 SHA [实测结果][风险]。
8. 认证 `/license` 端点对 `LowEntropyAI/awesome-proactive-agent` 返回 `Not Found`，明确该索引仓库**无 LICENSE 文件** [实测结果]。

### 0.3 标注含义 [架构建议]

`[源码证据]`=仓库实际源码/文档文件（须带 GitHub URL + 文件路径:行号 + 具体标识符）；`[实测结果]`=本次工具实测输出；`[项目文档]`=仓库内 docs/README 陈述；`[架构建议]`=针对 JarvisAI 的推断与设计；`[未验证]`=无法取证；`[风险]`=证据局限或设计隐患。

---

## 1. OpenClaw（openclaw/openclaw）

### ① 仓库信息与分支 / 最新稳定版本 [实测结果]

- 默认分支 `main`；`full_name=openclaw/openclaw`；`archived=false`；`fork=false`；star `394377`；`size=14,169,841` KB（约 14 GB）；`pushed_at=2026-11-12T08:52:38Z`。
- license `MIT`（API `license.spdx_id`）。
- 最新 release `v2026.11.3`（`published_at=2026-11-10T18:53:07Z`）；最新 tag `v2026.11.5-beta.2`；`branches` 共 30 个。
- HEAD：`7ad0c95ab6c3`（API）；`db964b78f69cb4892dd2bf71584e86b2dde74940`（WebFetch 页面）。
- `package.json` 版本 `2026.11.3` [源码证据] `https://github.com/openclaw/openclaw/blob/main/package.json#L3` `version`。
- 约 14 GB 体量，禁止整包下载，故全程走 API contents 失败后的 CDN 定向单文件取证 [实测结果][风险]。

### ② LICENSE 原文关键条款 [源码证据]

`https://github.com/openclaw/openclaw/blob/main/LICENSE#L1-L9` `MIT License / Copyright (c) 2026 OpenClaw Foundation`：

```
1: MIT License
2:
3: Copyright (c) 2026 OpenClaw Foundation
4:
5: Permission is hereby granted, free of charge, to any person obtaining a copy
6: of this software and associated documentation files (the "Software"), to deal
7: in the Software without restriction, including without limitation the rights
8: to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
```

`https://github.com/openclaw/openclaw/blob/main/LICENSE#L10-L14`：唯一条件为「保留版权声明与本许可声明」，含 `"AS IS"` 无担保与免责。商用/修改/再分发允许，仅需保留声明 [源码证据]。

### ③ 目录结构 [实测结果][源码证据]

文件树共 4519 个 blob。顶层目录（WebFetch 根目录页 + jsdelivr 树）：`.agents`、`.claude`、`.github`、`.openclaw/worktree-profiles`、`.vscode`、`CHANGELOG`、`apps`、`config`、`crates`、`custodian-skills`、`deploy`、`docs`、`examples`、`extensions`、`git-hooks`、`packages`、`patches`、`qa`、`scripts`、`security`、`skills`、`src`、`test`、`tools/solid-lint`、`ui`；根文件含 `.ci-policy.md`、`.crabbox.yaml`、`.env.example`、`package.json`、`README.md` 等。

与主动智能强相关的子树 [实测结果]：

- `src/auto-reply/`（heartbeat、reply 队列、自动回复）
- `src/cron/`（30 个文件：`service/`、`isolated-agent/`、`schedule.ts`、`types.ts`、`store.ts`、`run-log.ts`）
- `src/agents/tools/`（工具集，含 `cron-tool.ts`、`openclaw-tools.ts` 注册入口）
- `src/agents/sandbox/`（沙箱与工具策略）
- `docs/automation/`、`docs/gateway/heartbeat.md`、`docs/concepts/agent-loop.md`、`docs/concepts/queue.md`、`docs/tools/exec-approvals.md`
- `apps/macos/Sources/OpenClaw/`（`CronJobEditor.swift`、`CronJobsStore.swift`、`CronModels.swift`、`HeartbeatStore.swift`、`ExecApprovals.swift`、`ExecApprovalsSocket.swift`、`PermissionManager.swift`）

### ④ 核心数据模型 [源码证据]

- **Cron 作业与投递**：`https://github.com/openclaw/openclaw/blob/main/src/cron/types.ts#L48-L79` `CronSchedule` / `CronSessionTarget` / `CronWakeMode` / `CronDeliveryMode` / `CronDelivery`：

```
59: /** Delivery mode for job completion output. */
60: type CronDeliveryMode = "none" | "announce" | "webhook";
63: export type CronDelivery = {
64:   mode: CronDeliveryMode;
65:   /** Resolve the owner's current direct-message route at execution time. */
66:   target?: "owner";
67:   directPolicy?: "allow" | "block";
...
74:   bestEffort?: boolean;
78:   failureDestination?: CronFailureDestination;
79: };
```

- **Session target 与 wake 策略**：`src/cron/types.ts:50-54` `CronSessionTarget = "main" | "isolated" | "current" | \`session:${string}\``、`CronWakeMode` [源码证据] `https://github.com/openclaw/openclaw/blob/main/src/cron/types.ts#L50-L54`。
- **状态库**：`package.json` `openclaw.databaseEngines = ["sqlite","postgres"]`，`schemaVersions.state = 39`、`agent = 41`，`postgresFamilies = ["state","agent","workboard","logbook","team-reports"]` [源码证据] `https://github.com/openclaw/openclaw/blob/main/package.json` `openclaw` 字段。
- **会话/写入所有权**：`docs/concepts/agent-loop.md:82` `activeWriterRunId` claim + `expectedWriterRunId` + SQLite writer queue + state-directory lock [项目文档]。
- **后台 job 的私有上下文**：`docs/gateway/heartbeat.md:192-214` `scratch`（存于 shared state DB，revision-guarded，`--expected-revision` 乐观锁）[项目文档]。
- **创建权限凭证**：`src/agents/tools/cron-tool.ts:8-12,26-28` `CronStreamExecPolicy` / `CronStreamExecApprovalReceipt` / `bindCronManagementGrant` / `bindCronRequesterGrant`；`:52-58` `cronCreateRequiresCreatorAuthority` / `capCronJobToolsAllowOnCreate` [源码证据]。

### ⑤ 核心执行流程调用链 [项目文档][源码证据]

主循环 `docs/concepts/agent-loop.md:20-24`：

```
1. `agent` RPC validates params, resolves the session ..., returns `{ runId, acceptedAt }` immediately.
2. `agentCommand` runs the turn: resolves model + ..., calls `runEmbeddedAgent`, and emits a fallback lifecycle end/error ...
3. `runEmbeddedAgent`: reserves the session controller turn before entering global capacity, ... streams assistant/tool deltas ...
4. `subscribeEmbeddedAgentSession` bridges runtime events to the `agent` stream: tool events to `stream: "tool"`, ...
5. `agent.wait` waits for the terminal outcome on a `runId` ...
```

[项目文档] `https://github.com/openclaw/openclaw/blob/main/docs/concepts/agent-loop.md#L20-L24` `agent / agentCommand / runEmbeddedAgent / subscribeEmbeddedAgentSession / agent.wait`。

调度链路：`src/cron/schedule.ts:11-13`（Croner 计算下次触发）→ `src/cron/service/*`（jobs/store/state/locked/timer 持久化与并发；部分文件 CDN 不可读 [未验证]）→ `src/agents/tools/cron-tool.ts:40` `createCronAutomationActions` → `src/cron/isolated-agent/run.ts` 执行 → `docs/concepts/agent-loop.md` 的 agent loop [源码证据][未验证]。

工具注册：`src/agents/openclaw-tools.ts:55-95` 逐个 `createXxxTool` 导入（`createAskUserTool`、`createCronTool`、`createMessageTool`、`createSessionsSpawnTool`、`createTaskSuggestionTools` 等）→ `src/agents/openclaw-tools.ts:29` `finalizeOpenClawTools`、`:39` `prepareOpenClawTools` [源码证据] `https://github.com/openclaw/openclaw/blob/main/src/agents/openclaw-tools.ts#L55-L62`。

工具调用拦截：`docs/concepts/agent-loop.md:118-135` plugin hooks `before_model_resolve` / `before_prompt_build` / `before_tool_call` / `after_tool_call` / `message_sending` / `session_start` / `gateway_start`；`:132-134` `{ block: true }`、`{ cancel: true }` 为终态拦截 [项目文档]。

### ⑥ 关键实现文件（路径:行号 + 标识符 + 源码摘录）

**(1) Heartbeat 提示词与静默令牌** [源码证据]
`https://github.com/openclaw/openclaw/blob/main/src/auto-reply/heartbeat.ts#L11-L16` `HEARTBEAT_PROMPT` / `HEARTBEAT_RESPONSE_TOOL_INSTRUCTIONS` / `HEARTBEAT_RESPONSE_TOOL_PROMPT`：

```
11: export const HEARTBEAT_PROMPT = `${HEARTBEAT_CONTEXT_PROMPT} If nothing needs attention, reply ${SILENT_REPLY_TOKEN}.`;
12: export const HEARTBEAT_RESPONSE_TOOL_INSTRUCTIONS =
13:   "Use heartbeat_respond to report the wake outcome. Set notify=false when nothing needs the user's attention. Set notify=true with notificationText only when the user should be interrupted.";
...
16: export const HEARTBEAT_RESPONSE_TOOL_PROMPT = `${HEARTBEAT_CONTEXT_PROMPT} ${HEARTBEAT_RESPONSE_TOOL_INSTRUCTIONS} ${HEARTBEAT_RESPONSE_TOOL_FALLBACK_INSTRUCTIONS}`;
```

`https://github.com/openclaw/openclaw/blob/main/src/auto-reply/heartbeat.ts#L17-L24` `INTERNAL_WAKE_TRANSCRIPT_PROMPTS`（`heartbeat` / `exec` / `cron` / `event` 四类唤醒来源），`:95-146` `stripHeartbeatToken`（判定 `shouldSkip`，抑制静默回复），`:149-155` `isHeartbeatAcknowledgementText` [源码证据]。

> **关键澄清**：`src/auto-reply/heartbeat.ts` 是**心跳响应的令牌清洗/提示词模块，不是后台轮询调度器**。定时唤醒由 `src/cron/` 的 automations 承担 [源码证据][项目文档]。

**(2) Heartbeat 已被迁移为普通 automation job** [项目文档]
`https://github.com/openclaw/openclaw/blob/main/docs/gateway/heartbeat.md#L12-L16`：

```
12: <Note>
13: Heartbeat monitoring now uses ordinary [automation jobs](/automation/cron-jobs).
14: Doctor converts existing monitors into editable jobs with their own schedules,
15: policies, scratch, and run history.
16: </Note>
```

`:133-138`：首次显式设置会为 ambient owner agent 提供一个启用的 **Proactive check** job，「runs every 30 minutes unless the provider supplies a different initial cadence」，使用主会话、等待空闲执行、投递到 owner DM；`:140-142` 只 provision 一次，Gateway 重启/配置重载不会重建，删除是持久选择 [项目文档]。

**(3) 内置调度器与事件触发** [项目文档]
`https://github.com/openclaw/openclaw/blob/main/docs/automation/cron-jobs.md#L12-L14`：

```
12: Automations are OpenClaw's built-in scheduler. The scheduler persists jobs, wakes the agent at the right time, and can deliver output to a chat channel, a webhook, or nowhere.
14: Manage automations with the `openclaw automations` CLI; `openclaw cron` remains an alias for the same commands.
```

`:56-68` 列出 `Schedule types` / `Event triggers (condition watchers)` / `Dynamic cadence (pacing)` / `Stream sources` / `/loop` 快捷方式；`:120-125` Inbound webhooks（外部 HTTP 触发）；`:91` `Unattended run contract`；`:116` `Retry behavior` [项目文档]。

**(4) Cron 计算与缓存** [源码证据]
`https://github.com/openclaw/openclaw/blob/main/src/cron/schedule.ts#L1-L13` `CRON_EVAL_CACHE_MAX` / `cronEvalCache` / `resolveCachedCron`：

```
1: /** Computes at/every/cron schedule timestamps with bounded Croner caching. */
11: const CRON_EVAL_CACHE_MAX = 512;
12: const DAY_MS = 86_400_000;
13: const cronEvalCache = new Map<string, Cron>();
```

`package.json` 依赖 `croner = 10.0.1` [源码证据] `https://github.com/openclaw/openclaw/blob/main/package.json` `dependencies.croner`。

**(5) Cron 工具创建权限与等待上限** [源码证据]
`https://github.com/openclaw/openclaw/blob/main/src/agents/tools/cron-tool.ts#L102-L103`：

```
102: const CRON_RUN_MAX_WAIT_MS = 10 * 60_000;
103: const CRON_RUN_ENQUEUE_TIMEOUT_MS = 60_000;
```

`:8-12` `cronCreateRequiresStreamExecAuthority`、`:53-58` `cronCreateRequiresCreatorAuthority` / `resolveCronCreatorExecToolTarget` / `capCronJobToolsAllowOnCreate`、`:69-75` `assertNoCronShellExecution` / `prepareCronStreamExecPolicy`、`:16-19` `CRON_MANAGEMENT_METHODS` / `isCronModelManagementAllowed` [源码证据]。

**(6) 三层权限（沙箱 / 工具策略 / 审批）** [项目文档][源码证据]
`https://github.com/openclaw/openclaw/blob/main/docs/gateway/sandbox-vs-tool-policy-vs-elevated.md#L8-L12`：

```
8: OpenClaw has three related but different controls:
10: 1. **Sandbox** ... decides **where tools run** ...
11: 2. **Tool policy** ... decides **which tools are available/allowed**.
12: 3. **Elevated** ... is an **exec-only escape hatch** from ordinary sandboxing
```

`https://github.com/openclaw/openclaw/blob/main/docs/tools/exec-approvals.md#L12-L15`：

```
12: Exec approvals are the **companion app / node host guardrail** for letting a
13: sandboxed agent run commands on a real host (`gateway` or `node`). Commands
14: run only when policy + allowlist + (optional) user approval all agree.
15: Approvals stack **on top of** tool policy and elevated gating.
```

`:25-30` 有效策略取「更严格者」，approvals 只能收紧不能放松；`:50-59` trust model / 精确 argv 与可执行文件绑定 [项目文档]。

`https://github.com/openclaw/openclaw/blob/main/src/agents/sandbox/tool-policy.ts#L42-L53` `mergeAllowlist`：

```
42: function mergeAllowlist(
43:   base: string[] | undefined,
44:   extra: string[] | undefined,
45:   defaultAllow: readonly string[],
46: ): string[] {
47:   // Preserve the existing sandbox meaning of `allow: []` => allow all.
48:   if (base?.length === 0) {
49:     return [];
50:   }
51:   const resolved = base ?? defaultAllow;
52:   return extra?.length ? uniqueStrings([...resolved, ...extra]) : [...resolved];
53: }
```

`https://github.com/openclaw/openclaw/blob/main/src/auto-reply/reply/commands-allowlist.ts#L30-L32` `AllowlistScope = "dm" | "group" | "all"` / `AllowlistAction = "list" | "add" | "remove"`；`:137` `handleAllowlistCommand`；`:148-153` `rejectUnauthorizedCommand` / `rejectNonOwnerCommand` [源码证据]。

**(7) 队列与并发** [项目文档]
`https://github.com/openclaw/openclaw/blob/main/docs/concepts/queue.md#L20-L26`：lane-aware FIFO，`main` lane `max(8, available CPU parallelism * 4)`，普通 lane 默认并发 1；前台工作最多领先 15s、后台 30s；`agents.defaults.maxConcurrent` 限制全局 main lane；`:33-39` 默认 `mode:"steer"`、`500ms` debounce、`cap:20`、`drop:"summarize"` [项目文档]。

**(8) 长期任务 / 后台 exec** [项目文档]
`https://github.com/openclaw/openclaw/blob/main/docs/gateway/background-process.md#L20-L26`：`yieldMs` 默认 10000ms、`background`、`durable`（Linux systemd user service）、`timeoutSeconds`、`elevated`、`host` 目标；`:47-62` completion wake（命令退出后唤醒会话继续工作，无需新消息）、`:62`「Don't emulate reminders or delayed follow-ups with `sleep` loops or repeated polling — use cron for future work」[项目文档]。

**(9) 静默与去重** [项目文档]
`https://github.com/openclaw/openclaw/blob/main/docs/gateway/heartbeat.md#L224-L232` `NO_REPLY` 静默、`record_result` / `no_change` 抑制自动投递、「A completed check that returns `NO_REPLY` does not need an extra final-answer model request」；`:78` 迁移后「Heartbeat-specific duplicate suppression and no-route skipping were removed」[项目文档]。

### ⑦ 依赖关系 [源码证据]

`https://github.com/openclaw/openclaw/blob/main/package.json`：`type: module`，`bin.openclaw = openclaw.mjs`，`engines.node = ">=24.16.0 <25 || >=26.1.0"`，`packageManager = pnpm@12.15.0`（带 sha512 完整性串）。

关键运行时依赖：`croner@10.0.1`（cron）、`@modelcontextprotocol/{client,core,node,sdk,server}`、`@anthropic-ai/sdk@0.137.0`、`@google/genai@2.32.0`、`express@5.3.0`、`@lydell/node-pty`、`@mozilla/readability`、`htmlparser2`、`esbuild@0.28.2`、`playwright`（dev）、`@types/pg`；私有 workspace 包 `@openclaw/ai = workspace:*`、`@openclaw/fs-safe`、`@openclaw/proc-safe`、`@openclaw/proxyline`。`scripts` 含 `android:*`、`build:docker`、`build:runtime`、`bench:*` 等，构建链路 `scripts/build-all.mts` [源码证据]。

### ⑧ 部署运行要求 [源码证据][项目文档]

- Node 版本严格锁定 `>=24.16.0 <25 || >=26.1.0`，包管理器 `pnpm@12.15.0` [源码证据]。
- 形态为本地 **Gateway 控制平面**：README `:70`「The Gateway is the local control plane for sessions, tools, events, and channel connections」；`docs/cli/cron.md:26`「Automation commands require a running Gateway」；`docs/cli/cron.md:18`「All automation mutations ... require `operator.admin`」，命令 payload 直接在 Gateway 进程执行而非 `tools.exec` [项目文档]。
- 数据库：SQLite 或 Postgres（state/agent/workboard/logbook/team-reports 五族 schema）[源码证据]。
- 多端：`apps/macos`（Swift）、`apps/ios`、`apps/android`（Kotlin）、`apps/shared/OpenClawKit`、`crates`（Rust）、`ui`；macOS 审批面板走 node host ↔ macOS app 本地 IPC（`docs/tools/exec-approvals.md:70-71`）[项目文档]。
- 沙箱执行需 Docker（`docs/gateway/sandbox-vs-tool-policy-vs-elevated.md:49-57` bind mounts / docker.sock）[项目文档]。

### ⑨ 性能与资源消耗 [项目文档][源码证据][未验证]

| 项 | 实测/文档值 | 出处 |
|---|---|---|
| Proactive check 默认间隔 | 每 30 分钟（provider 可给不同初始 cadence） | `docs/gateway/heartbeat.md:133-135` [项目文档] |
| Cron 表达式求值缓存 | `CRON_EVAL_CACHE_MAX = 512` 条 | `src/cron/schedule.ts:11` [源码证据] |
| Cron 运行等待上限 | `CRON_RUN_MAX_WAIT_MS = 10min`，入队超时 `60s` | `src/agents/tools/cron-tool.ts:102-103` [源码证据] |
| 队列并发 | `main` lane `max(8, CPU*4)`，普通 lane 1；全局 `agents.defaults.maxConcurrent` | `docs/concepts/queue.md:20-25` [项目文档] |
| 批处理 debounce | 500ms；优先级领先上限 15s / 30s | `docs/concepts/queue.md:21,37` [项目文档] |
| exec 后台化 | `yieldMs` 默认 10000ms（clamp 10–120000）；`timeoutSeconds` 默认 1800；`cleanupMs` 1800000 | `docs/gateway/background-process.md:20,68-80` [项目文档] |
| 输出上限 | 内存聚合 200000 字符，pending 每流 30000 字符 | `docs/gateway/background-process.md:69-70` [项目文档] |
| 模型调用 | `NO_REPLY` 完成不触发额外最终回答模型请求；静默回复令牌清洗在本地 | `docs/gateway/heartbeat.md:231-232`、`src/auto-reply/heartbeat.ts:95` [项目文档][源码证据] |
| 调度器 tick / 轮询间隔、并发上限数值、单 job 模型调用次数 | 未在可读取文件中找到 | [未验证] |

### ⑩ 限制与已知问题 [项目文档][风险]

1. **Heartbeat 迁移是破坏性升级**：`docs/gateway/heartbeat.md:92-97`「shared-state database advances to schema 30 so an older Gateway cannot run these jobs」，要求升级前备份、回滚需恢复备份；`:100-105` agent schema 31，旧 `heartbeat_outcomes` 表仅保留用于迁移 [项目文档]。
2. **迁移范围有限**：`:107-110` 只支持 2026 年 7 月之后的 heartbeat 配置与任务形状，更老形状不在迁移范围 [项目文档]。
3. **旧去重行为被移除**：`:78` 迁移后「Heartbeat-specific duplicate suppression and no-route skipping were removed: repeated updates can be delivered」——即迁移后可能重复投递 [项目文档][风险]。
4. `scratch` 不是调度器：`:216-218`「Scratch is not a scheduler」，运行时不解析 `tasks:` 块、不读 `HEARTBEAT.md` [项目文档]。
5. 审批非 per-user 授权边界：`docs/tools/exec-approvals.md:54`「Approvals reduce accidental execution risk, but are **not** a per-user auth boundary or filesystem read-only policy」；`:67-68`「Do not combine ask-mode exec with unrestricted computer use for a model you do not trust. This is hardening, not an isolation boundary.」[项目文档][风险]。
6. 文件输入限制：`docs/cli/cron.md:37` 拒绝 FIFO/特殊文件 [项目文档]。
7. CDN 未返回正文的调度实现文件（`service/timer.ts`、`service/state.ts`、`service/ops.ts`）与 `docs/automation/cron-vs-heartbeat.md` **[未验证]** [风险]。
8. 14 GB 仓库、`node` 版本严格、30 个分支、多语言多端，集成与构建成本极高 [实测结果][风险]。

### ⑪ 二次开发难度 [架构建议]

**极高**。理由：4519 文件 + 14 GB 体量 [实测结果]；TS 主仓却含 Swift/Kotlin/Rust/Electron 多端，`workspace:*` 私有包与 `schemaVersions` 双库版本（state 39 / agent 41）[源码证据]；Gateway 是唯一控制平面，automations、审批、队列、会话写入所有权全部耦合在该进程内；`operator.admin` 权限模型与设备配对（`docs/gateway/authentication.md`）是全局前提。抽取单个机制（如「静默结果」「writer claim」「三层权限」）可行，抽取整套调度/授权子系统成本高 [架构建议]。

### ⑫ 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

**建议作为「机制参考」，不建议整体复用或引入任何代码/依赖**。理由：现有 JME 已是 FastAPI 服务（127.0.0.1:8777 + API Token），OpenClaw 的 Gateway + SQLite/Postgres 双 schema + 多端客户端会形成第二套控制平面与存储，直接违反「不允许引入第二套完整记忆系统或替换 SQLite/FTS5/Qdrant」约束。可借鉴的是：分级投递（`CronDeliveryMode` none/announce/webhook）、`NO_REPLY` 静默与省模型、writer-claim 幂等写入、队列并发上限与 debounce、sandbox/tool-policy/approvals 三层权限拆分、scratch 的 revision-guarded 乐观锁 [架构建议]。

### 1.13 八项重点能力逐项核实（本仓库源码 vs 外部服务）

| 能力 | 本仓库源码/文档证据 | 结论 |
|---|---|---|
| Heartbeat 配置/调度实现 | `src/auto-reply/heartbeat.ts:11-24,95-155`（提示词/令牌清洗）；`docs/gateway/heartbeat.md:12-16`（已迁移到 automation jobs）；`src/infra/heartbeat-runner.scheduler.test.ts`（文件树中存在，正文 **[未验证]**） | **调度不在 heartbeat 模块**，由 `src/cron/` automations 承担；独立心跳后台轮询在本仓库已被废弃 [源码证据][项目文档] |
| 定时任务 cron/scheduler | `docs/automation/cron-jobs.md:12-14`；`src/cron/schedule.ts:1-13`（Croner）；`src/cron/types.ts:48-79`；`package.json` `croner@10.0.1`；`src/agents/tools/cron-tool.ts` | **在本仓库源码里**，依赖第三方库 `croner`（npm 包，非外部服务）[源码证据] |
| 事件触发 | `src/auto-reply/heartbeat.ts:17-24` `event` 唤醒来源；`docs/automation/cron-jobs.md:64-68` `Event triggers (condition watchers)` / `Stream sources`；`:120-125` inbound webhooks；`docs/concepts/agent-loop.md:100-103` `HOOK.md` command hooks；`:118-128` plugin hooks | **在本仓库源码/文档里**，含外部 HTTP webhook 入口 [源码证据][项目文档] |
| 工具调用与工具注册 | `src/agents/openclaw-tools.ts:55-95`（逐个 `createXxxTool`）；`src/agents/tools/common.ts` `AnyAgentTool`；`docs/concepts/agent-loop.md:151-163` 工具执行；`docs/tools/index.md` | **在本仓库源码里** [源码证据] |
| 长期任务 | `docs/gateway/background-process.md:9-62`（后台 exec、completion wake、`durable` systemd 服务、`process poll`）；`src/agents/bash-tools.process.ts` | **在本仓库源码/文档里**；`durable` 依赖 Linux systemd [项目文档] |
| Agent 主动运行机制（后台循环/主循环） | `docs/concepts/agent-loop.md:9-24`（完整 run sequence）；`docs/concepts/queue.md:11-29`（in-process FIFO 队列）；`docs/automation/cron-jobs.md:12`（scheduler persists jobs, wakes the agent） | **在本仓库源码/文档里**，由 Gateway 进程内的 agent loop + cron scheduler + queue 三者构成 [项目文档] |
| 后台任务状态管理（状态机/持久化） | `docs/concepts/agent-loop.md:82`（`activeWriterRunId` claim、SQLite writer queue、state-directory lock）；`docs/gateway/heartbeat.md:41-46`（job run history / scratch / scheduling anchor / pending slots / disabled 与 auto-disabled 状态）；`docs/gateway/heartbeat.md:93-105`（schema 30/31）；`src/cron/run-log.ts`、`src/cron/store.ts`（文件树存在） | **在本仓库里**，持久化在 shared state DB；部分 service 文件 CDN 不可读 **[未验证]** [源码证据][项目文档] |
| 权限控制与审批（allowlist/确认/沙箱） | `docs/tools/exec-approvals.md:12-35,50-59`；`docs/gateway/sandbox-vs-tool-policy-vs-elevated.md:8-12`；`src/agents/sandbox/tool-policy.ts:42-53`；`src/auto-reply/reply/commands-allowlist.ts:30-32,137-153`；`docs/cli/cron.md:18` `operator.admin`；`apps/macos/.../ExecApprovals.swift`、`PermissionManager.swift`（文件树存在） | **在本仓库源码/文档里**，是「本机 Gateway + 配对 node 主机」的宿主侧护栏，不是外部服务 [源码证据][项目文档] |

**外部服务依赖核实**：README `:75` 说明支持 hosted 与 local model providers——**模型推理可能依赖外部 LLM 服务**；README `:70` Gateway 是本地控制平面；`docs/cli/cron.md:28-29` 远程/显式 URL 目标仍需设备认证与配对。除模型 provider 与用户自配的 channel 外，主动调度/审批/状态管理均在本仓库内 [项目文档][风险]。

---

## 2. Nod（n8n-io/nod）

### ① 仓库信息与分支 / 最新稳定版本 [实测结果]

- 默认分支 `main`；`archived=false`；star `600`；`size=69,718` KB（约 70 MB）；`pushed_at=2026-11-12T08:53:22Z`；license `Apache-2.0`。
- 最新 release `nod-v0.6.2`（`2026-11-11T07:30:27Z`）；HEAD `33a7f99b3c85`（`fix(desktop): trust operating system certificates for server connections`，2026-11-12T07:52:14Z）；`branches` 12 个，其中含 `claude/inline-approval-cards`（与「内联审批卡片」相关）[实测结果]。
- 描述：「Open source personal agent with its own computer ... and asks before it acts」[实测结果]。

### ② LICENSE 原文关键条款 [源码证据]

`https://github.com/n8n-io/nod/blob/main/LICENSE#L1-L9`：

```
2:                                  Apache License
3:                            Version 2.0, January 2004
4:                         http://www.apache.org/licenses/
6:    TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION
8:    1. Definitions.
```

即 Apache License 2.0 全文（11339 bytes），含专利授权与 NOTICE 要求；根目录另有 `NOTICE`（469 bytes）[源码证据] `https://github.com/n8n-io/nod/blob/main/NOTICE`。Apache-2.0 允许商用/修改/再分发，需保留 LICENSE/NOTICE 与变更声明，含专利报复条款 [源码证据]。

### ③ 目录结构 [实测结果][源码证据]

文件树 1407 blob。根目录：`src/`、`docs/`、`desktop/`、`deployment/`、`evals/`、`tests/`、`scripts/`、`public/`、`patches/`、`.github/`，根文件 `package.json`(4370)、`pnpm-lock.yaml`(318230)、`pnpm-workspace.yaml`、`compose.yaml`、`Dockerfile.browser`、`Dockerfile.workspace`、`.env.example`、`index.html`、`vite.config.ts`、`AGENTS.md`(47149)、`README.md`、`LICENSE`、`NOTICE`、`SECURITY.md`。

`src/` 分层：`src/server/`（`approvals.ts` 886 行、`schedules.ts` 1016 行、`trust.ts` 435 行、`trust-jev-*.ts`、`tasks.ts`、`task-classification.ts`、`communication.ts`）、`src/runtime/`（`tools.ts` 1227 行、`skills/schedules-and-watches/SKILL.md`）、`src/web/`（`pages/prepared.tsx`、`pages/tasks.tsx`、`components/plan-controls.tsx`、`chat-tools.tsx`）、`src/shared/`（`trust.ts`、`task-status.ts`、`proactivity.ts`、`untrusted.ts`）、`src/providers/agent-browser/`、`src/ports/agent.ts` [实测结果]。

### ④ 核心数据模型 [源码证据]

**(1) 任务状态机** `https://github.com/n8n-io/nod/blob/main/src/shared/task-status.ts#L3-L12` `taskLabels`：

```
3: export const taskLabels: Record<TaskStatus, string> = {
4:   queued: 'Queued',
5:   failed: 'Failed',
6:   working: 'Working',
7:   needs_you: 'Needs you',
8:   waiting: 'Waiting',
9:   scheduled: 'Checking back',
10:  done: 'Done',
11:  cancelled: 'Stopped',
12: };
```

`:14-18` `taskHeadline`：`needs_you` 返回 `task.question`，`failed` 提示「Reply to continue, or stop the task」[源码证据]。

**(2) 主动问题 ProactiveIssue（含冷却/反馈字段）** `https://github.com/n8n-io/nod/blob/main/src/shared/proactivity.ts#L16-L37`：

```
16: export interface ProactiveIssue {
17:   id: string;
18:   url: string;
19:   matterKey: string;
20:   primary: Pick<ProactiveEvidence, 'sourceId' | 'id'>;
21:   category: ProactiveCategory;
...
26:   draft: string;
27:   unknowns: string[];
28:   sources: Array<ProactiveEvidence & { label: string; url?: string; checkedAt: string }>;
29:   state: 'open' | 'offered' | 'resolved' | 'dismissed';
30:   impact: 'low' | 'medium' | 'high';
31:   deadline: string | null;
32:   nextCheck: string | null;
33:   snoozedUntil: string | null;
34:   notifiedAt: string | null;
35:   feedback: 'useful' | 'not_useful' | null;
36:   updatedAt: string;
37: }
```

`:2-14` `ProactiveEvidence` / `sourceVersions`（按 `[sourceId,id,version]` 排序去重，作为幂等/版本比对基础）；`:38-47` `ProactivityView`（issues + coverage 状态 `pending/ready/partial/unavailable/blocked/paused`）[源码证据]。

**(3) 审批表** `https://github.com/n8n-io/nod/blob/main/src/server/approvals.ts#L286-L301` `CREATE TABLE approvals`：

```
286:     id uuid PRIMARY KEY, owner_id text NOT NULL, thread_id uuid REFERENCES threads(id),
287:     turn_id uuid REFERENCES turns(id), execution_turn_id uuid REFERENCES turns(id),
288:     action text NOT NULL, args jsonb NOT NULL, status text NOT NULL DEFAULT 'pending',
289:     created_at timestamptz NOT NULL DEFAULT now(),
290:     source_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
291:     confirmation_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
292:     result jsonb
293:   );
301:     UPDATE approvals SET status='uncertain' WHERE status='executing';
```

`:260-263` 状态枚举 `'asked' | 'approved' | 'declined' | 'executed' | 'expired' | 'uncertain'`；`:265-275` `confirmation_changed` 分析事件（含 `action_kind`）[源码证据]。

**(4) 审计/信任账本** `https://github.com/n8n-io/nod/blob/main/src/shared/trust.ts#L1-L34` `TrustSource = 'chat'|'task'|'started'|'schedule'|'event'|'check'|'resume'`、`TrustBecause`、`TrustEntry`（`at/title/source/channel/error/costUsd/models/actions`）；`:41-58` `TrustView`（周/月用量、`monthlyUsd` 上限、`backgroundUsd`、outside 成本）[源码证据]。

**(5) 调度表** `https://github.com/n8n-io/nod/blob/main/src/server/schedules.ts#L377-L400` `schedules`（`cron/time_zone/enabled/revision/next_run_at/job_id/delivery_channel/watch/watch_marker/baseline_observation`）与 `schedule_runs`（`UNIQUE(schedule_id, schedule_revision, scheduled_for)` 幂等约束）；`:114-119` `ScheduleJob`、`:120-139` `ScheduleProvenance` [源码证据]。

### ⑤ 核心执行流程调用链 [项目文档][源码证据]

- 每轮对话在 Pi session 中执行，所有工具调用经过「一个 turn guard」：`https://github.com/n8n-io/nod/blob/main/docs/src/content/docs/how-it-works/agent-runtime.md#L10`「`src/runtime` runs each turn in a Pi session. Every tool call goes through one turn guard.」[项目文档]。
- `:141-166` turn guard 流程图与顺序约束：`apps` 与每个 MCP 工具调用都要过 server 的 trust check；「A call acts only once every `apps` or `manage_personal_context` call issued before it in the turn is decided」，若前面有调用需要确认，后续调用不能执行 [项目文档]。
- 主动链路：`src/runtime/tools.ts:255-256` `proactive_issue` 工具定义 → `src/runtime/tools.ts:917` `bind(toolDefinitions.proactive_issue, ...)` → `src/shared/proactivity.ts` 的 `ProactiveIssue` → `src/web/pages/prepared.tsx:9-10` `PreparedWork` 页面 `/api/prepared/${id}` 展示 draft/unknowns/sources [源码证据]。
- 定时链路：`src/server/schedules.ts:188` `createSchedules` → `:223-232` `nextOccurrence` / `enqueue`（`scheduler.send` 到队列 `'scheduled-task'`）→ `:268` `dispatch` → `:340-350` `enqueueTurn`（`source: 'schedule'`, `background: true`）→ `:429-431` `scheduler.work` 消费 → `:402` `createQueue` 注册（`retryLimit: 5, retryDelay: 15, retryBackoff: true`）[源码证据]。
- 审批链路：`src/server/approvals.ts:244` `createApprovals` → `:449-461` `describe` 生成确认问题 → `:494-510` 写入 `approvals` 表 + 确认消息 → `:530` 返回 `{ [appConfirmation]: question }` → `:543-577` `confirmationFor` / `answerChat` 解析用户回复 → `:581-663` `acceptChat`（`FOR UPDATE OF a` 行锁、状态校验、`enqueueTurn` 派发 `resume` 轮、更新 `status='confirmed'|'declined'`）→ `:97-125` `confirmedOutcome` 把一次性执行结果回注 [源码证据]。

### ⑥ 关键实现文件（路径:行号 + 标识符 + 源码摘录）

**(1) 执行前确认：批准/拒绝的指令边界** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/server/approvals.ts#L620-L622` `acceptChat` 内 `prompt`：

```
620:     const prompt = approved
621:       ? 'The user confirmed the exact saved action. The trusted worker must execute that snapshot once before continuing. Do not substitute an action or execute it yourself.'
622:       : 'The user declined the saved action. Do not execute it or ask for it again. Continue only other already-authorized work, or finish quietly.';
```

**(2) 一次性执行与防重复** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/server/approvals.ts#L116-L124` `confirmedOutcome`：

```
116:     return `The exact action confirmed by the user was executed once by the trusted worker. Do not repeat it.${resumed ? ' Continue from its result.' : ''}${paused ? ' The schedule is paused...`
123:     ? `The action the user confirmed failed or was interrupted and will not be retried. Its outcome is uncertain, so check the app before trying it again. Do not report it as done.${failure}
124:     : `The action the user confirmed did not run, so nothing was done. Do not report it as done.${failure}`;
```

`:93-95` `conflict`（过期/已处理/turn 改变 → 409）、`:383-402` 同一 pending/uncertain 动作抛冲突、`:414`「This turn is already waiting for an answer. Ask again after it.」、`:655-659` 更新 `status` 与 `execution_turn_id` [源码证据]。

**(3) 授权来源：只有四类字段算「用户指令」** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/server/trust-jev-policy.ts#L3-L4` `jevPolicy.policy.authority`：

```
3:     authority:
4:       'Only userMessages, scheduledTaskInstruction, standingInstruction and userRules contain owner instructions. An assistant message only explains the concrete proposal that an owner reply ...'
```

`:14` `lastingRules`「An applicable prohibition or ask-first rule wins over a grant or a new request」；`:15-16` `background`「A schedule instruction grants its stated work ... Asking to be told or alerted does not ask for an email, public...」；`:65-73` `ask_first` / `forbidden` 特征 `direction: -1`（否决）；`:120-123` `new_setting_grant`（改动 Nod 自身规则/日程/通知/限额/记忆缺少 owner 授权则否决）；`:141-156` `effect.choices`（read/prepare/send/delete/purchase/book/event/update/settings/sign_in/unknown）[源码证据]。

**(4) 信任检查器入口** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/server/trust.ts#L12-L33` `TrustReason`、`checkInstructions`、`rulesInstructions`、`answerInstructions`；`:14-17`「run is true only when the user's own words ask for this kind of action on this target」；`:40-47` `createTrust` / `createTrustReview` [源码证据]。

**(5) 调度防重复** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/server/schedules.ts#L309-L333`：

```
313:             `SELECT 1 FROM schedule_runs r JOIN turns u ON u.owner_id=r.owner_id AND u.session_id=r.turn_id
314:              WHERE r.owner_id=$1 AND r.schedule_id=$2 AND (u.status IN ('queued','running')
315:                OR (u.status='waiting' AND NOT ${supersededSql('u', 'newer.started_at>=u.started_at')})) LIMIT 1`,
...
322:         if (
324:           row.watchMarker === unchanged &&
331:           ).rows[0]?.status === 'succeeded'
332:         )
333:           return true;
```

即上次运行仍 queued/running/waiting，或 `watch_marker` 未变且上次成功，则跳过本次，不重复触发 [源码证据]。`:402` `createQueue('scheduled-task', { retryLimit: 5, retryDelay: 15, retryBackoff: true })` [源码证据]。

**(6) 任务准备 prep 页面** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/web/pages/prepared.tsx#L9-L10` `PreparedWork` / `/api/prepared/${id}`；`:35-41` `state === 'resolved' | 'dismissed'` 提示；`:42-44` `data.draft` 草稿；`:45-53` `data.unknowns`「Needs checking」；`:55-75` `data.sources` 来源列表（含 `safeMessageLink` 外部链接白名单）[源码证据]。

**(7) 主动工具注册** [源码证据]
`https://github.com/n8n-io/nod/blob/main/src/runtime/tools.ts#L34-L55` `taskRouting` / `personalActions`（含 `schedule_list/create/update/pause`、`prepared_list`、`prepared_update`、`proactive_issue`）；`:255-256` `defineTool('proactive_issue', ...)`；`:815` `nodTools(turn, skills)`；`:917` `bind(toolDefinitions.proactive_issue, ...)` [源码证据]。

**(8) 确认卡片与授权边界的项目文档** [项目文档]
`https://github.com/n8n-io/nod/blob/main/docs/src/content/docs/trust/approvals.mdx#L122-L138`：`:124`「Your selected model writes the question from a frozen copy of the complete action, its arguments and account details」；`:130`「Generating a question doesn't approve anything」；`:134` 单独一个模型只读用户回复判断 yes/no；`:136`「A yes runs that exact saved action once, on the account shown. A different recipient or payload needs a new question」；`:138`「Within one task ... Nod asks one question at a time」；`:85`「In a scheduled run or background work, nobody is waiting to answer, so the action doesn't run and Nod doesn't ask you」[项目文档]。

`(9)` README 中「asks before it acts / asks before it speaks for you」原文 [项目文档] `https://github.com/n8n-io/nod/blob/main/README.md#L8`、`#L40`、`#L46`（审批示意图 `docs/src/assets/readme/approval.webp`）。

### ⑦ 依赖关系 [项目文档][源码证据]

README `:159`「Built with TypeScript on Node.js 24, Fastify, React, PostgreSQL with pg-boss, the Pi agent runtime, agent-browser, Composio, MCP, and Electron」[项目文档]。
`compose.yaml`：`postgres:17-alpine`（端口 `127.0.0.1:54329:5432`）、`browser`（`Dockerfile.browser`，`cap_drop:[ALL]`、`read_only:true`、`mem_limit:8g`、`cpus:6`）、`workspace`（`Dockerfile.workspace`，`mem_limit:8g`、`cpus:4`）[源码证据] `https://github.com/n8n-io/nod/blob/main/compose.yaml#L1-L50`。
`.env.example`：`PORT=4310`、`NOD_HOST=127.0.0.1`、`NOD_DATA_ROOT=.local`、`DATABASE_POOL_MAX=12`、`LLM_PROVIDER` + 20 余家模型 provider key 变量 [源码证据]。
`docs/how-it-works/agent-runtime.md:56` Pi 用 `@earendil-works/pi-schema` 做工具参数 JSON Schema 校验；`:177` 每个 MCP server 工具映射为 `mcp__<server>__<tool>` 延迟加载工具 [项目文档]。

### ⑧ 部署运行要求 [源码证据][项目文档]

- macOS/Linux：Node.js 24.21+ 、pnpm、Docker，然后 `pnpm start`（README `:256-262`）；Windows 有 `desktop/runtime/windows-guest.py` / `windows.mjs` / WSL+Docker 路线（`desktop/runtime/` 文件树）[项目文档][实测结果]。
- 数据库 PostgreSQL 17 + pg-boss 队列；浏览器与工作区为受限 Docker 容器（只读根文件系统、cap_drop、CPU/内存上限）[源码证据]。
- 模型：用户自带 provider key（`.env.example` 列出 OpenAI/Anthropic/Gemini/OpenRouter/Bedrock 等）[源码证据]。
- 连接服务：README `:204`「app connections go through a connection service that n8n hosts by default」——**存在外部托管依赖** [项目文档][风险]。

### ⑨ 性能与资源消耗 [源码证据][项目文档][未验证]

| 项 | 值 | 出处 |
|---|---|---|
| 定时队列 | `'scheduled-task'`，`retryLimit:5`、`retryDelay:15`、`retryBackoff:true` | `src/server/schedules.ts:22,402` [源码证据] |
| 数据库连接池 | `DATABASE_POOL_MAX=12` | `.env.example` [源码证据] |
| 浏览器/工作区容器 | 各 `mem_limit:8g`；cpus 6 / 4 | `compose.yaml` [源码证据] |
| 工具搜索裁剪 | 返回 >6 个工具时仅前 3 个保留完整 schema，其余进索引 | `agent-runtime.md:79` [项目文档] |
| 上下文窗口 | 低于 65,536 tokens 时每轮只加载一个详细工具 | `agent-runtime.md:96` [项目文档] |
| 图片上限 | 单图 3.75 MiB、合计 16 MiB/消息 | `agent-runtime.md:87` [项目文档] |
| 信任检查模型调用 | checker 默认用所选模型最低 reasoning；可用小模型/决策模型；读回复可另用 decision model | `approvals.mdx:42-44`、`src/server/trust-jev-policy.ts`（JEV 多特征判断）[项目文档][源码证据] |
| 主动巡检频率 | `interval` 类参数（WakeGate `interval_minutes` 属索引项目，非 Nod）；Nod 自身调度 tick 未在可读源码中找到 | [未验证] |
| 并发上限、单次任务模型调用数 | 未取证 | [未验证] |

### ⑩ 限制与已知问题 [项目文档][风险]

1. README `:220`「Its safety check is a model's judgement, and Nod is a research preview」——**授权判断依赖模型判断，且产品为研究预览** [项目文档][风险]。
2. `approvals.mdx:159-160`「What the trust check doesn't cover」：只覆盖连接应用动作、可能提交的浏览器步骤、Nod 自身变更与登录；卡片录入走独立 payment approval [项目文档]。
3. `approvals.mdx:85` 定时/后台运行无人确认时，动作不执行且不发问（work 结束）——**主动场景下外部动作默认被抑制** [项目文档]。
4. `docs/trust/principles.mdx:34-35`「Honest about limits / Every control says what it doesn't cover」[项目文档]。
5. 外部托管连接服务（README `:204`）、Electron 桌面端、Docker 依赖 [项目文档][风险]。
6. `src/server/trust-jev-model.json`(96076 bytes)、`trust-jev-policy.ts`(180 行) 构成 LLM 判定策略，判定质量依赖模型，存在 prompt injection 面（`src/shared/untrusted.ts`、`agent-runtime.md:183-185` 用 `untrusted_tool_result` 包裹外部结果）[源码证据][风险]。

### ⑪ 二次开发难度 [架构建议]

**中高**。`src/{server,runtime,web,shared,ports}` 分层清晰、单语言 TypeScript，`approvals.ts` / `schedules.ts` / `trust.ts` 边界明确，机制可 extraction。障碍：审批状态机与 PostgreSQL 表/行锁/`FOR UPDATE` 强耦合；`trust-jev-*` 是一套模型判定策略而非确定性规则；pg-boss 队列、Pi runtime、Electron、Docker 浏览器/工作区是运行前提；连接服务默认由 n8n 托管 [架构建议]。

### ⑫ 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

**首选参考项目，但只参考「机制」，不复用代码与存储层**。理由：Nod 的「执行前确认 → 冻结动作快照 → 用户 yes/no → 可信 worker 执行一次 → 结果回注 → 审计留痕」与现有 `ApprovalService`（用户审批后才写入正式记忆、`auto_save_enabled=False`）、「不允许主动智能绕过授权层执行外部操作」高度同构；`ProactiveIssue` 的 `state/snoozedUntil/notifiedAt/feedback/matterKey` 直接对应「L0–L5 分级、可查看/暂停/取消/审计、防重复打扰与冷却」需求 [架构建议][源码证据]。

**明确不建议复用**：PostgreSQL + pg-boss + `approvals`/`schedules`/`turns` 表体系（会引入第二套存储，违反约束）；`trust-jev` 以模型判断作为安全边界（应改为确定性规则 + 人工审批）；n8n 托管连接服务、Composio、Electron、Pi runtime [架构建议][风险]。

### 2.13 六项重点能力逐项核实（本仓库源码 vs 外部服务）

| 能力 | 本仓库源码/文档证据 | 结论 |
|---|---|---|
| 主动工作流 | `src/runtime/tools.ts:34-35` `taskRouting`、`:255-256` `proactive_issue`、`:917` bind；`src/shared/proactivity.ts:16-47`；`docs/use/tasks.md`（文件树存在） | **在本仓库源码里** [源码证据] |
| 任务准备 prep | `src/web/pages/prepared.tsx:9-80`（`/api/prepared/${id}`、draft/unknowns/sources/state）；`src/runtime/tools.ts:54-55` `prepared_list` / `prepared_update`；`docs/how-it-works/agent-runtime.md:38`「Private preparation starts on its own for every connected app... It never changes connected apps」 | **在本仓库源码/文档里**；读与私有草稿不需确认，写入/提交才需 [源码证据][项目文档] |
| 工具操作 | `src/runtime/tools.ts:187` `toolDefinitions`、`:815` `nodTools`；`agent-runtime.md:112-135` 工具表（`set_status` / `send_message` / `ask_user` / `pay` / `apps` / `task` / `mcp__*`）；`:141-166` turn guard | **在本仓库源码里** [源码证据][项目文档] |
| 执行前确认 ask before it acts | README `:8,40,46,220`；`src/server/approvals.ts:244,494-530,567-663`；`docs/trust/approvals.mdx:122-138` | **在本仓库源码里**，核心为冻结动作快照 + 一次性执行 [源码证据][项目文档] |
| 人机协作 | `src/shared/task-status.ts:7` `needs_you`；`agent-runtime.md:58`「Nod uses `ask_user` with clickable choices」、`:60` 服务端判定问题是否仍接受选项；`prepared.tsx` resolved/dismissed | **在本仓库源码/文档里** [源码证据][项目文档] |
| 用户授权机制（确认卡片/权限边界/审批状态） | `src/server/trust-jev-policy.ts:3-4,14-16,65-73,120-123,141-156`；`src/server/trust.ts:12-33,40-47`；`src/server/approvals.ts:260-263,286-301,655-659`；`docs/trust/approvals.mdx:163-169`（明确列出 `src/server/trust.ts`、`trust-basis.ts`、`communication.ts`、`approvals.ts` 为强制点）；`docs/trust/principles.mdx:16-36` 七条原则 | **在本仓库源码/文档里**，策略在服务端而非 prompt（`README.md:156`「Policy lives in the server, not the prompt」）[源码证据][项目文档] |

**外部服务依赖核实**：模型推理依赖用户配置的外部 provider（`.env.example`）；app 连接默认经 n8n 托管连接服务（README `:204`）；Composio、MCP server、agent-browser 为外部组件。授权/审批/确认状态机本身都在本仓库服务端 [项目文档][风险]。

---

## 3. Awesome Proactive Agent 索引（LowEntropyAI/awesome-proactive-agent）

### 3.1 仓库性质 [实测结果][项目文档]

- `main` 分支，API `license: None`（**索引仓库本身无 LICENSE 文件**），无 release、无 tag，HEAD `915ef8bd70d0`（`Add twelve proactive papers from the November 6 arXiv scan`，2026-11-06T15:08:35Z）[实测结果]。
- README `183,800` 字符 / `681` 行。章节：`Companion Guides`(32)、`Contents`(47)、`Scope`(69)、`Must Read`(101，分 Tier 1/2/3)、`Agents & Applications`(133)、`Projects & Products`(146)、`Streaming Proactivity`(158)、`Supporting Infrastructure`(174)、`Papers`(178)、`Benchmarks`(468)、`Tag Vocabulary`(591)、`Contributing`(636) [项目文档] `https://github.com/LowEntropyAI/awesome-proactive-agent/blob/main/README.md#L69-L101`。
- `README.md:71` 定义收录范围「anticipating needs, inferring latent intent, taking initiative, and deciding when to ask, suggest, remind, act, or remain silent」；`:75` 明确主动性可出现在「agent runtime（event, schedule, or heartbeat activation）、model policy、product workflow」三层 [项目文档]。
- **性质判定**：这是**论文/项目混合索引**，绝大多数条目是 arXiv 论文与 benchmark，带可运行代码的工程实现占比低；`README.md:148` 指向 `PROJECTS.md` 才是完整项目清单（本次未读，`README.md` 内自述）[项目文档][未验证]。

### 3.2 OpenClaw 在索引中的位置（交叉印证）[项目文档]

`README.md:114`「Persistent agent activation | **OpenClaw** · Heartbeat docs · Proactivity SDK」；`README.md:152`「Persistent runtimes and SDKs | OpenClaw, Hermes Agent, Letta Code, Proactivity SDK」——索引把 OpenClaw 归类为「持久激活运行时」。但索引链接指向 `https://docs.openclaw.ai/gateway/heartbeat`，而 OpenClaw 本仓库 `docs/gateway/heartbeat.md` 已声明 heartbeat 迁移为 automations，存在**索引滞后** [项目文档][风险]。

### 3.3 精选项目（最多 3 个，均给出索引中的原始条目名称与链接）

#### (1) WakeGate — `https://github.com/MIAOMIAO-owo/wake-gate` [项目文档][实测结果]

- **索引原始条目**：`README.md:156`「Supporting components | [WakeGate](https://github.com/MIAOMIAO-owo/wake-gate), memU, Screenpipe | Conditional wake-up, memory and observation layers; user-facing intervention ...」。
- **为什么值得研究 / 解决什么问题**：解决「停下来的 AI 何时该自己醒」——把主动性与定时消息分离：定时只做本地判定（不烧模型 token），只有「该找」时才唤醒会话，醒后由 Agent 自己决定说不说（可 `may_stay_silent`）。其 README §1 给出 **L0–L4 五级主动性分级**（L0 问答 / L1 事件触发 / L2 定时自醒 / L3 条件触发 / L4 自决何时动），与 JarvisAI 要求的 **L0–L5 分级**直接对齐 [项目文档][实测结果]。
- **与 OpenClaw、Nod 相比的优势**：OpenClaw 的 Proactive check 是固定 30 分钟 job、迁移后明确移除了 heartbeat 去重抑制（`docs/gateway/heartbeat.md:78`）；Nod 的主动问题模型有 `snoozedUntil/notifiedAt/feedback` 但**未见独立的冷却/频率护栏参数表**。WakeGate 把 `cooldown_minutes=30`、`max_per_hour=3`、`max_per_day=20`、`backoff_on_ignored=true`、`quiet_hours=23:30–08:00`、`dry_run`、`retry`、`action=notify|log`、`state_max_bytes=4096` 做成显式可配判据，并强调「叫醒失败不能静默、必须留痕」[项目文档][实测结果]。这正是 JarvisAI「防重复打扰与冷却机制」最缺的一块。
- **是否值得引入 JarvisAI**：**值得引入设计，且建议优先**。理由：分级、冷却、上限、退避、静默时段、dry-run 观察期、状态快照上限、审计留痕 8 项可直接落为 JME 侧配置与 App 侧设置页。但**不引入其代码**：README §9 自述「早期，从一台 Windows 机器上跑了两个月的私有实现里抽出的骨架」，`judge.py` / `knock.py` 是骨架，`idle_source` / `message_source` 均为 `TODO`；且 README §3.7 允许「AI 自己改判据」——JarvisAI 的判据必须用户可见、可暂停、可审计，不能交给模型自改 [项目文档][风险][架构建议]。许可证 MIT（README 末尾声明）[项目文档]。

#### (2) Proactive Agent — `https://github.com/thunlp/ProactiveAgent` [项目文档]

- **索引原始条目**：`README.md:110`「Canonical agent baseline | **Proactive Agent** · Code · Notes（ICLR 2025）」；`README.md:154`「Research implementations | Proactive Agent, ContextAgent | Learned task anticipation and sensory-context-driven assistance」。
- **为什么值得研究 / 解决什么问题**：Tier 1「Canonical agent baseline」，是「从被动应答转向预测并主动发起任务」的学术基线，提供主动任务预测与评测的参考定义 [项目文档]。
- **与 OpenClaw、Nod 相比的优势**：两者都是产品级工程实现，缺少「何时该主动」的可量化评测口径；ProactiveAgent 提供主动性的形式化基线与对比基线，可用于 JPA 分级效果的验收指标设计 [项目文档][架构建议]。
- **是否值得引入 JarvisAI**：**值得研究其评测口径，不建议引入代码**。它是研究实现（论文配套代码），与 JME FastAPI + App 工程栈不匹配；且其解决的是「任务预测」而非 JarvisAI 更紧缺的「授权/审批/冷却」[项目文档][架构建议]。源码与许可证本次未读取 **[未验证]**。

#### (3) MineContext — `https://github.com/volcengine/MineContext` [项目文档]

- **索引原始条目**：`README.md:115`「Product-level initiative | OpenAI dot / **MineContext** | Always-on product / ambient...」；`README.md:153`「Ambient and personal assistants | MineContext, GAIA, memUBot | Desktop context delivery, service events, and recurring pers...」。
- **为什么值得研究 / 解决什么问题**：产品级「常驻 + 环境上下文」主动助手，解决桌面上下文的持续采集与适时投递，与 JarvisAI 桌面端常驻场景一致 [项目文档]。
- **与 OpenClaw、Nod 相比的优势**：OpenClaw/Nod 都以「任务/定时/事件」为激活入口，MineContext 索引归类是 ambient / desktop context delivery，代表「上下文驱动」而非「调度驱动」的另一条路线 [项目文档][架构建议]。
- **是否值得引入 JarvisAI**：**暂不引入**。理由：JarvisAI 已有 JME 记忆提取（聊天后异步触发，JME-6）+ SQLite/FTS5/Qdrant，不允许引入第二套完整记忆系统；MineContext 的常驻上下文采集与该约束冲突，且索引未给出其授权/审批/冷却机制证据 [项目文档][风险][架构建议]。源码与许可证本次未读取 **[未验证]**。

**其余条目不补充** [架构建议]：索引中 Hermes Agent / Letta Code / memU / Screenpipe / GAIA / memUBot / ContextAgent / Proactivity SDK / 以及 400+ 论文与 benchmark 条目，本次不扩展。原因：(a) 任务限定「最多 3 个真正值得研究」；(b) Letta 已由本团队 `reflection-researcher` 另行研究；(c) 索引以论文为主，工程可复用性与 JarvisAI 的授权/冷却/分级约束相关性不足，盲目扩展违反「不得为凑数量盲目扩展」；(d) 未读源码的条目一律标注 [未验证]，不做引入结论。

---

## 4. JPA（JarvisAI 主动智能）可借鉴机制与落地设计

> 约束复述 [架构建议]：已有 JME FastAPI（`127.0.0.1:8777` + API Token）、App `src/services/jme/` 客户端、chatStore 聊天后异步触发记忆提取（JME-6）；已有 ApprovalService（审批后才写正式记忆，`auto_save_enabled` 默认 False）；不允许主动智能绕过授权层执行外部操作；主动智能必须 L0–L5 分级、可查看/暂停/取消/审计；不允许引入第二套完整记忆系统或替换 SQLite/FTS5/Qdrant。

### 4.1 可借鉴的具体机制（带源码出处）

| # | 机制 | 源码出处 | 落地映射 |
|---|---|---|---|
| 1 | **L0–L4/L5 分级激活** | WakeGate README §1（L0 问答…L4 自决）[项目文档]；OpenClaw `src/cron/types.ts:50-60` `CronSessionTarget` / `CronDeliveryMode` [源码证据] | JME `ProactiveJob.level`（0–5）+ 每级允许的动作集合与审批要求 [架构建议] |
| 2 | **执行前确认 + 冻结动作快照 + 一次性执行** | `src/server/approvals.ts:620-622`、`:116-124`、`:494-510`、`:655-659` [源码证据] | 外部动作生成冻结 payload 交现有 ApprovalService；批准后由 JME 可信 worker 执行一次，禁止模型自行替换或重放 [架构建议] |
| 3 | **审批拒绝后不得再问** | `src/server/approvals.ts:622`「Do not execute it or ask for it again」、`:93-95` `conflict`、`:414` 同 turn 只等一个答案 [源码证据] | 同一 `matterKey + action` 被拒后进入冷却/静默，不重复弹卡 [架构建议] |
| 4 | **审计账本** | `src/shared/trust.ts:1-34` `TrustEntry`（at/source/actions/costUsd/models）、`:41-58` `TrustView`；`src/server/approvals.ts:260-275` `confirmation_changed` [源码证据] | JME `ProactiveRun` 审计表：job_id/level/trigger/approval_id/decision/actor/result/cost/timestamp [架构建议] |
| 5 | **状态机 + 可暂停/取消** | `src/shared/task-status.ts:3-12` 八态；`src/server/schedules.ts:261-268` `cancelPending`；`src/server/schedules.ts:429-435` consumer start/stop [源码证据] | `ProactiveJob` 状态机 + App 显式暂停/取消/查看 [架构建议] |
| 6 | **主动问题数据模型（含冷却字段）** | `src/shared/proactivity.ts:16-37` `ProactiveIssue`（`matterKey/state/impact/nextCheck/snoozedUntil/notifiedAt/feedback/draft/unknowns/sources`）、`:2-14` `sourceVersions` [源码证据] | JME 主动建议表复用这些字段语义（业务表，非第二套记忆库）[架构建议] |
| 7 | **防重复调度** | `src/server/schedules.ts:309-333`（上次未结束或 `watchMarker` 未变且成功则跳过）、`:392` `UNIQUE(schedule_id, schedule_revision, scheduled_for)` [源码证据] | 幂等键 `(job_id, matterKey, source_version)` + 上次未读/未成功不重复投递 [架构建议] |
| 8 | **静默与省模型** | `src/auto-reply/heartbeat.ts:11` `SILENT_REPLY_TOKEN`；`docs/gateway/heartbeat.md:224-232` `NO_REPLY` 不需额外最终回答模型请求；`docs/automation/cron-jobs.md:12` delivery 可到 chat/webhook/nowhere [源码证据][项目文档] | 唤醒后允许「不发言」；判定层纯本地计算，不调模型 [架构建议] |
| 9 | **频率护栏参数表** | WakeGate README §3.4 `cooldown_minutes=30` / `max_per_hour=3` / `max_per_day=20` / `backoff_on_ignored=true` / `quiet_hours` / `dry_run` / `retry` / `state_max_bytes=4096` [项目文档] | 直接作为 JPA 默认配置（可调、用户可见）[架构建议] |
| 10 | **三层权限拆分** | `docs/gateway/sandbox-vs-tool-policy-vs-elevated.md:8-12`、`docs/tools/exec-approvals.md:12-15,25-30` [项目文档] | 分级门控 → 工具白名单 → 审批，三层只收紧不放松 [架构建议] |
| 11 | **队列并发与 debounce** | `docs/concepts/queue.md:20-26,33-39`（`max(8, CPU*4)`、500ms debounce、cap 20）[项目文档] | JME 单进程调度器加并发上限与合并窗口，避免多任务同时打扰 [架构建议] |
| 12 | **revision-guarded 乐观锁** | `docs/gateway/heartbeat.md:212-214`（`--expected-revision`）、`src/server/approvals.ts:295` `expected_revision` [项目文档][源码证据] | 暂停/取消/编辑 job 时用版本号，避免 App 与 JME 并发写冲突 [架构建议] |
| 13 | **失败必须留痕** | WakeGate README §3.7「叫醒失败不能静默」；`src/server/approvals.ts:301` `UPDATE approvals SET status='uncertain' WHERE status='executing'` [项目文档][源码证据] | 通道/执行失败写审计并标记 `uncertain`，不静默重试、不谎报完成 [架构建议] |

### 4.2 明确不建议复用的设计及原因

1. **OpenClaw 的独立 Heartbeat 后台轮询**：`docs/gateway/heartbeat.md:12-16` 已在本仓库迁移废弃为普通 automation job；且 JarvisAI 已有 chatStore → JME 的聊天后异步触发（JME-6），再建一套常驻轮询会形成双触发源 [源码证据][架构建议]。
2. **Nod 以 LLM 判断作为安全边界**：`src/server/trust.ts:14-17`、`src/server/trust-jev-policy.ts` 全篇、README `:220`「safety check is a model's judgement」——模型判断可被 prompt injection 影响，与「不允许主动智能绕过授权层执行外部操作」冲突。JPA 必须改成绩效可预测的**确定性规则（级别 + 动作类型 + 白名单）+ 人工审批**双闸门，模型只负责生成建议草稿与确认措辞 [源码证据][风险][架构建议]。
3. **两项目的存储层**：OpenClaw `state/agent` 双 schema（39/41）+ SQLite/Postgres、Nod PostgreSQL + pg-boss + `approvals`/`schedules`/`turns`/`messages` 表体系——会引入第二套完整记忆/状态系统，替换或平行化现有 SQLite/FTS5/Qdrant，明确禁止 [源码证据][架构建议]。
4. **Nod 的 n8n 托管连接服务 / Composio / Electron / Pi runtime**：外部托管依赖与桌面端重复，且与现有 App + JME 双端架构不符 [项目文档][架构建议]。
5. **OpenClaw 单体仓库整体引入**：14 GB、4519 文件、多语言多端、`node` 版本强锁定、`operator.admin` 全局前提——集成成本远超机制收益 [实测结果][架构建议]。
6. **WakeGate「允许 AI 自己改判据」**（README §3.7）：判据（级别、冷却、静默时段、频率上限）必须用户/管理员可见、可暂停、可审计，不能交给模型自改阈值 [项目文档][架构建议]。
7. **Nod 定时/后台「无人确认则既不执行也不发问」**（`approvals.mdx:85`）：该策略适合无人值守的后台动作，但 JPA 需要「外部动作一律生成待审卡片」而不是静默丢弃，否则用户无从知晓与审计 [项目文档][架构建议]。

### 4.3 落在现有 App + RJME 双端架构上需自主实现的部件 [架构建议]

**JME 侧（`127.0.0.1:8777`，复用现有 FastAPI + API Token，不新建服务）**

| 部件 | 职责 | 关键接口/字段 |
|---|---|---|
| `ProactiveScheduler` | 进程内调度器，触发器类型 `cron` / `interval` / `event` / `condition-watch`；不引入第二套守护进程 | `POST /proactive/jobs`、`GET /proactive/jobs`、`GET /proactive/runs` |
| `LevelGate` | L0–L5 分级门控与每级动作/审批策略 | `level`、`allowed_actions`、`requires_approval` |
| `ApprovalBridge` | 所有 L≥3 的外部动作生成待审卡片，写入现有 **ApprovalService**；审批通过前不执行；保持 `auto_save_enabled=False` | `approval_id`、`frozen_payload`、`decision`、`actor` |
| `CooldownGuard` | 每 `matterKey` 冷却、小时/日上限、被忽略退避、静默时段、并发上限、幂等键 | `cooldown_minutes`、`max_per_hour`、`max_per_day`、`quiet_hours`、`snoozed_until` |
| `AuditLog` | 全链路审计（含失败/不确定状态） | `job_id/run_id/level/trigger/approval_id/decision/result/cost_usd/timestamp` |
| `ProactiveStore` | 在**现有 SQLite** 内新增业务表 `proactive_jobs` / `proactive_runs` / `proactive_issues`（仅存调度与建议草稿，不存记忆向量，不替换 FTS5/Qdrant） | `matter_key`、`source_version`、`watch_marker`、`state` |
| 幂等与乐观锁 | `(job_id, matter_key, source_version)` 唯一；`revision` 字段 + `expected_revision` 校验 | 借鉴 `src/shared/proactivity.ts:7-14`、`src/server/schedules.ts:392` |
| 控制端点 | 查看 / 暂停 / 取消 / dry-run 观察期 | `POST /proactive/jobs/{id}/pause|cancel`、`dry_run` |

**App 侧（`src/services/jme/` 客户端 + chatStore）**

- 扩展现有 jme client：新增 proactive 接口封装；**不动现有「聊天后异步触发记忆提取（JME-6）」链路**，避免双触发源 [架构建议]。
- 新增 UI：主动建议卡片列表（对应 `PreparedWork` 的 draft / unknowns / sources）、待审卡片（复用 ApprovalService 现有 UI）、L0–L5 级别标识与说明、每个 job 的查看/暂停/取消开关、审计查看页、静默时段与频率设置页 [架构建议]。
- 通知：本地通知必须用户可见、可关闭、可追溯；不静默推送、不允许通知内容直接触发外部动作 [架构建议]。
- 所有外部操作的执行入口统一收口到 ApprovalService 回调，App 不直接执行 [架构建议]。

### 4.4 防重复打扰与冷却机制设计要点 [架构建议]

1. **分级门控（L0–L5）**：L0 仅响应；L1 事件触发（只读/内部）；L2 定时内部准备（不打扰）；L3 条件触发（只生成建议草稿，需审批才外发）；L4 主动提醒（需审批）；L5 外部动作（**逐次** ApprovalService 审批）。级别、动作集合、审批要求全部配置化、用户可见 [架构建议]。
2. **冷却与频率护栏（默认值，均可调）**：`cooldown_minutes=30`（同一 `matterKey` 内只提一次）、`max_per_hour=3`、`max_per_day=20`、`backoff_on_ignored=true`（用户忽略则逐次拉长间隔）、`quiet_hours=23:30–08:00`、例外（用户明确要求或紧急）可覆盖但**必须写审计** [架构建议]。默认值取自 WakeGate README §3.4 [项目文档]。
3. **幂等去重**：同一 `(job_id, matter_key, source_version)` 只产生一次提醒；上次运行 `queued/running/waiting` 或上次未读/未成功时不重复投递；`watch_marker` 未变且上次成功则跳过（借鉴 `src/server/schedules.ts:309-333`、`:392`，`src/shared/proactivity.ts:7-14`）[架构建议][源码证据]。
4. **唤醒与静默分离**：判定层纯本地计算、不调模型；输出 `state.json` 风格的状态快照上限 4KB（只含判定字段，不喂聊天历史）；`may_stay_silent=true`，唤醒后允许 `NO_REPLY` 不发言、不额外模型请求（借鉴 `src/auto-reply/heartbeat.ts:11`、`docs/gateway/heartbeat.md:231-232`）[架构建议][源码证据]。
5. **状态机与显式控制**：`queued → running → needs_approval → waiting → snoozed → done / cancelled / failed / uncertain`；App 提供查看、暂停、取消；编辑/取消带 `expected_revision` 乐观锁（借鉴 `src/shared/task-status.ts:3-12`、`docs/gateway/heartbeat.md:212-214`）[架构建议][源码证据]。
6. **审批前置与拒绝后静默**：L≥3 外部动作先冻结 payload 生成待审卡片；批准由可信 worker 执行一次并回注结果；拒绝后「不再执行、不再问同一动作」（借鉴 `src/server/approvals.ts:620-622`、`:116-124`、`:414`）[架构建议][源码证据]。
7. **失败必须留痕**：通道不可用、执行不确定一律写 `uncertain` 审计，不静默重试、不谎报完成（借鉴 `src/server/approvals.ts:301,122-124`；WakeGate §3.7）[架构建议][项目文档]。
8. **观察期**：上线前 3 天默认 `dry_run=true`，只记录每次判定理由与冷却命中，不实际打扰；用户可随时关闭（借鉴 WakeGate §6）[架构建议][项目文档]。
9. **审计可查**：每次判定、每次唤醒、每次审批、每次执行、每次失败都写 `AuditLog`，App 可按 job / 时间 / 级别 / 结果筛选（借鉴 `src/shared/trust.ts:22-34`、`src/server/approvals.ts:260-275`）[架构建议][源码证据]。
10. **不触碰记忆系统**：主动建议的 `draft/unknowns/sources` 只落在 JME 业务表；正式记忆写入仍走现有 ApprovalService 与 SQLite/FTS5/Qdrant，不因为主动智能新增写入通道 [架构建议]。

---

## 5. 首选参考项目结论 [架构建议]

**JPA 首选参考项目：n8n-io/nod**。理由：其「执行前确认 → 冻结动作快照 → 用户 yes/no → 可信 worker 执行一次 → 结果回注 → 审计留痕」链路（`src/server/approvals.ts`）、「主动问题状态模型」（`src/shared/proactivity.ts`）、「八态任务状态机」（`src/shared/task-status.ts`）、「信任授权边界」（`src/server/trust-jev-policy.ts`）与 JarvisAI 的 ApprovalService、L0–L5 分级、可查看/暂停/取消/审计、不绕过授权层四项约束逐条对应，且服务端策略与 UI 分层清晰、单语言 TypeScript 便于抽取机制 [架构建议][源码证据]。

**OpenClaw 作为第二参考**：补分级投递、静默省模型、队列并发、三层权限拆分 [架构建议]。

**Awesome 索引补充**：仅补充 **WakeGate 的设计**（L0–L4 分级 + 冷却/频率护栏），另两个（ProactiveAgent、MineContext）仅作评测口径与路线参考、不引入 [架构建议][项目文档]。

**必须自主实现的部分**：JME 侧调度器 / 分级门控 / 审批桥 / 冷却护栏 / 审计日志 / 幂等与乐观锁 / 现有 SQLite 内的业务表；App 侧 proactive 客户端封装、建议卡片、待审卡片、级别与开关 UI、审计页、静默时段与频率设置页；以及把 Nod 的「模型判断授权」改写为「确定性规则 + 人工审批」双闸门 [架构建议]。

---

## 附录 A：认证 GitHub API 补强取证（2026-11-12 第二轮）

> 触发：team-lead 通报本机 `gh` 已登录、认证额度 5000/h 恢复。本附录全部证据来自**认证 `api.github.com`**，与正文的 jsdelivr CDN 证据相互独立；凡冲突以认证 API 为准。token 仅在 `TOKEN="$(gh auth token)"` / `GH_TOKEN` 中流转，未打印、未落盘、未进报告 [实测结果]。

### A.1 通道与纪律 [实测结果]

- `command -v gh` → `/c/Program Files/GitHub CLI/gh`；`gh auth token` 取到 token（未打印值）。
- `curl -sS -H "Authorization: Bearer $TOKEN" https://api.github.com/rate_limit` → `limit 5000 / used 23 / remaining 4977`。
- 单文件：`GET /repos/<r>/contents/<path>?ref=<sha>`，返回 JSON，`content` 为 base64，用 `python base64.b64decode` 解码后逐行编号。
- 目录：`GET /repos/<r>/git/trees/main?recursive=1`；非递归 `GET /repos/<r>/git/trees/main`；分目录 `GET /repos/<r>/contents/<dir>?ref=<sha>`。
- `TOKEN` 只在 shell 变量与 python 进程环境变量中传递，未写入任何文件、未输出到 stdout、未写进本报告 [实测结果]。

### A.2 精确版本与许可证（认证 API）[实测结果]

| 仓库 | `/repos` | `/commits/main` | `/license` |
|---|---|---|---|
| `openclaw/openclaw` | `main` / size `14169841` / `pushed_at 2026-11-12T09:15:13Z` / MIT | `7c36f1a9d92cfa921f94bfd515c3ac7eba628df7`，`2026-11-12T09:13:13Z`，`fix: show connection guidance only for connection failures (#197563)` | `spdx MIT`，`path LICENSE` |
| `n8n-io/nod` | `main` / size `69718` / `pushed_at 2026-11-12T09:06:02Z` / Apache-2.0 | `f4fe0e31742599a05ff67a6f99cdd75953cabefc`，`2026-11-12T09:05:59Z`，`fix(tasks): dispatch planned checks under the thread lock (#745)` | `spdx Apache-2.0`，`path LICENSE` |
| `LowEntropyAI/awesome-proactive-agent` | `main` / size `47738` / `pushed_at 2026-11-06T15:08:41Z` / license `None` | `915ef8bd70d0d039d5c84ce3fe860e409beb1b10`，`2026-11-06T15:08:35Z`，`Add twelve proactive papers from the November 6 arXiv scan` | **`Not Found`**（明确无 LICENSE 文件） |

**OpenClaw HEAD 时间序列**（说明为何必须锁定 SHA）[实测结果][风险]：`7ad0c95ab6c3`（08:51:03Z，限流前匿名）→ `db964b78f69cb4892dd2bf71584e86b2dde74940`（WebFetch 页面）→ `4eb318d5eea7`（09:04Z，主 Agent 认证实测）→ `7c36f1a9d92cfa921f94bfd515c3ac7eba628df7`（09:13:13Z，本次认证 `/commits/main`）。**Nod**：`33a7f99b3c85`（07:52Z 匿名）→ `f4fe0e317425`（09:05Z 认证，本次锁定 SHA）。**Awesome** 未变。

本报告所有 OpenClaw 行号复核用 `ref=4eb318d5eea7`，Nod 用 `ref=f4fe0e317425` [实测结果]。

### A.3 目录结构认证证据与真实失败回显 [实测结果]

- Nod `/git/trees/main?recursive=1` → `truncated: false, entries: 1541, blobs: 1414`（对比 jsdelivr 1407，CDN 索引滞后 7 个 blob）；`src/server/` 下真实路径含 `access.ts`、`account-profile.ts`、`approvals.ts` 等 [实测结果]。
- OpenClaw `/git/trees/main`（非递归）→ `truncated: false, entries: 100`；顶层目录含 `.agents`、`.claude`、`.github`、`.openclaw`、`apps`、`config`、`crates`、`custodian-skills`、`deploy`、`docs`、`examples`、`extensions`、`git-hooks`、`packages`、`patches`、`qa`、`scripts`、`security`、`skills`、`src`、`test`、`tools`、`ui`；根文件含 `AGENTS.md`、`CHANGELOG.md`、`Dockerfile`、`LICENSE`、`README.md`、`SECURITY.md`、`THIRD_PARTY_NOTICES.md`、`VISION.md`、`docker-compose.yml`、`gateway-prewarm.mjs` 等 [实测结果]。
- OpenClaw `/git/trees/main?recursive=1` **真实失败回显** [实测结果][风险]：

```
curl: (28) Operation timed out after 150012 milliseconds with 6230603 out of 17249359 bytes received
json.decoder.JSONDecodeError: Unterminated string starting at: line 1 column 6230591 (char 6230590)
```

响应约 17.2 MB，单次 150s 无法完整接收。**下一条可复现命令**（改用分目录，避免整树）[实测结果]：

```
TOKEN="$(gh auth token)"
curl -sS -m 60 -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/openclaw/openclaw/contents/src/cron/service?ref=4eb318d5eea7"
curl -sS -m 60 -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/openclaw/openclaw/git/trees/main"
```

- `contents/src/cron/service?ref=4eb318d5eea7` → **145 个条目**；真实调度实现文件为 `state.ts`(26361)、`store.ts`(25633)、`jobs.ts`(21755)、`jobs-scheduling.ts`(24748)、`jobs-tool-policy.ts`(17437)、`scheduler-actor.ts`(15333)、`run-queue.ts`(24096)、`wake.ts`(10485)、`trigger-interval.ts`、`timer-*.ts` 系列（`timer-constants.ts`、`timer-execution.ts`、`timer-job-runner.ts`、`timer-outcomes.ts`、`timer-trigger.ts`、`timer-runnable.ts`、`timer.pacing.test.ts` 等），以及 `ops-event.ts` / `ops-lifecycle.ts` / `ops-mutations.ts` / `ops-read.ts` / `ops-run.ts` / `ops-stream.ts` 分片 [实测结果]。
- `contents/docs/automation?ref=4eb318d5eea7` → **8 条目**：`cron-jobs.md`、`cron-jobs/`、`hooks.md`、`hooks/`、`imap.md`、`index.md`、`mcp-events.md`、`standing-orders.md`。**新发现 `standing-orders.md`**（常驻指令文档，正文未读 [未验证]）[实测结果]。

### A.4 CDN 索引滞后核实（对正文 0.2 第 2 条 / 1.⑩ 第 7 条的更正）[实测结果][风险]

认证 API `contents/<path>?ref=4eb318d5eea7` 逐条核实：

| 路径 | 真实回显 | 结论 |
|---|---|---|
| `src/cron/service/timer.ts` | `NO CONTENT: msg= Not Found` | 锁定 commit 中**不存在**，jsdelivr 树为旧索引 |
| `src/cron/service/ops.ts` | `NO CONTENT: msg= Not Found` | 同上；已拆为 `ops-*.ts` 分片（见 `src/cron/service.ts:9-14` 的 import） |
| `docs/automation/cron-vs-heartbeat.md` | `NO CONTENT: msg= Not Found` | 同上；`docs/automation/` 实际 8 条目中无此文件 |
| `src/infra/heartbeat-runner.scheduler.test.ts` | `NO CONTENT: msg= Not Found` | 同上 |
| `src/cron/service/state.ts` | `lines 690, blob_sha 68a14db62837` | **已补到正文**（CDN 报 50MB 限制是 CDN 侧限制，非文件缺失） |
| `src/cron/service.ts` | `lines 324, blob_sha 7bd251be33bd` | **已补到正文**（新增，CDN 树未列出） |

结论：正文里这 4 个路径的 [未验证] 更正为「**源码取证已核实：文件在锁定 commit 中不存在，属 CDN 索引滞后**」；`state.ts` / `service.ts` 的实现已由 A.5 补齐 [实测结果][风险]。

**下一条可复现命令**（复核任一路径是否存在）[实测结果]：

```
TOKEN="$(gh auth token)"
curl -sS -m 60 -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/openclaw/openclaw/contents/src/cron/service/timer.ts?ref=4eb318d5eea7"
# 期望：{"message":"Not Found","documentation_url":...}
```

### A.5 新增源码证据（认证 API，锁定 SHA，带 URL + 行号 + 标识符 + 摘录）

**(A.5.1) 定时任务调度服务主体** [源码证据]
`https://github.com/openclaw/openclaw/blob/main/src/cron/service.ts#L31-L40` `CronService` / `createCronServiceState`：

```
31: /** Public cron service facade that owns mutable scheduler state and delegates to locked ops. */
32: export class CronService implements CronServiceContract {
33:   stopAndDrain?: () => Promise<void>;
34:   private readonly state;
35:   private startInProgress = 0;
36:   private startState: { generation: number; promise: Promise<void> } | null = null;
38:   constructor(deps: CronServiceDeps) {
39:     this.state = createCronServiceState(deps);
40:   }
```

`https://github.com/openclaw/openclaw/blob/main/src/cron/service.ts#L73-L100` `startOnce` / `stop` / `waitForIdle` / `pauseScheduling`：

```
73:   private async startOnce(generation: number) {
76:       const start = () => lifecycleOps.start(this.state);
84:       this.state.schedulerStarted = !this.state.stopped;
90:   stop() {
91:     lifecycleOps.stop(this.state);
94:   /** Joins stopped timer generations from outside their callbacks. */
95:   async waitForIdle(): Promise<void> {
99:   pauseScheduling() {
100:     lifecycleOps.pauseScheduling(this.state);
```

`src/cron/service.ts:9-14` import `ops-event` / `ops-lifecycle` / `ops-mutations` / `ops-read` / `ops-run` / `ops-stream` [源码证据]。**结论：定时任务的启动 / 停止 / 暂停 / timer 代际排空是 Gateway 进程内 `CronService` 类的真实实现，不依赖外部服务**（补强正文 1.13「定时任务」行）[源码证据][架构建议]。

**(A.5.2) 调度依赖与创建权限** [源码证据]
`https://github.com/openclaw/openclaw/blob/main/src/cron/service/state.ts#L106-L125` `CronServiceDeps`：

```
106: export type CronServiceDeps = {
110:   scheduler: GatewayScheduler;
112:   storePath: string;
113:   cronEnabled: boolean;
115:   cronConfig?: CronConfig;
121:   /** Disallow automation jobs that run commands or scripts on the host. */
122:   hostExecutionDisabled?: boolean;
125:   isExecutionIdle?: (
```

`https://github.com/openclaw/openclaw/blob/main/src/cron/service/state.ts#L658-L690` `CronUpdateOptions` / `CronUpdatePrecondition`：

```
658: /** Authenticated caller provenance used only when a tool policy is explicitly adopted. */
659: export type CronUpdateOptions = Pick<
661:   | "operatorSource"
667:   | "captureRuntimeAuthority"
668:   | "execPolicy"
669:   | "streamExecApproval"
682:   commitGuard?: () => void;
687:   expectedConfigRevision?: string;
690: export type CronUpdatePrecondition = (job: CronJob, nowMs: number) => void | Promise<void>;
```

**结论：`cronEnabled` 开关、`hostExecutionDisabled`、操作者来源 / 执行策略 / 流式执行审批凭证、`commitGuard`、`expectedConfigRevision` 乐观锁全部在类型层显式建模**（补强正文 1.⑥(5) 与 1.13「权限控制」行）[源码证据]。

**(A.5.3) Nod 任务账本与「不新增第二套调度器」** [项目文档][架构建议]
`https://github.com/n8n-io/nod/blob/main/docs/src/content/docs/how-it-works/task-sessions.md#L42-L56`：

```
44: The `tasks` table is the source of truth for task state. Task messages, web cards and Telegram status replies show that state; they are not separate task records.
48: | `tasks`       | Goal, completion condition, brief, source owner message, session and message links, steps, progress, update revisions and result. |
52: | `model_usage` | Model requests and their cost.                                                                                                    |
56: A model-written task list in the workspace does not replace the ledger. The existing turn queue runs the sessions. The task system does not add another scheduler or cost ledger.
```

`:67` `Each owner update has a revision. The server records delivery at a model boundary. A task cannot finish while an owner update remains queued.`；`:69` `The background observer starts a separate task for an outside action, question, or approval. A stable key for the source record and change returns the existing task.`；`:97` `Shared information does not grant permission.`；`:105` `A pending approval remains bound to its exact question and action. An old status message cannot approve a later action.`；`:111-115` Stop one task / Main Stop / Stop everything / Restart / Reset 语义 [项目文档]。

> **对 JPA 的直接约束映射**：`task-sessions.md:56` 明确「任务系统不新增另一套调度器或成本账本，复用现有 turn queue」——与 JarvisAI「不允许引入第二套完整记忆系统或替换 SQLite/FTS5/Qdrant」同构，应作为 JME 侧 `ProactiveScheduler` 复用现有 FastAPI 进程与现有队列、只新增业务表而不新增守护进程 / 账本的直接依据 [架构建议][项目文档]。

**(A.5.4) Nod 审批与运行时文档认证复核** [项目文档]
`https://github.com/n8n-io/nod/blob/main/docs/src/content/docs/trust/approvals.mdx#L122-L138`（178 行，blob_sha `e87b7fbe1c82`）：`:124` 冻结副本写确认问题、`:130` 生成问题不等于批准、`:134` 单独检查只读用户回复判 yes/no、`:136` 一次 yes 只执行一次、`:138` 一个 task 一次只问一个问题；`:163-169`「Where this is enforced」明确列出 `src/server/trust.ts`、`trust-basis.ts`、`communication.ts`、`approvals.ts` 为强制点。
`https://github.com/n8n-io/nod/blob/main/docs/src/content/docs/how-it-works/agent-runtime.md#L141-L164`（265 行，blob_sha `6603a1cabb3e`）：`:141` `The turn guard`、`:156` `apps` 与每个 MCP 工具调用都要过 trust check、`:164` `A call acts only once every apps or manage_personal_context call issued before it in the turn is decided`；`:245` `Do not repeat an offer the user ignored or declined.` [项目文档]。

### A.6 锁定 SHA 行号复核（16 处，其中 1 处内容变化）[实测结果][风险]

| 文件 | 锁定 SHA | blob_sha | 复核行段 | 结果 |
|---|---|---|---|---|
| OC `src/auto-reply/heartbeat.ts` | 4eb318d5 | `129204c731b3` | 11-16, 17-24 | 一致（155 行） |
| OC `src/agents/tools/cron-tool.ts` | 4eb318d5 | `e43e92171f11` | 102-103 | 一致（728 行） |
| OC `src/cron/schedule.ts` | 4eb318d5 | `fac4814c2116` | 11-13 | 一致（342 行） |
| OC `src/agents/sandbox/tool-policy.ts` | 4eb318d5 | `443eb6cdfbb7` | 42-53 | 一致（203 行） |
| OC `docs/gateway/heartbeat.md` | 4eb318d5 | `3fe220eea791` | 12-16, 133-138 | 一致（267 行） |
| OC `docs/automation/cron-jobs.md` | 4eb318d5 | `ad798a43a500` | 12-14 | 一致（165 行） |
| OC `docs/concepts/agent-loop.md` | 4eb318d5 | `8738031c8587` | 20-24 | 一致（444 行） |
| OC `docs/tools/exec-approvals.md` | 4eb318d5 | `0c9071375b25` | 12-15 | 一致（868 行） |
| Nod `src/server/approvals.ts` | f4fe0e31 | `2a2ff3d8fc7c` | 620-622, 286-292, 116-117 | 一致（886 行） |
| Nod `src/shared/proactivity.ts` | f4fe0e31 | `2c277d5f278a` | 16-37 | 一致（47 行） |
| Nod `src/shared/task-status.ts` | f4fe0e31 | `fa8dfa52451b` | 3-12 | 一致（19 行） |
| Nod `src/server/schedules.ts` | f4fe0e31 | `ded073f1f53d` | 309-315, 402 | **第 315 行内容变化**（见下） |
| Nod `src/server/trust-jev-policy.ts` | f4fe0e31 | `db7d6ae55796` | 3-4 | 一致（180 行） |
| Nod `src/server/trust.ts` | f4fe0e31 | `33e296890c93` | 14-17 | 一致（435 行） |
| Nod `src/runtime/tools.ts` | f4fe0e31 | `a2813f040239` | 34-35, 255-256 | 一致（1227 行） |
| Nod `src/web/pages/prepared.tsx` | f4fe0e31 | `5260ea6bf852` | 9-10, 42-44 | 一致（80 行） |

差异详情（正文 2.⑥(5) 引用的 `src/server/schedules.ts:313-315`）[实测结果][风险]：

- 早期快照（`33a7f99b3c85` 时刻，jsdelivr `@main`）：
```
314: WHERE r.owner_id=$1 AND r.schedule_id=$2 AND (u.status IN ('queued','running')
315:   OR (u.status='waiting' AND NOT ${supersededSql('u', 'newer.started_at>=u.started_at')})) LIMIT 1`,
```
- 锁定 `f4fe0e317425`：
```
314: WHERE r.owner_id=$1 AND r.schedule_id=$2 AND (u.status IN ('queued','running')
315:   OR (${waitingTurnSql('u')})) LIMIT 1`,
```

语义（上次运行 queued/running/waiting 则跳过本次触发）未变，属 helper 重构（对应 HEAD commit `fix(tasks): dispatch planned checks under the thread lock (#745)`）；**正文 2.⑥(5) 的逐字摘录对应早期快照，引用时须标注绑定 `33a7f99b3c85` 时刻**，或改用锁定 SHA 的 `waitingTurnSql` 版本 [实测结果][风险]。

### A.7 对正文结论的更正 / 补强清单 [架构建议]

1. 0.2 第 1/2 条、1.⑩ 第 7 条、1.13 表格中「CDN 未返回正文 [未验证]」→ 更正为 A.4 结论（4 文件 main 中不存在 + 2 文件已补齐），调度实现改由 A.5.1 / A.5.2 的 `CronService` / `CronServiceDeps` 提供 [源码证据]。
2. 1.① / 2.① 的 HEAD SHA 补充完整时间序列与认证 `/license` 端点结果（A.2）；Awesome 明确 `/license` → `Not Found`（无 LICENSE）[实测结果]。
3. 1.③ / 2.③ 目录结构补充认证 tree 的 `truncated: false` 数字（OpenClaw 顶层 100 条、Nod 1541/1414、`src/cron/service` 145 条、`docs/automation` 8 条）[实测结果]。
4. 1.⑤ / 1.13「定时任务」行补 `CronService.start()/startOnce()/stop()/waitForIdle()/pauseScheduling()` 与 `timer-*.ts` / `ops-*.ts` 真实路径 [源码证据]。
5. 4.1 借鉴表新增两行：`task-sessions.md:56`（复用现有队列、不新增第二套调度器 / 成本账本）与 `task-sessions.md:69`（stable key 幂等去重）；4.3 的 `ProactiveScheduler` 设计依据据此加强 [项目文档][架构建议]。
6. 4.4 第 3 条幂等去重补充「背景观察器用 stable key 返回既有任务」（`task-sessions.md:69`）与 `:67` owner update revision [项目文档][架构建议]。
7. 报告结论不变：JPA 首选参考仍为 **Nod**，OpenClaw 第二参考，Awesome 仅补 WakeGate 设计；新增证据只增强证据强度，不改变复用 / 不复用判断 [架构建议]。

### A.8 剩余 [未验证] 与下一条可复现命令 [未验证][实测结果]

- `src/cron/service/` 下 `timer-*.ts` / `ops-*.ts` / `scheduler-actor.ts` 的**逐行实现细节**本轮未逐文件读取（仅列目录与字节数），仍 [未验证]。下一条命令：
```
TOKEN="$(gh auth token)"
curl -sS -m 60 -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/openclaw/openclaw/contents/src/cron/service/timer-trigger.ts?ref=4eb318d5eea7" \
  | python -c "import sys,json,base64;print(base64.b64decode(json.load(sys.stdin)['content']).decode())"
```
- `docs/automation/standing-orders.md`（9997 bytes，本轮新发现）正文未读，[未验证]；同上把 path 换成该文件即可。
- OpenClaw 调度器 tick 间隔、单 job 模型调用次数、并发上限数值，以及 Nod 主动巡检频率，仍未在可读源码中取证，[未验证]。
- ProactiveAgent / MineContext 源码与许可证未读取，[未验证]；WakeGate 源码未读取（仅 WebFetch README），[未验证]。
- 通用单文件复核命令（锁定 SHA，token 不落盘）[实测结果]：
```
TOKEN="$(gh auth token)"
curl -sS -m 60 -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/n8n-io/nod/contents/src/server/approvals.ts?ref=f4fe0e317425" \
  | python -c "import sys,json,base64;print(base64.b64decode(json.load(sys.stdin)['content']).decode())"
```
