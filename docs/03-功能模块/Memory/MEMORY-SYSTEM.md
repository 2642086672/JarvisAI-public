# JME 权威记忆系统

> 基线：2026-11-17，HEAD `71311ed`。
> JME = Jarvis Memory Engine，是本项目**唯一权威长期记忆底座**（`jme/`）。
> 相关：[`DATABASE-DESIGN.md`](../../02-技术规范/DATABASE-DESIGN.md)、[`API-REFERENCE.md`](../../02-技术规范/API-REFERENCE.md)、[`SECURITY-AND-PERMISSIONS.md`](../../02-技术规范/SECURITY-AND-PERMISSIONS.md)、[`SYSTEM-ARCHITECTURE.md`](../../01-架构设计/SYSTEM-ARCHITECTURE.md)

---

## 1. 设计目标

1. **唯一权威**：原始记忆只存在 `jme/data/jme.db` 的 `memory_records`；App 本地 SQLite 不是第二套权威记忆库。
2. **可追溯**：每条正式记忆可追溯到来源（source / candidate / audit）；派生数据必须带来源。
3. **不自动写入**：聊天内容不能无差别变成长期记忆；必须经过抽取 → 候选 → 去重/冲突 → 用户审批。
4. **可软删除**：遗忘是软删除 + 审计，不物理删行。
5. **可重建索引**：SQLite 权威，Qdrant 向量是可重建缓存；向量失败不回滚已提交结论。
6. **权限诚实**：共享 Token 只证明客户端，不证明人；审批审计必须标 `NOT_VERIFIED`。
7. **派生模块只读**：JMR / JKG / JPA 只能读授权投影、产出 PENDING 建议，不得直写权威记忆。

---

## 2. 当前实际实现（一句话版）

**JME 已经是一个可用的本地记忆服务**：支持六类记忆、候选抽取（本地规则 / 可选 LLM）、去重与冲突、人工审批、FTS5 中文检索、Qdrant 向量混合检索、总结/纠正/合并/过期/归档/遗忘、已审批记忆保护、审计、导入导出。  
**但它不是“全自动记忆”**：默认不自动保存、PII 候选 fail-closed、没有人员身份、没有 JMR HTTP/UI、JKG/JPA 未实现。

---

## 3. 核心代码位置

```text
jme/app/
├── api/routes/
│   ├── memories.py             # 列表/搜索/CRUD/审计
│   ├── extraction.py           # 抽取/候选/审批/统计
│   ├── hybrid.py               # 混合检索/索引
│   ├── lifecycle.py            # 总结/纠正/合并/过期/归档/遗忘/导入导出
│   ├── forget.py               # 遗忘申请
│   ├── modification.py         # 已审批记忆修改申请
│   ├── sources.py              # 记忆来源
│   └── governance.py           # P1 治理
├── core/
│   ├── dedup.py                # 去重/冲突规则
│   ├── sensitive.py            # 凭证/PII 扫描与脱敏
│   ├── security_gate.py        # 内容门禁、授权集合、指纹
│   ├── approved_protection.py  # 已审批记忆保护
│   └── lifecycle_policy.py     # 生命周期身份策略
├── services/
│   ├── extraction/             # 本地规则 + LLM 抽取
│   ├── approval_service.py     # 候选审批（唯一创建正式记忆）
│   ├── memory_service.py       # CRUD/搜索/审计
│   ├── lifecycle_service.py    # 总结/纠正/合并/过期/归档/遗忘
│   ├── forget_service.py       # 两步遗忘
│   ├── modification_service.py # 受控修改
│   ├── hybrid_search_service.py
│   ├── embedding.py            # FastEmbed / deterministic / disabled
│   ├── vector_store.py         # Qdrant
│   └── reflection/             # 反思引擎（local / LLM）
├── repositories/               # 数据访问
├── database/
│   ├── migrations.py           # v1..v6（冻结）
│   ├── models.py               # ORM + 写入门
│   ├── forget_schema.py        # JW-01 独立版本线
│   └── modification_schema.py  # JW-03 独立版本线
└── jmr/                        # 派生反思模块（未装配）
```

