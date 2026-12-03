# JW-01 开发报告 · JME 记忆遗忘审批流程

> 任务编号：JW-01
> 项目：JarvisAI 2.0
> 工作目录：`D:\JarvisAI`
> 报告日期：2026-11-16
> **本报告描述的是测试环境中的开发交付，不等于生产环境验收通过。**

---

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| 核心功能 | **已实现并可用**（创建申请 / 查询 / 批准 / 拒绝 / 旧接口收口） |
| 新增针对性测试 | **39 项**（要求 ≥ 20） |
| 后端全量回归 | **913 通过 / 3 失败**（基线 872 通过 / 3 失败） |
| 新增失败 | **0** |
| 历史失败 | **3 条，与基线逐条一致**（JMR，非本任务） |
| 前端测试 | **467 通过 / 4 跳过（既有）/ 0 失败** |
| 前端类型检查 | **通过**（`tsc --noEmit` 无输出） |
| 审批可否被绕过 | **否**（旧 DELETE、旧 /forget 均收口，有结构性测试锁定） |
| 身份认证 | **NOT_VERIFIED**（共享 Token，无法证明具体自然人） |
| 生产风险 | **存在 1 项 MEDIUM、2 项 LOW**（见 §13），均不阻塞本次验收 |
| Git 提交 / 推送 / 部署 | **均未执行** |

**当前交付结论：开发完成，可提交负责人审查。不构成生产验收通过。**

---

## 1. 实际使用的开发模型

| 项 | 值 |
|---|---|
| 任务指定模型 | DeepSeek |
| 实际使用模型 | **DeepSeek** |
| 会话环境标识 | `deepseek-v4.1-flash` |
| 版本可核实性 | **NOT_VERIFIED** —— 名称与版本来自本次会话运行环境声明，无法通过项目文件、配置或命令行独立确认；无法排除服务端静默升级。未虚构更具体的构建号 |
| 是否发生模型切换 | **未观察到切换**，全程同一模型响应 |
| 是否有其他 Agent 参与 | **无**。未派发子 Agent、未启用专家包、未调用外部编码代理 |
| 与任务指定是否一致 | **一致**（要求 DeepSeek，实际 DeepSeek） |

---

## 2. 开发前状态核查（第二节要求）

### 2.1 目录与 Git

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `2d05c6834d94c005be8e5da5f0d64bf42d824955`（开发前后一致） |
| 与 origin 关系 | 与 `origin/main` 同步 |
| 任务前未提交修改 | 17 项已跟踪 + 若干未跟踪 |
| 是否执行破坏性操作 | **否**。未执行 `git reset --hard`、`git clean`、`git checkout --`、`git stash` |

### 2.2 既有实现核实（禁止重复开发的落点）

开发前逐项核实的结果：

| 已存在 | 位置 | 本任务如何处理 |
|---|---|---|
| 记忆软删除 | `memory_service.delete()` → 状态置 `DELETED` + `SOFT_DELETE` 审计 | **改为仅供审批流程内部复用**，路由层不再直接调用 |
| 遗忘（批量） | `lifecycle_service.forget(confirm=bool)` | **不再作为授权依据**，路由改为审批凭据校验 |
| 遗忘预览/候选 | `GET /memories/forget-preview/{id}`、`/forget-candidates` | 未改动（只读） |
| 审计表 | `memory_audit_logs` | 直接复用，未改结构 |
| 候选审批幂等键 | `approval_events.idempotency_key` | 参考其模式，未修改该表 |
| JW-00 直写门禁 | `_require_direct_write()` | 未改动，`POST`/`PATCH` 行为不变 |
| 身份机制 | 共享 API Token（`TokenAuth`） | 未改动，如实标注 `NOT_VERIFIED` |

**结论**：JW-01 的遗忘申请/审批链**此前不存在**（无 `memory_forget_requests` 表、无 `forget-requests` 路由、无一次性凭据机制）。本次为新建，非重复开发。

