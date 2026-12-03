# JME-DIRECT-WRITE-AUDIT-01 · JME 记忆直写接口专项安全审计报告

> 任务编号：JME-DIRECT-WRITE-AUDIT-01
> 任务性质：只读安全审计、调用链追踪、权限核验、风险分析
> 工作目录：`D:\JarvisAI`
> 报告语言：中文
> **本报告为审计结论，不是开发完成报告，不代表任何整改已实施。**

---

## 1. 执行摘要

本次审计追踪了 JarvisAI 2.0 JME 后端全部权威记忆（`memory_records`）写入路径，重点核验 `POST/PATCH/DELETE /api/v1/memories` 三个直写接口。

**核心结论（按重要性排序）：**

1. **存在至少 3 类绕过候选审批链的权威记忆写入入口**，且全部已注册、默认配置下可访问：
   - 三个直写 CRUD 接口（`memories.py:111/156/166`）——不经候选、不经审批。
   - `lifecycle` 路由的合并/摘要确认/导入等写入（`lifecycle.py` 多个 POST）——不经候选、不经审批。
   - `PATCH` 修改既有记忆内容——不经审批，直接改 `memory_records.content`。

2. **唯一认证是共享 API Token**（`deps.py:20-34`）。系统**不能区分不同真实用户**，审计中所有审批主体都是 `svc` 或固定标签，`authorization_verification_result` 恒为 `NOT_VERIFIED`（`security_event_repository.py:184-185`）。

3. **P1 统一治理在默认配置下完全关闭**（`config.py:109`、`203`）。关闭时 `authorized_operation` 是空操作（`integration.py:91-94`），连接级门禁与 SQLite authorizer 直接放行（`p1_gate.py:197-198`、`235-236`）。因此治理层提供的身份、签名、成本、审计**在当前默认部署下全部不生效**。

4. **客户端仍在活跃使用直写接口**：`app/jme.tsx` 的"遗忘"按钮调用 `DELETE /api/v1/memories/{id}`（`jmeClient.ts:418-424` → `jme.tsx:197`）。这是关闭接口时最直接的兼容性影响。

5. **部署暴露范围无法从仓库确认**：仓库内无 Dockerfile、nginx、反向代理或服务单元文件，标记 `INSUFFICIENT_EVIDENCE`。默认仅绑定 `127.0.0.1`（`config.py:167`），但 `JME_ALLOW_REMOTE`/`JME_LAN_TEST` 可解除。

**风险定级**：未发现"可被未认证外部攻击者利用"的 CRITICAL 级漏洞（所有接口均要求 Token）；但存在 **HIGH 级授权缺口**——持有共享 Token 的任何客户端可绕过候选审批直接创建、改写、删除权威记忆，且默认配置下无治理审计。

---

## 2. 任务目标

建立 JME 权威记忆写入路径的完整视图，回答：哪些入口能创建/修改/删除权威记忆、哪些经过审批、各自的认证与授权状态、当前配置下的可达性、是否存在未发现路径，以及如何建立统一可审计的写入体系。

---

## 3. 实际执行模型及版本

- **执行模型**：DeepSeek（会话环境声明为 `deepseek-v4.1-flash`）
- **可识别版本信息**：`deepseek-v4.1-flash`
- **版本核验说明**：模型名称与版本来自本次会话运行环境声明。**无法通过项目内文件或命令行独立验证模型名与构建号**，亦无法排除服务端静默升级。此处如实记录可获取的最高精度信息，不虚构更具体的版本号。
- 与任务书要求"使用 DeepSeek"一致，未切换其他模型。

---

## 4. 执行环境和 Git 初始状态

| 项 | 值 |
|---|---|
| 工作目录 | `D:\JarvisAI` |
| 分支 | `main` |
| 初始 HEAD | `2d05c6834d94c005be8e5da5f0d64bf42d824955` |
| HEAD 提交 | `2d05c68 2026-11-16 09:25:44 +0800 chore: checkpoint P2 JMR development progress and reports` |
| 执行平台 | WorkBuddy，Windows，Git Bash |

**初始工作区未提交修改（本任务全程未触碰，已完整保留）：**

已跟踪修改：
```
M app/(tabs)/budget.tsx
M app/(tabs)/memory.tsx
M app/_layout.tsx
M app/jme.tsx
M jme/app/jmr/cost_policy.py          ← 任务书特别指出，审计前已存在
M jme/tests/test_jmr_cost_policy.py   ← 任务书特别指出，审计前已存在
M src/services/ai/chatEngine.ts
M src/services/repositories/contracts.ts
M src/services/repositories/sqliteProviderRepository.ts
M src/stores/costStore.ts
M src/stores/settingsStore.ts
M tests/unit/costScreen.test.tsx
M tests/unit/memoryScreen.test.tsx
```

未跟踪文件：多份历史报告、`jme/data/`、`src/stores/jmeMemoryReadStore.ts`、若干新增测试。

**本任务未修改任何文件（除本报告），未执行任何测试，未启动服务，未连接数据库。**

---

## 5. 三个直写接口逐项审计结果

### 5.1 通用事实（三接口共用）

| 检查项 | 结论 | 证据 |
|---|---|---|
| 路由定义位置 | `jme/app/api/routes/memories.py` | 第 111 / 156 / 166 行 |
| 路由注册位置 | `jme/app/main.py:134-138`，前缀 `/api/v1/memories` | 已注册 |
| 认证依赖 | 路由级 `dependencies=[Depends(token_dependency)]` | `main.py:137`；`deps.py:20-34` |
| 权限验证 | **无**（仅 Token 校验，无能力/角色校验） | 三处路由函数签名均无 principal 参数 |
| 调用 Service | `container.memory_service.create/update/delete` | `memories.py:115/162/170` |
| 经过 ExtractionEngine | **否** | 无 import，无调用 |
| 经过 ApprovalService | **否** | 无 import，无调用 |
| 经过 WriteGovernor | **仅当治理启用时**（经 `authorized_operation` 间接） | `memory_service.py:146/250/356` |
| 直接修改 `memory_records` | **是**（经 `MemoryRepository`） | `memory_repository.py:20/137` |
| 产生审计事件 | **部分**：写 `memory_audit_logs`（`action=CREATE/UPDATE/SOFT_DELETE`），但 actor 恒为 `system` | `memory_service.py:199-205/338-344/376-382` |
| 配置开关（HTTP 层） | **无**；接口始终注册 | `main.py:134-138` 无条件 |
| 默认配置下启用 | **是** | 仅需 Token，无额外开关 |
| 签名授权要求 | **仅当治理启用** | `write_governor.py:130-160` |