---

## 4. 数据模型

### 4.1 记忆类型

| 类型 | 含义 | 典型来源 |
|---|---|---|
| `PROFILE` | 用户事实/偏好 | 用户自述、审批候选 |
| `SEMANTIC` | 通用知识/事实 | 对话抽取、导入 |
| `EPISODIC` | 经历/事件 | 对话抽取、导入 |
| `PROJECT` | 项目上下文 | 对话抽取、导入 |
| `WORKING` | 工作记忆/待办 | 抽取 |
| `REFLECTION` | 反思总结 | 总结审核通过后生成 |

### 4.2 状态

| 状态 | 含义 |
|---|---|
| `ACTIVE` | 生效，默认检索 |
| `ARCHIVED` | 归档，默认列表不显示；可恢复 |
| `DELETED` | 遗忘（软删除），保留行与审计 |
| `MERGED` | 已被合并，保留来源，不再作为普通记忆 |

### 4.3 候选状态

`PENDING` / `PENDING_AUTHORIZATION`（PII 等待双授权）/ `APPROVED` / `REJECTED`。

### 4.4 关键不变量

- 每个候选最多对应一条正式记忆：`source_candidate_id` 唯一索引。
- 正式记忆的 `source_candidate_id` 只由审批写入；不能被 PATCH/导入伪造。
- 已审批记忆的受保护字段只能走 modification request；`id` / `created_at` / `source_candidate_id` 永远不可写。
- 候选内容在审批时会校验指纹，防止“批准 A、写入 B”。
- 同一记忆最多一个 PENDING 遗忘/修改申请（部分唯一索引）。

---

## 5. 写入链路（最重要）

### 5.1 三条“能写正式记忆”的路径

| 路径 | 入口 | 语义 | 默认 |
|---|---|---|---|
| 候选审批 | `POST /memories/candidates/{id}/approve` | 唯一正常产品写入 | 可用 |
| 受控修改 | `POST /modification-requests/{id}/approve` | 已审批记忆的受保护字段 | 可用（前端未接） |
| 内部合法流程 | merge / correction / forget / expiry / summary review | 已有自己的业务审批 | 按开关 |
| 直写 POST/PATCH | `/memories` | 绕过候选链 | **默认关闭** |
| 导入 | `/memories/import` | 管理通道 | **默认关闭** |
| P1 网关 | `/p1/memories` | 治理写入门面 | 治理默认关闭 |

### 5.2 候选审批的原子性

`ApprovalService.review()`：

1. 加载候选，校验存在、状态 PENDING、内容指纹、扫描状态、授权集合。
2. 凭证/PII 门禁：
   - 凭证 → 拒绝；
   - PII → 需要 `USER_APPROVAL + SENSITIVE_PII`，当前未接入双授权 → fail-closed。
3. 在单事务内：
   - 写 `approval_events`；
   - 更新候选状态；
   - 创建 `memory_records`，写 `source_candidate_id`。
4. 事务提交后才算成功；UNKNOWN 状态可由 `POST /memories/approval/recover` 对账。

> 审计明确记录 `authentication_level=API_TOKEN_SHARED`、`authorization_verification_result=NOT_VERIFIED`。这是诚实记录，不是“已认证”。

### 5.3 抽取

- 入口 `POST /memories/extract`；模式 `auto` / `llm` / `local`。
- 默认 `local`：确定性规则分类 + 置信度/重要性评分；不是 stub。
- 凭证命中：只写去标识 `block_events`，不写原文/摘要/可逆表示。
- PII 命中：候选进 `PENDING_AUTHORIZATION`（或 HOLD），不自动批准。
- 去重/冲突：`core/dedup.py`。
- **抽取永不直接写 `memory_records`**；`auto_save_enabled` 默认 false，旧的置信度自动批准路径已移除。

### 5.4 去重 / 冲突规则

`core/dedup.py`：

| 规则 | 阈值/条件 |
|---|---|
| 归一化完全相同 | 重复 |
| 互为子串 | 重复 |
| Jaccard 相似度 | ≥ 0.82 重复 |
| 包含度（短文本 token 被覆盖） | 短文本 ≥4 token 且 ≥0.65 → 重复 |
| 冲突 | 共享显著 token（≥2，或 1 个 ≥3 字符 ASCII 标识符）且整体相似度 ≤0.80 |