### 2.3 测试基线（开发前）

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
→ 872 collected / 869 passed / 3 failed
```

基线失败项（历史，非本任务引入）：

1. `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
2. `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
3. `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds`

这三项与 JW-00 报告记录完全一致，属 JMR 模块既有问题。

---

## 3. 新增接口及行为

### 3.1 接口清单

| 方法 | 路径 | 作用 |
|---|---|---|
| `POST` | `/api/v1/memories/{memory_id}/forget-requests` | 创建遗忘申请（**不删除**） |
| `GET` | `/api/v1/forget-requests` | 查询申请列表（可按 status / memory_id 过滤） |
| `GET` | `/api/v1/forget-requests/{request_id}` | 查询单条详情 |
| `POST` | `/api/v1/forget-requests/{request_id}/approve` | 用户批准 → 执行遗忘 |
| `POST` | `/api/v1/forget-requests/{request_id}/reject` | 用户拒绝（记忆不变） |
| `DELETE` | `/api/v1/memories/{memory_id}` | **旧接口，已收口**：必须有审批凭据 |
| `POST` | `/api/v1/memories/forget` | **旧接口，已收口**：必须有审批凭据 |

### 3.2 创建申请

请求体：

```json
{ "reason": "可选，≤1000 字", "requester_label": "可选，客户端自称", "request_source": "USER_INTERFACE" }
```

行为：

- 校验目标记忆存在且可遗忘（`ACTIVE`/`ARCHIVED` 可；`DELETED`/`MERGED` 拒绝，409）。
- 写入一条 `memory_forget_requests`，状态 `PENDING`。
- **不修改 `memory_records` 任何字段**（有测试断言 `updated_at` 不变）。
- 返回一次性 `confirmation_token`（32 字节熵），**仅在本次响应中出现**，服务端只存 SHA-256 摘要。
- 同一记忆已存在 `PENDING` 申请时：**复用该申请并轮换令牌**（旧令牌立即失效），返回 `reused_existing=true`。
- 审计：`FORGET_REQUESTED` / `FORGET_REQUEST_REISSUED`。

响应关键字段：

```json
{
  "id": "...", "memory_id": "...", "status": "PENDING",
  "awaiting_user_decision": true,
  "memory_forgotten": false,
  "confirmation_expires_at": "…+00:00",
  "confirmation_token": "一次性令牌",
  "reused_existing": false
}
```

> `memory_forgotten` 与 `awaiting_user_decision` 是专门为"申请成功 ≠ 遗忘成功"设计的：前者只在 `EXECUTED` 时为 true。

### 3.3 批准（唯一能删除的入口）

请求体：

```json
{ "confirmation_token": "创建时返回的令牌", "actor_label": "可选自称" }
```

行为顺序（每步 fail-closed）：

1. 申请存在？（否 → 404）
2. 状态为 `PENDING`？（否 → 409）
3. 调用者非模型/服务/后台？（是 → 403 `model_approval_forbidden`）
4. 令牌正确、未过期、未使用？（否 → 403 `forget_token_invalid`）**校验与销毁在一条 UPDATE 内完成**
5. 目标记忆仍存在且可遗忘？（否 → 409，并将申请置 `FAILED`）
6. 同一记忆无已执行申请？（否 → 409）
7. `PENDING → APPROVED`（条件 UPDATE，rowcount≠1 即冲突）
8. 写 `FORGET_APPROVED` 审计
9. 记忆置 `DELETED` + `forgotten_at` + `forget_reason`
10. 写 `FORGET_EXECUTED` 审计
11. `APPROVED → EXECUTED`

**第 7–11 步在同一数据库事务内**。任一步失败则整体回滚，随后在独立事务中把申请置 `FAILED`（`execution_result=NOT_EXECUTED`）。事务外的向量索引移除是 best-effort，失败不影响已提交的删除结论。

### 3.4 拒绝

行为：校验令牌 → `PENDING → REJECTED`，写 `FORGET_REJECTED` 审计，`execution_result=NOT_EXECUTED`。**记忆零改动**。

### 3.5 旧接口收口

`DELETE /api/v1/memories/{memory_id}`：

- 必须同时提供 `?forget_request_id=...` 与请求头 `X-Forget-Confirmation-Token`。
- 令牌放请求头而非 URL，避免进入访问日志/代理记录/shell 历史。
- 申请必须指向同一 `memory_id`；跨记忆复用一律 403。
- 缺任一凭据 → 403 `forget_approval_required`。

`POST /api/v1/memories/forget`：

- 旧 `confirm: bool` **不再是授权依据**（字段保留只为给出明确拒绝，避免 422 掩盖真实原因）。
- 必须提供 `forget_request_id` + `confirmation_token`。
- **一次只允许一条记忆**：批量/按类型/按关键词的遗忘一律 403 `forget_approval_required`。理由：一次批准只应授权一条记忆，否则单个令牌可被放大成批量删除。

---

## 4. 数据库结构变化

### 4.1 新增表（仅 1 张）

```sql
CREATE TABLE IF NOT EXISTS memory_forget_requests (
    id                TEXT PRIMARY KEY,
    memory_id         TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'PENDING',
    request_source    TEXT NOT NULL DEFAULT 'USER_INTERFACE',
    requester_label   TEXT NOT NULL DEFAULT '',
    reason            TEXT,
    authentication_level TEXT NOT NULL DEFAULT 'API_TOKEN_SHARED',
    authorization_verification_result TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
    confirmation_token_hash TEXT,
    confirmation_expires_at TEXT,
    confirmation_consumed_at TEXT,
    requested_at      TEXT NOT NULL,
    decided_at        TEXT,
    decided_by        TEXT,
    decision_source   TEXT,
    executed_at       TEXT,
    execution_result  TEXT,
    failure_reason    TEXT,
    metadata_json     TEXT,
    updated_at        TEXT NOT NULL
);

-- 同一记忆最多一条 PENDING 申请（存储层保证，不靠应用层判断）
CREATE UNIQUE INDEX IF NOT EXISTS uq_forget_pending_per_memory
    ON memory_forget_requests(memory_id) WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_forget_requests_status
    ON memory_forget_requests(status, requested_at);
CREATE INDEX IF NOT EXISTS idx_forget_requests_memory
    ON memory_forget_requests(memory_id, requested_at);