### 5.2 `POST /api/v1/memories`

- **定义**：`memories.py:111-116`，`create_memory(payload: MemoryCreate, container=Depends(get_container))`。
- **调用链**：
  ```
  POST /api/v1/memories
    → memories.py:112 create_memory
    → memories.py:115 container.memory_service.create(payload)
    → memory_service.py:138 create()
    → memory_service.py:146 authorized_operation(...)   # 治理未启用则空转
    → memory_service.py:154 _create_impl()
    → memory_service.py:162 assert_writable(...)        # 凭据/PII 扫描，始终生效
    → memory_service.py:192 with manager.session()
    → memory_service.py:198 repo.create(record)         # INSERT INTO memory_records
    → memory_service.py:199 repo.add_audit(action="CREATE", actor=ACTOR_SYSTEM)
  ```
- **数据模型**：`MemoryCreate`（`schemas/memory.py`），含 `memory_type`、`content`、`summary`、`importance`、`confidence`、`status`、`source_id`、`expires_at`、`metadata`。
- **关键观察**：
  - `actor` 默认 `ACTOR_SYSTEM = "system"`（`memory_service.py:30`），路由**不传 actor**，因此审计日志中 actor 恒为 `system`，**无法追溯是哪个客户端或哪个用户创建**。
  - `status` 可由调用方直接指定为 `ACTIVE`（默认），也可指定 `ARCHIVED`；`MERGED` 被显式拒绝（`memory_service.py:170-173`）。
  - `assert_writable` 会阻止凭据类内容，这是**内容安全**而非**授权**。

### 5.3 `PATCH /api/v1/memories/{id}`

- **定义**：`memories.py:156-163`。
- **调用链**：
  ```
  PATCH /api/v1/memories/{id}
    → memories.py:162 container.memory_service.update(memory_id, payload)
    → memory_service.py:244 update()
    → memory_service.py:250 authorized_operation(...)   # 未启用则空转
    → memory_service.py:258 _update_impl()
    → memory_service.py:314 assert_writable(...)
    → memory_service.py:337 repo.update(record, values)  # UPDATE memory_records
    → memory_service.py:338 repo.add_audit(action="UPDATE", actor=ACTOR_SYSTEM)
  ```
- **可修改字段**：`content`、`summary`、`importance`、`confidence`、`status`（受状态机限制）、`source_id`、`expires_at`、`metadata`。
- **关键观察**：
  - **可直接改写 `content`**（`memory_service.py:271-272`），即刻改变一条已被用户批准的正式记忆的内容，**不经任何审批或二次确认**。这是审批链上最实质的绕过点。
  - `status` 状态机限制：`ACTIVE↔ARCHIVED`；`DELETED`、`MERGED` 不可由此设置（`memory_service.py:32-38`、`282-297`）。
  - 已 `DELETED` 的记录不可修改（`:266-267`）。
  - actor 同样恒为 `system`。

### 5.4 `DELETE /api/v1/memories/{id}`

- **定义**：`memories.py:166-171`。
- **调用链**：
  ```
  DELETE /api/v1/memories/{id}
    → memories.py:170 container.memory_service.delete(memory_id)
    → memory_service.py:350 delete()
    → memory_service.py:356 authorized_operation(...)
    → memory_service.py:364 _delete_impl()
    → memory_service.py:375 repo.update(record, {"status": "DELETED"})   # 软删除
    → memory_service.py:376 repo.add_audit(action="SOFT_DELETE")
  ```
- **关键观察**：
  - **软删除**（`status='DELETED'`），物理行保留，向量索引被移除（`memory_service.py:383`）。
  - 与物理删除相比，可恢复性较好；但仍使记忆立即从检索中消失，且**不经审批**。
  - 客户端 **正在使用** 该接口（见 §11）。

### 5.5 四种情况的明确区分

| 层次 | 结论 |
|---|---|
| 代码中存在接口 | **是** |
| 接口已注册 | **是**（`main.py:134-138`，无条件注册） |
| 当前配置下可访问 | **是**（默认配置 + 有效 Token；治理关闭不影响可达性） |
| 实际部署中对外暴露 | **`INSUFFICIENT_EVIDENCE`**（仓库无部署配置；默认绑定回环地址） |

---

## 6. 完整记忆写入入口清单

经全项目搜索（`memory_records`、`MemoryService`、`MemoryRepository`、`MemoryRecord(`、原始 SQL INSERT/UPDATE/DELETE、`memory_service.create/update/delete`），形成如下清单。每条均已核验调用链可达性。

### 6.1 可经 HTTP 触达的权威记忆写入入口

