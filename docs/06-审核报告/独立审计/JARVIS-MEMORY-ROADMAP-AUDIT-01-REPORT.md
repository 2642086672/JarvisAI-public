# JARVIS-MEMORY-ROADMAP-AUDIT-01 · 核心记忆系统进度核查报告

> 性质：READ-ONLY 审计。本任务未修改任何源码、配置、数据库、Schema 与 Git 状态。
> 日期：2026-11-19
> 审计范围：JME / MCE / JMR / JKG / 对话归档 / Project Memory / Memory Intelligence
> 状态口径：COMPLETE / COMPLETE BUT NOT ACCEPTED / PARTIALLY COMPLETE / IMPLEMENTED BUT NOT INTEGRATED / BLOCKED / IN PROGRESS / NOT STARTED / NOT VERIFIED

---

## 0. 审计执行说明

| 项 | 说明 |
|---|---|
| 执行的操作 | 读代码与文档；Git 只读命令；全量 pytest 与 Jest（临时库）；`tsc --noEmit`；对运行中的 JME 做 GET 探测（含对 `/jmr/proposals` 传非法 status 的 3 次 GET） |
| 未执行的操作 | 任何写接口（含 `/index/reconcile`）、迁移、建库、提交、推送、依赖变更 |
| 未覆盖 | JMR `service.py`（1355 行）与 `lifecycle_service.py`（1742 行）未逐行通读，仅抽查加测试证据；未做真机复测；未核实 GitHub 仓库可见性（需访问外部服务）；敏感信息扫描 4227 条未逐条核对 |

---

## 1. 项目总体状态

| 项 | 实测 |
|---|---|
| 分支 | `main` |
| HEAD | `858935d` `docs(jkg): record final commit and push status` |
| 近期历史 | `858935d` → `c932538`（JKG 核心）→ `11be56e`（远端 README 重写）→ `71311ed` |
| 推送状态 | 无未推送提交（`origin/main` 同步） |
| 工作区 | 122 个已修改、116 个未跟踪、130 个已暂存文档重命名、2 个已暂存新增；stash 0 |
| 其他开发方 | 审计期间 HEAD 发生变化（`db0fce9` 被改写为 `c932538`），说明有其他方在提交并推送；进程列表中只看到 OpenCode 自身 |
| 后端测试 | **1352 通过 / 0 失败 / 0 跳过**；门禁 27/27、40/40、67/67 |
| 前端 | `tsc` 退出码 0；Jest 724 通过 / 4 跳过 / 0 失败 |
| 运行中的 JME | schema v6；ACTIVE 记忆 171；JMR 提案 73（8 已批准 / 54 已拒绝 / 11 作废 / 0 待审） |

**总体结论**：JME 主体、MCE（跨会话记忆注入）、JMR 已落地并接入运行链路；JKG 只有离线核心代码，没有表、API、UI；对话归档、Project Memory 完全未开发；记忆智能化部分完成。

---

## 2. 核心记忆系统进度总表

| 系统 | 子模块 | 状态 | 代码 | 集成 | 测试 | 遗留问题 |
|---|---|---|---|---|---|---|
| JME | 存储、检索、生命周期、审批、遗忘、修改申请 | COMPLETE | 完整 | iOS、Chat 已接 | 通过 | 共享 Token、无人员身份；新环境无初始化路径 |
| JME | 自动写入 JEA-01 | COMPLETE BUT NOT ACCEPTED | `services/auto_memory.py` | 聊天后调 `/memories/auto-remember` | `test_auto_memory.py` | 无独立审核 |
| JME | 概览与整理 | COMPLETE BUT NOT ACCEPTED | `memory_overview*.py` | iOS 记忆页 | 5 个测试文件 | R2 复审已有 |
| MCE | 跨会话上下文注入 | COMPLETE BUT NOT ACCEPTED | `memory_context_service.py`；前端 `memoryRetrievalService.ts` 等 | `chatEngine.ts:270-305`，失败降级 | 后端 2 个文件、前端多个 | 独立审计“不通过”，整改已落盘，未见复审 |
| JMR | 00–08 | 见第 3 节 | | | | |
| JKG | CORE-01 | IMPLEMENTED BUT NOT INTEGRATED | `jme/app/jkg/` 9 个文件 | 无 | `test_jkg_core.py` 30 个 | `jkg_*` 表未创建，需独立审批 |
| JKG | EXTRACTION / QUERY-API / MCE / UI / ACCEPTANCE | NOT STARTED | 无 | 无 | 无 | |
| 对话归档 | 归档、历史检索、摘要 | NOT STARTED | 仅 `is_archived` 列 | 无 | 无 | |
| Project Memory | 全部 | NOT STARTED | `jme/app` 无项目实体 | 无 | 无 | |
| Memory Intelligence | 去重、合并、冲突、过期、摘要 | PARTIALLY COMPLETE | 见第 5 节 | 部分 | 有 | 无衰减、无价值评估、无关联发现 |

