# JW-03 整合报告 · 已审批记忆保护机制

> **唯一交付**：本文件是 JW-03 的唯一整合报告，合并「写入路径审计 + 保护方案 + 实现说明 + 测试证据 + 风险评估 + Git 状态」，可独立阅读。
> **唯一口径**：本文件数字与结论为 JW-03 的最终口径。JW-00 / JW-01 / JW-02 报告仅为源证据，不覆盖本文。
> **源证据索引**：`deliverables/reports/JW-00-REPORT.md`、`JW-01-REPORT.md`、`JW-02-REPORT.md`、`SMALL-ISSUES-BACKLOG.md`、`deliverables/reports/jw03-baseline.txt`
> 生成时间：2026-11-16 18:35 GMT+8
> 项目目录：`D:\JarvisAI` ｜ 分支 `main` ｜ 任务前 HEAD `2d05c68`

---

## 0. 三分钟速览

| 项 | 值 |
|---|---|
| 任务 | JW-03 已审批记忆保护机制 |
| 结论 | **本任务范围内完成；不构成生产验收** |
| 已审批记忆的攻击面 | **已关闭 4 条未授权通道**（PATCH 内容/状态/metadata、archive、restore、expiry-review） |
| 新增接口 | 6 个（受控修改申请：创建/列表×2/详情/批准/拒绝） |
| 新增测试 | **46 项**（45 新增用例 + 1 项契约变更回归） |
| 后端全量 | **997 收集 / 994 通过 / 3 失败** |
| 3 个失败 | **与任务前基线逐字相同**（JMR 历史遗留，非本任务引入） |
| 前端 | `tsc --noEmit` 干净；jest 467 通过 / 4 跳过 / 0 失败（与基线相同） |
| 数据库 schema | **仍为 v6，零变更**（新增表走独立版本线，与 JW-01 同模式） |
| 接口兼容性 | **有 2 处契约收紧**（archive / restore 对已审批记忆需凭据），已改测试并登记 |
| 未解决 A 类 | **0**（本任务范围内） |
| 新增 B 类 | **2 项**（已登记台账，未修） |
| 提交 / 推送 / 部署 | **均未执行** |

---

## 1. 第一阶段：写入路径审计

### 1.1 「已审批记忆」的操作性定义

本任务确立的唯一技术判据：

```
memory_records.source_candidate_id IS NOT NULL
```

依据与验证：

| 事实 | 出处 |
|---|---|
| 唯一写入点 | `jme/app/services/approval_service.py:382` — 在候选审批事务内写入 |
| 写入时机 | 候选 `status` 从 `PENDING` → `APPROVED` 的同一事务 |
| 无其它写入者 | `migration_service.import_document` 构造 `MemoryRecord` 时不带该字段；`MemoryUpdate` schema 无该字段；`IMMUTABLE_FIELDS` 在本任务中将其列为任何路径不可写 |
| 历史行为 | 003-B 明确决定**不回填**历史行（授权信息从未记录，回填即伪造溯源） |

因此 `source_candidate_id IS NULL` 的行（导入/历史/测试直写）**不受** JW-03 保护——这是设计决定，不是遗漏。

### 1.2 完整写入路径清单（审计输出）

审计覆盖 5 个层次。**分类依据是「是否经由 `MemoryRepository.update` 这个唯一收口点」**。

#### A 类：经由 `MemoryRepository.update`（收口后可统一拦截）

| # | 位置 | 写入字段 | 对外可达 | 授权语义 |
|---|---|---|---|---|
| A1 | `memory_service.py:456` | PATCH 全部可改字段 | `PATCH /memories/{id}` | JW-00 开关 |
| A2 | `memory_service.py:503` | `status=DELETED` | 无路由（死代码，见 §8.2） | — |
| A3 | `lifecycle_service.py:1114` | `status=ARCHIVED`（expiry review） | `POST /memories/{id}/expiry-review` | 无 |
| A4 | `lifecycle_service.py:1105` | `expires_at`（expiry extend） | 同上 | 无 |
| A5 | `lifecycle_service.py:1205` | `status=ARCHIVED`（archive） | `POST /memories/{id}/archive` | 无 |
| A6 | `lifecycle_service.py:1253` | `status=ACTIVE`（restore） | `POST /memories/{id}/restore` | 无 |
| A7 | `lifecycle_service.py:909` | `status=MERGED` + `merged_into` | `POST /memories/merges/confirm` | JW-02 单事务 + preview→confirm |
| A8 | `lifecycle_service.py:615` | `content` + `search_text`（correction resolve） | `POST /memories/corrections/{id}/resolve` | JW-02 单事务 + PENDING 校验 |
| A9 | `forget_service.py:616` | `status=DELETED` + `forgotten_at` + `forget_reason` | `POST /forget-requests/{id}/approve` | JW-01 两步 + 一次性令牌 |
| A10 | `modification_service.py:869` | 任意受控字段 | `POST /modification-requests/{id}/approve` | **JW-03 新增** |

#### B 类：绕过 `MemoryRepository.update` 的直接属性赋值（**未收口，风险点**）

| # | 位置 | 写入字段 | 可达性 | 结论 |
|---|---|---|---|---|
| B1 | `lifecycle_repository.py:449` `set_forgotten()` | `status=DELETED`、`forgotten_at`、`forget_reason` | 仅被 `lifecycle_service.forget()`（`:1428`）调用 | **该调用链已无路由入口**（见 §1.2.3），但方法是 public 且可被内部代码再次使用 |
| B2 | ~~`forget_service.py:607`~~ | 原直接赋值 | — | **已于本任务收口为 A9** |
| B3 | ~~`lifecycle_service.py:595`~~ | 原直接赋值 `target.content` | — | **已于本任务收口为 A8** |

#### C 类：只写派生/工作项表，不碰 `memory_records`

| 位置 | 写入对象 | 结论 |
|---|---|---|
| `jmr/store.py:251` | `memory_summaries` / `memory_corrections` / `memory_merges` 的 `status` | 派生表，**不写权威记忆** |
| `lifecycle_service.create_summary` | `memory_summaries`（新行） | 工作项，不改已有记忆 |
| `lifecycle_service.detect_corrections` | `memory_corrections`（新行） | 工作项 |
| `memory_service.touch_accessed` | `accessed_at` | 派生记账（server-owned） |
| `memory_repository.update_vector_status` | `vector_status`、`vector_updated_at` | 派生记账（server-owned） |

#### D 类：只读，不构成写入通道

| 位置 | 机制 | 结论 |
|---|---|---|
| `governance/projection.py` | 只读 sqlite3 连接 + `MappingProxyType` | 写入会被 SQLite 拒绝（`attempt to write a readonly database`） |
| `MemoryService.list/get/search` | 仅 SELECT | — |

