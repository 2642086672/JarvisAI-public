# JarvisAI P1 · 任务 003-A3 记忆授权体系最终逻辑收口报告

- 报告状态：**只读架构修订，未实施任何代码、数据库、配置或服务操作**
- 日期：2026-11-11
- 上游：`JarvisAI-P1-Task003A2-Final-Architecture-Closure.md`、`JarvisAI-P1-Task003A1-Final-Security-Review.md`、`JarvisAI-P1-Task003A-Memory-Approval-Security-Revision-Report.md`
- 既定决策（不得推翻）：**D1** AUTO_SAVE 首次上线默认关闭；**D2** 允许并要求修改 JME Python 服务端；**D3** 密码、API Key、Token、验证码、私钥及其他凭证永远 BLOCK，任何批准均不能放行；**D4** 用户与 ChatGPT 保留安全架构、实施和阶段验收决策权；JME-1 至 JME-6 既有功能与稳定性不变
- 本轮性质：只解决本提示词列出的 6 项问题及 2 项次级问题，不重新设计整套系统、不扩大范围、不开始 003-B

> **全篇标注约定**：「【设计推演】」= 基于现有代码的静态架构分析，未经测试、构建、迁移、真机或安全实测；「【待验证】」= 需在后续阶段实测。本报告不声称任何安全能力已实现，不声称任何安全测试通过。

---

## 1. 任务目标

针对 ChatGPT 对 003-A2 的审查意见，做最后一轮只读逻辑收口：

| 编号 | 问题 | 章节 |
| --- | --- | --- |
| P0-1 | 明确 PII 双重授权组合，避免单一 `authorization_type` 无法表达组合 | §6.1 |
| P0-2 | 拆分 `app_decision` / `server_security_result` / `final_result` | §6.2 |
| P0-3 | 解决 `counts.APPROVED` 恒 0 与 AUTO_SAVE 成功后 `status=APPROVED` 的统计矛盾 | §6.3 |
| P0-4 | 解决 `server_verified` 同时表示授权验证与事务提交成功的语义冲突 | §6.4 |
| P1-1 | 修订统一出站扫描的 Header 处理，避免正常认证头被误阻断 | §6.5 |
| P1-2 | 补齐候选版本与审批授权绑定（9 要素） | §6.6 |
| S1 | IGNORE 决策事件归属 | §6.7 |
| S2 | BLOCK 事件生命周期与幂等 | §6.8 |

并输出修订后的授权模型、状态机、数据库字段、接口 schema、安全测试矩阵、未解决风险、分阶段实施顺序、003-B 准入结论。

---

## 2. 实际检查的文件和范围

| 层 | 文件 / 位置 | 复核结论要点 |
| --- | --- | --- |
| 服务端 schema | `jme/app/schemas/extraction.py:19-72` | `CandidateStatus` 仅三态；`ExtractRequest` 无 `message_id/turn_id`；`ExtractResponse` 仅 `counts: Dict[str,int]` + `sensitive_categories`；`CandidateReviewRequest`（`:63-68`）仅 `decision/reason/actor` 且 `extra: forbid`，**路由未使用** |
| 服务端统计 | `jme/app/services/extraction/engine.py:278-283` | `_count_by_status` 只统计 `PENDING/APPROVED/REJECTED` 三键 |
| 客户端统计 | `src/services/jme/jmeClient.ts:544-566`、`src/types/jme.ts:91-102` | `normalizeExtractResponse` 与 `JmeExtractCounts` 只映射 3 键 |
| 服务端审批 | `jme/app/api/routes/extraction.py:61-90`、`jme/app/services/extraction/engine.py:342-396` | approve/reject 用 `payload: dict`，`actor=body.get("actor")` 可伪造；`review()` 无 hash/version/grant 校验 |
| **事务语义（关键新证据）** | `jme/app/database/connection.py:51-58` | `session()` 是 contextmanager：**成功即 commit、异常即 rollback** |
| **事务语义（关键新证据）** | `jme/app/services/memory_service.py:124-166`、`:149` | `create()` **内部另开一个 `with self.manager.session()`** 并独立提交 |
| 事务语义 | `jme/app/services/extraction/engine.py:257-259` | 注释明确自动写入「在自己的事务中执行，避免在候选事务内嵌套第二个写事务导致 SQLite `database is locked`」 |
| 出站 Header | `src/services/providers/openAICompatibleAdapter.ts:10,66-125,186-220,333-348` | `buildHeaders()` 展开 `endpoints.extraHeaders`；`Authorization` 用 `Object.defineProperty` 在 `:219-220`/`:347-348` 单独拼装；`:10` 注释明确不进日志/错误/返回值；`OPENCODE_SESSION_HEADER`（`:84`）是内部路由会话 ID |
| 连接测试出站 | `src/services/providers/providerConnectionTester.ts:195` | 走 `adapter.chatCompletion`，携带消息体 |
| 出站底层 | `src/services/providers/streamFetch.ts:16-34` | `expo/fetch` 或全局 fetch 回退 |
| 上下文组装 | `src/services/ai/contextBuilder.ts:52-95`、`src/services/ai/chatEngine.ts:255-265,316` | `messages` = system prompt（含记忆上下文）+ 历史 + 当前消息 |
| 服务端 LLM 出站 | `jme/app/services/extraction/engine.py:113-168`、`prompt.py:33-41`、`llm/openai_compatible.py:42-72` | 第二条出本机路径 |
| 消息标识 | `src/stores/chatStore.ts:318-330,477-481`、`src/services/jme/memoryExtractionService.ts:92-103` | `assistantMessage.id = createId('msg')`，`dedupeKey` 同源；`run()` 只传 conversation + conversationId + mode |
| 候选表 / 审计表 | `jme/app/database/migrations.py:77-84,171-195`、`models.py:74-105` | `memory_audit_logs` 只有 `actor` 字符串；候选无 hash/version/scan 列 |
| 既有报告 | 003-A2 `:142,162-190,334-350,362-363,376-442`、`003-A1 :327-348,382` | A2 的 `authorization_type` 单值、`server_verified` 双语义、`counts.APPROVED 恒 0`；A1 的 `user_approval_grants` 缺 `ruleset_version` |