---

## 3. JMR 专项

路径均在 `jme/app/jmr/`，相关测试 11 个文件。

| 子模块 | 核心实现 | 集成 | 真实状态 | 剩余工作 |
|---|---|---|---|---|
| JMR-00 基础 | `config.py`、`records.py`、`errors.py`；Container 懒装配 | 路由经 `container.jmr_*` | COMPLETE | 无 |
| JMR-01 治理审查 | 独立复核 14 项全 PASS（基于当时 1023 个测试） | | COMPLETE BUT NOT ACCEPTED | 仓库中未找到负责人最终裁定；`KNOWN-ISSUES` A-05 仍写“未验收”，已过期 |
| JMR-02 查询门面 | `query.py`（401 行）、`routes/jmr.py` | 历史报告所述 HTTP 与 Container 缺口已解决；现有 14 条路由（含 auto-execute）；iOS `JmrWorkspace.tsx` | COMPLETE | 见 Bug-1 |
| JMR-03 审批桥接 | `bridge.py`（432 行），委派 LifecycleService | 通用 lifecycle 路由对 JMR 行返回 409 | COMPLETE BUT NOT ACCEPTED | “不调用 LifecycleService”的历史口径待负责人裁定 |
| JMR-04 治理/TTL/代数 | `provenance.py`、`store.py` | 已接 | COMPLETE | 无 |
| JMR-05 调度 | `scheduler.py`（490 行）：超时、重试判定、熔断、批次规划 | 已接 | PARTIALLY COMPLETE | `batch_id` 未持久化、无优先级、无定时触发 |
| JMR-06 成本 | `cost_policy.py`（693 行），复用 `CostGovernor` | 已接 | PARTIALLY COMPLETE | 实测日/月预算均为 0；无模型降级链；`llm_online=false` |
| JMR-07 安全隐私 | `sensitive.py`（372 行）：凭据 DENY、PII HOLD | 已接 | PARTIALLY COMPLETE | PII 双授权（U-02）未接通 |
| JMR-08 综合验收 | `JMR-FINISH-01-FINAL-REPORT.md` | | 工程收口完成，未见最终裁定 | 无独立 JMR-08 验收报告 |
| 自动执行 R3（规划外） | `auto_execute.py`、`auto_execute_runner.py` | 路由加 iOS 开关 | COMPLETE BUT NOT ACCEPTED | 见 Finding-4 |

---

## 4. 已完成任务（有代码证据）

- JME 基础：88 个 OpenAPI 路径；遗忘置 `DELETED` 的代码仅在 `lifecycle_repository.py:449`。
- JEA-01：普通事实自动写入；敏感 HOLD；凭据 DENY。
- MCE 主体：已接入聊天，失败降级。
- JMR-00 / 02 / 04，以及 JMR iOS 审核页。
- 成本中心：已接真实账本。
- JKG-CORE-01 离线核心：30 个测试通过；`MIGRATIONS` 保持 v6；表缺失时返回 `jkg_schema_not_ready`。

---

## 5. 未完成任务

**JME / 安全**
- 记忆写入未全部经 LifecycleService：`approval_service.py:385`（候选批准）、`memory_service.py:277`（直写，默认关）、`migration_service.py:564`（导入，默认关）直接创建 `MemoryRecord`；遗忘、合并走 LifecycleService。
- CHAT-MEM：01 / 03（工具调用协议、聊天内候选卡片）未实现，`src/` 无 `tool_calls`，目标被 JEA-01 替代；02 未能确认（NOT VERIFIED）；04 受 v6 冻结阻塞；06 / 07 / 08 NOT STARTED。
- 人员级身份、PII 双授权、新环境 JME 初始化。

**JMR**：05 / 06 / 07 的保留条件；Bug-1、Finding-4；JMR-01 / 03 / 08 的负责人裁定。