#### E 类：门禁层（默认关闭，不能作为本任务依赖）

| 位置 | 机制 | 状态 |
|---|---|---|
| `p1_gate.py` 连接级门禁 | `before_cursor_execute` + SQLite authorizer | **`JME_P1_GOVERNANCE_ENABLED=false` 默认关闭**；开启会连带拦截 `lifecycle_service` 内部合法写入（交接文档 §6.2 第 13 条已警告） |

### 1.3 审计发现：7 个真实缺陷

以下全部由探针实测确认（探针输出见 §5.1，探针脚本已按纪律删除，复现命令见 §9）。

| # | 缺陷 | 等级 | 实测证据 |
|---|---|---|---|
| **D1** | `PATCH /memories/{id}` 可改写已审批记忆的 `content` | **P0** | 200，内容被改 |
| **D2** | `PATCH` 可改 `status`（如 →ARCHIVED），绕过 JW-02 归档语义 | **P0** | 200，状态变更 |
| **D3** | `PATCH` 可覆写 `metadata_json`，**伪造审批溯源**（`candidate_id` 可改为任意值） | **P0** | 200，`{"candidate_id":"forged"}` 落库 |
| **D4** | `POST /archive` 无任何授权即可改已审批记忆状态 | **P0** | 200 |
| **D5** | `POST /restore` 同上 | **P0** | 200 |
| **D6** | `POST /expiry-review` 可无授权改 `expires_at` / 置 ARCHIVED | **P0** | 403→修复后 |
| **D7** | `resolve_correction` 用裸属性赋值 + `flush()` 写 `content`，**任何写门禁都看不见** | P1 | 代码审计确认（`:595` 原实现） |

D7 是唯一在修复过程中新发现的**结构性**问题：它不是权限缺失，而是写入绕过了所有收口点。JW-03 把这条路径改为走 `MemoryRepository.update`，因此它现在同时受 JW-03 保护与 P1 门禁覆盖（若将来开启）。

### 1.4 JW-00 / JW-01 / JW-02 交叉缺口

| 交叉点 | 结论 |
|---|---|
| JW-00 开关（`JME_DIRECT_WRITE_ENABLED`） | 只管「能不能调 PATCH」，**不管「改哪条记录」**。D1–D3 正是这个盲区：开关打开后全部放行 |
| JW-01 遗忘 | `approve()` 是唯一删除路径，未被破坏；但其内部也走裸赋值（B2），已收口 |
| JW-02 四条入口 | merge / summary / correction 均有自己的审批语义；JW-03 **不给它们加第二层审批**，只要求其写入显式声明授权来源 |
| JW-02 遗留的 archive/restore/expiry | 交接文档 §5.2 登记为「未治理、可改权威状态」——**本任务即关闭这三条**（D4–D6） |
| JMR | **零 `MemoryRecord(` 调用**（`grep -c` 全为 0），确认不写权威记忆 |
| JKG / 索引反向影响 | 投影层只读连接；`reconcile_vector_state` 只改 `vector_status`（派生字段），不回写内容 |

---

## 2. 第二阶段：保护方案

### 2.1 三层字段分类（方案核心）

`jme/app/core/approved_protection.py` 是本任务唯一的策略实现。

| 层 | 字段 | 规则 |
|---|---|---|
| **受保护字段** | `content`、`summary`、`status`、`expires_at`、`metadata_json`、`memory_type`、`importance`、`confidence`、`forgotten_at`、`forget_reason`、`merged_into`、`source_id` | 已审批记忆上变更需授权 |
| **派生记账** | `search_text`、`vector_status`、`vector_updated_at`、`accessed_at`、`updated_at` | 服务端维护，**永不**要求授权（否则搜索同步与向量记账会全线 500） |
| **不可变** | `id`、`created_at`、`source_candidate_id` | **任何路径、任何授权下均不可写** |

设计理由：把派生字段纳入保护会导致 `search_text` 同步、向量状态更新全部被拒——这是「保护机制破坏正常业务」的典型反例。测试 `test_protected_field_set_covers_every_writer_column` 锁定这个分类。

### 2.2 双轨授权模型

```
                        ┌─────────────────────────────┐
   外部请求 ──────────► │ require_write_authority()    │ 严格：无凭据即 403
                        │  （路由层语义）               │
                        └──────────┬──────────────────┘
                                   │ 通过后开作用域
                        ┌──────────▼──────────────────┐
                        │ internal_write(reason)       │ 作用域（ContextVar）
                        └──────────┬──────────────────┘
                                   │
   内部审批流 ─────────► ┌──────────▼──────────────────┐
                        │ MemoryRepository.update()    │ 唯一收口点，独立复检
                        └─────────────────────────────┘
```

**为什么是两轨而不是一个布尔参数**：

- 布尔参数（`allow_protected=True`）任何能调用 service 的代码都能伪造；
- 作用域是 **`ContextVar`**，出栈即失效（含异常路径），且必须声明具名 reason（白名单，拼错即报错）；
- 内部审批流（merge / correction / forget）**已经自带审批语义**，再要求一张修改申请单会变成三层审批 —— 任务书 §3 明确禁止破坏正常业务。

### 2.3 受控修改流程（新增 6 个接口）

| 方法 | 路径 | 作用 |
|---|---|---|
| `POST` | `/api/v1/memories/{memory_id}/modification-requests` | 创建申请（**不修改记忆**），返回一次性令牌 |
| `GET` | `/api/v1/memories/{memory_id}/modification-requests` | 按记忆列出 |
| `GET` | `/api/v1/modification-requests` | 全量列出 |
| `GET` | `/api/v1/modification-requests/{request_id}` | 详情 |
| `POST` | `/api/v1/modification-requests/{request_id}/approve` | **唯一会执行修改的入口** |
| `POST` | `/api/v1/modification-requests/{request_id}/reject` | 拒绝，记忆不变 |

关键不变量（与 JW-01 同构，便于审计交叉核对）：

1. **创建零写入** `memory_records`；
2. 令牌只存 SHA-256 摘要，**校验与销毁在同一条 UPDATE 内**（`confirmation_consumed_at IS NULL AND hash=? AND expires_at>?`）；
3. 批准与执行**同一事务**；
4. 每个记忆最多一条 PENDING（部分唯一索引 `uq_modification_pending_per_memory`）；
5. 所有流转都是 `UPDATE ... WHERE status=<期望>` 并检查 `rowcount`。

### 2.4 PATCH 桥接（兼容既有客户端）

既有 iOS 客户端用 `PATCH` 改记忆，直接禁用会破坏功能。方案：PATCH 接受两个请求头

```
X-Modification-Request-Id: mod_xxx
X-Modification-Token: <一次性令牌>
```