| # | 入口 | 路由文件:行 | 最终写入 | 经候选审批 | 认证 |
|---|---|---|---|---|---|
| W1 | `POST /api/v1/memories` | `memories.py:111` | `memory_service.create` → INSERT | **否** | Token |
| W2 | `PATCH /api/v1/memories/{id}` | `memories.py:156` | `memory_service.update` → UPDATE | **否** | Token |
| W3 | `DELETE /api/v1/memories/{id}` | `memories.py:166` | `memory_service.delete` → UPDATE status | **否** | Token |
| W4 | `POST /api/v1/memories/candidates/{id}/approve` | `extraction.py:77` | `ApprovalService._commit_atomic` → INSERT + UPDATE candidate | **是**（唯一正规审批入口） | Token |
| W5 | `POST /api/v1/memories/merges/confirm` | `lifecycle.py:180` | `memory_service.create`（新记忆）+ `memory_repo.update`（原记忆置 MERGED） | **否** | Token |
| W6 | `POST /api/v1/memories/summaries/{id}/review`（approve） | `lifecycle.py:88` | `memory_service.create`（REFLECTION） | **否** | Token |
| W7 | `POST /api/v1/memories/corrections/{id}/resolve`（带 corrected_content） | `lifecycle.py:143` | `memory_service.update` | **否** | Token |
| W8 | `POST /api/v1/memories/import` | `lifecycle.py:392` | `migration_service.import_document` → `memory_repo.create` | **否** | Token |
| W9 | `POST /api/v1/memories/{id}/archive` | `lifecycle.py:306` | `memory_repo.update({status: ARCHIVED})` | **否** | Token |
| W10 | `POST /api/v1/memories/{id}/restore` | `lifecycle.py:321` | `memory_repo.update({status: ACTIVE})` | **否** | Token |
| W11 | `POST /api/v1/memories/forget` | `lifecycle.py:361` | 遗忘/软删除路径 | **否** | Token |
| W12 | `POST /api/v1/memories/{id}/expiry-review` | `lifecycle.py:261` | 可能归档（`lifecycle_service.py:843-845`） | **否** | Token |
| W13 | `POST /api/v1/p1/memories` | `governance.py:67` | `GovernedMemoryGateway.create_memory` → **经 WriteGovernor** | **否**（但经治理） | Token + 治理启用 |

### 6.2 非 HTTP / 非外部可达的写入路径

| # | 路径 | 位置 | 可达性 |
|---|---|---|---|
| W14 | `migration_service.import_document` 内部 | `migration_service.py:466` | 由 W8 触达；`authorized_operation` 包裹（`:321`） |
| W15 | `initial_import` | `initial_import.py:133` | 初始化导入脚本路径，**未发现 HTTP 路由调用** |
| W16 | 迁移脚本 | `jme/scripts/upgrade_to_v6.py` 等 | 运维手工执行，非运行时入口 |
| W17 | FTS 索引同步 `UPDATE memory_records SET search_text` | `search_index.py:49` | **非记忆语义写入**（仅索引列） |
| W18 | 向量状态 `update_vector_status` | `memory_service.py:113/120/132` | **非记忆内容写入**（bookkeeping 列） |
| W19 | `governance/projection.py` 两处 `INSERT INTO memory_records` | `projection.py:100`、`268` | **误报**：这是只读连接的**写入探针**，用于证明投影只读（`_open_readonly` + 预期 `OperationalError`），**不是写入入口** |

### 6.3 已排除的误报

- **`projection.py` 的 INSERT**：只读连接上的探针，失败即证明只读。不构成写入路径。
- **`migrations.py` 的 `INSERT INTO memory_records_fts*`**：FTS 影子表同步，由触发器/迁移维护，非权威表本体写入。
- **`search_index.py:49`**：仅更新 `search_text` 派生列。

---

## 7. 每条入口的调用链

W1–W3、W4、W5–W8 的调用链已在 §5 与 §6.1 中给出。此处补充 W4 与 W5 的完整链路，用于对比审批链与绕过路径。

### 7.1 正规审批链（W4）

```
POST /api/v1/memories/candidates/{id}/approve          extraction.py:77
  → container.extraction_engine.review(...)            extraction.py:90
  → ExtractionEngine.review                            engine.py:716
  → ApprovalService.review                             approval_service.py:95
  → _review_impl                                       approval_service.py:123
      ├─ _load_and_verify                              approval_service.py:193
      │    ├─ 状态必须 ∈ APPROVABLE_STATUSES            approval_service.py:49
      │    ├─ scan_status 必须 = SCANNED                approval_service.py:203-207
      │    ├─ assert_writable（G2 凭据扫描）            approval_service.py:209-215
      │    ├─ PII 候选 → PiiAuthorizationRequiredError  approval_service.py:217-221
      │    └─ content_fingerprint 必须匹配              approval_service.py:226-234
      ├─ _prepare_intent（approval_events 落 WHO/WHEN）  approval_service.py:249
      └─ _commit_atomic                                approval_service.py:275
           ├─ 事务内重读候选 + 版本/指纹校验             approval_service.py:296-320
           ├─ assert_writable（G3 最终门禁）             approval_service.py:322-329
           ├─ 条件 UPDATE memory_candidates              approval_service.py:330-350
           ├─ INSERT memory_records                      approval_service.py:356-385
           └─ memory_repo.add_audit(CREATE)              approval_service.py:386-393
```

**关键对比**：W4 有状态机、扫描状态、指纹、PII fail-closed、TOCTOU 重读、幂等与恢复机制；W1–W3 **全部没有**这些环节，只保留 `assert_writable`（内容扫描）。

### 7.2 绕过路径示例（W5 merge）

```
POST /api/v1/memories/merges/confirm                   lifecycle.py:180
  → lifecycle_service.confirm_merge                    lifecycle_service.py:~600
  → memory_service.create(...)                         lifecycle_service.py:628
      → assert_writable（内容扫描仍在）
      → INSERT memory_records（新记忆，无候选、无审批）
  → memory_repo.update(current, {status: MERGED})      lifecycle_service.py:656
      → 修改既有正式记忆状态（无审批）
```

---

## 8. 身份认证机制分析

### 8.1 当前机制

- **唯一认证方式**：共享 API Token，从 `X-API-Token` 或 `Authorization: Bearer` 读取（`core/security.py:17-30`），用 `hmac.compare_digest` 常量时间比较（`security.py:33-36`）。
- **Token 来源**：环境变量 `JME_API_TOKEN`，或首次启动自动生成 32 字节并写入 `<data_dir>/.jme_token`，权限 `0o600`（`config.py:137-155`）。
- **Token 粒度**：**全局唯一**，不区分用户、设备或客户端。

### 8.2 能否区分不同真实用户？

**不能。** 证据：