**明确未触碰**：未读取或输出 Token / API Key / 私钥 / 凭证文件内容；未连接或查询任何数据库；未执行迁移、测试、构建、真机操作、服务启停；未执行 Git 写操作；未删除、移动或覆盖任何现有报告；未修改历史记忆与模型/Provider/预算配置。

---

## 3. 执行内容

仅执行只读源码阅读（`Read` / `Glob` / `Grep` / `awk` / `sed` / `ls`）与只读 `git status --short` 状态核对。基于实际代码逐条比对 003-A2 的设计表述，形成 §5 差异表与 §6 修订结果。**未生成或读取任何密钥，未执行任何写操作。**

---

## 4. 修改文件清单

| 类别 | 数量 |
| --- | --- |
| 业务代码（TS/TSX）修改 | **0** |
| JME Python 文件修改 | **0** |
| 数据库 / 迁移 / 历史记忆修改 | **0** |
| 配置文件 / 模型 / Provider / API Key / 预算修改 | **0** |
| 凭证与 Token 文件读取、输出、修改 | **0** |
| Git 暂存区 / 提交 / stash / rebase / cherry-pick 等写操作 | **0** |
| 测试 / 构建 / 真机验证执行 | **0** |
| 现有报告删除 / 移动 / 覆盖 | **0** |
| **新增交付物** | **1**（本报告） |

`git status --short --untracked-files=all`：` M 25`、`D  2`（`JarvisAI.zip`、`jme/data/jme-server.err` 两个已暂存删除）不变，暂存区仍只有这两个删除项；未跟踪文件由 139 增至 140。本报告不计入上一轮审计的 161 条 A′ 候选清单。

---

## 5. 与 003-A2 的逐项差异（以实际代码为依据）

| # | 003-A2 表述 | 实际代码 / 逻辑 | 本轮修订 |
| --- | --- | --- | --- |
| D-1 | §5.2 / §10.1 用单值 `authorization_type` 表达授权来源 | 单值无法表达「USER_APPROVAL + SENSITIVE_PII 同时满足」 | §6.1 改 `authorization_set`（required / satisfied 数组），DDL + 接口 + 检查顺序同步 |
| D-2 | §10.1 只有 `decision` 一个维度，且 A2 §5.2 把 `server_verified` 既当授权验证又当提交成功 | `schemas/extraction.py` 无 `decision` 字段；`connection.py:51-58` 明确 session 提交语义 | §6.2 拆三语义；§6.4 拆三结果字段 |
| D-3 | §11.3「`counts.APPROVED` 恒 0」，但 §10.2「AUTO_SAVE 成功 → `status=APPROVED`」 | `engine.py:278-283` 与 `jmeClient.ts:544-566` 只有 3 键统计 | §6.3 分离「提取阶段计数」与「生命周期结果计数」，给出新 schema 与 D1 默认预期 |
| D-4 | §5.3「`server_verified=true` 仅在事务提交后置位」，§5.2 又定义为「验证签名/nonce/授权对象/状态/hash」 | `memory_service.py:149` 内层 session 独立提交，`engine.review()` 外层 session 另提交 → **两个独立事务** | §6.4 用 `authorization_verification_result` / `transaction_result` / `operation_result` 三字段，并给出崩溃/重试收敛 |
| D-5 | §9 出站 guard 未区分 Header 类别 | `buildHeaders()`（adapter:88-105）展开 `extraHeaders`；`Authorization` 单独拼装（`:219-220`,`:347-348`） | §6.5 认证头 allowlist + 自定义头必扫 + API Key 不进日志 |
| D-6 | §11.1 `user_approval_grants` 沿用 003-A1 DDL（A1 `:327-333`） | 该 DDL 缺 `ruleset_version`、`grant_type` 组合字段 | §6.6 补齐 9 要素绑定与失效规则 |
| D-7 | §6 只写 `block_events`，未定义保留/清理/幂等 | 无现成实现 | §6.7 / §6.8 补 S1、S2 |
| D-8 | §11.3 只说 `ExtractResponse` 增 `block_events[]` | `ExtractResponse`（`:57-62`）`counts: Dict[str,int]`，客户端只映射 3 键 | §7 给出完整响应 schema 与客户端类型扩展 |

**本轮新识别的代码级证据（不扩大范围，仅记录）**：

- **P0 级具体证据（归入 P0-4）**：`engine.review()` 的外层 `with manager.session()`（`:354`）与 `memory_service.create()` 的内层 `with manager.session()`（`:149`）是两个独立事务（`connection.py:51-58` 各自 commit）。若内层提交成功、外层提交失败或进程崩溃，会出现**正式记忆已落库但候选仍 PENDING**，后续可重复批准并产生重复记忆。这比 003-A 的「拆事务」描述更精确，原子化必须让 `MemoryRepository.create()` 复用审批事务的同一个 session。
- **P1 级具体证据（归入 P1-1）**：`buildHeaders()` 把 `endpoints.extraHeaders` 原样展开（`:96`），用户配置可注入任意自定义头值，成为出站凭证泄漏绕过口；而 `Authorization` 由 `Object.defineProperty` 后置且不可枚举（`:219-220`）。需白名单隔离。

---

## 6. 六项问题与两个次级问题的修订结果

### 6.1 P0-1：PII 双重授权组合（【设计推演】）

单值 `authorization_type` 无法表达组合授权。改为**授权集合**：

| 内容类别 | `required_grants`（服务端按候选分类计算） | 允许提交 | 说明 |
| --- | --- | --- | --- |
| 普通记忆（人工审批） | `[USER_APPROVAL]` | `USER_APPROVAL` | 用户明确点击批准 |
| 普通记忆（AUTO_SAVE，用户已主动开启） | `[AUTO_SAVE_POLICY]` | `AUTO_SAVE_POLICY` | 必须策略 ACTIVE + 未过期 + scope 匹配；策略授权不是人工点击，`authentication_method` 记 `policy_signature` |
| **敏感个人信息** | `[USER_APPROVAL, SENSITIVE_PII]` | 两者**同时**提交且均有效 | 缺任一即拒绝；`AUTO_SAVE_POLICY` **不能替代**其中任何一个；AUTO_SAVE 不得继承 PII 授权 |
| 凭证 | — | — | **BLOCK**，不进入 grant 校验，任何 grant 均不放行（D3） |

