# JarvisAI 2.0 · 技术选型建议（研究阶段输出，待审批）

> 状态：**方案，未执行、未编码、未安装任何依赖。** 标签：`[源码证据]` 带 GitHub URL + 文件路径:行号；`[实测结果]` 真实命令输出；`[项目文档]`；`[架构建议]` 设计提案；`[未验证]`；`[风险]`。
> 取证时间 2026-11-12（本机 `gh` 认证 API，额度 5000/h）；各仓库 SHA 见 `JarvisAI-2.0-OpenSource-Research.md` 与 `_research/Master-Architecture-Decisions.md §14`。
> 前提：独立架构审查裁决 **No-Go**（4 项 P0 阻断）。本选型在技术方向上成立，但在阻断闭合前不得进入实现。

---

## 1. 选型总表

| 模块 | 首选参考 | 候选 | 复用层级 | 是否引入运行时 | 结论 |
|---|---|---|---|---|---|
| JKG 知识图谱 | **Graphiti** v0.31.2 / Apache-2.0 | Cognee v1.6.7 / Apache-2.0（**无双时间字段**；Postgres graph store 与 GLiNER 生产版为单独授权商业产品） | 算法 + 数据结构（双时间、Episode 来源链、消歧流程、RRF）；Cognee 只借两阶段流水线与增量判定 | 否 | 借鉴，不移植；收敛后优先「零新表的 FTS5 + 标签表」 |
| JMR 自主反思 | **LangMem** 0.0.30 / MIT | Letta 0.16.8 / Apache-2.0 | 算法（记忆更新判定）+ 数据结构（Memory Blocks 字段思想） | 否 | 借鉴；主体直接复用 JME `ReflectionEngine` |
| JPA 主动智能 | **Nod** nod-v0.6.2 / Apache-2.0（**NOTICE 含 GPL-3.0 组件**） | OpenClaw v2026.11.3 / MIT | 机制（冻结快照确认、主动问题状态机、冷却策略） | 否 | **只借设计，禁止复制源码/资源**；只做 L0–L2，不引入其存储与运行时 |
| 许可证闸门 | 以 `JarvisAI-2.0-OpenSource-Research.md` 四象限表为准 | — | 决定「借鉴思想 / 引用接口 / 复用源码 / 商业分发修改版」边界 | — | 未完成对照表前，不得把任何项目标为「可直接复制源码」 |

`[架构建议]` 三个模块的一致选型原则：**只取算法、数据结构与流程设计，不取运行时、存储层、调度守护进程与框架依赖**。理由是现有 JME 已有完整的数据底座与写入口，引入任一开源项目的运行时都会形成第二套系统，违反任务书「不允许无理由引入第二套完整记忆系统」「不允许擅自替换 SQLite/FTS5/Qdrant」。

---

## 2. 复用哪些算法（`[源码证据]` → `[架构建议]`）