**JKG**：除 CORE-01 外全部未做；建表需审批。

**MCE**：整改后复审；JKG 关联扩展；服务端检索缓存。

**对话归档**：仅有会话表 `is_archived` 标志（`sqliteChatRepository.ts:100`）；聊天页无会话搜索，搜索框只在记忆页；`memory_mode` 列无逻辑。

**Project Memory**：无项目实体、任务记录、Git 关联、项目上下文注入；Agent 报告只是 `docs/` 中的 Markdown。

**Memory Intelligence**
- 已有：去重（`core/dedup.py`）、合并（`confirm_merge`、`auto_governance.mergeable_group`）、冲突与状态变更检测（`jmr/detectors.py`）、过期（`auto-govern/expire`）、摘要与事实校验（`reflection/`、`summary_fact_check.py`）、画像分类（概览 `profile`）。
- 缺少：衰减、价值评估、关联发现。检索排序只有一个温和的新鲜度因子（`memory_context_service.py:28-31`）。

---

## 6. 本次审计发现

### Bug-1 · JMR 提案 status 过滤传非法值返回 500
- 现象：`GET /api/v1/jmr/proposals?status=` 传 RESOLVED / EXPIRED / BOGUS 均返回 500。
- 根因：`jmr/query.py:332` 抛 `ValueError: unknown status`，路由未捕获。合法值仅 PENDING / APPROVED / REJECTED / VOID。
- 建议：改为 4xx（422）。

### Finding-2 · 向量索引与 SQLite 不一致
- `/memories/index/consistency`：`is_consistent=false`；SQLite ACTIVE 171，Qdrant 168 点。
- 7 条 ACTIVE 记忆缺向量（PENDING）：3 条为 11-18 自动写入，3 条为自动合并产出，1 条为 11-16 本地引擎写入。
- 4 个孤儿向量，对应记忆均为 `MERGED`（11-18 04:33 自动合并后未清理），不是已遗忘记忆，无隐私残留。
- 影响：语义检索漏这 7 条；全文检索仍可命中。
- 根因方向：自动合并与自动写入路径未可靠同步向量索引。
- 处置：`POST /index/reconcile`（写操作，本次未执行）。

### Finding-3 · 自动治理削弱“已审批记忆只能走修改申请”
- `core/approved_protection.py` 的 `INTERNAL_SCOPE_REASONS` 新增 `auto_governance_update / merge / expire`。
- `lifecycle_service.supersede_memory`（`lifecycle_service.py:1151`）可不经修改申请直接改写已审批记忆内容；触发条件是聊天里用户说了更新的值；有前镜像审计，认证级别 `NOT_VERIFIED`。
- 这是文档化的设计取舍，但 README 和安全文档中“已审批记忆只能走修改申请”的说法不再准确。

### Finding-4 · JMR 自动执行：自称授权，状态字段矛盾
- 自动执行当前开启（规则 SUMMARY、STATUS_CHANGE；开启于 2026-11-19 06:21 UTC）。
- 审计里的认证级别是常量 `OWNER_AUTHORIZED_AUTOMATION`（`jmr/auto_execute.py:63-64`），由调用方传入，未被验证；实际仍是共享 Token（A-03）。
- `/jmr/status` 的 `automatic_execution_authorized` 被写成 `Literal[False]`（`schemas/jmr.py:121`），与已开启矛盾。
- 自动执行仍走 `JMRReviewBridge`（来源重校验、TTL、LifecycleService、审计），没有绕过。

### Finding-5 · 签名密钥（台账 A-02）实际好于台账
- 比对哈希（未打印密钥）：当前 `jme/data/.p1_grant_key` 与 Git 历史 `2d05c68` 中泄露的不同。
- 历史中的旧密钥仍可取回。
- 未核实：旧密钥签发的授权是否仍在库中、`key_version` 是否递增、仓库是否公开。
- 结论：可降级，不能标为已解决。

### Finding-6 · LAN 暴露面
- JME 监听 `0.0.0.0:8777`；Mac 防火墙关闭；Token 走明文 HTTP。
- 令牌比对使用 `hmac.compare_digest`，没问题。
- 无 Token 实测：`/api/v1/memories` 返回 401，但 `/health`、`/docs`、`/openapi.json` 返回 200，88 条接口清单对局域网公开。