- `AUTO_SAVE` 不得替代敏感个人信息授权；普通批准不得隐式授权 PII。
- 数据结构：请求 `grants: GrantRef[]`（每个含 `grant_id / grant_type / nonce / signature / expires_at` 及 §6.6 的 9 要素绑定）；服务端按 `required_grants` 逐项校验，**同一事务内原子消费所有 nonce**（全部成功才写入，任一失败整体回滚）。
- 数据库：`approval_events` 增加 `required_grants_json`、`satisfied_grants_json`、`authorization_set_json`；保留 `authorization_type` 作为「主类型」只读投影（值为集合的主项，不再用它做授权判定）。
- 接口：`CandidateReviewRequest` 启用强 schema（`extra: forbid`），移除 `actor`，新增 `grants` 数组、`content_fingerprint`、`decision_version`、`ruleset_version`。
- 检查顺序：`BLOCK 扫描 → 验签/设备状态 → 计算 required_grants → 逐项校验 grants（过期/撤销/绑定/scope）→ 全 nonce 原子消费 → G2 二次扫描 → 事务内写入`。
- 测试用例（§8 T9–T12）：PII 只有 USER_APPROVAL 拒绝；只有 SENSITIVE_PII 拒绝；两者都有通过；AUTO_SAVE + PII 拒绝；凭证 + 全部 grant 仍 BLOCK。

### 6.2 P0-2：拆分 App 决策与服务端安全结果（【设计推演】）

| 字段 | 权威方 | 可取值 | 含义 |
| --- | --- | --- | --- |
| `app_decision` | **App** | `IGNORE / AUTO_SAVE / REQUIRE_APPROVAL / BLOCK` + `reasons[]` + `factors[]` | 对内容价值与记忆策略的判断，**不是用户授权** |
| `server_security_result` | **JME 服务端** | `ALLOWED / BLOCKED_CREDENTIAL / PII_REQUIRES_GRANTS / LEGACY_UNSCANNED / RULES_MISMATCH / FINGERPRINT_UNVERIFIABLE / PENDING_RESCAN` | 服务端最终安全判定 |
| `final_result` | **JME 服务端** | `IGNORED / PENDING_APPROVAL / AUTO_SAVED / MANUALLY_APPROVED / REJECTED / EXPIRED / BLOCKED / FAILED / INDETERMINATE` | 最终业务处理结果 |

**冲突处理（硬规则）**：

- `app_decision=AUTO_SAVE` 或 `REQUIRE_APPROVAL`，但 `server_security_result=BLOCKED_CREDENTIAL` → `final_result=BLOCKED`，**App 不能覆盖服务端 BLOCK**（D3）。
- `server_security_result=PII_REQUIRES_GRANTS` → 必须 §6.1 双授权；不满足则 `final_result=PENDING_APPROVAL` 或 `FAILED`，不写入。
- `server_security_result=LEGACY_UNSCANNED / FINGERPRINT_UNVERIFIABLE` → `final_result=FAILED`（`LEGACY_RESCAN_REQUIRED`），不得批准。
- **服务端不得把 `app_decision=REQUIRE_APPROVAL` 当成用户授权**；授权只来自 grant（§6.1）。`app_decision` 仅写入审计上下文 `app_decision_json`，不参与服务端授权判定。
- `app_decision=IGNORE` 与 `server_security_result=BLOCKED_CREDENTIAL` 冲突时以服务端为准（BLOCK 优先），并写 `extraction_events` 记录冲突。

**状态转换**：`app_decision` 由 App 在评估后写入本地 v7 并随 `/extract` 上报；`server_security_result` 在 G1 后确定；`final_result` 在审批事务的 `operation_result` 确定后由服务端回写；App 本地三个字段均为**只读镜像**，冲突时以 `GET /candidates/{id}` / `GET /block-events` 收敛。

### 6.3 P0-3：ExtractResponse 统计矛盾（【设计推演】）

**事实**：`engine.py:278-283` 的 `counts` 只有 3 键；`jmeClient.ts:544-566` 与 `src/types/jme.ts:91-95` 只映射 3 键。A2 同时写「`counts.APPROVED` 恒 0」与「AUTO_SAVE 成功 → `status=APPROVED`」，两者混淆了**提取阶段统计**与**候选生命周期结果**。

**修订**：把两个概念彻底分开。

- `counts`（保留，向后兼容）= **本次 `/extract` 调用结束时、候选的即时状态计数**：`PENDING / APPROVED / REJECTED`；其中 **`APPROVED` 恒 0**（提取阶段不产生正式记忆），`REJECTED` 为策略拒绝（重复/冲突/敏感）数。
- 新增 `outcome_counts`（本次提取的业务结果计数，全部为整数）：
  ```
  extracted:          本次产生的候选总数（不含 BLOCK/IGNORE）
  ignored:            IGNORE 数量（无候选记录，见 S1）
  blocked:            BLOCK 数量（只写 block_events，见 S2）
  pending_manual:     等待人工审批数量
  auto_saved:         本次请求内自动保存成功数量（恒 0；自动保存是后续独立授权请求）
  manually_approved:  本次请求内人工批准成功数量（恒 0）
  rejected_by_policy: 重复/冲突/规则拒绝数量
  ```
- `status=APPROVED` 是**候选生命周期状态**，只能由后续 `approve_atomic()` 产生，通过 `GET /candidates/{id}` 或审批响应查看；**不在 `/extract` 响应里统计**。若一次流程内完成 AUTO_SAVE，`/extract` 仍只返回 `pending_manual`，App 随后发起 `AUTO_SAVE_POLICY` 授权请求，成功后候选变 `APPROVED`。
- 新增 `GET /api/v1/memories/extraction-stats?conversation_id=` 提供累计生命周期统计（`auto_saved_total / manually_approved_total / rejected_total / expired_total`），与单次 `/extract` 解耦。
- **D1（首次上线默认关闭）预期结果**：`counts = {PENDING: N, APPROVED: 0, REJECTED: M}`；`outcome_counts.auto_saved = 0`、`manually_approved = 0`、`pending_manual = N(普通有价值记忆)`、`blocked = K(凭证)`、`ignored = L(无价值)`；所有普通有价值记忆一律 `REQUIRE_APPROVAL`。
- 客户端同步：`src/types/jme.ts` 的 `JmeExtractCounts` 保留 3 必填键并新增可选 `outcome_counts`、`block_events`；`jmeClient.normalizeExtractResponse` 增加对应映射（缺省补 0，保持向后兼容）。