| 算法 / 机制 | 源码出处 | 借鉴到哪 | 备注 |
|---|---|---|---|
| 双时间事实模型（`valid_at` / `invalid_at` / `expired_at` vs `created_at`） | `getzep/graphiti` `graphiti_core/edges.py:263-283` `EntityEdge`；`nodes.py:93-98` `Node.created_at`；`:318-322` `EpisodicNode.valid_at` | JKG 事实表的时间字段设计 | 收敛方案 2 只保留 `recorded_at`，完整双时间降级为可选 |
| 事实失效而非删除（`invalidated_edges`） | `graphiti_core/graphiti.py:916-982` `_extract_and_resolve_edges`，注释 "Edges invalidated by new information" | 新旧事实冲突：旧行标记 `SUPERSEDED` + `replaced_by_fact_id` | 与现有 `MemoryCorrection.chosen_memory_id` 可空、`MemoryMerge` 状态对齐 |
| Episode 来源追溯 | `graphiti_core/nodes.py:318-322` `source_description` / `valid_at`；`edges.py:267` `episodes: list[str]`；`graphiti.py:1334` `add_episode` | 每条事实强制关联 `memory_id` / episode / run | 任务书「重要事实必须能追溯到原始 JME 记忆」的落点 |
| 实体消歧与去重 | `graphiti.py:839-882` `_extract_and_resolve_nodes` / `resolve_extracted_nodes`；`:1096-1134` `dedupe_nodes_bulk`；`edges.py:266` `fact_embedding`、`nodes.py:500` `name_embedding` | 候选式消歧：低于阈值只出候选、由人确认 | 不自动合并同名实体 |
| 混合检索 RRF | `graphiti_core/search/search.py:378-430`；`search_config.py:54-75` `rrf = 'reciprocal_rank_fusion'` | 参考其多路融合思路 | **JME 已有加权 RRF**（`jme/app/services/hybrid_search_service.py:158-164`、`jme/app/config.py:102-105`），无需移植、无需新增 graph 分支（收敛后默认关闭） |
| 记忆更新判定（仅变化才写、稳定 ID 幂等、删除默认关闭） | `langchain-ai/langmem` `src/langmem/knowledge/extraction.py:217-272` `MemoryManager` / `enable_updates` / `existing_schema_policy=False` / `:263` 用 dict 记录每个 memory id 的最新更新 | JMR 的 proposal 生成：只产出有变化的建议 | 直接对应「原始记忆保护」「不覆盖」 |
| 后台反思触发（`submit(after_seconds)`、批量合并、队列与取消） | `langmem` `src/langmem/reflection.py:90-120` `ReflectionExecutor`、`:254-367` `LocalReflectionExecutor`、`:389-450` `PendingTask` / `_process_queue` | JMR 空闲窗口 + 串行批次 | 借鉴「队列 + 取消」，不引入 LangGraph 运行时 |
| Memory Blocks 版本乐观锁 / 历史快照 | `letta-ai/letta` tag 0.16.8：`Block.value/limit/label/read_only/version`、ORM 层 `Check` 约束与 `block_history` 快照 | JMR 建议的 before/after 与版本控制 | 只取字段思想，JME 已有 `memory_audit_logs` 与 `MemoryArchiveRecord` |
| Sleep-time 频率门控与 Run 审计字段 | Letta 0.16.8 `sleeptime_agent_frequency`、`Run`/`BillingContext`（`stop_reason` / `total_steps` / `llm_request_count` / token / cost / `background` / `error`） | `jmr_runs` 审计 9 项与频率上限 | 执行逻辑属退役 V1 server，只取字段与门控思想 |
| 冻结动作快照 → 确认 → 一次执行 → 结果回注 | `n8n-io/nod` `src/server/approvals.ts:620-622` `acceptChat` 提示词、`:494-530` 生成确认问题、`:567-577` 只读判定用户回复、`:581-596` 行锁状态校验、`:624-659` `enqueueTurn`、`:97-125` 结果回注 | L4（未来）授权执行范式 | 当前阶段 L4/L5 不排期；范式供 003-C 之后参考 |
| 主动问题状态机与冷却 | `nod` `src/shared/proactivity.ts:16-37` `ProactiveIssue`（`matterKey` / `state open|offered|resolved|dismissed` / `impact` / `nextCheck` / `snoozedUntil` / `notifiedAt` / `feedback`）；`src/shared/task-status.ts:3-12` 八态含 `needs_you`；`src/server/schedules.ts:309-333` 防重复调度、`:402` 重试队列 | `jpa_tasks` 状态机、`dedupe_key`、冷却与每日上限 | 与 WakeGate 索引里的 L0–L4 / cooldown / quiet hours 口径合并 |
| 「不新建调度器、不新建成本账本」的架构约束 | `n8n-io/nod` `docs/src/content/docs/how-it-works/task-sessions.md:56` 原文 "The task system does not add another scheduler or cost ledger"；`:47-55` 会话为持久记录而非调度器，调度由 cron/automation 承担；`docs/src/content/docs/how-it-works/agent-runtime.md:245` "Requires confirmation before it does things" | **直接支撑 JPA 在现有 JME FastAPI 内实现调度、不新建守护进程、不造第二套成本账本** | 与 `README.md:49` 红线、`llm_budget_cny` 现有账本一致 |
| 授权边界（只有 owner 指令算授权） | `nod` `src/server/trust-jev-policy.ts:3-4` `jevPolicy.policy.authority`（仅 `userMessages` / `scheduledTaskInstruction` / `standingInstruction` / `userRules`）、`:65-73` `ask_first` / `forbidden` | L4/L5 授权来源白名单 | **不能**把模型判断当安全边界，见 §5 |
| Heartbeat / 定时调度 | `openclaw/openclaw` `src/cron/schedule.ts:11-13` `CRON_EVAL_CACHE_MAX=512`（Croner）、`src/agents/tools/cron-tool.ts:102-103` `CRON_RUN_MAX_WAIT_MS`、`:8-12` `cronCreateRequiresCreatorAuthority`；`docs/gateway/heartbeat.md:12-16` 独立心跳已改为普通自动化 job | JPA 调度器设计 | 反直觉结论：**独立 Heartbeat 轮询在本仓库已废弃**，任务书要研究的机制实际是 cron job + 30 分钟空闲检查 |
| 三层权限与静默令牌 | `openclaw` `docs/gateway/sandbox-vs-tool-policy-vs-elevated.md:8-12`、`docs/tools/exec-approvals.md:12-15`、`docs/concepts/queue.md:20-26`；`src/auto-reply/heartbeat.ts:11-16` / `:95-155` `stripHeartbeatToken` | 级别分层、避免无效模型调用 | 只取机制，不取 Gateway |
| 两阶段流水线（先无 LLM 索引可查，后补图谱） | `topoteretes/cognee` `cognee/modules/cognify/memory_pipelines.py:1-38` 模块 docstring；`cognee/api/v1/cognify/cognify.py:677-740` `get_default_tasks`（`:697-733` ECL 三段注释）；`modules/pipelines/operations/pipeline.py:58-148` `run_pipeline` | JMR/JKG 的分阶段接入：先让检索可用，再补结构化 | `[源码证据]` 来自 jsDelivr CDN @main 与 HEAD SHA MD5 校验；Cognee 无双时间字段，不借其时间语义 |
| 增量判定与 opt-in 来源账本 | `cognee` `modules/data/processing/has_new_chunks.py:5-34` `has_new_chunks`、`alembic/versions/1daae0df1866_incremental_loading.py:29-48`；`modules/cognify/config.py:30-32` `provenance_tracking` 默认 `False` | watermark 增量、来源追溯开关默认关闭/可审计 | 只借开关设计，不引入 ladybug/lancedb |
| Sleep-time 频率模数门控与后台派发 | `letta-ai/letta` tag 0.16.8 `letta/groups/sleeptime_multi_agent_v4.py:140/:145` `turns_counter % sleeptime_agent_frequency == 0`、`:157` `_issue_background_task`、`:188` `safe_create_task`、`:270` `RunUpdate`；`alembic/versions/90bb156e71df:27` | JMR 频率上限与后台任务审计 | `[源码证据]` 执行逻辑确实存在，但属退役 V1 server；两处迁移 `:24-26`/`:22-24` 对 SQLite 部署直接 `return`，频率开关落在 Postgres 列 |
| 副作用前申领幂等键 + audit trail 推导 acted | `refixai/proactivity-sdk`（Awesome 索引 Must Read，Apache-2.0）`governed()` / `governedPerform()`：在副作用之前申领 idempotency key、每次尝试写 audit row，wake 是否 acted 由 audit trail 推导而非模型自述；`proactive()` 四阶段 `Inject → Run → Reflect → Schedule`；`governance.maxActionsPerWake=10`；`shouldWake` 为唯一 pre-model gate 且仅用于成本控制；`cadence:{min:"15m",max:"24h"}` 自调节；reflection 失败降级 safe defaults | JPA 幂等键、单次动作上限、审计推导执行结果、成本前置闸门 | `[项目文档]` 只借机制不引入代码：生产实现为 Postgres store + BullMQ，Roadmap 明确 SQLite store 未实现，与本地优先约束冲突 |
| 主动唤醒护栏完整参数 | `MIAOMIAO-owo/wake-gate`（MIT）README §3.4/§3.5/§5：`cooldown_minutes=30`、`max_per_hour=3`、`max_per_day=20`、`backoff_on_ignored=true`、`retry=4×6s`、`quiet_hours=23:30–08:00`、`silence_minutes=15`、`active_window_minutes=10`、`wake_bonus_after_hours=8`、`may_stay_silent=true`、`state_max_bytes=4096`；例外通道可覆盖全部限制但必须落审计 | `jpa_tasks` 冷却/小时日上限/被忽略退避/静默时段/dry-run 的默认值 | `[项目文档]` 只借参数口径 |
| 步数触发 + 三态合并（当前活跃实现） | `letta-ai/letta-code`（Apache-2.0 / TypeScript，非本次研究对象）`src/cli/helpers/post-turn-reflection.ts:22` `maybeLaunchPostTurnReflection`、`:17-21` `shouldFireStepCountTrigger`；`src/cli/components/SleeptimeSelector.tsx:13` `DEFAULT_STEP_COUNT="25"`、`:15-21` 触发三态 `trigger-off / trigger-step-count / trigger-compaction` + 合并三态 `merge-auto / merge-explicit / merge-instructions` | JMR 的频率/成本保护与「建议-执行分离」：默认关闭、步数到阈值才触发、合并需显式确认 | `[实测结果]` 仅 3 个文件各前 26 行边界取证；实现正文 / 依赖 / NOTICE / TERMS `[未验证]`，不作 Letta 12 项证据来源 |