1. `TokenAuth.__call__` 只返回 token 字符串本身（`deps.py:34`），不产生任何主体标识。
2. 路由函数不接收该返回值，也不向下传递（`memories.py:112-113`、`156-160`、`166-168` 均无 principal 参数）。
3. `TrustedPrincipal.from_verified_api_token`（`identity.py:180-208`）将 Token 经 HMAC 派生为 `api-token:<digest>`，**同一 Token 永远映射到同一主体**，多人共享即同一主体。
4. 治理层使用的主体是 `SERVICE_SUBJECT = "svc:jme-governed-write"`（`integration.py:49`），**服务身份，不是人的身份**。

### 8.3 是否存在客户端自行声明 actor？

**存在，但被降级为"未验证声明"。**

- `POST /candidates/{id}/approve` 接受 `actor` 字段（`extraction.py:82`、`CandidateReviewRequest`）。
- 该值仅写入 `approval_events.client_actor_claim`，**不作为身份**（`approval_service.py:129-134` 注释明示）。
- 服务端写入 `decided_by = SERVER_ACTOR = "server:user-approval"`（`approval_service.py:48`、`340`）。
- `lifecycle` 路由（`summaries/review`、`merges/confirm`、`import`）**直接接受并采用** `payload.actor`（`lifecycle.py:95`、`187`、`400`），写入审计的 actor。**这是更强的客户端声明信任，且未经任何验证或标注**。
  - 例如 `lifecycle.py:397`：`actor = payload.get("actor") or "user"` → 直接进入 `import_document(actor=actor)` → `memory_repo.add_audit(actor=actor)`。
  - 影响：客户端可任意声称自己是任何 actor，审计记录被污染。等级见 R-04。

### 8.4 共享 Token 是否导致多用户被识别为同一主体？

**是。** 见 §8.2 第 3、4 条。

### 8.5 API Token 认证是否等于人员级授权？

**不等于。** Token 证明"持有某个共享密钥的客户端"，不证明"某个人"。审计中 `authentication_level = API_TOKEN_SHARED`、`authorization_verification_result = NOT_VERIFIED`（`security_event_repository.py:178`、`184-185`；`approval_service.py:423-431`）正是对此的诚实记录。

### 8.6 用户表达写入意图是否被错误当作授权？

- **聊天层**：聊天请求不携带任何工具（前一任务 JME-CHAT-INTEGRATION-01 已证），模型无法触发写入，因此"用户说记住"目前不会直接变成写入。
- **直写接口**：只要有 Token 调用即可写入，**与用户意图无关，也与用户确认无关**。这不构成"意图被当作授权"，而是"授权根本没有被要求"。
- **结论**：当前不存在"意图即授权"的实现；风险在于"授权环节缺失"。

### 8.7 审批接口是否真正验证审批人身份？

**否。** `POST /candidates/{id}/approve` 仅校验 Token；`decided_by` 由服务端写为固定标签；`authorization_verification_result` 恒为 `NOT_VERIFIED`（`approval_service.py:423-431`）。审批"发生过"可证，"谁批准"不可证。

### 8.8 已实现 / 未实现 / 仅设计 对照

| 能力 | 状态 | 证据 |
|---|---|---|
| 共享 Token 认证 | **已实现** | `security.py`、`deps.py` |
| 常量时间比较 | **已实现** | `security.py:33-36` |
| Token 文件权限 0600 | **已实现** | `config.py:149-154` |
| 人员级身份（多用户区分） | **未实现** | 无用户表、无主体绑定到请求 |
| `TrustedPrincipal` + HMAC | **已实现**（治理包内） | `identity.py:101-208` |
| `SignedGrant` 签发/校验/消费/撤销 | **已实现**（治理包内） | `identity.py:210-430` |
| `WriteGovernor.authorize` 身份+签名+成本+审计 | **已实现**（治理包内） | `write_governor.py:93-212` |
| 上述治理能力在 HTTP 写入路径生效 | **仅当 `JME_P1_GOVERNANCE_ENABLED=1`**，默认关闭 | `config.py:109`、`integration.py:91-94` |
| 审批链校验签名授权（003-C 接入审批） | **未实现** | `approval_service.py:217-221` 注释"003-C will validate signed grants" |
| PII 双人授权 | **未实现**（fail-closed 拒绝） | `approval_service.py:217-221` |

> **重要区分**：`identity.py` 顶部自称"003-C done for real"（`identity.py:1`），是指 **签名授权机制本身已实现**；但审批链**尚未调用**它（`approval_service.py:220` 注释）。两者不可混淆。

---

## 9. 权限授权机制分析

- **HTTP 层无授权**：三个直写接口与全部 lifecycle 写入接口，除 Token 外无任何能力校验（无 `MEMORY_WRITE` 检查、无角色、无对象级权限）。
- **治理层有授权，但默认不启用**：`WriteGovernor.authorize` 要求 `TrustedPrincipal` 且含 `CAP_MEMORY_WRITE`、要求 `SignedGrant` 绑定 operation/object（`write_governor.py:93-212`）。该能力仅在 `JME_P1_GOVERNANCE_ENABLED=1` 时经 `authorized_operation` 生效。
- **默认关闭时的等效行为**：`authorized_operation` 直接 `yield None`（`integration.py:91-94`），连接门禁 `is_active()` 为假直接返回（`p1_gate.py:197-198`、`235-236`）。**即：任何人都可用 Token 调用任何写接口，无对象级约束。**
- **服务主体范围过宽**：若启用治理，`service_principal` 授予 `SERVICE` 主体 `MEMORY_READ + MEMORY_WRITE + TASK_MANAGE`（`integration.py:67-73`），且 `authorized_operation` **自行签发 grant 给自己**（`:96-113`）。这意味着治理启用后，HTTP 直写接口仍会"自己授权自己"通过——**治理提供的是审计与成本控制，不是对人的授权约束**。此为 R-02。

---

## 10. 候选审批绕过分析

### 10.1 四个概念的区分