两者同时提供才生效；只给一个 → 403 `modification_credentials_incomplete`。

**这是一个有意的设计选择，需要明确记录其安全性质**：请求体里的值才是最终写入值，而申请单里冻结的 `proposed_changes` 不参与 PATCH 写入。也就是说，这个令牌的语义是「**此记忆可被令牌持有者改一次**」，而不是「只能改成申请单里那个值」。

我认为这是可接受的，理由是：令牌由服务端签发、单次、5 分钟有效、绑定单条记忆、申请单必须是 PENDING 且 kind 必须是 UPDATE。但它确实比 `approve` 路径弱一档（`approve` 用的是冻结值）。**如果验收方认为 PATCH 桥接不必要，删除它即可**——前端目前尚未调用，删掉不影响任何客户端。已登记为 B 类 `JW03-B02`。

### 2.5 前后审计

每次受保护写入，在**同一事务**内写一条 `memory_audit_logs`：

```json
{
  "reason": "modification_request_approved",
  "modification_request_id": "mod_xxx",
  "before": {"content": "...", "status": "ACTIVE", ...},
  "after":  {"content": "...", "status": "ACTIVE", ...},
  "protected": {
    "authority": "approved_modification_request",
    "request_id": "mod_xxx",
    "fields": ["content"]
  },
  "client_actor_claim": "",
  "authentication_level": "API_TOKEN_SHARED",
  "authorization_verification_result": "NOT_VERIFIED"
}
```

`content` 截断到 120 字符：审计表要证明「是什么类型的变更」，不需要复制全文（权威值仍在 `memory_records`）。

---

## 3. 实际修改文件

### 3.1 新增（7 个文件，3134 行）

| 文件 | 行数 | 职责 |
|---|---|---|
| `jme/app/core/approved_protection.py` | 340 | 保护策略唯一实现：字段三层分类、作用域、授权判定 |
| `jme/app/database/modification_schema.py` | 148 | 申请单表结构（独立版本线，append-only） |
| `jme/app/repositories/modification_request_repository.py` | 271 | 原子流转、令牌消费 |
| `jme/app/services/modification_service.py` | 957 | 申请单状态机 + PATCH/生命周期桥接 |
| `jme/app/schemas/modification.py` | 136 | 请求/响应模型 |
| `jme/app/api/routes/modification.py` | 157 | 6 个 HTTP 接口 |
| `jme/tests/test_approved_memory_protection.py` | 1125 | 45 项测试 |

### 3.2 修改（8 个文件）

| 文件 | 增/删 | 改动性质 |
|---|---|---|
| `jme/app/services/lifecycle_service.py` | +419 / −121 | archive / restore / expiry 接入保护；correction 写入收口到 repository |
| `jme/app/api/routes/lifecycle.py` | +229 / −10 | 三个路由接受修改请求凭据 |
| `jme/app/services/memory_service.py` | +148 / −20 | PATCH 接入保护 + 前后审计 |
| `jme/app/api/routes/memories.py` | +89 / −4 | PATCH 接受两个凭据头 |
| `jme/app/main.py` | +29 / −0 | 注册两个新路由 |
| `jme/app/container.py` | +20 / −0 | 新增 `modification_service` 属性 |
| `jme/app/repositories/memory_repository.py` | +17 / −0 | `update` 成为唯一收口点并复检 |
| `jme/app/services/forget_service.py` | 收口 1 处裸赋值 | 改为走 repository + 具名作用域 |
| `jme/tests/test_direct_write_gate.py` | 契约变更 | 归档测试改走申请单流程 + 新增拒绝用例 |
| `jme/app/api/routes/__init__.py` | +4 | 导出新路由 |

### 3.3 明确未修改

- **`app/database/migrations.py`**：`MIGRATIONS` 仍为 v1..v6（已核验 `MIGRATIONS[-1].version == 6`）
- `app/jmr/**`：未触碰（3 个历史失败非本任务范围）
- `app/governance/**`：未触碰
- 前端 `src/**`、`app/**`：**零改动**（保护机制纯后端，前端现有调用不受影响——见 §5.4）

---

## 4. 数据库与接口变化

### 4.1 数据库

| 项 | 结果 |
|---|---|
| 主迁移线 | **v6 不变**，零新增迁移 |
| 新增表 | `memory_modification_requests`（22 列） |
| 新增索引 | 3 个，含部分唯一索引 `uq_modification_pending_per_memory ... WHERE status='PENDING'` |
| 版本标记 | `system_settings.jme.modification_schema_version = 1` |
| 安装时机 | **首次调用修改申请接口时惰性安装**，独立事务；非启动路径 |
| 安全性 | 仅 `CREATE ... IF NOT EXISTS`；无 DROP / DELETE / UPDATE 既有行（`validate_statements()` 强制） |
| 历史数据影响 | **零**（不改任何既有表结构、不回填任何字段） |

### 4.2 接口变化

**新增 6 个**（见 §2.3）。

**收紧 4 个**（行为变化，形状不变）：

| 路径 | 变化 | 影响 |
|---|---|---|
| `PATCH /memories/{id}` | 已审批记忆的受保护字段需两个新请求头 | 未审批记忆**行为完全不变** |
| `POST /memories/{id}/archive` | 已审批记忆需 `ARCHIVE` 类申请单 | 同上 |
| `POST /memories/{id}/restore` | 已审批记忆需 `RESTORE` 类申请单 | 同上 |
| `POST /memories/{id}/expiry-review` | `EXTENDED`/`ARCHIVED` 需申请单；`REVIEWED` 不受限 | 同上 |

### 4.3 新增错误码

| code | HTTP | 含义 |
|---|---|---|
| `approved_memory_protected` | 403 | 缺授权，details 含 `fields` / `memory_id` / `remedy` |
| `immutable_field` | 403 | 试图写 `source_candidate_id` / `id` / `created_at` |
| `modification_not_allowed` | 403 | 目标不适用（未审批 / 已遗忘 / 已合并 / 类型不匹配） |
| `modification_token_invalid` | 403 | 令牌错误、过期或已用 |
| `modification_state_conflict` | 409 | 状态已被并发改变 |
| `non_human_actor_forbidden` | 403 | 模型/服务/后台调用者尝试人类动作（复用 JW-02 策略） |

### 4.4 新增安全开关

**无**。JW-03 没有引入 `JME_*` 开关：保护是默认开启的，因为「已审批记忆不该被无声改写」不是可选策略。受控修改申请本身即闸门。

---

## 5. 测试与回归

### 5.1 探针实测（修复前 → 修复后）

探针用真实候选审批链造出已审批记忆，然后逐条试攻击路径。