---

## 3. 复用哪些数据结构（`[架构建议]`）

| 结构 | 来源 | JarvisAI 落点 |
|---|---|---|
| 带时间属性的「事实即边」 | Graphiti `EntityEdge` | `jkg_edges`（收敛方案 2）或标签表字段（方案 1） |
| Episode（来源事件） | Graphiti `EpisodicNode` | `jkg_episodes` / JMR run 的输入范围 |
| 来源关联多对多 | Graphiti `edges.episodes` | `*_sources.memory_id` 强制非空 |
| Memory Item 与 namespace | LangMem `reflection.py:31` `MemoryItem`、`namespace` | 建议记录的作用域与去重键 |
| Block（value/limit/label/read_only/version） | Letta 0.16.8 | 建议的 before/after 快照结构（不新建 Block 表） |
| ProactiveIssue（matterKey/state/nextCheck/snoozedUntil/feedback） | Nod `src/shared/proactivity.ts:16-37` | `jpa_tasks` 去重与冷却字段 |
| 八态任务状态机（含 `needs_you`） | Nod `task-status.ts:3-12` | JPA 状态机（收敛后只用到 L0–L2 子集） |
| Run + BillingContext | Letta 0.16.8 | `jmr_runs` / `jpa_execution_results` 的审计与成本字段 |