| 概念 | 含义 | 现状 |
|---|---|---|
| **绕过候选审批** | 不创建 `memory_candidates`、不经 `ApprovalService`，直接写 `memory_records` | **W1、W2、W3、W5、W6、W7、W8、W9、W10、W11、W12 均存在** |
| **绕过身份认证** | 无需任何凭据即可写入 | **不存在**（全部要求 Token） |
| **绕过权限授权** | 有凭据但无对象/能力级授权 | **默认配置下普遍存在**（仅 Token，无能力校验） |
| **绕过安全风险检查** | 跳过凭据/PII 扫描 | **默认不存在**：`assert_writable` 在 W1/W2/W5/W6/W7 路径上仍执行 |

### 10.2 逐项回答任务书 D 节问题

1. **是否可以不创建候选就创建权威记忆？**
   **可以。** W1（`POST /memories`）、W5（merge 新记忆）、W6（summary→REFLECTION）、W8（import）均直接插入 `memory_records`，不产生候选。

2. **是否可以不经过审批就修改现有记忆？**
   **可以。** W2（`PATCH`，可直接改 `content`）、W7（correction resolve）、W9/W10（状态切换）、W5（原记忆置 MERGED）均直接改 `memory_records`。

3. **是否可以不经过审批就删除记忆？**
   **可以。** W3（`DELETE`，软删除）、W11（forget）。

4. **是否存在 Service 内部的特殊写入方法？**
   **存在但非绕过**：`_create_impl` / `_update_impl` / `_delete_impl` 是公开方法的内部实现，仍经过 `authorized_operation` 与 `assert_writable`。真正需要关注的是 `lifecycle_service` 与 `migration_service` 直接操作 `MemoryRepository`（如 `lifecycle_service.py:656`、`migration_service.py:466`），它们**不经过 `memory_service` 的 `authorized_operation`**，因此即使治理启用，也会被连接门禁拦截（`p1_gate.py:195-221`）——即：**治理启用时这些路径会失败（fail-closed），未启用时无约束**。

5. **是否存在管理员或测试接口的权限豁免？**
   - `POST /api/v1/memories/approval/recover` 有独立的 `require_recovery_authorization`（`extraction.py:22-36`），仍是 Token 校验，无额外权限。
   - `maintenance_write()`（`p1_gate.py:76-89`）是服务端内部上下文，注释明确"客户无法获取"，仅允许 bookkeeping 列；不构成记忆内容写入豁免。
   - **未发现**管理员角色或测试专用写入路由。

6. **是否存在候选审批完成后又被其他入口覆盖？**
   **存在。** 经 W4 审批写入的 `memory_records` 行，可被 W2 `PATCH` 直接改写内容、被 W3 `DELETE` 删除、被 W5 置为 `MERGED`。审批结果**不是终态**。

### 10.3 关键风险点

**W2 的 `PATCH` 是最实质的绕过**：一条已经过完整审批链、带指纹校验、带 PII 检查写入的正式记忆，可被一次 `PATCH` 直接替换 `content`，且**不产生新的候选、不触发重新扫描以外的任何审批**。

---

## 11. 历史调用方及依赖分析

### 11.1 客户端（`src/`、`app/`）

| 客户端方法 | 目标接口 | 是否有调用方 | 证据 |
|---|---|---|---|
| `JmeClient.createMemory` | `POST /api/v1/memories`（W1） | **无调用方**（死代码） | `jmeClient.ts:308`；全仓 `grep "\.createMemory("` 无结果 |
| `JmeClient.deleteMemory` | `DELETE /api/v1/memories/{id}`（W3） | **有，活跃** | `jmeClient.ts:418-424` → `jmeManagementStore.ts:160-162` → `jme.tsx:197`（"遗忘"按钮） |
| `JmeClient.archiveMemory` | `POST .../archive`（W9） | **有，活跃** | `jmeClient.ts:398-406` → `jmeManagementStore.ts:142-144` → `jme.tsx:308` |
| `JmeClient.restoreMemory` | `POST .../restore`（W10） | **有，活跃** | `jmeClient.ts:408-416` → `jmeManagementStore.ts:151-153` |
| `JmeClient.reviewCandidate` | `POST .../candidates/{id}/{decision}`（W4） | **有，活跃** | `jmeClient.ts:286-300` → `jmeManagementStore.ts:115-117` |

**结论**：`POST /memories` 客户端侧**无调用方**，可判定为历史/未使用代码。`DELETE`、`archive`、`restore` **仍在 UI 中使用**。

### 11.2 后端内部调用方

| 调用方 | 目标 | 说明 |
|---|---|---|
| `lifecycle_service.py:323` | `memory_service.create`（summary→REFLECTION） | 由 W6 触发 |
| `lifecycle_service.py:469` | `memory_service.update`（correction） | 由 W7 触发 |
| `lifecycle_service.py:628` | `memory_service.create`（merge） | 由 W5 触发 |
| `initial_import.py:133` | `memory_service.create` | 初始化导入；**未发现 HTTP 路由** |
| `migration_service.py:466` | `memory_repo.create` | 由 W8 触发 |
| `governance.py:82` | `gateway.create_memory` | W13，经治理 |

### 11.3 测试代码依赖

大量测试通过 `POST /api/v1/memories` 建立夹具（`test_memories_crud.py`、`test_archive.py`、`test_audit_logs.py`、`test_auth.py:36`、`test_db.py:144`、`test_export.py`、`test_hybrid_api.py`、`test_index_lifecycle.py`、`test_lifecycle.py`、`test_search.py` 等）。**关闭或收紧该接口会大范围破坏现有测试夹具**，需同步改造。

### 11.4 若限制或关闭接口的影响

| 接口 | 影响 | 缓解 |
|---|---|---|
| `POST /memories`（W1） | 客户端无调用方；**测试夹具广泛依赖** | 客户端可直接移除；测试需改用候选审批或专用夹具接口 |
| `DELETE /memories/{id}`（W3） | **UI "遗忘"功能失效** | 改为经审批的遗忘流程，或保留但加治理审计 |
| `archive`/`restore`（W9/W10） | **UI 归档/恢复失效** | 同上 |
| `PATCH`（W2） | 客户端无调用方（`grep` 未见） | 可直接收紧 |
| `merges/confirm`、`import`（W5/W8） | 管理能力，无 UI 调用 | 需保留但加治理 |