### Finding-7 · 敏感信息扫描
- `scripts/check-secrets.mjs` 报 4227 条，绝大多数在测试夹具、历史日志、`jme-backups/`、pytest 缓存。
- 对非测试、非备份目录的命中抽样归类，均为误报（例如 `Risk-Register` 中的 “sk-Regis” 被当成 API Key；`PENDING_AUTHORIZATION` 被当成授权赋值）。
- 被 Git 跟踪的 `.log` 与 `jme-backups/` 文件为 0。
- 未逐条核对全部 4227 条。

### Finding-8 · 文档与代码漂移
- `KNOWN-ISSUES.md`（基线 11-17）仍写“JMR HTTP/iOS 未实现”“JKG 零代码”，均已不成立。
- 根目录 README 与交接文档停留在旧状态；工作区 README 与 HEAD 中远端重写的 README 差异很大，提交前需人工合并。

---

## 7. 测试核查

| 项 | 结果 |
|---|---|
| 后端全量 | 1352 / 0 / 0；门禁 67/67 |
| 前端 | tsc 0 错误；Jest 724 通过 / 4 跳过 / 0 失败 |
| iOS bundle | 本会话早些时候 `expo export` 成功（1313 modules）；JKG 提交未改前端，未重跑 |
| 后端测试文件 | 共 64 个；JKG 1、JMR 11、MCE 2、P1 4、概览 5、安全 4、生命周期 3、遗忘 2 |
| 后端跳过 | 0；仅 3 处条件跳过（`test_embedding.py:60`、`test_db.py:85,100`），本环境未触发 |
| Mock 程度 | 低：`test_jkg_core.py` 27 个测试 0 处、`test_jmr_api.py` 0 处、`test_memory_context_e2e.py` 0 处、`test_lifecycle.py` 0 处 |
| Jest 跳过 | 4 个全在 `tests/integration/jmeHttp.test.js`，未设置服务器 Token 环境变量时整体跳过 |
| 盲区 | 手机到真实后端的联调测试默认从不运行，“724 通过”不覆盖该链路 |

---

## 8. 依赖关系（以代码为准）

```
JME（权威）
  ├─ → MCE（memory_context_service）→ /memories/context → 前端 chatEngine 注入   [已接]
  ├─ → JMR（只读投影 ReadOnlyProjection）→ JMRReviewBridge → LifecycleService   [已接]
  └─ → JKG（只读投影 for_module("JKG")，写自己的 jkg_* 表）                       [未接：无 Container/路由/UI，表未建]
JME 不 import JKG（已核对）
JKG → MCE：未实现
对话归档 / Project Memory：无代码，无依赖可言
```

---

## 9. 重复开发风险

- MCE 不要重做：JME-MEMORY-CONTEXT-01 已覆盖，只缺复审和 JKG 扩展。
- CHAT-MEM-01 / 03 的目标已被 JEA-01 实现，重做会造出第二套写入链。
- 合并与冲突检测可能有两套：`core/auto_governance.py` 与 `jmr/detectors.py`。未逐行对比，待核查。
- 摘要有两处来源：记忆概览与 JMR 摘要提案。

---

## 10. 阻塞问题

| 阻塞 | 影响 | 方案 |
|---|---|---|
| `jkg_*` 建表需独立审批，迁移入口全部冻结 | JKG 后续全部卡住 | 先做建表方案审批与独立安装脚本，再做抽取 |
| v6 冻结 | JME 侧无法加字段（如 `risk_level`） | 归档检索放手机本地 SQLite，其迁移（v001–v006）不受 JME 冻结影响 |
| 共享 Token（A-03） | 审批和自动执行的操作者不可证 | 003-C 身份设计 |
| 新环境无初始化路径（A-01） | 换机器无法重建 | 单独立项 |
| 密钥历史残留（A-02，已降级） | 授权链前提被削弱 | 核对 `key_version` 与旧授权；必要时轮换 |

---

## 11. 最终开发路线

**第一优先级（立即）**