### 6.4 P0-4：`server_verified` 与事务提交语义冲突（【设计推演】）

**事实依据**：`connection.py:51-58` — session 成功即 commit、异常即 rollback；`memory_service.py:149` 内层 session 独立提交；`engine.py:354-396` 外层 session 另提交。因此当前审批的「创建正式记忆」与「更新候选状态」**不在同一事务**。`engine.py:257-259` 注释亦承认自动写入刻意拆事务。A2 §5.2/§5.3 让 `server_verified` 同时承担「验证通过」和「事务提交后」两个语义，冲突。

**拆分三字段**（废弃单值 `server_verified`；若保留则只读投影 `authorization_verification_result == PASSED`，**不表示提交成功**）：

| 字段 | 取值 | 写入时机 | 位置 |
| --- | --- | --- | --- |
| `authorization_verification_result` | `PASSED / FAILED_SIGNATURE / FAILED_GRANT / FAILED_HASH / FAILED_VERSION / FAILED_RULESET / FAILED_BLOCK / FAILED_LEGACY / FAILED_PII_GRANTS` | 事务内、**写记忆之前**计算 | 事务内写入 `approval_events` 草稿 |
| `transaction_result` | `COMMITTED / ROLLED_BACK / UNKNOWN` | 事务提交结果确认后 | **事务外**独立小事务回写同一 `event_id` |
| `operation_result` | `SUCCEEDED / FAILED / INDETERMINATE` | 对外最终结果 | 事务外与 `transaction_result` 同批回写 |

判定矩阵：

| `authorization_verification_result` | `transaction_result` | `operation_result` | 客户端行为 |
| --- | --- | --- | --- |
| `PASSED` | `COMMITTED` | `SUCCEEDED` | 收敛为成功 |
| 任一 `FAILED_*` | `ROLLED_BACK`（或未开启写事务） | `FAILED` | 不重试同一 grant，按错误码处理 |
| `PASSED` | `ROLLED_BACK` | `FAILED` | 记忆/候选/审计全部回滚，无部分写入 |
| `PASSED` | `UNKNOWN` | `INDETERMINATE` | **客户端必须回读收敛**，不得假定成功或重复发写入 |

**事务内外边界**：

- 事务内（`BEGIN IMMEDIATE`）：重读候选 → 校验 scan/hash/version/ruleset → 验签与设备状态 → §6.1 授权集合逐项校验 → 全 nonce 原子消费 → G2 凭证扫描 → 写 `approval_events` 草稿（含 `authorization_verification_result`）→ `MemoryRepository.create()` 复用**同一 session** 创建记忆 → 候选条件更新 → 事务提交。
- 原子化前提：`MemoryService.create()` 需支持传入已有 session，或审批事务直接调用 `MemoryRepository.create()`，取消 `memory_service.py:149` 的内层 session；索引写入在事务外异步补偿。
- 事务外：提交成功后用独立小事务回写 `transaction_result=COMMITTED` + `operation_result=SUCCEEDED`；提交失败/异常回写 `ROLLED_BACK` + `FAILED`；若进程在两者之间崩溃，草稿保持 `UNKNOWN/INDETERMINATE`，由启动恢复任务扫描并用 `GET /candidates/{id}` + 记忆表真实状态收敛。

**场景分析**：

| 场景 | 结果 | 处理 |
| --- | --- | --- |
| 数据库提交失败 | 事务整体回滚 | `FAILED`；不产生部分记忆；客户端可重新授权后重试 |
| 进程崩溃（提交后、回写前） | `UNKNOWN/INDETERMINATE` | 启动恢复扫描 + 回读收敛；不自动重放 |
| 响应丢失（服务端已提交） | `COMMITTED/SUCCEEDED` 但客户端未收到 | 客户端先 `GET /candidates/{id}`；已 APPROVED 则收敛，不重复写入 |
| 客户端重试（同 grant） | nonce 已消费 | `ON CONFLICT DO NOTHING` rowcount=0 → 409，不重复创建记忆 |
| 重复请求（不同 grant、候选已非 PENDING） | 候选状态条件更新 rowcount=0 | 409，回滚 |

### 6.5 P1-1：统一出站扫描的 Header 处理（【设计推演】）

**代码依据**：`buildHeaders()`（adapter:88-105）展开 `endpoints.extraHeaders`；`Authorization` 由 `Object.defineProperty` 在 `:219-220`/`:347-348` 单独拼装，`:10` 注释明确不进日志/错误/返回值；`OPENCODE_SESSION_HEADER`（`:84`）是内部路由会话 ID（来自 Conversation ID）。

| 类别 | 实例 | 是否扫描 | 日志规则 |
| --- | --- | --- | --- |
| 用户聊天内容 / 当前消息 | `messages[].content` 中 user/assistant | **必须扫描** | 只记 `category + 命中数` |
| system prompt / 人格 / 安全规则 | `messages[].content` 中 system | **必须扫描** | 同上 |
| 历史消息 | `contextBuilder.ts:52-95` 选中的历史 | **必须扫描** | 同上 |
| 记忆上下文 | 注入 system prompt 的记忆片段 | **必须扫描** | 同上 |
| **自定义 Header（非认证）** | `extraHeaders` 用户配置值、`x-opencode-session` | **必须扫描**（防凭证绕过） | 只记 header 名 + category，不记值 |
| **系统内部 API 认证凭证** | `Authorization: Bearer <key>`、`x-api-token`、`x-api-key`、`proxy-authorization` | **不扫描内容、不因此阻断** | **绝不记录值**；只记「认证头存在」 |

**规则**：