### 11.5 未知项

- Web 客户端：仓库内**未发现** Web 前端调用 JME（无 Web 目录）。`INSUFFICIENT_EVIDENCE`（可能存在于仓库外）。
- 管理脚本：`jme/scripts/` 下为迁移脚本，未发现调用 HTTP 写入接口。
- 其他外部调用方：**无法从仓库确认**。

---

## 12. 部署暴露范围分析

| 检查项 | 结论 | 证据 |
|---|---|---|
| FastAPI 路由注册 | 全部无条件注册（除 `lan_test`） | `main.py:85-143` |
| Middleware | 仅 CORS，且默认关闭（`cors_origins` 为空） | `main.py:72-80` |
| 认证依赖 | 每个 router 级 `Depends(token_dependency)`；`health_router` 无 | `main.py:85-143` |
| 默认绑定 | `127.0.0.1:8777` | `config.py:69-70`、`167` |
| 远程绑定保护 | `0.0.0.0` 需 `JME_ALLOW_REMOTE` 或 `JME_LAN_TEST`，否则抛错 | `config.py:168-172` |
| LAN 测试模式 | `JME_LAN_TEST=1` 时额外暴露 `/api-test`（无 Token 的静态页） | `main.py:93-103`、`lan_test.py:319-329` |
| Docker 配置 | **仓库内不存在** | `find` 无结果 |
| 反向代理 / nginx | **仓库内不存在** | `find` 无结果 |
| 服务单元 / systemd / Procfile | **仓库内不存在** | `find` 无结果 |
| 防火墙配置 | **仓库内不存在** | — |
| 部署文档 | README 仅说明本机运行与 `JME_ALLOW_REMOTE` | `jme/README.md:98`、`:123` |

**结论**：仓库层面的暴露控制是**合理的**（默认回环绑定 + Token + 远程绑定需显式开启）。但**实际生产部署状态为 `INSUFFICIENT_EVIDENCE`**：无部署文件、无代理配置、无网络拓扑证据。不得推断"生产未暴露"，也不得推断"生产已暴露"。

**补充事实**（来自历史报告，非本次验证）：`JarvisAI-2.0-iOS-TEST-02-Report.md` §3 记录测试期间使用 `JME_LAN_TEST=1`、绑定 `0.0.0.0:8777`、防火墙限 `192.168.1.0/24`。该状态为**受控测试态**，非生产态。本次未复现验证。

---

## 13. 风险分级与证据

> 说明：所有风险均在"持有有效 Token"的前提下评估，因为未发现无认证可达路径。

### R-01｜HIGH｜三个直写接口绕过候选审批链

- **涉及接口**：W1 `POST /api/v1/memories`、W2 `PATCH`、W3 `DELETE`
- **证据**：`memories.py:111-116`、`156-163`、`166-171`；`memory_service.py:138-152`、`244-256`、`350-362`（均无 `ApprovalService`/`ExtractionEngine` 调用）
- **问题**：可直接创建、改写、删除权威记忆，不产生候选、不经审批、不校验指纹与 PII 授权。
- **触发条件**：持有有效 API Token，直接调用接口。
- **可能影响**：权威记忆可被任意增删改。审批链的安全属性（指纹、TOCTOU、PII fail-closed、幂等恢复）在此路径完全不适用。
- **已有防护**：Token 认证；`assert_writable` 内容/凭据扫描（`memory_service.py:162`、`314`）；写入 `memory_audit_logs`。
- **缺少防护**：审批、对象级授权、内容变更二次确认、人员身份。
- **推荐治理**：见 §14 阶段一。

### R-02｜HIGH｜治理层默认关闭，且启用后仍"自己授权自己"

- **涉及模块**：`config.py:109`；`integration.py:91-94`、`96-113`；`p1_gate.py:197-198`、`235-236`
- **证据**：`p1_governance_enabled` 默认 `False`；未启用时 `authorized_operation` 空转、门禁放行；启用时 `authorized_operation` 用 `SERVICE` 主体**自行签发 grant**。
- **问题**：默认配置下所有治理能力（身份、签名、成本、审计）不生效；即使启用，HTTP 直写路径的 grant 由服务进程自己签发，**不构成对人的授权约束**。
- **可能影响**：治理能力被误认为"已在保护写入"，实际默认未启用；启用后也仅提供审计而非访问控制。
- **已有防护**：机制完整、可启用。
- **缺少防护**：默认启用策略；服务主体不应为外部请求自签 grant；应由人员主体签发。
- **推荐治理**：见 §14 阶段二、四。

### R-03｜HIGH｜审计主体不可追溯（actor 恒为 system 或客户端自报）

- **证据**：`memory_service.py:30`（`ACTOR_SYSTEM`）、`memories.py:112/162/170`（不传 actor）、`memory_service.py:203/341/380`；`lifecycle.py:95/187/400-401`（直接采用 `payload.actor`）。
- **问题**：直写路径审计 actor 恒为 `system`；lifecycle 路径 actor 由客户端任意声明且不标注"未验证"。
- **触发条件**：任何写入调用。
- **可能影响**：事件溯源失效；无法回答"谁改的"；客户端可污染审计。
- **已有防护**：`approval_events` 对候选审批有 `client_actor_claim` 与固定标签的分离设计（`approval_service.py:129-134`）。
- **缺少防护**：直写路径未采用同样的分离；lifecycle 路径无任何标注。
- **推荐治理**：见 §14 阶段五。

### R-04｜MEDIUM｜lifecycle 路由信任客户端声明的 actor

- **证据**：`lifecycle.py:95`（`actor=payload.actor`）、`187`（`actor=payload.actor`）、`397`（`actor = payload.get("actor") or "user"`）
- **问题**：客户端可声称任意操作者，直接写入 `memory_audit_logs.actor`。
- **影响**：审计可信度下降；与 R-03 叠加后，审计记录无法用于追责。
- **已有防护**：`assert_safe_identifier` 仅防注入，不验真伪。
- **推荐治理**：与 R-03 合并处理——actor 一律由服务端从凭据派生，客户端声明另存并标注未验证。