- 重复候选 → `REJECTED`，记 `duplicate_of`。
- 冲突候选 → `PENDING`，记 `conflicts_with`；保留双原件，不自动覆盖。
- JMR 有自己的检测器与阈值（`duplicate_threshold=0.82`、`conflict_max_similarity=0.80`、`subsumption=0.65`），两者不要混用。

### 5.5 已审批记忆保护

`core/approved_protection.py`：

- 判据：`source_candidate_id IS NOT NULL`。
- 受保护字段：`content`、`summary`、`status`、`expires_at`、`metadata_json`、`memory_type`、`importance`、`confidence`、`forgotten_at`、`forget_reason`、`merged_into`、`source_id`。
- 不可变字段：`id`、`created_at`、`source_candidate_id`。
- 普通 PATCH 对受保护字段 → 403 `approved_memory_protected`。
- 旧 PATCH 桥接头 → 403 `patch_bridge_removed`。
- 唯一修改路径：创建申请单（冻结 `proposed_changes`）→ approve（只写冻结值）。
- 内部合法流程用 `internal_write(reason)` 上下文，reason 白名单：`merge_confirm` / `correction_resolve` / `forget_approve` / `expiry_review` / `summary_review` / `approved_modification` / `approved_lifecycle`。

---

## 6. 生命周期

### 6.1 总结（summary）

- 创建：`POST /memories/summaries`，选 1–500 条记忆，生成草稿（本地确定性或 LLM）。
- 审核：`POST /memories/summaries/{id}/review`，approve 会在单事务内创建一条 `REFLECTION` 正式记忆；reject 只改状态。
- 开关：`JME_LIFECYCLE_SUMMARY_REVIEW_ENABLED` 默认 on。
- 风险：审核通过 = 写权威记忆；必须有 human actor（明显非人类被拒）。

### 6.2 纠正（correction）

- 检测：`POST /memories/corrections/detect`，两两比较，生成 PENDING。
- 解决：`POST /corrections/{id}/resolve`，选择 `chosen_memory_id` 或 `corrected_content`；单事务改写 + before/after 快照。
- 拒绝：`POST /corrections/{id}/reject`。
- 开关：`JME_LIFECYCLE_CORRECTION_RESOLVE_ENABLED` 默认 on。
- 已审批记忆受 JW-03 保护；内部流程用 `correction_resolve` scope。

### 6.3 合并（merge）

- 预览：`POST /memories/merges/preview`，2–50 条，创建 PENDING。
- 确认：`POST /merges/confirm`，可传 `merge_id`；单事务创建产物、把原件标 `MERGED`、写 `merged_into`。
- 幂等：`merge_id` 一次性消费；重复确认不会产生第二条产物。
- 开关：`JME_LIFECYCLE_MERGE_ENABLED` 默认 on。
- 限制：`preview` 不返回 `merge_id`（JW02-B04），客户端需再查列表。

### 6.4 过期复核

- 列表：`/expiring`、`/expired`。
- 复核：`POST /{id}/expiry-review`，action `REVIEWED` / `EXTENDED` / `ARCHIVED`。
- 已审批记忆：`EXTENDED` / `ARCHIVED` 需要 EXTEND/ARCHIVE 申请单 + token；`REVIEWED` 不写受保护字段，不受限。

### 6.5 归档 / 恢复

- 归档：`POST /{id}/archive`，写 `memory_archive_records`。
- 恢复：`POST /{id}/restore`。
- 已审批记忆：需要 ARCHIVE/RESTORE 申请单 + token。
- App：未接 modification request，故已审批记忆会 403（JW03-B01）。

### 6.6 遗忘