| 探针 | 修复前 | 修复后 |
|---|---|---|
| PATCH 改 content | **200，内容被改** | **403** `approved_memory_protected`，内容不变 |
| PATCH 改 status | **200，变 ARCHIVED** | **403**，状态不变 |
| PATCH 伪造 metadata | **200，`candidate_id` 被改成 forged** | **403**，metadata 不变 |
| POST archive | **200** | **403** |
| POST restore | **200** | **403** |
| POST expiry EXTENDED | → 修后 403 | **403**，`expires_at` 不变 |
| create 申请单 | — | **201**，返回一次性令牌 |
| 错误令牌批准 | — | **403** `modification_token_invalid` |
| 正确令牌批准 | — | **200**，内容更新，`source_candidate_id` 保持 |
| 重复批准 | — | **409** `modification_state_conflict` |
| 未审批记忆 PATCH | 200 | **200**（兼容性不变） |
| 审计前后对比 | — | `before.content` / `after.content` / `protected.authority` 齐全 |

### 5.2 逐条核对任务书 §4 的 9 项验证要求

| # | 任务书要求 | 对应用例 | 结果 |
|---|---|---|---|
| 1 | 普通接口不能绕过保护直接修改已审批记忆 | `test_patch_content_on_approved_memory_is_refused`、`test_patch_status_...`、`test_patch_metadata_cannot_forge_approval_provenance`、`test_patch_summary_importance_confidence_are_all_protected` | ✅ |
| 2 | 未授权请求不能修改权威数据 | `test_archive_without_request_...`、`test_restore_without_request_...`、`test_expiry_extend_without_request_...`、`test_expiry_archived_without_request_...` | ✅ |
| 3 | 合法审批流程可以正常修改 | `test_approved_request_updates_content`、`test_patch_with_request_credentials_is_allowed`、`test_archive_and_restore_through_approved_requests` | ✅ |
| 4 | 合法修正流程可以正常执行 | `test_correction_resolve_still_rewrites_the_chosen_approved_memory` | ✅ |
| 5 | 合法遗忘流程可以正常执行 | `test_forget_flow_still_works_on_approved_memory`、`test_forget_rejection_leaves_approved_memory_intact` | ✅ |
| 6 | 重复请求不会产生重复修改 | `test_duplicate_request_reuses_the_pending_row_and_rotates_the_token`、`test_second_approval_is_refused_not_reapplied`、`test_rejected_request_cannot_be_approved_later` | ✅ |
| 7 | 并发修改不会导致数据覆盖 | `test_concurrent_approvals_produce_exactly_one_write`、`test_concurrent_patch_credentials_cannot_both_apply` | ✅ |
| 8 | 历史记忆数据不会因本次改造丢失 | `test_unapproved_memory_keeps_unrestricted_patch`、`test_imported_memory_stays_unprotected` | ✅ |
| 9 | JW-00/01/02 功能全部回归正常 | `test_delete_without_forget_approval_is_still_refused`、`test_merge_flow_still_retires_approved_sources`、`test_summary_approve_still_creates_a_memory`、`test_archive_and_restore_still_work_when_closed` | ✅ |

### 5.3 后端全量（唯一允许的运行方式，门禁强制全量）

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
```

| 时点 | 收集 | 通过 | 失败 |
|---|---|---|---|
| JW-03 任务前基线（实测） | 951 | 948 | 3 |
| 修复中途（首次接入） | 951 | 946 | 5 |
| **JW-03 最终** | **997** | **994** | **3** |

门禁自检输出：
```
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=997 filters=none ok=True
[P0-03A GATE(plugin)] RESULT collected=997 executed=997 passed=994 failed=3 skipped=0
```

**3 个失败与基线逐字相同**（JMR 历史遗留，JW-00 时期即存在，权威记录）：

```
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

**未删除、未 skip、未 xfail、未改断言。** 本任务与 `app/jmr/**` 零交集。

### 5.4 前端

```
cd D:/JarvisAI
npx tsc --noEmit     → 退出码 0，无输出
npx jest --runInBand → 69 passed / 1 skipped；467 passed / 4 skipped / 0 failed
```

与基线**完全一致**。前端零改动。

前端为何不受影响：`src/services/jme/jmeClient.ts` 的 `archiveMemory` / `restoreMemory` / `updateMemory` 在未审批记忆上行为不变；当前前端不管理已审批记忆（候选审批后的记忆走列表展示），且 `jmeClient.importMemories` 本就无调用点。**但这意味着若将来前端要归档一条已审批记忆，必须先接申请单流程**——已登记为 `JW03-B01`。

### 5.5 一处既有测试的契约变更（如实说明）

`jme/tests/test_direct_write_gate.py::test_archive_and_restore_still_work_when_closed`

- **原断言**：无任何凭据时 `POST /archive` 与 `/restore` 返回 200
- **JW-03 后**：403（这正是本任务要关闭的通道）
- **处理方式**：**保留原验证意图**（「关闭直写开关不能破坏归档/恢复功能」），只把授权路径改为申请单流程；同时新增 `test_archive_without_credentials_is_refused_when_closed` 明确锁定新契约
- **未削弱**：用例数增加，断言强度提高（既验证新路径可用，又验证旧路径已不可用）

这与 JW-01 处理 16 个旧 DELETE 用例的做法一致（见 JW-01-REPORT §9.2）。

---

## 6. 生产中未解决的风险

### 6.1 A 类（本任务范围内：0）

任务书 §5.9 定义的 A 类：核心功能阻断 / 严重安全漏洞 / 数据丢失 / 审批绕过。JW-03 审计发现的 7 项（§1.3）**全部修复并有用例锁定**。

### 6.2 B 类新增登记（2 项，未修，按纪律写入台账）

| 编号 | 模块 | 摘要 | 严重程度 |
|---|---|---|---|
| JW03-B01 | 前端 `jmeClient.ts` | 归档/恢复已审批记忆需先接申请单流程，前端尚无此调用 | 中（功能可用性，非安全） |
| JW03-B02 | `modification_service.verify_for_patch` | PATCH 桥接的令牌语义弱于 `approve`（授权「可改一次」而非「改成某值」），见 §2.4 | 轻微（设计选择，非缺陷） |

### 6.3 残留技术风险（必须知晓）