```

### 4.2 未改动

- `memory_records`：**结构零变化**
- `memory_candidates`：**结构零变化**
- `memory_audit_logs`：结构零变化（复用其 action 字段）
- `approval_events`、`grants`、`p1_*`：零变化
- `MIGRATIONS` 列表：**仍是 v6，未新增 v7**

### 4.3 为什么不用 v7 迁移

`app.database.migrations.MIGRATIONS` 被 P0-03A 安全验收冻结在 v6，且有断言 `MIGRATIONS[-1].version == 6` 与 `current_version() == len(MIGRATIONS)`。新增 v7 会作废该验收记录。

因此采用项目已有的**独立 schema 版本线**模式（与 `app.governance.schema` 一致）：

- 版本标记写在 `system_settings.jme.forget_schema_version`
- 首次调用遗忘接口时惰性安装（`ensure_forget_schema`），**不在启动路径、不在被禁用的迁移入口**
- 安装语句受白名单校验：只允许 `CREATE TABLE/INDEX IF NOT EXISTS`，出现其他语句直接 `ForgetSchemaError`
- 幂等：先探测 `sqlite_master`，已存在即不再执行 DDL

安装使用**独立事务**，避免业务事务回滚时把 DDL 一起丢弃、导致下一次调用没有表。

---

## 5. 审批状态流转

### 5.1 状态定义

| 状态 | 含义 | 是否终态 |
|---|---|---|
| `PENDING` | 等待用户明确决定。**不允许任何删除** | 否 |
| `APPROVED` | 已批准，执行授权已发出 | 否（瞬态，同事务内即转 EXECUTED） |
| `EXECUTED` | 已执行，记忆确为 `DELETED` | **是** |
| `REJECTED` | 用户拒绝，记忆不变 | **是** |
| `FAILED` | 批准已发生但执行回滚，或前置条件失败 | **是**（需新建申请） |

### 5.2 流转图

```
                    ┌──────────── 拒绝 + 令牌 ─────────────┐
                    │                                      ▼
创建申请 ──► PENDING ──批准 + 令牌──► APPROVED ──► EXECUTED
                │            │                        (记忆 DELETED)
                │            └──► 执行失败/前置条件失败 ──► FAILED
                │                                        (记忆保持原状)
                └──► 重复创建 = 复用本条 + 轮换令牌（仍是 PENDING）

非法流转（全部被拒）：
  APPROVED → approve     409    EXECUTED → approve     409
  REJECTED → approve     409    FAILED   → approve     409
  REJECTED → reject      409    EXECUTED → reject      409
  PENDING  → 任何删除    403/409（不存在该路径）