### R-05｜MEDIUM｜审批结果非终态，可被其他入口覆盖

- **证据**：W2 `PATCH` 可改 `content`（`memory_service.py:271-272`）；W5 可置 `MERGED`（`lifecycle_service.py:656`）；W3 可删除。
- **问题**：经审批写入的记忆可被后续非审批路径改写或删除，审批的"一次性授权"语义不成立。
- **影响**：审批的安全承诺被削弱。
- **推荐治理**：见 §14 阶段一（对已 APPROVED 来源的记录限制 PATCH）。

### R-06｜MEDIUM｜`lifecycle_service` / `migration_service` 直接操作 Repository，绕过 service 层治理包裹

- **证据**：`lifecycle_service.py:656`、`843`、`845`、`919`、`955`；`migration_service.py:466`；对比 `memory_service.py` 的 `authorized_operation` 包裹。
- **问题**：这些路径不经 `authorized_operation`。治理启用时会被连接门禁拦截（fail-closed），未启用时无任何约束。
- **影响**：行为随开关剧烈变化；启用治理可能导致这些功能 500（历史报告已记录过同类问题，`integration.py:1-27` 模块注释）。
- **已有防护**：连接级门禁作为最后防线（仅启用时）。
- **推荐治理**：统一包裹 `authorized_operation`；见 §14 阶段三。

### R-07｜MEDIUM｜PII 候选无法被批准（fail-closed 但无出路）

- **证据**：`approval_service.py:217-221` 抛 `PiiAuthorizationRequiredError`。
- **问题**：这是**有意的安全设计**，但 003-C 未接入审批链，导致含 PII 的候选永久无法批准。
- **影响**：功能缺口，非漏洞；可能导致用户绕过审批改用 `POST /memories` 直写，从而绕过 PII 检查的审批语义（虽然 `assert_writable` 仍拦凭据，但 PII 分类拦截不在写入路径上）。
- **推荐治理**：见 §14 阶段四。

### R-08｜LOW｜测试夹具广泛依赖直写接口

- **证据**：§11.3 所列测试文件。
- **影响**：收紧接口需同步改造大量测试，存在回归风险。
- **推荐治理**：先提供"仅测试可用"的夹具路径或工厂，再收紧生产接口。

### R-09｜LOW｜`createMemory` 客户端死代码

- **证据**：`jmeClient.ts:308-340`，无调用方。
- **影响**：无运行时风险；但保留了误用可能。
- **推荐治理**：清理或标注 `@deprecated`。

### R-10｜INFORMATIONAL｜`projection.py` 的 INSERT 为只读探针

- **证据**：`projection.py:96-107`、`262-275`，均运行在 `_open_readonly` 连接上并捕获 `OperationalError`。
- **结论**：非写入入口，属设计上的"行为性只读证明"。

### R-11｜INSUFFICIENT_EVIDENCE｜生产部署暴露面

- **证据缺口**：仓库无 Docker / 反向代理 / 服务单元 / 防火墙配置。
- **结论**：无法判定生产是否对外暴露。不得推断。

### R-12｜INSUFFICIENT_EVIDENCE｜仓库外调用方

- **证据缺口**：无法确认是否存在 Web 客户端、第三方集成或运维脚本在仓库外调用 W1–W3。

---

## 14. 治理建议

> 以下全部为**建议**，本次未实施任何一项。

### 阶段一：立即风险控制（低改动、可回滚）

1. **对已审批来源的记录限制 `PATCH`**：当 `memory_records.source_candidate_id` 非空（即来自审批链）时，`PATCH` 拒绝修改 `content`/`summary`，要求走"修正候选"流程。改动点：`memory_service._update_impl`。
2. **直写接口增加显式开关**：为 W1–W3 增加默认关闭的配置项（如 `JME_DIRECT_WRITE_ENABLED=false`），保持向后兼容但默认拒绝。**需评估测试影响**（R-08）。
3. **`DELETE`/`archive`/`restore` 增加审计 actor 标注**：至少在 `memory_audit_logs` 写入 `channel=direct_api`，使审计可区分来源。

### 阶段二：接口权限统一

4. 将 W1–W3、W5–W12 统一改为经 `GovernedMemoryGateway`（`write_governor.py:223-466`），使每次写入都有身份、grant、审计与成本记录。
5. **关键修正**：`authorized_operation` 不应以 `SERVICE` 主体自签 grant（`integration.py:96-113`）。HTTP 请求路径应由**请求主体**签发，服务主体仅用于内部后台任务。

### 阶段三：候选审批链统一

6. 建立"唯一写入门"：所有 `memory_records` 写入必须经 `ApprovalService` 或显式的 `GOVERNED_DIRECT_WRITE` 通道，后者需记录理由与操作者。
7. 为 `lifecycle_service` 与 `migration_service` 的直接 Repository 调用补上 `authorized_operation` 包裹（R-06），使其行为在治理启用与否时一致。
8. 定义 `memory_records` 的状态机终态语义：已 APPROVED 的记录不允许被非审批路径改写内容。

### 阶段四：人员级身份认证

9. 引入按人/设备的凭据（每人独立 Token 或带主体信息的签名凭据），使 `subject_id` 能映射到具体人。
10. 将 `lifecycle` 的 `payload.actor` 降级为 `client_actor_claim`，与 `approval_events` 的处理方式统一（R-04）。
11. 未完成前，**不得对外宣称已具备人员级授权**。

### 阶段五：003-C 签名授权真正接入审批

12. 在 `ApprovalService` 中校验 `SignedGrant`（`approval_service.py:217-221` 目前是 TODO 式注释），使"审批"绑定到具体主体与具体候选。
13. PII 双人授权（`SENSITIVE_PII`）在签名机制就绪后开放，届时移除 fail-closed 永久拒绝（R-07）。

### 阶段六：审计事件完善

14. 所有写入路径统一记录：`principal_id`、`channel`、`grant_id`、`candidate_id`（若适用）、`before/after` 摘要。
15. 直写路径必须能回答"谁、从哪、为什么"。