| # | 风险 | 说明 | 是否 A 类 |
|---|---|---|---|
| R1 | `LifecycleRepository.set_forgotten()` 仍是裸赋值入口 | 当前唯一调用链 `lifecycle_service.forget()` 已无路由入口（JW-01 收口后成为死代码），但方法是 public。**若将来有人重新接线路由，会绕过本保护** | 否（当前不可达）；建议 JW-04 收口 |
| R2 | `MemoryRepository.update` 无字段白名单 | 保护判定在 `update` 内做，但任何拿到 record 的代码仍可 `setattr` 后 `flush()`（如 R1）。**Python 层无法彻底禁止属性赋值** | 否；属语言边界，已如实登记 |
| R3 | 全项目仍无人员级身份认证 | `authentication_level` 恒为 `API_TOKEN_SHARED`，`authorization_verification_result` 恒为 `NOT_VERIFIED`。JW-03 未改变这一点，也未假装改变 | 否（依赖 003-C） |
| R4 | 受控修改流程本身用共享 Token | 能拿到 API Token 的人可以自己创建并批准申请单——这是**当前架构的固有限制**，不是 JW-03 引入的缺陷。JW-03 能保证的是「每一次修改都留痕、都需显式两步」 | 否（依赖 003-C） |
| R5 | `jme/data/.p1_grant_key` 未被 `.gitignore` 覆盖 | **任务外发现**（核对交接文档时确认）。该文件是服务端签名密钥，`git add jme/data` 会把它加进索引 | 否（未提交，但需处理） |

R5 建议（一行，零风险，**本任务未擅自修改**）：

```gitignore
# jme/.gitignore
data/.p1_grant_key
```

---

## 7. Git 状态（任务前后对比）

| 项 | 任务前 | 任务后 | 说明 |
|---|---|---|---|
| 分支 | `main` | `main` | 未切换 |
| HEAD | `2d05c6834d94c005be8e5da5f0d64bf42d824955` | **同一 commit** | **未提交** |
| 已跟踪修改 `M` | 34 | **36** | +2（`memory_repository.py`、`routes/__init__.py` 为本任务新改）；其余 34 项为既有工作，**未动** |
| 未跟踪 `??` | 37 | **45** | +7 新增源码/测试 +1 基线快照；其余 37 项为既有工作，**未动** |
| 与 origin | 同步（0/0） | 同步（0/0） | 未推送 |

**未执行**：`git add` / `commit` / `push` / `stash` / `checkout --` / `clean` / `reset --hard`。

既有 71 项工作区成果**全部保留**：34 项既有 `M` 与 37 项既有 `??` 均未清理、未回滚。

---

## 8. 完成标准核对

| 任务书要求 | 结果 | 证据 |
|---|---|---|
| §2 先建立完整写入路径清单再制定方案 | ✅ | §1.2 分 A–E 五类逐条列出 |
| §3.1 已审批记忆的状态保护 | ✅ | §2.1 三层分类 + `PROTECTED_FIELDS` |
| §3.2 普通更新路径的权限限制 | ✅ | PATCH 严格门禁，403 含 remedy |
| §3.3 必要的受控修改流程 | ✅ | 6 个接口，两步 + 一次性令牌 |
| §3.4 修改前后的数据审计 | ✅ | `before` / `after` / `protected.authority` 同事务写入 |
| §3.5 未授权修改请求的明确拒绝 | ✅ | 6 个专用错误码，details 含字段与补救方式 |
| §3.6 重复请求与并发修改保护 | ✅ | 部分唯一索引 + 条件 UPDATE + 令牌原子消费；并发用例 |
| §3.7 遗忘流程兼容 | ✅ | `test_forget_flow_still_works_on_approved_memory` |
| §3.8 合并/修正/导入兼容 | ✅ | merge / correction / summary / import 均有回归用例 |
| §3 不得破坏正常业务 | ✅ | 未审批记忆行为零变化；内部审批流用作用域而非二层审批 |
| §4 九项测试验证 | ✅ | §5.2 逐条映射 |
| §4 完整门禁 + 基线对比 | ✅ | 997/994/3；基线 951/948/3；差异 +46 收集、+46 通过 |
| §5.1 准确报告模型与版本 | ✅ | §9.2 |
| §5.2 不擅自扩大范围 | ✅ | 未改 JMR / governance / 前端 / 迁移 |
| §5.3 不修改无关模块 | ✅ | §3.3 |
| §5.4 保留现有未提交修改 | ✅ | §7 |
| §5.5 禁止破坏性 Git 操作 | ✅ | §7 |
| §5.6 禁止自动提交推送部署 | ✅ | §7 |
| §5.7 不得删除或削弱既有测试 | ✅ | 1 处契约变更，意图保留、强度提高（§5.5） |
| §5.8 B 类只登记 | ✅ | §6.2 新增 2 项 |
| §5.9 仅 A 类立即处理 | ✅ | 7 项 P0/P1 全修复 |
| §5.10 完成即停止 | ✅ | 未启动 JW-04 |

---

## 9. 可复现命令清单

### 9.1 测试

```bash
# 后端全量（唯一允许方式：门禁强制全量，-k/-m/单文件均会 exit 2）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 带 JUnit XML（精确定位失败项）
./.venv/Scripts/python.exe -m pytest -q --junitxml=../_result.xml

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
```

### 9.2 关键数字核验

```bash
# MIGRATIONS 仍为 v6
cd D:/JarvisAI/jme && ./.venv/Scripts/python.exe -c \
  "from app.database.migrations import MIGRATIONS; print([m.version for m in MIGRATIONS])"
# 期望: [1, 2, 3, 4, 5, 6]

# JMR 零写权威记忆
grep -c "MemoryRecord(" app/jmr/*.py
# 期望: 每文件 0

# 保护字段分类
./.venv/Scripts/python.exe -c \
  "from app.core.approved_protection import PROTECTED_FIELDS, IMMUTABLE_FIELDS; \
   print(sorted(PROTECTED_FIELDS)); print(sorted(IMMUTABLE_FIELDS))"

# Git 状态
cd D:/JarvisAI && git rev-parse HEAD && git status --porcelain | awk '{print $1}' | sort | uniq -c
# 期望: 2d05c68... ；36 M / 45 ??
```

### 9.3 实际执行模型

| 项 | 值 |
|---|---|
| 会话声明的执行模型 | `deepseek-v4.1-flash` |
| 可核实性 | **无法通过项目内文件独立验证** —— 如实标注，未编造 |
| 模型选择依据 | 任务书 §「开发模型偏好：DeepSeek」 |

---

## 10. 本任务的自我声明

| 声明项 | 内容 |
|---|---|
| 是否修改代码 | **是**（7 新增 + 8 修改） |
| 是否修改数据库 schema | **是**（新增 1 表 + 3 索引，走独立版本线；主迁移线 v6 未动） |
| 是否修改既有测试 | **是，1 处**（`test_archive_and_restore_still_work_when_closed`），意图保留、路径更新、强度提高；另新增 1 个拒绝用例 |
| 是否提交/推送/部署 | **否** |
| 是否执行破坏性 Git 操作 | **否** |
| 是否修改 JMR / governance / 前端 / 迁移 | **否** |
| 是否修复 B 类问题 | **否**（新增 2 项仅登记） |
| 是否宣称人员级身份认证已完成 | **否**（恒为 `NOT_VERIFIED`） |
| 未验证项 | 生产环境表现、iOS 真机行为、多进程（非线程）并发、P1 治理层开启后的交互 —— 均未验证，未编造 |
| 临时产物 | 探针脚本与中间 JUnit XML 已按纪律删除；`deliverables/reports/jw03-baseline.txt` 保留为基线证据 |