```

### 5.3 防重复执行机制（三层）

| 层 | 机制 | 作用 |
|---|---|---|
| 存储层 | `uq_forget_pending_per_memory` 部分唯一索引 | 同一记忆不可能有两条 PENDING |
| 语句层 | 所有流转为 `UPDATE ... WHERE status = <期望值>`，检查 `rowcount` | 并发批准只有一个成功；重复批准命中 0 行 |
| 令牌层 | `consume_token` 在一条 UPDATE 内同时校验哈希/状态/未消费/未过期并写入 `consumed_at` | 令牌重放不可能通过；不存在"先检查后使用"的窗口 |

另有业务层兜底：`has_executed(memory_id)` 阻止同一记忆被二次遗忘。

---

## 6. 安全控制实现情况

逐条对照任务书第五节 10 项要求：

| # | 要求 | 实现 | 验证用例 |
|---|---|---|---|
| 1 | PENDING 不允许删除 | 创建路径不写 `memory_records`；无 PENDING→删除的代码路径 | `test_pending_request_cannot_delete_anything`、`test_create_request_does_not_delete_or_modify_memory` |
| 2 | 未经明确批准不得删除 | 唯一删除路径是 `approve()`，需要校验令牌 | `test_approve_requires_the_confirmation_token`、`test_legacy_delete_cannot_bypass_approval` |
| 3 | REJECTED 不允许删除 | `REJECTED` 为终态，approve 命中 409 | `test_rejected_request_cannot_be_approved` |
| 4 | APPROVED 不得重复执行 | 状态机 + 条件 UPDATE + `has_executed` | `test_approved_request_cannot_be_approved_twice`、`test_repeated_execution_is_refused` |
| 5 | 并发不造成重复删除/状态错乱 | 部分唯一索引 + 条件 UPDATE + 令牌原子消费 | `test_concurrent_approvals_execute_only_once`、`test_concurrent_request_creates_only_one_pending_row` |
| 6 | 申请创建失败不改变原记忆 | 创建事务只写申请表 | `test_create_request_does_not_delete_or_modify_memory` |
| 7 | 删除失败不留错误成功状态 | 批准+执行同事务；失败回滚后置 `FAILED` | `test_execution_failure_leaves_memory_active_and_request_failed` |
| 8 | 每次申请/批准/拒绝/执行留审计 | `FORGET_REQUESTED/REISSUED/APPROVED/REJECTED/EXECUTED/FAILED` | `test_audit_records_exist_for_every_stage`、`test_reject_audit_records_reason` |
| 9 | 不允许模型自行审批 | 无 HTTP 工具暴露；审批需服务端签发令牌；非人类 actor 标签直接 403 | `test_model_or_system_actor_cannot_approve` |
| 10 | 不把共享 Token 当身份证明 | 固定写 `API_TOKEN_SHARED` / `NOT_VERIFIED`，不从请求取值 | `test_identity_is_reported_as_not_verified` |

### 6.1 关于"模型自行审批"

双重阻断：

1. **协议层**：审批必须提交服务端签发的一次性令牌，只有创建申请的响应会返回它。模型没有创建申请的调用路径（JME 聊天层无记忆写工具，已由 `JME-CHAT-INTEGRATION-01` 审计确认）。
2. **输入层**：`actor_label` 命中 `model/llm/system/service/background/cron/worker/...` 等词直接 403。

局限（如实说明）：`actor_label` 是客户端自称，**不能证明调用者是人**。它只是抬高成本，不是身份验证。真实人员身份在项目整体层面仍缺位，故全程 `NOT_VERIFIED`。

### 6.2 其他防护

- 令牌摘要化存储（SHA-256），明文只在创建响应出现一次；消费后 `consumed_at` 落库，重放无效（`test_token_digest_is_not_stored_in_plaintext`）。
- 令牌有效期 300 秒（可用 `JME_FORGET_TOKEN_TTL_SECONDS` 调整，范围 30–3600）。
- 令牌绑定单条请求：跨请求复用 403（`test_approve_with_a_token_from_another_request_is_refused`）；跨记忆复用 403。
- 旧接口凭据走请求头而非 URL。
- 全部错误返回既有 `{error:{code,message,details}}` 结构，不泄露 SQL、路径、令牌。

---

## 7. 新增测试数量及结果

### 7.1 数量

| 文件 | 用例数 | 性质 |
|---|---|---|
| `jme/tests/test_forget_approval.py` | **39** | 新增（要求 ≥ 20） |
| `tests/unit/jmeFlow.test.ts` | 新增 4 / 改写 1 | 前端两步流程与结果区分 |

后端 39 条分八组：

| 组 | 覆盖 | 条数 |
|---|---|---|
| A 创建申请 | 状态/令牌、不改记忆、来源与审计、重复复用+令牌轮换、不存在记忆、已删除记忆 | 6 |
| B 查询 | 列表+状态过滤、详情时间戳、令牌不可回读、未知 id、非法状态值 | 4 |
| C 批准 | 执行+完整审计、PENDING 不删、缺令牌、跨请求令牌、过期令牌、模型禁批、重复批准、重复执行、未知请求、记忆消失 | 10 |
| D 拒绝 | 拒绝保持记忆+终态、拒绝后不可批准、缺令牌 | 3 |
| E 旧接口 | 无凭据 403、跨记忆 403、旧批量 403、结构性绕过检查、PATCH 不能置 DELETED | 5 |
| F 并发 | 双批准只执行一次、并发申请只一条 PENDING、拒绝后批准冲突、批准后拒绝冲突 | 4 |
| G 事务 | 执行失败回滚一致、FAILED 不可再批准 | 2 |
| H 审计与身份 | NOT_VERIFIED、全阶段审计、拒绝原因、令牌非明文、鉴权 401 | 5 |

### 7.2 结果

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
→ 913 collected / 910 passed / 3 failed
```

39 条新用例**全部通过**。

### 7.3 前端

```
cd D:/JarvisAI
npx tsc --noEmit          → 无输出（通过）
npx jest --runInBand      → 69 passed / 1 skipped；467 passed / 4 skipped（471）
```

跳过说明（既有，非本次引入）：

- `tests/integration/jmeHttp.test.js` 整组跳过：需要 `JME_TEST_TOKEN` 环境变量才运行，文件在 HEAD 中即存在、本次未修改。
- 4 条 skipped 用例同属该套件。

---

## 8. 完整回归测试结果

### 8.1 三轮全量运行记录

| 轮次 | 目的 | 收集 | 通过 | 失败 |
|---|---|---|---|---|
| 基线（开发前） | 建立对照 | 872 | **869** | **3** |
| 第 1 轮（代码就绪，旧测试未改） | 找出受影响面 | 872 | 853 | 19 |
| 第 2 轮（旧测试改完 + 新测试加入） | 验证 | 913 | 910 | 3 |
| 第 3 轮（最终） | 定案 | **913** | **910** | **3** |

第 1 轮的 19 个失败 = 3 个历史 JMR + **16 个受旧 DELETE 行为变更影响的既有用例**。这 16 个已在 §9 说明处理方式。

### 8.2 第 2 轮曾出现的 2 个临时失败（已修复，如实记录）

首次跑新测试时有 2 条本任务用例失败：

- `test_execution_failure_leaves_memory_active_and_request_failed`
- `test_failed_request_cannot_be_approved_again`

原因：注入的 `RuntimeError` 被 `TestClient` 直接抛回测试体，导致断言未执行。修复方式：为这两条用例单独使用 `raise_server_exceptions=False` 的客户端，让服务端异常以 500 响应形式返回，从而能同时断言 HTTP 结果与持久化状态。

这是本轮唯一一次因实测结果调整测试写法的地方。**未调整任何生产代码逻辑去迁就测试。**

---

## 9. 历史失败与新增失败对比

### 9.1 最终运行

| 项 | 基线 | 最终 | 判定 |
|---|---|---|---|
| 失败总数 | 3 | 3 | 持平 |
| 新增失败 | — | **0** | — |
| 历史失败是否仍在 | 3 | 3（逐条一致） | 未掩盖 |

最终 3 项失败：