`[架构建议]` 所有结构都落在**现有 SQLite 的追加表**里；不新增数据库、不新增向量库、不新增消息队列。

---

## 4. 哪些代码可以考虑移植 / 哪些不应该移植

> `[风险]` 本节是**技术判断**，法律边界以许可证对照表四象限结论为准；「许可证允许」不等于「架构上建议」。

**可以考虑移植（极少，且都需先过许可证闸门）** `[架构建议]`：
- LangMem `knowledge/extraction.py` 中「比较已有记忆与抽取结果、仅对变化项生成更新」的**纯判定逻辑**（MIT，无外部服务依赖）；可改写为 JME 侧 Python 函数，不引入 `trustcall` / `langchain` / `langgraph`。
- Letta 0.16.8 的 `block_history` 快照与 `version` 乐观锁的**字段与约束写法**（Apache-2.0），可借鉴用于建议 before/after。
- Nod `src/shared/proactivity.ts` 的 `ProactiveIssue` 类型定义与状态枚举——**前提是先做逐文件许可证核验**：`[源码证据]` `n8n-io/nod/NOTICE:43-44`、`:93-97` 声明 `phonemizer-worker.ts` 与 `Spellophone` 衍生作品采用 **GPL-3.0-or-later**，`:115-121` `espeak-ng` 同为 GPL-3.0-or-later。这些文件与 `shared/` 无关，但一旦把 Nod 仓库整体 vendoring 或打包分发，整体可能被认定为 GPL 衍生作品。**建议一行 Nod 源码都不复制，只按接口形态自行重写数据结构。**