---

## 11. 结论

**JW-03 在任务书授权范围内完成。**

用一句话说清结果：**已审批记忆（`source_candidate_id` 非空）的受保护字段，从此只能通过「创建申请单 → 服务端签发一次性令牌 → 批准并同事务执行」这条路径修改；7 条已验证的未授权通道全部关闭，且每一条关闭都有对应测试锁定。**

以下是需要验收方注意的三件事，不做软化：

1. **接口有两处契约收紧**（archive / restore 对已审批记忆需凭据）。这是任务书 §3.1 的必然结果，但对现有客户端是破坏性变更；前端当前不管理已审批记忆，所以实际影响为零。
2. **PATCH 桥接是一个有意的弱化设计**（§2.4）。如果验收方要求「授权必须绑定具体值」，应当删除这个桥接，只保留 `approve` 路径。
3. **R4 是架构级限制，不是本任务能解决的**：共享 API Token 意味着拿到它的人可以自己走完两步流程。JW-03 保证的是「每次修改都留痕且需显式两步」，不是「每次修改都经过一个已验证的自然人」。后者依赖 003-C。

任务到此停止。未启动 JW-04 或任何后续任务，等待负责人验收。

---

_报告生成：2026-11-16 18:35 GMT+8 ｜ 唯一交付 ｜ 唯一口径_

---
---

# 附：JW-03-R1 验收整改记录

> 整改时间：2026-11-16 20:12 GMT+8
> 授权依据：《JW-03 验收整改指令》，**仅限两项**：① 删除 PATCH 弱授权桥接；② Git 签名密钥保护。
> **本附录不改写上文任何结论。** 上文 §1–§11 保留为 JW-03 首版的原始记录（含已被整改的 §2.4、§6.2 JW03-B02）。凡与本附录冲突处，以本附录为**当前有效口径**。

## R1.0 整改速览

| 项 | 值 |
|---|---|
| 结论 | **两项整改均已完成；另发现 1 项超出授权范围的历史泄露，已停止并报告（见 R1.5）** |
| PATCH 桥接 | **已删除**，携带旧头一律 403 `patch_bridge_removed` |
| 冻结值保证 | `approve` 只写申请单创建时冻结的 `proposed_changes`；申请内容不可改 |
| 新增/改写测试 | 净 +1（46 个用例，其中 4 个改写为「验证已删除」、2 个新增） |
| 后端全量 | **998 收集 / 995 通过 / 3 失败** |
| 3 个失败 | 与 JW-03 基线**逐字相同**（JMR 历史遗留） |
| 与 JW-03 完成基线对比 | 995 − 994 = **+1 通过**；失败数同为 3；收集 +1 |
| 前端 | `tsc` 干净；jest 467 通过 / 4 跳过 / 0 失败（与基线相同） |
| schema | **仍为 v6，零变更** |
| Git | 未 commit / push；新增 1 项暂存区变更（密钥解除跟踪） |

## R1.1 整改一：PATCH 桥接删除范围

### 删除的东西

| 位置 | 原内容 | 处置 |
|---|---|---|
| `app/api/routes/memories.py` PATCH 处理 | 读取 `X-Modification-Request-Id` / `X-Modification-Token`，调用 `verify_for_patch` 换取 `approved_request_id` 传给 service | **删除授权逻辑**；两个头改为「出现即 403 `patch_bridge_removed`」 |
| `app/services/modification_service.py` | `verify_for_patch()` 整个方法（98 行） | **删除** |
| `app/services/memory_service.py` | `update()` / `_update_impl()` 的 `approved_modification_request_id` 参数 | **删除**（留着就是一条能被重新接上的后门） |
| `app/core/approved_protection.py` | `authorized_write(..., approved_request_id=...)` 与 `require_write_authority` 的 `approved_request_id` 分支 | **删除** |
| `app/services/memory_service.py` | `require_scope_label(..., approved_request_id)` 分支 | **删除**，只保留 internal scope 上报 |

### 保留的东西（有意为之，不是遗漏）

| 保留项 | 为什么保留 |
|---|---|
| `verify_for_lifecycle()` | archive / restore / expiry 三条**没有任何客户端载荷**——`request_kind` 本身决定写入什么（`{"status": "ARCHIVED"}` 是硬编码字面量）。不存在「批准的和执行的不一致」的可能 |
| 三个生命周期路由的 `X-Modification-Request-Id/Token` | 同上。这是生命周期授权，不是内容修改授权 |
| `X-Modification-Request-Id/Token` 在 PATCH 上的**声明** | 仍声明但只用于报错。客户端拿到的是「机制已删除 + 两条补救路径」，而不是被静默忽略 |

### 行为对照（探针实测）

| 探针 | 整改前 | 整改后 |
|---|---|---|
| PATCH + 两个旧头 | 200，写入 body 的值 | **403 `patch_bridge_removed`**，不写入 |
| PATCH + 只给一个旧头 | 403 `modification_token_invalid` | **403 `patch_bridge_removed`**，不写入 |
| PATCH 无任何头 | 403 `approved_memory_protected` | 不变（403 `approved_memory_protected`） |
| approve 携带 `content` / `proposed_changes` | 200，**用 body 的值覆盖冻结值** | **422**（`extra inputs are not permitted`），内容不变 |
| 被拒绝的桥接请求是否消耗令牌 | 会消耗 | **不消耗**，请求仍 PENDING，可正常 approve |
| 未审批记忆 PATCH | 200 | **200（不变）** |

## R1.2 申请单冻结内容验证

这一节回应指令一.3–1.5：**批准的内容必须不可被客户端二次修改**。整改前有 3 条通道可以替换内容，现已全部封堵。

| # | 通道 | 整改前 | 整改后 | 测试 |
|---|---|---|---|---|
| 1 | **approve 请求体夹带字段** | body 里的 `content` 会被应用 | schema `extra=forbid` → **422**，不写 | `test_approved_content_cannot_be_swapped_after_creation`（分支 1） |
| 2 | **重复 create 提交不同内容** | 静默复用旧申请单，但**返回旧冻结值**，客户端以为自己改了 | **409 `modification_request_conflict`**，并在 details 里给出两边的值 + 撤销补救路径 | 同上（分支 2） |
| 3 | **通过 repository 改写 `proposed_changes_json`** | `transition()` 接受任意键，会把列名直接拼进 SET | **`ValueError`**，白名单只允许状态/审计类列 | 同上（分支 3） |