```
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

**未删除、未 skip、未 `xfail`、未改断言使其通过。** 均属 JMR 模块，与遗忘流程无代码交集。

### 9.2 16 个既有用例的契约更新（不是"改测试让其通过"）

`DELETE /memories/{id}` 从"无审批即可软删除"变为"必须带审批凭据"，这 16 个用例断言的正是被**有意废除**的旧契约。处理原则：**保留原用例的验证意图（遗忘后的最终状态），把执行路径换成新的审批流程，并额外断言旧路径已不可用。**

| 用例 | 原断言 | 现断言 |
|---|---|---|
| `test_soft_delete_keeps_row_and_writes_audit` | `DELETE` 后状态 DELETED、审计含 `SOFT_DELETE` | 批准流程后状态 DELETED、审计含 `FORGET_REQUESTED/APPROVED/EXECUTED`，并**断言 `SOFT_DELETE` 不再出现** |
| `test_deleted_memory_hidden_by_default` | 删除后列表隐藏 | 同上（走审批），列表隐藏性质不变 |
| `test_delete_unknown_returns_404` | 未知 id 返回 404 | **改为断言 403 `forget_approval_required`**（无凭据时先被审批门禁拒绝，不再通过 id 存在性泄露信息） |
| `test_double_delete_rejected` | 二次 DELETE 返回 422 | 二次申请返回 **409 `memory_not_forgettable`**；且无凭据 DELETE 仍 403 |
| `test_deleted_memory_cannot_be_updated` | 删除后 PATCH 422 | 审批遗忘后 PATCH 422（性质不变） |
| `test_filter_by_status` / `test_search_filter_by_status` | DELETE 后按状态过滤 | 审批遗忘后按状态过滤（性质不变） |
| `test_deleted_cannot_be_restored` | 删除后恢复 422 | 审批遗忘后恢复 422（性质不变） |
| `test_audit_trail_records_lifecycle` | 审计序列 `[SOFT_DELETE, UPDATE, CREATE]` | 审计含 `FORGET_EXECUTED/APPROVED/REQUESTED/UPDATE/CREATE`，且**确认无 `SOFT_DELETE`** |
| `test_soft_delete_sets_vector_status_removed` | 向量状态 REMOVED | 审批遗忘后向量状态 REMOVED（性质不变） |
| `test_forget_requires_confirmation` | 无 `confirm` → 422 | 无凭据 → **403 `forget_approval_required`**；记忆仍 ACTIVE |
| `test_forget_by_id_removes_vector` | `/forget?confirm=true` → 200 | 审批流程 → DELETED + 向量 REMOVED；旧 `/forget` 路径改为断言被拒 |
| `test_forget_refuses_full_wipe_without_ids` | 类型选择器 → 422 | **403**，并断言 3 条记忆全部仍 ACTIVE |
| `test_forget_by_keyword` | 关键词遗忘成功 | **403**，并断言两条记忆都仍是 ACTIVE |
| `test_reconcile_repairs_stale_vector_status` | DELETE 后对账 | 审批遗忘后对账（性质不变） |
| `test_delete_forget_still_works_when_closed`（JW-00） | 关闭直写时 DELETE 仍 200 | **改为 `test_delete_forget_no_longer_bypasses_approval`**：403 且记忆 ACTIVE；另新增 `test_delete_with_approved_forget_request_still_works` 证明带凭据时仍可用 |

**新增 2 条**锁定旧批量接口收口：`test_forget_bulk_with_approval_is_refused`（即使有合法令牌，多记忆一律拒绝）。

> 说明：`test_forget_requires_confirmation` 与 `test_delete_unknown_returns_404` 的状态码从 422/404 变为 403，是**安全语义收紧**而不是放宽：拒绝发生在更早、更强的一层。

---

## 10. Git 修改前后状态

### 10.1 环境

| 项 | 开发前 | 开发后 |
|---|---|---|
| 分支 | `main` | `main` |
| HEAD | `2d05c68` | `2d05c68` |
| 提交 | 无 | **无** |
| 推送 | 无 | **无** |
| 部署 | 无 | **无** |
| 破坏性 git 操作 | 无 | **无** |

### 10.2 受跟踪文件

**开发前 17 项**（全部完好保留，无覆盖）：

```
M app/(tabs)/budget.tsx            M jme/app/config.py
M app/(tabs)/memory.tsx            M jme/app/core/errors.py
M app/_layout.tsx                  M jme/app/jmr/cost_policy.py
M app/jme.tsx                      M jme/tests/conftest.py
M jme/app/api/routes/memories.py   M jme/tests/test_jmr_cost_policy.py
M src/services/ai/chatEngine.ts    M src/stores/costStore.ts
M src/services/repositories/contracts.ts
M src/services/repositories/sqliteProviderRepository.ts
M src/stores/settingsStore.ts      M tests/unit/costScreen.test.tsx
M tests/unit/memoryScreen.test.tsx
```

**开发后第 18–31 项：本轮涉及的文件（18 个，其中 4 个是对 JW-00 已改文件的叠加）**：

纯新增修改（14 个）：

```
M jme/app/api/routes/__init__.py           ← 注册遗忘路由
M jme/app/api/routes/lifecycle.py          ← 旧 /forget 收口
M jme/app/container.py                     ← forget_service 装配
M jme/app/main.py                          ← 路由挂载
M jme/app/schemas/lifecycle.py             ← ForgetRequest 说明与凭据字段
M jme/tests/test_archive.py                ← 按新契约更新
M jme/tests/test_audit_logs.py             ← 按新契约更新
M jme/tests/test_lifecycle.py              ← 按新契约更新
M jme/tests/test_memories_crud.py          ← 按新契约更新
M jme/tests/test_memories_query.py         ← 按新契约更新
M jme/tests/test_search.py                 ← 按新契约更新
M src/services/jme/jmeClient.ts            ← 遗忘客户端方法
M src/stores/jmeManagementStore.ts         ← 遗忘状态机
M tests/unit/jmeFlow.test.ts               ← 前端流程测试
```

叠加在 JW-00 已改文件之上（4 个，两侧改动均保留）：

```
M app/jme.tsx                              ← 两步遗忘交互
M jme/app/api/routes/memories.py           ← 旧 DELETE 收口
M jme/app/config.py                        ← 令牌 TTL 配置
M jme/tests/conftest.py                    ← ApprovedForget 测试助手
```

其中 `app/jme.tsx`、`jme/app/api/routes/memories.py`、`jme/app/config.py`、`jme/tests/conftest.py` 是 **JW-00 已修改过的文件**，本轮在其上叠加改动。已核对 JW-00 的改动全部仍在（直写门禁、`direct_write_enabled` 配置、`DirectWriteDisabledError` 均未删除）。

**关于 `jme/app/core/errors.py`**：中途为加新异常类曾编辑过一次，后确认新异常类定义在 `forget_service.py` 中更合适，已把该文件恢复原状。当前 `git diff` 显示它只含 JW-00 的 `DirectWriteDisabledError`，本轮对它**零改动**。

### 10.3 本轮新增文件

```
?? jme/app/database/forget_schema.py                 ← 申请表 DDL（独立版本线）
?? jme/app/schemas/forget.py                         ← 请求/响应模型
?? jme/app/repositories/forget_request_repository.py ← 持久化 + 原子流转
?? jme/app/services/forget_service.py                ← 审批状态机
?? jme/app/api/routes/forget.py                      ← 5 个新接口
?? jme/tests/test_forget_approval.py                 ← 39 条专项测试
?? deliverables/reports/JW-01-REPORT.md              ← 本报告
```

临时运行日志（`_jw01_*.log` / `_jw01_*.xml`）为本地测试证据，未提交、不属于交付物。

### 10.4 未跟踪文件

开发前既有的未跟踪文件（多份历史报告、`jme/data/`、`src/stores/jmeMemoryReadStore.ts`、若干前端测试）**全部保留，未删除、未移动**。

---

## 11. 前端交互实现

### 11.1 两步流程

```
记忆列表 · 「遗忘」
   │  ① 立即调用 POST /memories/{id}/forget-requests
   │     → 拿到 {request_id, confirmation_token}，记忆仍 ACTIVE
   ▼