1. `AUTH_HEADER_ALLOWLIST`（大小写不敏感，系统独占）：认证头只做存在性/格式校验，值**不进入扫描器输入**，避免把正常 `Authorization` 当成凭证命中而阻断所有模型请求。
2. **用户自定义头不得覆盖 allowlist 名称**：`buildHeaders()` 当前先展开 `extraHeaders`、后设 `Authorization`；需显式拒绝 Provider 配置中出现同名认证头，防止绕过白名单。
3. 非 allowlist 的任何 header 值（含 `extraHeaders`）进入扫描；命中凭证 → **阻断整次请求**（与 A2 §9.2 一致），只记 header 名 + category + 计数。
4. API Key 不进入扫描日志、调试输出、错误对象、返回值；`redact()` 只处理文本，不序列化整个 headers 对象。
5. JME LLM 出站（`llm/openai_compatible.py:60-63`）同理：`Authorization` 头排除扫描，消息体与自定义头扫描。
6. **D3 不受影响**：出站保护与「记忆保存 BLOCK」是两套独立规则；放行认证头不等于削弱记忆 BLOCK，凭证候选仍无条件 BLOCK。
7. 局限（如实披露）：固定正则漏报（编码、拼接、自定义格式、自然语言口令）、误报（长哈希、示例 UUID）；多模态/二进制当前无字段（`AdapterMessage.content: string`）、未来也无法保证识别。不得声称出站绝对安全。

### 6.6 P1-2：候选版本与审批授权绑定（【设计推演】）

`user_approval_grants`（003-A1 `:327-333`）缺 `ruleset_version` 与组合授权字段。补齐 **9 要素绑定**：

```
candidate_id | decision_version | content_fingerprint | ruleset_version |
device_id | key_version | grant_id | nonce | expires_at
```
外加：`grant_type`、`signature`、`interaction_id`、`issued_at`、`status`、`consumed_at`、`required_grants_json`。

| 事件 | 处理 |
| --- | --- |
| 候选内容改变 | 服务端重算 `content_fingerprint` 并 `decision_version += 1`；所有绑定旧值的 grant 置 `INVALIDATED`；旧审批失效，回到 `PENDING` 重新授权 |
| 版本递增 | 同上；`GET /candidates/{id}` 返回新 version，客户端旧 grant 立即作废 |
| 规则集升级 | `ruleset_version` 不匹配 → `FAILED_RULESET`，grant 失效并要求重扫 |
| 旧 grant 失效 | 状态置 `INVALIDATED`，审计记 `GRANT_INVALIDATED`，不删除记录 |
| nonce 单次消费 | 事务内 `INSERT ... ON CONFLICT(nonce) DO NOTHING` 且检查 `rowcount=1`；§6.1 组合授权要求**所有** grant 的 nonce 全成功，否则整体回滚 |
| 重复请求 | 同 nonce → 409；不同 nonce 但候选已非 PENDING → 候选条件更新 rowcount=0 → 409 |
| 审批超时 | `expires_at` 已过 → `FAILED_GRANT`；候选保持 `PENDING`，需重新生成 grant |
| 设备撤销/轮换 | `device_id + key_version` 校验失败 → `FAILED_SIGNATURE`；撤销后全部未消费 grant 失效 |

接口：`GrantRef` 强 schema（`extra: forbid`），`CandidateReviewRequest.grants: list[GrantRef]`；服务端不采信任何客户端 `actor`。

### 6.7 S1：IGNORE 决策事件归属（【设计推演】）

- 采用**独立 `extraction_events` 表**（不写入 `memory_candidates`，因为没有候选记录）：
  ```
  event_id, conversation_id, message_id, turn_id, event_type('IGNORE'|'BLOCK'|'DUPLICATE'|'CONFLICT'),
  app_decision, server_security_result, final_result, ignore_reason_enum,
  ruleset_version, created_at
  ```
- `ignore_reason_enum`：`SHORT_TERM / LOW_VALUE / DUPLICATE / EXPIRED / EMPTY / POLICY`，**不保存被忽略的原文**。
- **不生成凭证内容 hash、不生成任何内容派生指纹**；BLOCK 事件按 §6.8 用随机 `block_event_id`，IGNORE 事件用随机 `event_id`。
- 只记录必要非敏感元数据（ID、时间、枚举原因、规则版本、三类结果字段）。
- 保留与清理：服务端建议保留 30 天或随会话生命周期；按 `conversation_id` 批量清理需用户授权 + 审计；App 本地 `memory_extraction_events` 为只读镜像（建议 7 天过期），以服务端为准；会话删除时按 `conversation_id` 清理事件（BLOCK 事件按 S2 单独规则）。
- 与 S2 的分工：IGNORE 记 `extraction_events`；BLOCK 记 `block_events`（含气泡映射所需的 message_id/turn_id）。两者都不保存原文。

### 6.8 S2：BLOCK 事件生命周期（【设计推演】）

| 项 | 设计 |
| --- | --- |
| 保留期限 | 服务端建议 90 天或随会话生命周期；事件不含原文，保留风险低；具体期限需 D4 确认 |
| 用户清理规则 | 隐私页按 `conversation_id` 或单条 `block_event_id` 发起清理；需明确授权 + 审计；服务端为权威 |
| 会话删除 | 默认随会话删除 `block_events`（或仅保留匿名化计数，需用户选择）；不自动重新暴露任何内容 |
| App 本地缓存过期 | 建议 7 天 / 会话结束；`MemoryApprovalStore.hydrate()` 以 `GET /block-events` 回读收敛，本地只读镜像 |
| 服务端权威 | 冲突时以服务端为准；本地不自行创建/修改 block 事件 |
| **同一 message_id/turn_id 重复提取幂等** | 用 `UNIQUE(conversation_id, message_id, turn_id, category)`（或先查后条件插入）；重复提取返回已有 `block_event_id`，**不新增事件、不新增候选、不重新扫描原文** |
| **禁止** | **不得为了去重生成凭证内容派生指纹**（与 D3、A2 §6 一致）；幂等键只用三元组 + category |

UI 只展示脱敏阻止原因，不要求用户重新输入凭证；刷新/重启按服务端回读恢复。

---

## 7. 修订后的授权模型、状态机、数据库字段与接口 schema（【设计推演】）

### 7.1 授权模型总览

```
BLOCK（最高优先，任何 grant 无效）
  └─ 非凭证 → 计算 required_grants
       普通记忆人工审批      : [USER_APPROVAL]
       普通记忆 AUTO_SAVE    : [AUTO_SAVE_POLICY]（策略 ACTIVE + scope，D1 默认 false）
       敏感个人信息           : [USER_APPROVAL, SENSITIVE_PII]（两者同时）
  └─ 事务内：验签 → 9 要素绑定 → 全 nonce 原子消费 → G2 → 写入
  └─ 事务外：回写 transaction_result / operation_result
```