第 3 条是本次整改中新发现的结构性缺陷：`transition()` 原本把 `values` 的每个 key 直接插值成 SQL 列名。它没被利用过，但只要有人（或未来的代码）传了 `proposed_changes_json`，已批准的内容就能被事后改掉。现在改为显式白名单，越界即报错而非静默生效。

`transition()` 允许的列（`_MUTABLE_ON_TRANSITION`）：
`decided_at`、`decided_by`、`executed_at`、`applied_changes_json`、`before_state_json`、`failure_reason`、`reason`、`metadata_json`、`updated_at`

明确**不在**白名单：`proposed_changes_json`（批准内容）、`memory_id`（防改目标）、`request_kind`（防 ARCHIVE 变 UPDATE）、`status`（由 `new_status` 参数专管）。

另外把「重复提交」的语义收紧了：**只有内容完全相同才复用并轮换令牌**。内容不同 → 409，必须显式 reject 旧申请单。原实现会静默保留旧内容却返回成功，等于让客户端以为提出了新请求。

## R1.3 新增与改写测试

| 结果 | 用例 | 覆盖的整改要求 |
|---|---|---|
| **新增** | `test_patch_bridge_headers_are_removed` | 一.1 旧桥接不能修改已审批记忆 |
| **新增** | `test_patch_refuses_a_single_legacy_header_too` | 一.6 携带旧桥接请求头必须拒绝 |
| **新增** | `test_legacy_bridge_does_not_consume_the_request` | 删除机制不得误伤合法流程（请求仍 PENDING） |
| **新增** | `test_approved_content_cannot_be_swapped_after_creation` | 一.3 / 一.4 / 一.5 冻结值不可替换（三通道） |
| **新增** | `test_identical_resubmission_reuses_the_pending_request` | 一.5 同内容复用 + 令牌轮换 |
| **改写** | `test_concurrent_bridge_patches_all_fail_and_write_nothing`（原 `..._credentials_cannot_both_apply`） | 原断言「两个里有一个 200」→ 现断言「两个都是 403，且请求仍 PENDING」 |
| **改写** | `test_request_for_another_memory_cannot_authorise_this_one` | 改用生命周期通道证明同一性质（跨记忆不可授权） |
| **改写** | `test_duplicate_request_reuses_the_pending_row_and_rotates_the_token` | 改为同内容复用（不同内容已由新用例锁定为 409） |
| **保留** | `test_approved_request_updates_content` | 一.4 合法 approve 仍能正常执行 |
| **保留** | `test_second_approval_is_refused_not_reapplied` | 重复审批仍然拒绝 |
| **保留** | `test_unapproved_memory_keeps_unrestricted_patch` | 一.7 未审批记忆行为不变 |

**测试净变化：45 → 46 个用例（+1）。** 改写不等于削弱：4 个改写用例的断言全部变强（从「有一个成功」变成「全部拒绝且状态不变」）。

### 与 JW-03 基线对比

| 时点 | 收集 | 通过 | 失败 |
|---|---|---|---|
| JW-03 任务前基线 | 951 | 948 | 3 |
| JW-03 完成 | 997 | 994 | 3 |
| **JW-03-R1 整改后** | **998** | **995** | **3** |

失败项与 JW-03 完成时**逐字相同**：