系统确认框「确认遗忘？」
   ├─ 「取消」→ cancelForget()：纯前端，丢弃暂存令牌，零网络请求
   └─ 「确认遗忘」→ ② POST /forget-requests/{id}/approve（带令牌）
           ├─ memory_forgotten=true → 提示「遗忘完成」+ 刷新列表
           ├─ 4xx/5xx → 提示失败，记忆保持 ACTIVE，列表不变
           └─ 网络中断 → 进入 unknown，明确提示"结果未知"，不自动重试
```

不要求用户进入独立申请列表或详情页，符合最少操作要求；后端仍完整落申请、审批、执行三段记录。

### 11.2 前端状态机

`ForgetPhase`：`idle | submitting | approving | forgotten | pending | unknown | failed`

| 状态 | 语义 | UI 表现 |
|---|---|---|
| `pending` | 申请已受理，**未**执行 | 黄色 Banner「待确认」+"需再确认一次才会执行" |
| `forgotten` | 服务端确认执行完成 | 绿色 Banner「遗忘完成」+ 列表刷新 |
| `failed` | 明确失败 | 红色 Banner「遗忘失败」+ 原因 |
| `unknown` | 网络中断，结果未知 | 黄色 Banner「结果未知」+ 提示刷新确认 |

关键约束落实：

- `confirmForget` 的返回值只在 `memory_forgotten === true` 时为 true；否则即使 HTTP 200 也按未完成处理。
- 没有暂存令牌时 `confirmForget` 直接拒绝（不发起请求），防止跳过申请直接执行。
- 网络中断不自动重发执行请求；提供 `reconcileForget()` 按 request_id 查询真实结果。
- 前端不直接访问数据库。

### 11.3 兼容处理

`JmeClient.deleteMemory` 保留但标记 `@deprecated`，后端会返回 403。UI 已不再调用它。Store 中的 `deleteMemory` 已移除，避免残留一条能触发 403 的死路径。

---

## 12. 未解决问题及其分类

按任务书第八节 A/B 分类。

### 12.1 A 类（必须立即解决）

**无。**

### 12.2 B 类（已登记，本次不修）

| 编号 | 模块 | 问题描述 | 复现步骤 | 影响范围 | 严重程度 | 状态 | 建议方案 |
|---|---|---|---|---|---|---|---|
| JW01-B01 | `app/jme.tsx` | 确认框文案较长（三行），小屏可能折行偏多 | 打开记忆列表 → 点「遗忘」 | 仅视觉 | 轻微 | 待处理 | 后续统一 visual QA 时精简为两行 |
| JW01-B02 | `jmeManagementStore` | `unknown` 态需用户手动触发对账，未做自动重试定时器 | 断网后确认遗忘 | 仅体验 | 轻微 | 待处理 | 后续加"点击刷新"按钮或退避重试 |
| JW01-B03 | `forget_service` | 令牌 TTL 只能通过环境变量调整，无按用户配置 | 修改配置 | 无功能影响 | 轻微 | 待处理 | 视需要接入设置页 |
| JW01-B04 | `forget_service` | `_looks_non_human` 基于关键词黑名单，可被绕过的自称规避 | 提交 `actor_label="human-typing"` | 仅是成本提升手段，非身份验证 | 轻微（已有协议层令牌阻断） | **设计如此** | 真实解决依赖人员身份能力，超出 JW-01 |
| JW01-B05 | `forget_service` | 向量移除在事务外 best-effort，极端情况下 Qdrant 可能残留 | 事务提交后 Qdrant 不可用 | 检索可能召回已遗忘内容 | 中（有既有 reconcile 机制修复） | 待处理 | 复用 `POST /memories/index/reconcile` 或后续补失败重试队列 |
| JW01-B06 | 全局 | `/api/v1/memories/import`、`/merges/confirm`、`/summaries/{id}/review`、`/corrections/{id}/resolve` 仍未治理 | 直接调用 | 与遗忘流程无关的其他直写入口 | 中 | 既有（JW-00 已登记 RK-1） | 属 JW-02 范围，本次不扩 |

`SMALL-ISSUES-BACKLOG.md` 已在仓库根目录创建并收录以上条目。

---

## 13. 身份认证验证结果

**`NOT_VERIFIED`。**

| 项 | 结果 | 依据 |
|---|---|---|
| 是否存在人员级身份认证 | **不存在** | 认证为单一共享 API Token（`app/core/security.py` + `TokenAuth`），所有调用者共享同一凭据，无法区分自然人 |
| 本次是否声称已认证 | **否** | 申请与审批响应的 `authentication_level` 恒为 `API_TOKEN_SHARED`，`authorization_verification_result` 恒为 `NOT_VERIFIED`，值写死在服务端，不从请求读取 |
| "谁确认了遗忘"是否可证 | **不可证** | 只能证明"持有正确 Token 的客户端发起并确认了申请"，不能证明是哪个人 |
| 是否尝试伪造更高等级 | **否** | 未出现 `PASSED` 或任何等价标签；有测试断言 `NOT_VERIFIED` |

身份能力的真实缺口属项目整体问题（003-C 待接入），JW-01 明确不做身份架构重构（任务书第七节禁止项）。

---

## 14. 是否存在生产环境风险

**测试环境开发交付；不构成生产可用性结论。** 已识别的生产风险：

| # | 风险 | 级别 | 说明 | 缓解 |
|---|---|---|---|---|
| RK-1 | 新表需在生产库首次创建 | **MEDIUM** | 首次调用遗忘接口会执行 `CREATE TABLE/INDEX IF NOT EXISTS`。若生产库文件权限只读或磁盘受限，首次调用会失败 | 失败是 503/500 且不修改任何记忆；建议上线前由运维在维护窗口预建表（DDL 已提供于 §4.1） |
| RK-2 | 旧客户端会丢失遗忘能力 | **MEDIUM** | 旧版 iOS 直接调 `DELETE`，现在会收到 403。若前端与后端不同步发布，用户点「遗忘」会看到"操作失败" | 前端已改为两步流程；发布时须前后端同批；可先发布前端再收紧后端 |
| RK-3 | 批量遗忘能力实质消失 | **LOW** | 原 `/forget` 支持一次最多 500 条，现每次仅 1 条 | 这是有意的安全收紧；如需批量，须逐条创建并批准 |
| RK-4 | 令牌 TTL 300 秒 | **LOW** | 用户若在确认框停留超过 5 分钟再点「确认遗忘」，会得到 `forget_token_invalid` | 错误提示明确；重新点「遗忘」即可获得新令牌 |
| RK-5 | 未做真实多进程并发压测 | **LOW** | 并发正确性由 DB 层条件 UPDATE + 唯一索引保证，测试为同进程顺序调用 + 状态机验证，**未做真实多 worker 并发压测** | 机制本身不依赖进程内锁；仍建议上线前做一次并发验证 |
| RK-6 | 未在生产库、未在真机验证 | **INFO** | 生产环境配置、网络、iOS 真机端到端均未测试 | 属任务书禁止范围（第七节） |

**明确未做（受任务书限制）**：生产数据库迁移、生产部署、Git 提交/推送、其他 iOS 页面改造、身份架构重构、003-C 集成。

---

## 15. 是否超出授权范围

**未超出。**

| 任务书禁止项 | 是否触碰 | 证据 |
|---|---|---|
| JMR 功能 | 否 | 未改 `jme/app/jmr/**`；3 个 JMR 失败保持原状未修 |
| JKG / JPA 功能 | 否 | 未触碰 |
| CHAT-MEM | 否 | 未改聊天记忆工具调用、未改 `chatEngine.ts`（该文件的修改是任务前既有） |
| 自动记忆提取 / 更新 / 合并 / 摘要 / 纠错 / 导入 | 否 | 未改相关服务与路由 |
| 归档与恢复 | 否 | `archive`/`restore` 路由与服务零改动，行为不变 |
| 身份认证架构重构 | 否 | 未改 `identity.py`、`security.py`、`security_gate.py` |
| 003-C 集成 | 否 | 未接入签名授权，未启用 `JME_P1_GOVERNANCE_ENABLED` |
| 其他 iOS 页面改造 | 否 | 仅改 `app/jme.tsx` 的遗忘交互与状态提示 |
| 生产数据库迁移 | 否 | 未连生产库；测试全部 `tmp_path` |
| 生产部署 | 否 | 未部署 |
| Git 提交 / 推送 | 否 | `git log` HEAD 未变 |
| 顺手修复 B 类问题 | 否 | B 类仅登记，未修 |

**顺带说明**：`GET /memories/forget-preview/{id}`、`/forget-candidates` 未改动（只读，不构成绕过）。`/import`、`/merges/confirm` 等仍开放，属 JW-00 已登记的既有缺口，本次未扩大范围去处理。

---

## 16. 交付结论

### 16.1 完成情况

| 任务书要求 | 状态 |
|---|---|
| 创建遗忘申请（不删记忆、初始 PENDING、处理重复） | **完成** |
| 查询申请（列表 / 详情 / 状态识别 / 时间与执行结果） | **完成** |
| 用户批准（重检、事务一致、防重复、审计、禁模型自批） | **完成** |
| 用户拒绝（REJECTED、记忆不变、不可再执行、审计） | **完成** |
| 旧 DELETE 不得绕过审批 | **完成**（无凭据 403；含凭据仍可用） |
| 检查其他遗忘绕过入口 | **完成**（旧 `/forget` 一并收口，有结构性测试） |
| 前端两步交互 + 结果区分 | **完成** |
| 10 项安全要求 | **完成**（逐条有测试） |
| 新增 ≥ 20 项测试 | **完成**（39 项） |
| 完整回归 + 与基线对比 | **完成**（913/910/3 对 872/869/3） |
| 历史失败与新增失败区分 | **完成**（新增 0） |
| 开发报告 16 项内容 | **完成**（本文件） |

### 16.2 交付判定

**开发完成，建议提交项目负责人审查。**

**不表示**：

- 生产环境验收通过（未部署、未连生产库、未真机验证）；
- 人员级身份认证已完成（实测 `NOT_VERIFIED`）；
- 全部直写入口已治理（`/import`、`/merges/confirm`、`/summaries/{id}/review`、`/corrections/{id}/resolve` 仍开放）；
- JME 已完成安全验收（3 个 JMR 历史失败仍在）；
- P0/P1 门禁已全绿。

### 16.3 已停止

- 未启动 JW-02、JMR、CHAT-MEM 或其他开发任务。
- 未执行 Git 提交、推送。
- 未执行任何生产部署。
- 等待负责人审查本报告后决定下一步。

---

## 附录 A：可复现命令清单

```bash
# 后端全量回归（门禁强制全量，不允许子集运行）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 带 JUnit XML（用于精确对比失败项）
./.venv/Scripts/python.exe -m pytest -q --junitxml=../_jw01_final.xml

# 前端类型检查
cd D:/JarvisAI
npx tsc --noEmit

# 前端测试
npx jest --runInBand

# 仅前端 JME 流程
npx jest --runInBand tests/unit/jmeFlow.test.ts
```

## 附录 B：接口调用示例

```bash
# 1) 创建遗忘申请（不删除）
curl -X POST "http://127.0.0.1:8777/api/v1/memories/<MEMORY_ID>/forget-requests" \
  -H "X-API-Token: <TOKEN>" -H "Content-Type: application/json" \
  -d '{"reason":"不再需要这条记忆"}'
# → 201 { data: { id: <REQUEST_ID>, status: "PENDING",
#                 confirmation_token: <TOKEN_ONCE>, memory_forgotten: false } }

# 2a) 用户批准并执行
curl -X POST "http://127.0.0.1:8777/api/v1/forget-requests/<REQUEST_ID>/approve" \
  -H "X-API-Token: <TOKEN>" -H "Content-Type: application/json" \
  -d '{"confirmation_token":"<TOKEN_ONCE>"}'
# → 200 { data: { status: "EXECUTED", memory_forgotten: true } }

# 2b) 或用户拒绝
curl -X POST "http://127.0.0.1:8777/api/v1/forget-requests/<REQUEST_ID>/reject" \
  -H "X-API-Token: <TOKEN>" -H "Content-Type: application/json" \
  -d '{"confirmation_token":"<TOKEN_ONCE>","reason":"还不想删"}'
# → 200 { data: { status: "REJECTED", memory_forgotten: false } }

# 3) 查询真实状态（网络中断后对账）
curl "http://127.0.0.1:8777/api/v1/forget-requests/<REQUEST_ID>" \
  -H "X-API-Token: <TOKEN>"
```