**明确不应该移植** `[架构建议]`：
1. 任何项目的**存储层与驱动层**：Graphiti 的 `neo4j_driver.py` / `falkordb_driver.py` / `kuzu_driver.py`、Cognee 的图/向量后端、Nod 的 `state/agent` 双 schema、Letta 的 Postgres + Alembic 全栈——会形成第二套数据底座。
2. 任何项目的**运行时与守护进程**：OpenClaw Gateway（≈13.5 GB、多语言多端、39/41 双 schema）、Nod 的 Electron/Pi runtime、LangGraph 与 Croner 调度运行时、Letta V1 Python server（已退役）。
3. **LLM 作为安全边界**的逻辑：Nod `trust-jev-policy.ts` 的模型策略与 `README.md:220`「safety check is a model's judgement」、Letta 依赖提示词约束共享记忆写入——必须替换为确定性规则 + 人工审批双闸门。
4. **独立 Heartbeat 轮询**：OpenClaw 已废弃该机制，且 `src/stores/chatStore.ts:472` 已有 JME-6 异步触发，双触发源会造成重复打扰。
5. **遥测与 CLA 约束代码**：Graphiti `graphiti_core/telemetry/telemetry.py:19` 的 PostHog、`Zep-CLA.md` 相关流程。
6. **无 LICENSE 的索引内容**：`LowEntropyAI/awesome-proactive-agent` 无 LICENSE、无 release，其 README 条目只能作为检索线索，内容不可复制进商业项目；其中 WakeGate 只借设计不引入代码。
7. **Nod 的「无人确认则既不执行也不发问」策略**（`docs/trust/approvals.mdx:85`）：JarvisAI 要求外部动作一律生成待审卡片，不能静默丢弃。
8. **Nod 的 GPL-3.0 组件与其任何源码/资源**：`[源码证据]` `NOTICE:43-44` `phonemizer-worker.ts` 源自 Spellophone（GPL-3.0-or-later）、`:93-97` Spellophone 声明、`:115-121` `espeak-ng` GPL-3.0-or-later。闭源商业分发若带入这些组件，会触发整体源码开放义务；这是本次许可证审查的最高风险项。

---

## 5. 哪些功能自主开发（`[架构建议]`）