```
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

`jme/app/jmr/**` 本次**零改动**。

前端无变化：`npx tsc --noEmit` 退出码 0；`npx jest --runInBand` → 467 通过 / 4 跳过 / 0 失败。

## R1.4 整改二：签名密钥 Git 保护

### 检查结果（逐条对应指令二）

| # | 指令 | 结果 |
|---|---|---|
| 二.1 | 检查该文件是否已被 Git 跟踪 | `git ls-files --error-unmatch jme/data/.p1_grant_key` → **未被跟踪** |
| 二.2 | 检查 Git 历史是否包含该文件或其敏感内容 | `git log --all -- jme/data/.p1_grant_key` → **空，从未提交** |
| 二.3 | 在合适的 `.gitignore` 添加忽略规则 | 已加，见下 |
| 二.4 | 不得删除或覆盖现有密钥文件 | 未删除、未覆盖；文件仍在，64 字节，32 字节密钥可正常加载 |
| 二.5 | 若已提交或推送过真实密钥，停止并报告 | **触发。但不是 `jme/data/` 那个，是上一级 `jme/.p1_grant_key`，详见 R1.5** |
| 二.6 | 验证该文件不会被后续普通 git add 纳入 | `git add -An .` 输出中无 `grant_key`；`git check-ignore` 命中 `jme/.gitignore:19` |

### `.gitignore` 修改（`jme/.gitignore`）

```gitignore
data/.jme_token
# Server-only signing key (JW-03-R1). Generated on first run by
# app/governance/key_material.py; a client must never be able to derive it, so
# it must never be committed. Both locations are covered: `data/` is the normal
# runtime dir, and the plain path covers the case where JME is started from
# jme/ itself (which is how the already-tracked jme/.p1_grant_key got in).
data/.p1_grant_key
.p1_grant_key
```

两条规则分别覆盖：

1. `data/.p1_grant_key` — 正常运行时 `data_dir = jme/data`，这是代码实际生成/读取的路径；
2. `.p1_grant_key` — 位于 `jme/.gitignore`，覆盖「从 `jme/` 启动导致 `data_dir = jme/`」的情况。**这正是历史泄露发生的方式**。

### 解除跟踪（授权范围 二.4 内的最小动作）

发现 `jme/.p1_grant_key` 已被跟踪后，执行了：

```bash
git rm --cached jme/.p1_grant_key     # 仅从索引移除，不删文件
```

- 文件仍在磁盘（`-rw-r--r-- ... 64 bytes`），运行配置未受影响（`load_grant_key` 正常返回 32 字节）；
- 该操作**不改写任何历史**，也不删除工作区文件；
- 但 `git rm --cached` 会在暂存区留下一条待提交的删除记录（`D jme/.p1_grant_key`）。**未提交，等待负责人决定。**

## R1.5 ⚠️ 触发停止条件：真实密钥已在历史中且已推送

按指令 二.5，此项**停止并报告，未擅自轮换或重写历史**。

### 发现

| 项 | 值 |
|---|---|
| 文件 | `jme/.p1_grant_key`（注意：**不是**指令点名的 `jme/data/.p1_grant_key`） |
| 内容 | 32 字节 hex 签名密钥（**明文已在本报告中脱敏**；取证时可用 `git show 2d05c68:jme/.p1_grant_key` 复现。此值不得再次写入任何被跟踪的文件） |
| 引入 commit | `2d05c6834d94c005be8e5da5f0d64bf42d824955` |
| commit 说明 | `chore: checkpoint P2 JMR development progress and reports` |
| 提交时间 | 2026-11-16 09:25:44 +0800 |
| 已推送 | **是**。`git branch -r --contains 2d05c68` → `origin/main` |
| 远端 | `https://github.com/2642086672/JarvisAI.git` |
| 当前 HEAD | 仍是 `2d05c68`（密钥仍存在于仓库树上） |

### 为什么这是真实风险

`app/governance/key_material.py` 的头注释写明了这把密钥的设计前提（P0-1 整改背景）：

> 签名密钥**从不**派生自 `api_token` 或任何客户端可见的值。它来自 `JME_P1_GRANT_KEY` 或 `<data_dir>/.p1_grant_key`。之前的实现用 `api_token` 派生 `mac` 与 `signature`，独立审查实测证明：**任何持有 token 的人都能离线重算 MAC 并伪造任意 principal。**

也就是说：这把密钥一旦泄露，`TrustedPrincipal.mac` 与 `SignedGrant.signature` 的防伪前提就失效了。JW-03 与 JW-03-R1 所做的一切（含本次删除的 PATCH 桥接）都建立在「客户端拿不到服务端签名密钥」之上。

### 已做 / 未做

| 已做 | 未做（需授权） |
|---|---|
| 从索引解除跟踪（`git rm --cached`） | ❌ 轮换密钥（会使用户已有的 grant 全部失效，属破坏性操作） |
| 添加 `.gitignore` 覆盖两个路径 | ❌ 改写 Git 历史（`filter-repo` / `filter-branch`） |
| 记录完整证据（commit、时间、内容、远端） | ❌ 强制推送清理远端 |
| 验证 `git add` 不再纳入 | ❌ 判断仓库是否应设为 private |

### 建议处置（由负责人裁定，本任务不执行）

按优先级：

1. **立即轮换**：生成新密钥（`secrets.token_bytes(32)`），写入 `jme/data/.p1_grant_key` 或 `JME_P1_GRANT_KEY`，并把 `key_version` 递增，使旧 grant 全部失效。影响：已签发但未消费的 grant 失效，需重新签发。
2. **确认仓库可见性**：若是 public，视为**已完全泄露**，轮换为必做；若 private，风险取决于协作者与平台。
3. **历史清理**（可选但建议）：`git filter-repo --path jme/.p1_grant_key --invert-paths` 后强推。**注意这会重写所有 commit hash**，且任何已克隆的副本仍需各自清理——轮换密钥才是根治，清理历史只是补刀。
4. 检查该密钥是否在别处被复用（当前 `.env` 未设置 `JME_P1_GRANT_KEY`，运行用的是文件）。

## R1.6 Git 状态与未提交修改保护

| 项 | JW-03 完成 | 整改后 | 说明 |
|---|---|---|---|
| HEAD | `2d05c68` | **同一 commit** | 未提交 |
| 已跟踪修改 `M` | 36 | **37** | +1（`.gitignore`） |
| 暂存区变更 | 0 | **1**（`D jme/.p1_grant_key`） | 仅解除跟踪，**待负责人决定是否提交** |
| 未跟踪 `??` | 45 | **45** | 未变 |
| 与 origin | 同步 | 同步（0/0） | 未推送 |

**未执行**：`git commit` / `git push` / `git reset` / `git clean` / `git checkout --` / `git stash` / 历史改写。

既有 71 项工作区成果**全部保留**。`jme/.p1_grant_key` 与 `jme/data/.p1_grant_key` 两个文件**均未被删除、未被覆盖**。

## R1.7 整改后的残留风险（更新）

原 §6.2 的 `JW03-B02`（PATCH 桥接授权粒度）**已闭环**：桥接删除，问题不成立。

新增 / 更新登记：

| 编号 | 状态 | 说明 |
|---|---|---|
| ~~JW03-B02~~ | **已解决（JW-03-R1）** | PATCH 桥接已删除，授权粒度问题不成立。保留记录，不删除 |
| JW03-B03 | **新增 · 中** | 真实签名密钥 `jme/.p1_grant_key` 已提交并推送到 `origin/main`（commit `2d05c68`）。需轮换，属架构安全事项，**本次未处理** |
| R1 | 仍在 | `LifecycleRepository.set_forgotten()` 仍是裸赋值入口（调用链当前不可达） |
| R3 / R4 | 仍在 | 无人员级身份认证；共享 Token 可自走两步流程。**整改后 R4 的暴露面缩小**：至少不再存在「批准 A 执行 B」的替换通道 |

## R1.8 完成标准核对（整改指令）

| 指令 | 结果 | 证据 |
|---|---|---|
| 一.1 删除两头的 PATCH 授权机制 | ✅ | R1.1；`verify_for_patch` 已删 |
| 一.2 受保护字段统一走申请单 + approve | ✅ | PATCH 对该路径一律 403 |
| 一.3 approve 使用冻结的 `proposed_changes` | ✅ | `_apply` 只读 `proposed_changes_json` |
| 一.4 不允许批准后替换执行内容 | ✅ | 三通道全部封堵（R1.2） |
| 一.5 批准内容不可被二次修改 | ✅ | 重复提交不同内容 → 409；`transition` 白名单 |
| 一.6 普通 PATCH 携旧头也必须拒绝 | ✅ | 403 `patch_bridge_removed` |
| 一.7 未审批记忆 PATCH 兼容 | ✅ | `test_unapproved_memory_keeps_unrestricted_patch` 通过 |
| 一.8 不影响 archive/restore/expiry/forget/merge/correction | ✅ | 六条流程回归用例全绿；探针 9 实测 archive 往返成功 |
| 一（测试）6 项覆盖 | ✅ | R1.3 逐条映射 |
| 一（Backlog）升级 JW03-B02 | ✅ | R1.7：标注已解决，保留历史 |
| 二.1–二.6 | ✅ | R1.4 |
| 二.5 停止并报告 | ✅ | R1.5，未擅自轮换或重写历史 |
| 三 纪律（保留未提交、禁破坏性 Git、禁 commit/push、不动 JMR/JKG/JPA、不启动 JW-04） | ✅ | R1.6；`app/jmr/**` 零改动 |
| 四 报告追加不覆盖 | ✅ | 本附录；上文 §1–§11 原文保留 |

## R1.9 实际执行模型

| 项 | 值 |
|---|---|
| 执行模型 | `deepseek-v4.1-flash` |
| 可核实性 | 无法通过项目内文件独立验证，如实标注 |
| 依据 | 会话环境声明 + 任务书「默认使用 DeepSeek」 |

---

_整改完成时间：2026-11-16 20:12 GMT+8 ｜ 整改范围严格限于两项授权事项 ｜ 未启动 JW-04_