### 7.2 状态机（四维度 + 三结果）

| 维度 | 取值 | 权威 |
| --- | --- | --- |
| `app_decision` | `IGNORE / AUTO_SAVE / REQUIRE_APPROVAL / BLOCK` | App |
| `status` | `PENDING / APPROVED / REJECTED / EXPIRED` | 服务端 |
| `scan_status` | `UNSCANNED / SCANNED / LEGACY_UNSCANNED / RESCANNED / FINGERPRINT_UNVERIFIABLE` | 服务端 |
| `authorization_set` | `required_grants[] / satisfied_grants[]`（组合，非单值） | 服务端 |
| `server_security_result` | 见 §6.2 | 服务端 |
| `final_result` | 见 §6.2 | 服务端 |
| 事务三结果 | `authorization_verification_result / transaction_result / operation_result` | 服务端（前 1 事务内、后 2 事务外） |

`LEGACY_UNSCANNED` 只属 `scan_status`；BLOCK 不进候选表（A2 §6）；`CandidateStatus` 仍三态，不扩展。

### 7.3 数据库字段修订（相对 003-A2 §11.1）

```sql
-- approval_events：替换 server_verified 单字段，增加组合授权
ALTER TABLE approval_events RENAME COLUMN server_verified TO authorization_verification_result; -- 语义/取值改为枚举文本（实施时需重建列）
ALTER TABLE approval_events ADD COLUMN required_grants_json   TEXT NOT NULL DEFAULT '[]';
ALTER TABLE approval_events ADD COLUMN satisfied_grants_json  TEXT NOT NULL DEFAULT '[]';
ALTER TABLE approval_events ADD COLUMN authorization_set_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE approval_events ADD COLUMN transaction_result    TEXT NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE approval_events ADD COLUMN operation_result      TEXT NOT NULL DEFAULT 'INDETERMINATE';
ALTER TABLE approval_events ADD COLUMN app_decision          TEXT;
ALTER TABLE approval_events ADD COLUMN server_security_result TEXT;
ALTER TABLE approval_events ADD COLUMN final_result          TEXT;

-- 组合授权：grant 补 9 要素与类型
ALTER TABLE user_approval_grants   ADD COLUMN ruleset_version TEXT NOT NULL DEFAULT '';
ALTER TABLE sensitive_pii_grants   ADD COLUMN ruleset_version TEXT NOT NULL DEFAULT '';
ALTER TABLE user_approval_grants   ADD COLUMN grant_type TEXT NOT NULL DEFAULT 'USER_APPROVAL';
ALTER TABLE sensitive_pii_grants   ADD COLUMN grant_type TEXT NOT NULL DEFAULT 'SENSITIVE_PII';
ALTER TABLE auto_save_policy_grants ADD COLUMN ruleset_version TEXT NOT NULL DEFAULT '';

-- BLOCK 幂等（不使用内容派生指纹）
CREATE UNIQUE INDEX IF NOT EXISTS uq_block_events_turn
  ON block_events(conversation_id, message_id, turn_id, category);

-- IGNORE / 提取事件（S1）
CREATE TABLE extraction_events (
  event_id               TEXT PRIMARY KEY,
  conversation_id        TEXT,
  message_id             TEXT NOT NULL,
  turn_id                TEXT NOT NULL,
  event_type             TEXT NOT NULL,       -- IGNORE/DUPLICATE/CONFLICT/BLOCK
  app_decision           TEXT,
  server_security_result TEXT,
  final_result           TEXT,
  ignore_reason_enum     TEXT,               -- 枚举，不存原文
  ruleset_version        TEXT NOT NULL,
  created_at             TEXT NOT NULL
);
CREATE INDEX idx_extraction_events_conversation ON extraction_events(conversation_id, created_at);
```

App SQLite v7：`memory_approval_events` 增加 `required_grants_json / satisfied_grants_json / authorization_verification_result / transaction_result / operation_result / app_decision / server_security_result / final_result`；新增 `memory_extraction_events`（只读镜像，7 天过期）；`memory_block_events` 增加 `(conversation_id, message_id, turn_id, category)` 幂等键。所有服务端字段在 App 侧均为只读镜像。

### 7.4 接口 schema 修订

| 接口 | 修订 |
| --- | --- |
| `POST /extract` | `ExtractRequest` 增 `message_id`、`turn_id`、`app_decision_hint`（可选，仅审计上下文，`extra: forbid`）；`ExtractResponse` 增 `outcome_counts`（7 键，见 §6.3）、`block_events[]`、`extraction_events[]`；`counts` 保持 3 键且 `APPROVED=0` |
| `GET /extraction-stats?conversation_id=` | 新增累计生命周期统计，与单次 extract 解耦 |
| `POST /candidates/{id}/approve`、`/reject` | 启用 `CandidateReviewRequest` 强 schema；移除 `actor`；新增 `grants: GrantRef[]`、`content_fingerprint`、`decision_version`、`ruleset_version`；响应增 `authorization_verification_result / transaction_result / operation_result` |
| `GET /candidates/{id}` | 增 `scan_status / content_fingerprint / decision_version / ruleset_version / required_grants / app_decision / server_security_result / final_result` |
| `GET /block-events?conversation_id=` | 脱敏字段 + 幂等键；不返回原文 |
| `GET /extraction-events?conversation_id=` | 新增；IGNORE 等非候选事件回读 |
| `POST /auto-save-policy`、`/devices/*` | 沿用 A2 §11.3，策略授权需签名且 `auto_save_enabled` 默认 false |

客户端：`src/types/jme.ts` 的 `JmeExtractResponse` 增可选 `outcome_counts / block_events / extraction_events`；`JmeExtractCounts` 保留 3 必填键；`jmeClient.normalizeExtractResponse` 增映射并对缺失字段补 0（向后兼容）。

---

## 8. 完整安全测试矩阵及待执行项目

> **本轮未执行任何测试、构建、迁移或真机操作。以下全部为待实施用例；无通过率、无命令回显、无验证结论。**