| 编号 | 任务 | 依赖 | 验收标准 |
|---|---|---|---|
| R-01 | Git 基线整理：先合并 `11be56e` 的 README，再分批提交 macOS 适配等；需先与另一提交方协调 | 授权 | 工作区干净，提交按任务拆分 |
| R-02 | 密钥核对：`key_version`、旧授权、必要时轮换 | 授权 | 旧密钥签名全部失效 |
| R-03 | JMR 小修：非法 status 返回 4xx；`automatic_execution_authorized` 如实反映 | 无 | 对应测试通过 |
| R-04 | MCE 复审，含“写入后检索”端到端用例及当前 HEAD 真机复测 | 无 | 独立审计转通过 |
| R-05 | 文档刷新：`KNOWN-ISSUES`、README、交接文档、安全文档 | 无 | 与代码一致 |
| R-06 | 向量索引对账，并排查自动合并/自动写入不同步向量的根因 | 无 | `is_consistent=true`，新写入后复检仍一致 |
| R-07 | 自动执行审计去掉自称认证级别，状态如实表达 | R-03 | 审计与状态字段一致 |
| R-08 | 安全文档说明自动治理对已审批记忆的例外 | R-05 | 文档与 `approved_protection.py` 一致 |
| R-09 | 补前端到后端联调测试使其默认可跑；LAN 模式下 `/docs` 加鉴权或关闭 | 无 | 联调测试默认执行 |

JMR-01 / 03 / 08 的最终裁定也在这一档，由负责人作出，不是开发任务。

**第二优先级（核心建设）**

| 编号 | 任务 | 依赖 |
|---|---|---|
| JKG-SCHEMA-01 | 建表方案独立审批、安装脚本、隔离库验证 | R-01 |
| ARCHIVE-01 | 手机端会话搜索（本地 SQLite FTS）与列表搜索 UI | 无 |
| PROJECT-MEM-01 | 先出设计，复用 `PROJECT` 记忆类型，定义 Agent 报告与 Git 提交的来源写入方式 | R-05 |
| MI-01 | 衰减与价值评估设计；先核查合并/冲突是否重复实现 | 无 |

**第三优先级（集成）**
JKG-EXTRACTION-01（只产候选，复用现有审批）、JKG-QUERY-API-01（深度 ≤1、分页 ≤100）、JKG-MCE-01（带 token 预算）、JKG-UI-01、ARCHIVE-02（会话摘要转候选）、ARCHIVE-03（会话与 JME 记忆关联）。

**第四优先级（验收）**
JKG-ACCEPTANCE-01；JMR、MCE 最终验收；全系统端到端真机验收。

---

## 12. 核心记忆系统完成标准

1. 跨会话记忆：新会话稳定调用旧记忆，复审通过，真机复测通过。
2. 历史对话检索：聊天页可搜索，结果可追溯到会话。
3. 项目记忆：开发任务、决策、Git 提交可进入并被检索，经审批链写入。
4. 记忆关联：JKG 表已安装，关系带 `memory_id`，遗忘后关系自动失效，并接入上下文构建。
5. 生命周期与遗忘：所有写入经受治理的路径，向量可对账且保持一致。
6. 敏感治理：PII 双授权接通，凭据始终拒绝。
7. 智能整理：去重、合并、冲突、过期、衰减可用，高风险整理仍需人工确认。
8. 安全：密钥核对完毕，操作者身份可验证，不再依赖共享 Token。
9. 数据完整性：备份恢复演练通过，新环境可初始化。
10. 综合测试：后端、前端、联调、真机端到端全绿，各模块有独立验收结论。

**还需阶段数**：约 5 个。
1. 基线整理与小修（R-01 至 R-09）
2. JKG 建表与验收
3. JKG 抽取、查询、MCE 集成
4. 对话归档与项目记忆
5. 记忆智能化与最终验收

---

## 13. 审计结论速答

| 问题 | 答案 |
|---|---|
| JKG 有无实际代码 | 有，离线核心（`jme/app/jkg/`，30 个测试）；无表、无 API、无 UI |
| MCE 是否已有实现 | 有，已接入聊天；待复审 |
| 对话归档是否存在 | 不存在（仅有 `is_archived` 标志） |
| Project Memory 是否存在 | 不存在 |
| Memory Intelligence 是否存在 | 部分存在 |
| 完成但未集成 | JKG-CORE-01 |
| 已集成但未验收 | MCE、JEA-01、JMR 全线、概览 |
| 完全未开发 | JKG 抽取/查询/UI、对话归档、Project Memory、衰减与价值评估 |
| 下一步最该做 | R-06、R-03、R-04，随后 JKG-SCHEMA-01 |
| 可直接进入开发 | R-03、R-05、R-06、R-09、ARCHIVE-01 |

---

*本报告只记录事实，不含任何修复。是否执行上述任务，等待负责人确认。*