| 功能 | 为什么必须自研 | 复用现有 JME 的部分 |
|---|---|---|
| 统一写入网关 + 写入口收编 | 现状 3 个写入口、2 个绕过审批（审查 B2）；开源项目无对应现成件 | `ApprovalService.review`（`approval_service.py:94-116`）、`recover_unknown`（`:118-130`） |
| 可验证授权（003-C 签名 grant） | 开源项目无对应现成件；`actor_label` 是未验证声明、`NOT_VERIFIED` 恒真 | `migrations.py:427-487` 已预留 grants / device_registry / secret_key_versions；`required_grants_json` 只能作需求声明 |
| 任务级审计与 9 项字段 | LangMem 与 Letta 都缺完整审计链路 | `memory_audit_logs`（`models.py:147-155`）、`approval_events` |
| 成本治理（频率/批次/token/模型/预算/熔断） | 开源侧只有 Letta 的 token 统计，无预算熔断 | `services/llm/budget.py:23-111`、`config.py:85-92`、`README.md:47` 红线 |
| 增量调度 + 防循环（watermark、origin、generation、单向 DAG、JME 侧单写队列） | 开源项目不提供跨模块防循环 | `jkg_episodes` / `jmr_runs` / `jpa_events`（新增） |
| 防重复打扰（冷却、小时/日上限、被忽略退避、静默时段、dry-run） | WakeGate 只有骨架，需自行落地 | `jpa_tasks.dedupe_key` / `cooldown_until` |
| SQLite 属性图（若选方案 2） | 不引入图数据库 | FTS5 两张虚表、Qdrant 嵌入式、加权 RRF |
| 来源强制关联与重建 dry-run | 开源项目不保证每条事实可追溯到 JME 记忆 | `/index/rebuild`、`/import/preview` 范式 |

`[风险]` 审查明确指出：`memory_records`（`models.py:71-100`）缺 `origin` / `origin_run_id`，派生表缺统一 `generation`，所以「防循环」目前只是声明；这些字段必须先落地，否则第 6 节的 DAG 无法在代码里判定。

---

## 6. 哪些依赖不值得引入（`[架构建议]`）

| 依赖 | 来源 | 不引入理由 |
|---|---|---|
| Neo4j / FalkorDB / Kuzu / Neptune | Graphiti `pyproject.toml:13-22`、`graphiti_core/driver/` | 需要独立图数据库服务；Kuzu 上游已停止维护（`pyproject.toml:32-33` 注释）；与「不新增数据库」冲突 |
| Ladybug / LanceDB / GLiNER / posthog / structlog | Cognee `graph/config.py:47`、`vector/config.py:32`、`modules/cognify/config.py:119-124`、`pyproject.toml:22-140` | 默认三库虽是本地嵌入式，仍是一整套新的数据底座；GLiNER 生产级抽取需 enterprise licence；posthog/structlog 为额外遥测与日志依赖。逐包 SCA `[未验证]` |
| `openai>=1.91.0` / 各厂商 LLM SDK | Graphiti / Letta / LangMem | JME 已有 `services/llm/` 的 OpenAI-compatible 抽象（`app/services/llm/openai_compatible.py`），只需沿用 |
| `posthog>=3.0.0` 遥测 | Graphiti `pyproject.toml:20`、`telemetry/telemetry.py:19` | 个人自用本地优先，遥测外发与商业化隐私义务均无必要 |
| `trustcall` / `langchain` / `langgraph` / `langsmith` | LangMem `pyproject.toml:11-19` | 为 1 个判定算法引入整套 Agent 框架，依赖面与维护成本不成立 |
| Postgres + Alembic + Redis | Letta V1 | 与 SQLite 底座冲突；V1 server 已退役 |
| Croner / Gateway / Electron / Pi runtime / Composio | OpenClaw、Nod | JME 侧 FastAPI 内实现调度即可，不新建守护进程 |
| 第二套向量库 / 消息队列 | 各项目 | 已有 Qdrant 嵌入式；事件表 + 串行消费足够 |
| Awesome 索引的 WakeGate 代码 | 索引 README.md:156 | `judge.py` / `knock.py` 是骨架、数据源 TODO、允许 AI 自改判据，只借参数口径 |
| Postgres store + BullMQ（proactivity-sdk 生产实现） | `refixai/proactivity-sdk` Roadmap | 其 SQLite store 尚未实现；引入等于引入外部数据库与消息队列，与「SQLite + 无消息队列」约束冲突。只借四阶段机制，不引依赖 |
| `MQ37/nod` 的 Go 运行时（同名项目） | Go / MIT / Claude Code `PreToolUse` hook | 与 `n8n-io/nod` 同名但无关，是本地三态门；本项目 JPA 不引入，避免复核者按名称误定位 |