- 创建申请：`POST /memories/{id}/forget-requests`，不修改记忆，返回一次性 token。
- 批准：`POST /forget-requests/{id}/approve`，**唯一执行删除**；软删除 `status=DELETED`，写 `forgotten_at/forget_reason`，审计，尝试移除向量。
- 拒绝：`POST /forget-requests/{id}/reject`。
- 状态：PENDING → APPROVED → EXECUTED / FAILED；REJECTED 终态。
- 防绕过：
  - 旧 `DELETE` 必须带已批准申请 + token；
  - 旧 `/forget` 必须带申请 + token，且只能一条；
  - 模型/后台来源不能审批；
  - token 只存 SHA-256 摘要，一次性、5 分钟默认 TTL。
- 风险：向量移除是提交后 best-effort；Qdrant 不可用可能残留向量点，需 `index/reconcile`。

---

## 7. 检索与注入

### 7.1 检索

- 入口：`GET /memories/hybrid-search`；App 用 `JmeClient.searchMemories()`。
- 聊天注入入口：`POST /memories/context`（JME-MEMORY-CONTEXT-01）。只读，返回 ACTIVE、未过期、非敏感且达到相关性阈值的记忆；客户端仍会再做凭据/PII 兜底与 token 预算裁剪。
- FTS5：`memory_records_fts_zh`，单字 + 二字组 + ASCII；查询词被转成同样的 token 并以 AND 组合，因此 1–2 个中文字也可检索。当前代码没有单独的 `<3 字符 LIKE` 分支（该说法来自旧 README/规格，已过时）。
- 向量：FastEmbed `bge-small-zh-v1.5`（512 维）+ 本地 Qdrant。
- 融合：RRF，`k=60`，FTS/向量权重默认 1.0。
- 降级：embedding/Qdrant 不可用 → FTS only，`degraded_to_fts=true`。
- 过滤：`status=ACTIVE`；可选 `memory_type`；分页。

### 7.2 注入策略

`memoryContextBuilder.ts`：

| Persona | 最大条数 | 字符预算 | 最低分 | 类型加权 |
|---|---:|---:|---:|---|
| 默认 / 无 Persona | 6 | 2400 | 0.1 | 无 |
| JARVIS | 8 | 3000 | 0 | PROFILE/PROJECT/EPISODIC |
| Technical | 8 | 2800 | 0.1 | PROJECT/SEMANTIC/WORKING |
| Business | 8 | 2800 | 0.1 | PROJECT/SEMANTIC/PROFILE |
| Companion | 8 | 3000 | 0.05 | EPISODIC/PROFILE/REFLECTION |
| Minimal | 3 | 1200 | 0.25 | 无 |

- 只注入当前用户消息相关的记忆，不加载全库。
- 失败返回 null；聊天继续。
- 记忆片段不能覆盖系统安全规则。

### 7.3 缓存与上下文

- 记忆注入在 system prompt 末尾；会改变 Prompt 前缀，可能影响上游缓存命中（见 `AI-MODEL-ARCHITECTURE.md` §8）。
- 按会话关闭：`conversations.memory_mode = off`（聊天页顶部切换，JME-MEMORY-CONTEXT-01）。
- 全局开关：`jme.settings` 的 `enabled` 与 `memorySearchEnabled`；来源展示可用 `showMemorySources` 单独关闭。

---

## 8. 审计、身份与治理

### 8.1 审计

- 表：`memory_audit_logs`（记忆操作）、`approval_events`（审批）、`block_events`（凭证拦截）、`extraction_events`（非候选结果）、`memory_lifecycle_reviews`（复核）。
- 审计字段：action、actor、detail_json、created_at。
- 审批事件：decision、actor_label、authentication_level、authorization_verification_result、transaction_result、operation_result。
- 身份：`actor_label` 是客户端声明；服务端 actor 固定标签；`authorization_verification_result=NOT_VERIFIED`。
- P1 `AuditBus` 字段齐备，但**不是密码学不可伪造**；审计完整性待强化。

### 8.2 P1 治理

- 代码：`app/governance/*`、`app/p1_gate.py`。
- 三层门：
  1. ORM `before_insert/before_update`（只覆盖 ORM 路径）；
  2. Engine `before_cursor_execute`（raw SQL/Core/bulk）；
  3. DBAPI `set_authorizer`（触发器/raw connection/DDL）。