| # | 用例 | 层 | 验收标准 |
| --- | --- | --- | --- |
| T1 | 提取阶段不创建正式记忆；`counts.APPROVED=0` | 服务端 | `/extract` 前后 `memory_records` 行数不变 |
| T2 | `outcome_counts` 六类计数准确、D1 默认全 0 于 auto_saved/manually_approved | 集成 | 与 §6.3 预期一致 |
| T3 | 客户端 `normalizeExtractResponse` 兼容新字段 | 单元 | 旧响应缺字段时补 0，不抛错 |
| T4 | 凭证在候选持久化前拦截、不进候选表 | 服务端 | 只有 `block_events` 随机 ID，无原文、无内容 hash |
| T5 | 普通记忆 USER_APPROVAL 通过 | 集成 | 写入 1 条，候选 APPROVED |
| T6 | AUTO_SAVE 默认关闭 | 配置/集成 | `auto_save_enabled=false`；普通有价值记忆为 REQUIRE_APPROVAL |
| T7 | 用户开启策略后 AUTO_SAVE 仍全检查 | 集成 | 策略 ACTIVE + scope 匹配 + G1/G2 全过才写入 |
| T8 | AUTO_SAVE 不替代 PII 授权 | 集成 | PII 内容 + 有效策略 → 拒绝 |
| T9 | PII 只有 USER_APPROVAL 拒绝 | 集成 | `required_grants` 缺 SENSITIVE_PII → FAILED_PII_GRANTS |
| T10 | PII 只有 SENSITIVE_PII 拒绝 | 集成 | 缺 USER_APPROVAL → 拒绝 |
| T11 | PII 双授权同时满足通过 | 集成 | 两个 nonce 同事务原子消费，仅写 1 条 |
| T12 | 凭证 + 全部 grant 仍 BLOCK | 集成 | 正式记忆零新增（D3） |
| T13 | App 不能覆盖服务端 BLOCK | 集成 | `app_decision=AUTO_SAVE` + 凭证 → `final_result=BLOCKED` |
| T14 | 服务端不把 app_decision 当授权 | 集成 | 无 grant 仅凭 `app_decision=REQUIRE_APPROVAL` → 拒绝 |
| T15 | 三语义字段权威与冲突收敛 | 单元/集成 | App 镜像与服务端冲突时以服务端为准 |
| T16 | 原子事务：记忆/候选/nonce/事件同事务 | 服务端 | 注入失败时四者全部回滚，无部分写入 |
| T17 | 提交失败 / 进程崩溃 / 响应丢失 | 故障注入 | `ROLLED_BACK/FAILED` 或 `UNKNOWN/INDETERMINATE`；恢复任务回读收敛 |
| T18 | 客户端重试 / 重复请求 | 集成 | nonce 重放 409；候选非 PENDING 409；不重复创建记忆 |
| T19 | `transaction_result` 与 `operation_result` 语义分离 | 单元 | `PASSED+UNKNOWN` 不得对外报 SUCCEEDED |
| T20 | grant 9 要素绑定 | 集成 | 任一要素不符即 `FAILED_*` |
| T21 | 内容改变 / 版本递增 / 规则升级 / 超时 | 集成 | 旧 grant INVALIDATED，重新授权 |
| T22 | 出站：正文/system/历史/记忆上下文命中阻断 | 单元 | 阻断整次请求，只记 category/计数 |
| T23 | 出站：认证头 allowlist 不误阻断 | 集成 | 正常 `Authorization: Bearer` 请求通过；日志无 API Key |
| T24 | 出站：自定义 Header 不得绕过 | 集成 | `extraHeaders` 携带凭证 → 阻断；同名认证头配置被拒 |
| T25 | 出站：连接测试 O2 / 备用模型 / 重试 / 流式 / JME LLM 全覆盖 | 集成 | 所有出口经过统一 guard；`local` 无外部请求 |
| T26 | 出站规则局限（编码/拼接/误报/多模态） | 单元 | 记录已知漏报误报样例；不声称全覆盖 |
| T27 | IGNORE 事件：不存原文、不生成内容 hash、清理策略 | 服务端 | `extraction_events` 只有枚举元数据 |
| T28 | BLOCK 生命周期：保留/清理/会话删除/缓存过期/服务端权威 | 集成 | 本地过期后回读收敛；清理需授权+审计 |
| T29 | BLOCK 同 message_id/turn_id 幂等 | 集成 | 重复提取返回同一 `block_event_id`，不新增事件/候选 |
| T30 | BLOCK 气泡映射与刷新恢复 | App | UI 只显示脱敏原因；不要求重新输入凭证 |
| T31 | 历史正式记忆隔离副本审计 | 只读脚本 | 只输出表名/ID/类别/命中数/建议，不连生产库 |
| T32 | HMAC 密钥生命周期与 fail-closed | 集成 | 缺失即拒绝启动；轮换双读；丢失不临时生成 |
| T33 | SQLite v7 / 服务端 v6 迁移与回滚 | 隔离副本 | 可逆；不删历史正式记忆 |
| T34 | 状态机四维度分离 | 单元 | `LEGACY_UNSCANNED` 只在 scan_status；BLOCK 无候选行 |
| T35 | JME-6 检索与三层降级回归 | 全量 | `npm test` / `tsc --noEmit` / JME pytest 全绿；检索链路行为不变 |

**执行结果：T1–T35 全部未执行。** 本报告无测试报告、无构建输出、无迁移记录、无真机验证；§6–§7 全部为【设计推演】。

---

## 9. 未解决风险 / 未完成事项

### 9.1 未完成事项

1. D4 未审核本报告；设备授权档位（A/B/C）、HMAC 托管方式、BLOCK/IGNORE 事件保留期限、出站 guard 阻断策略均未获最终决策。
2. `MemoryService.create()` 支持复用 session 的原子化改造方案未实施；`engine.review()` 双事务问题仍存在于代码中。
3. `ExtractResponse` / `CandidateReviewRequest` / `JmeExtractCounts` 的 schema 扩展未实施；现有 `CandidateReviewRequest` 定义了但路由仍用 `dict`。
4. `buildHeaders()` 的认证头白名单与自定义头隔离未实施；`extraHeaders` 目前可注入任意值。
5. 隔离副本历史只读审计、真机 Secure Enclave/Keystore 能力验证、迁移与回滚演练均未执行。
6. 现有 pytest `test_extraction.py:185,300,377-378` 依赖自动 APPROVED，实施时需同步修订。
7. 工作区 161 条 A′ 候选未提交；JME-6 与 P0/P1 真机验收、T1.5–T1.8 真机验收未完成。