---

## 7. 推荐技术栈（`[架构建议]`）

- **JME 侧（服务端）**：沿用 Python + FastAPI + SQLAlchemy + SQLite；新增派生表走 v7+ **只追加**迁移（在 P0 授权解封 `MigrationBlocked` 之后）；接口沿用 `APIRouter(tags=...)` + `DataEnvelope[T] / ListEnvelope[T]`（`jme/app/schemas/common.py:11-36`、`jme/app/main.py:89-128`）；不新增语言、数据库、消息队列、Agent 框架。
- **App 侧（客户端）**：沿用 React Native + Expo + TypeScript（`docs/spec/01-项目总体架构设计.md:36-55`）；扩展现有 `src/services/jme/` 客户端与设置页（`src/features/jme/JmeSettingsSection.tsx`），不改 JME-6 的异步触发链路。
- **检索**：FTS5 两张虚表 + Qdrant 嵌入式（`data/qdrant`）+ 加权 RRF（`hybrid_rrf_k=60`）；图谱分支默认权重 0（收敛后默认不建）。
- **模型调用**：统一走 `jme/app/services/llm/` 的 OpenAI-compatible 抽象 + `budget.py`；默认 local 引擎、默认关闭远程模型（`auto_save_enabled=False` 的既有约定）。
- **授权**：`migrations.py:427-487` 预留的签名 grant（003-C），不新造自研签名体系。
- **测试**：`jme/.venv/Scripts/python.exe -m pytest`（当前 342 个用例仅收集未执行，`[未验证]`）；App 侧 Jest + `expo` 契约 `tsc --noEmit`。

`[风险]` `README.md:49`「只 ALTER 迁移，不 drop 重建」是产品红线；`migrations.py:496-516` 已含 8 个 `DROP TABLE`，新方案不得再增加物理删除，回滚一律用停用开关 + `status=VOID` 逻辑作废。

---

## 8. 预计开发复杂度（`[架构建议]`）

| 阶段 | 相对复杂度 | 可数交付物 | 主要难点 |
|---|---|---|---|
| P0 审批 + 4 项阻断闭合 | 中～高 | 决策台账、4 项改造验收 | 解封迁移、收编 2 个写入口、启用签名授权——都是生产代码改造且需用户授权 |
| P1 统一基座 | 中 | 写入口唯一性断言、授权、审计、成本 4 个组件 | 回归测试与「不破坏既有行为」 |
| P2 JMR 最小闭环 | 中 | 1 张 `jmr_runs` 表 + 增量调度 + 建议审核 | 复用 `ReflectionEngine` 与三张建议表，改动面小 |
| P3 JKG（可选） | 低～中 | 方案 1：0 张新表；方案 2：3 张表 | 若选方案 2：消歧质量与深度上限 |
| P4 JPA L0–L2 | 中 | 3 张任务表 + 状态机 + 冷却去重 + App 界面 | 与 JME-6 触发链集成、避免双触发源 |
| 原 P5 L4/L5 | 不排期 | — | 需 003-C + 规格升版 + 专项授权 |

`[风险]` 不给人日与费用数字：用户尚未给出排期、人力与预算量级，写死即编造。资源消耗（模型调用次数、token、存储增长、后台常驻开销）本次**无实测**——未运行服务、未执行全量用例、未做压力基线；P1 后应先在测试库测量再定默认频率与预算。

---

## 9. 维护成本与风险（`[架构建议]` / `[风险]`）