- 默认关闭；启用后可能拦到 `lifecycle_service` 的内部 update，导致大范围 500。
- 已接受限制：进程内任意 Python 可绕过；`assert_read_only()` 不是隔离证据；生产需独立只读进程。
- 签名：`TrustedPrincipal` HMAC + `SignedGrant`（12 字段、一次性、TTL 300s）；服务端独有密钥（env 或 `data/.p1_grant_key`）。
- 审批服务尚未接入 `AUTH_PASSED` / PII 双授权（U-02）。

### 8.3 派生模块边界

- JMR 只读投影，写三张派生表；不写 `memory_records` / `memory_candidates`。
- JKG/JPA 零实现。
- 派生建议变正式记忆：必须人工审核 → 现有审批/治理 → 签名授权。

---

## 9. 已完成 / 未完成

### 9.1 已完成（代码 + 测试/实测）

- 六类记忆、状态机、软删除。
- 本地规则抽取、可选 LLM、凭证阻断、PII fail-closed。
- 去重/冲突、候选审批、审批事件、UNKNOWN 对账。
- FTS5 中文检索、FastEmbed + Qdrant 混合检索、降级、索引重建/一致性。
- 总结、纠正、合并、过期复核、归档/恢复、遗忘两步、修改申请。
- 已审批记忆保护（JW-03 + R1）。
- 审计、导入导出、初始导入、备份/恢复脚本。
- P1 治理代码（默认关）。
- JMR 核心库（未装配、未验收）。

### 9.2 未完成（明确）

- 人员级身份 / 003-C 审批接入。
- PII 双授权放行路径。
- App 端 modification request → 已审批记忆归档/恢复。
- 记忆 Tab / JME 管理页分页（当前只取前 100）。
- JMR HTTP API、iOS JMR 页面、JMR 独立验收。
- JKG / JPA。
- 统一的两套成本账。
- 新环境 JME 初始化（A-01）。
- App 备份/恢复。

> 「按会话关闭记忆」已由 JME-MEMORY-CONTEXT-01 实现（§7.3），不再是缺口。

---

## 10. 已知风险

| 风险 | 级别 | 说明 |
|---|---|---|
| 共享 Token 可自建自批 | A（安全架构） | 能拿 Token 就能创建并批准遗忘/修改申请；这是当前架构固有限制 |
| 签名密钥泄露到 Git 历史 | A | `jme/.p1_grant_key` 在 `2d05c68` 中；未轮换 |
| 无人员身份 | A | 审批审计 `NOT_VERIFIED`；不能证明具体自然人 |
| PII 候选无放行路径 | B/中 | fail-closed 是安全选择，但用户无法批准敏感记忆 |
| 向量移除 best-effort | B/中 | Qdrant 失败可能残留已遗忘记忆的向量点；SQLite 权威正确 |
| 分页缺失 | B | UI 只取前 100；总数可能更大 |
| `LifecycleRepository.set_forgotten()` 裸赋值入口 | B | 当前调用链不可达；未来接线路由会绕过保护 |
| `MemoryRepository.update` 无字段白名单 | B | 拿到 record 的代码可 `setattr` 后 `flush`；语言边界 |
| JMR 3 个失败 | A（JMR 范围） | 阈值/元数据/幂等；JMR 未接入生产 |
| 新环境无法建库 | A | 见 `KNOWN-ISSUES.md` A-01 |

---

## 11. 后续开发方向（未授权）

1. **先修 A 类**：密钥轮换、新环境初始化、身份/审批接入。
2. **前端 modification request**：让已审批记忆可归档/恢复。
3. **分页**：记忆 Tab / JME 管理页按页加载。
4. **PII 放行路径**：在身份与双授权完成后，设计可审计的放行。
5. **JMR HTTP + UI**：先修 3 个失败，再 JMR-01 验收。
6. **统一成本账**：App 20 元 / JME LLM / JMR-06 口径。
7. **JKG / JPA**：必须在 JMR 独立验收后。

---

*JME 的事实以 `jme/app/` 代码与 `jme/tests/` 为准；历史报告只作证据，不覆盖当前代码。*