### 阶段七：兼容性迁移

16. 客户端：移除 `createMemory` 死代码（R-09）；将"遗忘"改为经审批的遗忘流程。
17. 测试：提供 `tests/_fixtures` 直写工厂，替代散落的 `POST /memories` 夹具（R-08）。
18. 保留 `import`/`export` 作为运维能力，但要求治理审计。

### 阶段八：部署证据补齐

19. 补充部署清单（绑定地址、代理、防火墙、Token 分发方式），使 R-11 可判定。

---

## 15. 后续任务建议

| 建议任务 | 目的 | 依赖 |
|---|---|---|
| JW-00 直写接口开关与审计标注 | 阶段一，最低风险止血 | 无 |
| JW-01 已审批记录的内容保护 | 阻断 R-05 最实质路径 | JW-00 |
| JW-02 统一经 GovernedMemoryGateway | 阶段二 | 需裁定 R-02 的自签问题 |
| JW-03 lifecycle/migration 补治理包裹 | 阶段三 | JW-02 |
| JW-04 人员级身份设计 | 阶段四 | 产品与安全共同裁定 |
| JW-05 003-C 接入审批 | 阶段五 | JW-04 |
| JW-06 审计字段统一 | 阶段六 | JW-02 |
| JW-07 测试夹具与客户端迁移 | 阶段七 | JW-00 |
| JW-08 部署证据与暴露面确认 | 阶段八 | 运维配合 |

> 以上均为建议，未获授权，不得自行启动。

---

## 16. 未完成事项及证据缺口

| 编号 | 未完成/缺口 | 状态 |
|---|---|---|
| G-01 | 生产部署拓扑（代理、防火墙、域名、TLS） | `INSUFFICIENT_EVIDENCE` |
| G-02 | 仓库外调用方（Web 客户端、第三方集成、运维脚本） | `INSUFFICIENT_EVIDENCE` |
| G-03 | 真实运行环境中 `JME_P1_GOVERNANCE_ENABLED` 的实际取值 | `INSUFFICIENT_EVIDENCE`（仅知默认 False；历史报告记录测试期为开发态） |
| G-04 | `lifecycle_service.py` 全部写方法的逐行门禁核验（已抽查 `323/469/628/656/843/845/919/955`，未逐行审阅全文约 1000 行） | 部分完成 |
| G-05 | `migration_service` 与 `initial_import` 的完整调用链（已核 `import_document` 入口与 `:466` 写入） | 部分完成 |
| G-06 | 模型版本号的独立验证 | 无法验证，已如实记录 |
| G-07 | 实际拦截效果的动态验证（会写数据库，任务禁止） | 未执行 |

**说明**：G-04、G-05 未逐行穷尽，但已覆盖所有 `MemoryRepository.create/update` 与 `MemoryRecord(` 构造点（通过全仓 grep），因此**入口清单的完整性有较高把握**；不排除 `lifecycle_service` 内部还有依赖 `memory_service` 的间接写入（已计入 W5–W12）。

---

## 17. 是否存在超出授权范围的操作

**不存在。** 本次审计：

- 未修改任何源代码（除新增本报告）。
- 未修改任何配置文件。
- 未修改数据库结构或数据。
- 未访问任何数据库（未执行任何 SQL）。
- 未启动服务、未调用任何 API。
- 未运行任何测试（避免数据库写入副作用）。
- 未安装依赖、未提交 Git、未推送、未部署。
- 初始工作区全部未提交修改（含任务书点名的 `cost_policy.py`、`test_jmr_cost_policy.py`）**完整保留**，已通过 `git status` 前后核对。

**唯一写入**：本报告文件 `deliverables/reports/JME-DIRECT-WRITE-AUDIT-01-REPORT.md`。

---

## 18. 最终审计结论

1. **权威记忆的写入路径不唯一，且大部分不经审批。** 共有 13 条可经 HTTP 触达的写入入口（W1–W13），其中**仅 W4 一条**走完整候选审批链；W13 经治理网关但默认因治理关闭而 409；其余 11 条直接写 `memory_records`。
2. **认证存在，授权不存在（默认配置）。** 所有接口都要求共享 Token，但除 Token 外**没有任何能力级或对象级授权**；`actor` 恒为 `system` 或客户端自报。
3. **治理机制完整但默认关闭，且启用后不构成对人的约束。** `authorized_operation` 用服务主体自签 grant，属审计与成本控制，不是访问控制。
4. **`PATCH` 是最实质的绕过点。** 一条已完整审批的记忆可被一次 `PATCH` 直接改写内容，审批结果非终态。
5. **`DELETE` 在客户端活跃使用**，"遗忘"功能直接依赖直写接口；`POST /memories` 客户端无调用方但测试广泛依赖。
6. **未发现未认证可达路径**，因此未定级 CRITICAL。但"持有共享 Token 即可任意增删改权威记忆且无审批"构成 **HIGH 级授权缺口**。
7. **部署暴露面无法判定**，仓库证据不足，不得推断生产状态。

### 定级汇总

| 等级 | 数量 | 编号 |
|---|---|---|
| CRITICAL | 0 | — |
| HIGH | 3 | R-01、R-02、R-03 |
| MEDIUM | 4 | R-04、R-05、R-06、R-07 |
| LOW | 2 | R-08、R-09 |
| INFORMATIONAL | 1 | R-10 |
| INSUFFICIENT_EVIDENCE | 2 | R-11、R-12 |

### 最终声明

本次审计完成**不代表**：

- JME 安全验收通过；
- 直写接口已完成整改；
- 人员级身份认证已经完成；
- 003-C 签名授权已接入审批链；
- CHAT-MEM 开发已获批；
- JMR 生产治理已启用；
- P0/P1 门禁已通过；
- JarvisAI 2.0 已正式发布。

**AUDIT COMPLETED — READ ONLY — NO CODE, CONFIG OR DATA MODIFIED**

本报告提交后即停止。未经项目负责人另行批准，不得继续修改接口、开发聊天记忆功能或实施上述治理方案。