| 项 | 判断 |
|---|---|
| 上游活跃度 | `[实测结果]` OpenClaw 394377 stars、Nod 604、Graphiti 32771、Cognee 33263、Letta 25421、LangMem 1763、Awesome 82；Graphiti / Cognee / Nod / OpenClaw 在 2026-11-12 当天仍有提交，LangMem 最近 11-03，Letta main 最近 10-18 且源码已迁移 |
| 上游形态变化 | `[风险]` Letta main 已无源码（迁往 `letta-ai/letta-code`、V1 Python server 退役）；OpenClaw 独立 Heartbeat 已废弃；OpenClaw HEAD 在本次研究期间从 `7ad0c95ab6c3` 变为 `4eb318d5eea7`。**借鉴设计比依赖代码稳定得多**，这也是「不移植运行时」的核心理由 |
| 体量与二开难度 | `[实测结果]` OpenClaw ≈13.5 GB / 4519 文件、Nod ≈70 MB / 1407 文件、Graphiti 16 MB / 504 个树条目、LangMem 3.7 MB / 91 文件。LangMem 最易读，OpenClaw 最难整包维护 |
| 许可证维护义务 | `[风险]` **Nod NOTICE 含 GPL-3.0-or-later 组件（最高风险）**；Apache-2.0 的 NOTICE / 变更声明（Cognee `NOTICE.md:1-4`，`licenses/README.md` 有 229 字节正文但目录内无实际清单、NOTICE 第三方栏仍空）；Cognee 自带 `scripts/check_license_compatibility.py`（`REVIEWED` 为空）须在分发前运行；MIT 的版权声明保留（OpenClaw `THIRD_PARTY_NOTICES.md` 确实在 main 根目录，但 `vendor/`/`Swabble/` 子目录 LICENSE 仍 404/403 `[未验证]`）；**Graphiti `Zep-CLA.md` 是贡献者 CLA、不改变下游授权**，但 `telemetry.py:35-36` PostHog 遥测**默认启用**，商业/私有化分发须设 `GRAPHITI_TELEMETRY_ENABLED=false` 或移除并披露数据处理；Letta `TERMS.md` 是托管服务条款（不改变 Apache-2.0 代码许可），新方向 `letta-ai/letta-code` 为 Apache-2.0 但依赖/NOTICE/TERMS 未取证；Awesome 索引全量 677 路径确认无 LICENSE（默认保留所有权利，禁止复制）。逐包 SCA 未做，`[未验证]`。四象限结论以 `JarvisAI-2.0-OpenSource-Research.md` 为准 |
| 长期维护成本最低的路径 | `[架构建议]` 只借算法、不锁上游版本、不引入新依赖；所有派生数据可重放，切换实现不影响原始记忆 |

---

## 10. 主 Agent 最终技术选型建议

`[架构建议]` 一句话：**不引入任何开源项目的运行时与数据库，只借三套设计——Graphiti 的双时间与来源追溯（若建图）、LangMem 的记忆更新判定、Nod 的冻结确认与主动问题状态机；主体能力全部长在现有 JME 上。**

优先级：P0 四项阻断闭合 → P1 统一基座 → P2 JMR → P4 JPA L0–L2 → P3 JKG（可选，默认 FTS5+标签表）→ 原 P5 不排期。

`[风险]` **必须单列给用户的商业化决策**：Nod 虽是 JPA 首选参考，但其 NOTICE 明确含 GPL-3.0-or-later 组件（`NOTICE:43-44`、`:93-97`、`:115-121`）。若 JarvisAI 未来走闭源商业分发，**只能借鉴 Nod 的设计思想与公开接口形态，不能复制其源码、资源或整体打包**；若必须复用代码，需先把 GPL 组件隔离或替换为自有实现，并由法务复核。`[未验证]` 逐包依赖 SCA 尚未执行。

`[风险]` 本建议以独立架构审查 **No-Go** 为前提：4 项阻断未闭合、权威规格未二选一、双底座未收敛、基线未冻结之前，任何选型都只是纸面结论。**最终架构决策权属于用户与 ChatGPT，本次任务完成后不自动进入下一阶段。**