### 9.2 P0 / P1 / P2 风险

| 级别 | 风险 | 说明 |
| --- | --- | --- |
| **P0** | `engine.review()` 与 `memory_service.create()` 双事务（`connection.py:51-58`、`memory_service.py:149`） | 崩溃窗口可产生「记忆已写入、候选仍 PENDING」并被重复批准；归入 P0-4，需原子化改造 |
| **P0** | 组合授权若仍用单值字段表达 | PII 可能被单一 USER_APPROVAL 放行；归入 P0-1 |
| **P0** | `operation_result` 若在提交前对外报成功 | 响应丢失/崩溃时客户端误判；归入 P0-4 |
| **P0** | 统计口径混淆 | `counts.APPROVED` 与 `status=APPROVED` 混用会让验收误判；归入 P0-3 |
| **P1** | 认证头被误阻断 / 自定义头绕过 | 正常模型请求全断，或凭证经 `extraHeaders` 外泄；归入 P1-1 |
| **P1** | grant 绑定缺 `ruleset_version` | 规则升级后旧授权仍可用；归入 P1-2 |
| **P1** | IGNORE / BLOCK 事件无保留与幂等策略 | 重复提取骚扰、本地缓存陈旧；归入 S1/S2 |
| **P1** | 出站规则漏报/误报、编码拼接绕过、多模态当前无字段 | 不得声称全覆盖 |
| **P1** | `MigrationRunner` 无 down；v6/v7 回滚依赖人工备份 | 未演练 |
| **P2** | 本机被完全控制时设备签名与系统认证均可被绕过 | 不声称绝对真人证明 |
| **P2** | 本地 SQLite 未加密（只存脱敏原因与服务端标签） | 符合 `docs/spec/08` V1 方案 |
| **P2** | 审计与服务端状态短暂不一致 | 以 `GET /candidates/{id}` / `GET /block-events` 收敛 |

**新发现记录（不扩大实施范围）**：§5 末列出的两条代码级证据（双事务、`extraHeaders` 无白名单）已归入既有 P0-4 / P1-1，仅记录问题与建议，不自行扩展任务范围。

---

## 10. 分阶段实施顺序（【待验证】，供 D4 决策）

| 阶段 | 内容 | 门槛 |
| --- | --- | --- |
| S0 架构冻结 | 用户与 ChatGPT 审核本报告；确认组合授权、三语义字段、统计口径、事务三结果、Header 白名单、事件生命周期 | 书面审核结论；未获批准不得实施 |
| S1 能力验证 | 真机验证设备签名档位；隔离副本历史审计；备份数据库 | 实测证据与审计报告 |
| S2 服务端原子化与闸门 | 删自动 APPROVED；`MemoryService.create()` 复用 session；G1/G2；BLOCK/IGNORE 事件表；v6 迁移；HMAC fail-closed | T1/T4/T16/T17/T19/T27/T28/T29 通过 |
| S3 授权与统计 | 组合授权、9 要素 grant、三结果字段、新 `ExtractResponse` schema、客户端类型同步 | T2/T3/T5–T15/T18/T20/T21/T34 通过 |
| S4 出站保护 | 统一网络出口 guard + 认证头白名单 + 自定义头扫描；JME LLM 同步 | T22–T26 通过 |
| S5 App 决策与 UI | v7 迁移、气泡审批、BLOCK/IGNORE 展示、状态恢复 | T30/T33 通过 |
| S6 安全验收 | T1–T35 全量 + `npm test` / `tsc --noEmit` / JME pytest + JME-6 检索降级回归 | 全部真实执行并留存输出；用户与 ChatGPT 审核通过后才允许开启 AUTO_SAVE |
| S7 可选启用 | 用户主动开启 AUTO_SAVE | 默认仍 false；开启后仍执行全部检查 |

建议先固化当前 A′ 基线再开 S2；所有提交使用显式文件清单，禁止 `git add .`；不改模型/Provider/API Key/预算配置；不改凭证文件；不自动修改或删除历史记忆。

---

## 11. 是否具备进入 003-B 的条件

**结论：不具备。**

1. **D4 未审核**：本报告刚生成，用户与 ChatGPT 尚未对 6 项问题 + 2 项次级问题的修订给出决策。
2. **关键设计未冻结**：组合授权集合、三语义字段、统计口径、事务三结果、Header 白名单、IGNORE/BLOCK 生命周期与保留期限均需确认。
3. **零验证**：本轮及此前各轮均为只读设计；未执行测试、构建、迁移、真机验证；T1–T35 全部待执行；所有结论标注【设计推演】/【待验证】，未声称任何安全能力已实现或测试通过。
4. **代码中仍有已知 P0**：`engine.review()` 双事务、自动 APPROVED 直接写记忆、凭证原文可能落候选库、`actor` 可伪造（003-A P0）；本轮 §5 新增了更精确的双事务证据。
5. **前置遗留**：161 条 A′ 候选未提交；JME-6 与 T1.5–T1.8 真机验收未完成；`test_extraction.py` 自动 APPROVED 断言未修订。
6. 任务约束明确「不开始 003-B」「不实施任务 003 的任何代码或数据库变更」。

**进入 003-B 的最小条件**：S0 全部决策项书面批准 + S1 能力验证与历史审计完成并评审 + 本报告 §6–§7 设计冻结 + 明确设备授权档位与验收口径。在此之前停止工作。

---

## 12. 实际报告保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003A3-Final-Architecture-Closure.md
```

本文件已真实生成。**本轮修改业务文件数量为零**：未改 TS/TSX 业务代码、Python 业务代码、数据库、配置、凭证、历史记忆及 Git 状态；未执行测试、构建、迁移、真机验证、服务启停；未读取或输出 Token / API Key / 私钥内容；未删除、移动或覆盖任何现有报告；未开始 003-B。所有未验证内容均标注【设计推演】或【待验证】，**未伪造测试结果、未把架构设计写成已实现**。

**等待用户与 ChatGPT 审核报告。**
