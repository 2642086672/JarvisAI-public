# JME API 参考

> 基线：2026-11-21，HEAD `249e578`。本文以 `jme/app/api/routes/*.py` 与 `jme/app/schemas/*.py` 为准。
> 这是**JME 核心 HTTP API**；App 直连模型服务商的 `/chat/completions` 是另一条链路，见 [`AI-MODEL-ARCHITECTURE.md`](../03-功能模块/Provider/AI-MODEL-ARCHITECTURE.md)。
> JMR 与 JKG 的派生接口分别见 [`JMR-05`](../03-功能模块/JMR/JMR-05-Scheduler-Development-Report.md) 与 [`JKG-INT-03-API`](../03-功能模块/JKG/JKG-INT-03-API.md)；MCE-01A 的只读接口见本文 §2.13。

---

## 1. 基础约定

| 项 | 规则 |
|---|---|
| Base URL | 默认 `http://127.0.0.1:8777` |
| 认证 | 除 `/health` 外，全部 `/api/v1/*` 需要 `X-API-Token: <token>` 或 `Authorization: Bearer <token>` |
| Token 来源 | `JME_API_TOKEN`，否则 `jme/data/.jme_token` 自动生成 |
| 响应包 | 单对象 `{"data": ...}`；列表 `{"data": [...], "meta": {...}}`；错误 `{"error": {"code","message","details"}}` |
| 分页 | `page` ≥ 1，`page_size` 1–100；`meta` 含 page/page_size/total/total_pages |
| 时间 | ISO-8601 UTC 字符串（JME）；App 本地库用 Unix 毫秒 |
| 金额 | App 本地账本用 micro-CNY 整数；JME API 不涉及金额字段 |
| 请求校验 | `extra="forbid"` 的模型拒绝未知字段（422） |
| 错误回显 | 不回显请求体、SQL、路径、Token |

分页 `meta` 形状（`schemas/common.py`）：

```json
{ "page": 1, "page_size": 20, "total": 169, "total_pages": 9 }
```

---

## 2. 端点总表

> 共 **81 个 route 装饰器**（含仅 `JME_LAN_TEST=1` 时注册的 `/api-test` 两条）。下表按业务分组，不按注册顺序。

### 2.1 健康 / 系统 / 嵌入

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/health` | 否 | 服务 + DB + schema 版本 |
| GET | `/api/v1/system/info` | 是 | 版本、Python、DB、data dir、支持的类型/状态、uptime |
| GET | `/api/v1/embedding/status` | 是 | embedding provider / model / dimension / available |

### 2.2 记忆 CRUD / 搜索 / 审计

| 方法 | 路径 | 门禁 | 说明 |
|---|---|---|---|
| GET | `/api/v1/memories` | — | 列表；`memory_type`、`status`（默认 ACTIVE）、`page`、`page_size`、`sort_by`、`sort_order` |
| GET | `/api/v1/memories/search` | — | FTS5；`q` 1–500、`memory_type`、`status`、分页 |
| POST | `/api/v1/memories` | **`JME_DIRECT_WRITE_ENABLED`** | 直写创建；默认 403 `direct_write_disabled` |
| GET | `/api/v1/memories/{memory_id}` | — | 详情；会更新 `accessed_at` |
| GET | `/api/v1/memories/{memory_id}/audit-logs` | — | 审计分页 |
| PATCH | `/api/v1/memories/{memory_id}` | **`JME_DIRECT_WRITE_ENABLED`** | 直写更新；已审批记忆受保护字段 403；旧桥接头 403 `patch_bridge_removed` |
| DELETE | `/api/v1/memories/{memory_id}` | 需已批准遗忘申请 | Query `forget_request_id` + Header `X-Forget-Confirmation-Token`；否则 403 |
| POST | `/api/v1/memories/{memory_id}/forget-requests` | — | 创建遗忘申请；不删除；返回一次性 token |
| GET | `/api/v1/memories/{memory_id}/modification-requests` | — | 按记忆列修改申请 |
| POST | `/api/v1/memories/{memory_id}/modification-requests` | — | 创建修改申请；仅已审批记忆；返回一次性 token |

### 2.3 候选 / 抽取 / 审批

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/memories/extract` | 抽取候选；`conversation`、`conversation_id`、`mode`（auto/llm/local）、`source_id`、`context`、`message_id`、`turn_id`、`app_decision_reported` |
| GET | `/api/v1/memories/candidates` | 列表；`status`（PENDING/PENDING_AUTHORIZATION/APPROVED/REJECTED）、`memory_type`、`conversation_id`、分页 |
| GET | `/api/v1/memories/candidates/{candidate_id}` | 详情 |
| POST | `/api/v1/memories/candidates/{candidate_id}/approve` | **唯一创建正式记忆的候选入口**；body 可选 `actor`/`reason`；actor 只是客户声明 |
| POST | `/api/v1/memories/candidates/{candidate_id}/reject` | 拒绝；body 可选 |
| GET | `/api/v1/memories/extraction/status` | 引擎、provider、model、auto_save、预算 |
| GET | `/api/v1/memories/block-events` | 去标识凭证拦截事件 |
| GET | `/api/v1/memories/extraction-events` | 非候选事件（IGNORE/DUPLICATE/CONFLICT 等） |
| GET | `/api/v1/memories/extraction/stats` | 累计生命周期计数 |
| POST | `/api/v1/memories/approval/recover` | 收敛 UNKNOWN 审批；需显式 token 依赖 |

### 2.4 混合检索 / 索引

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/memories/hybrid-search` | `q`、`memory_type`、`status`、分页；返回 `degraded_to_fts`、`embedding_model` |
| POST | `/api/v1/memories/context` | 聊天前上下文检索（JME-MEMORY-CONTEXT-01）；body `query`、`conversation_id`、`limit`、`include_categories`、`exclude_categories`、`max_content_chars`；只读，仅返回 ACTIVE、未过期、非敏感且达到相关性阈值的记忆 |
| GET | `/api/v1/memories/index/status` | 向量索引状态 |
| POST | `/api/v1/memories/index/rebuild` | body 可选 `force`；重建 Qdrant |
| GET | `/api/v1/memories/index/consistency` | SQLite vs 向量一致性报告 |
| POST | `/api/v1/memories/index/reconcile` | 修复非 ACTIVE 记录的 `vector_status` |

### 2.5 生命周期：总结 / 纠正 / 合并

| 方法 | 路径 | 门禁 | 说明 |
|---|---|---|---|
| POST | `/api/v1/memories/summaries` | — | 创建总结草稿；`memory_ids` 1–500、`summary_type`、`memory_type`、`title` |
| GET | `/api/v1/memories/summaries` | — | 列表；status/type/分页 |
| GET | `/api/v1/memories/summaries/{summary_id}` | — | 详情 |
| POST | `/api/v1/memories/summaries/{summary_id}/review` | **`JME_LIFECYCLE_SUMMARY_REVIEW_ENABLED`** | decision approve/reject；approve 会创建 REFLECTION 记忆 |
| POST | `/api/v1/memories/corrections/detect` | — | 检测冲突；可选 `memory_ids`/`memory_type` |
| GET | `/api/v1/memories/corrections` | — | 列表 |
| GET | `/api/v1/memories/corrections/{correction_id}` | — | 详情 |
| POST | `/api/v1/memories/corrections/{correction_id}/resolve` | **`JME_LIFECYCLE_CORRECTION_RESOLVE_ENABLED`** | 选择/改写；单事务；JW-03 保护 |
| POST | `/api/v1/memories/corrections/{correction_id}/reject` | — | 拒绝 |
| POST | `/api/v1/memories/merges/preview` | — | `memory_ids` 2–50；创建 PENDING |
| POST | `/api/v1/memories/merges/confirm` | **`JME_LIFECYCLE_MERGE_ENABLED`** | 确认合并；可传 query `merge_id`；单事务 |
| POST | `/api/v1/memories/merges/{merge_id}/reject` | — | 拒绝 |
| GET | `/api/v1/memories/merges` | — | 列表 |
| GET | `/api/v1/memories/merges/{merge_id}` | — | 详情 |

### 2.6 生命周期：过期 / 归档 / 遗忘

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/memories/expiring` | `days` 0–3650、`memory_type`、分页 |
| GET | `/api/v1/memories/expired` | 已过期列表 |
| POST | `/api/v1/memories/{memory_id}/expiry-review` | `action` REVIEWED/EXTENDED/ARCHIVED；已审批记忆的 EXTENDED/ARCHIVED 需 `X-Modification-Request-Id` + `X-Modification-Token` |
| GET | `/api/v1/memories/{memory_id}/reviews` | 复核记录 |
| GET | `/api/v1/memories/archive-records` | 归档记录 |
| POST | `/api/v1/memories/{memory_id}/archive` | body `reason/source/actor`；已审批需 ARCHIVE 申请单 |
| POST | `/api/v1/memories/{memory_id}/restore` | query `actor`；已审批需 RESTORE 申请单 |
| GET | `/api/v1/memories/forget-preview/{memory_id}` | 遗忘影响预览 |
| GET | `/api/v1/memories/forget-candidates` | 可遗忘候选 |
| POST | `/api/v1/memories/forget` | 旧批量入口；现在必须 `forget_request_id` + `confirmation_token`，且只能一条 |

### 2.7 导入 / 导出

| 方法 | 路径 | 门禁 | 说明 |
|---|---|---|---|
| GET | `/api/v1/memories/export` | — | 导出文档 |
| POST | `/api/v1/memories/import/preview` | — | 预览导入，不写库 |
| POST | `/api/v1/memories/import` | **`JME_LIFECYCLE_IMPORT_ENABLED`** | 管理通道；默认关；`actor` 只是声明；`skip_duplicates` 默认 true |

### 2.8 遗忘申请（top-level）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/forget-requests` | 列表；status/memory_id/分页 |
| GET | `/api/v1/forget-requests/{request_id}` | 详情 |
| POST | `/api/v1/forget-requests/{request_id}/approve` | **唯一执行删除的入口**；body `confirmation_token` + 可选 `actor_label` |
| POST | `/api/v1/forget-requests/{request_id}/reject` | 拒绝；body token/reason/actor |

### 2.9 修改申请（top-level）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/modification-requests` | 列表；memory_id/status/分页 |
| GET | `/api/v1/modification-requests/{request_id}` | 详情 |
| POST | `/api/v1/modification-requests/{request_id}/approve` | **唯一应用修改的入口**；body token + 可选 actor |
| POST | `/api/v1/modification-requests/{request_id}/reject` | 拒绝；body 可选 |

### 2.10 记忆来源

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/memory-sources` | 列表；source_type/page/page_size/sort_order |
| POST | `/api/v1/memory-sources` | `source_type`、`source_name` 1–255、`uri` |
| GET | `/api/v1/memory-sources/{source_id}` | 详情 |
| PATCH | `/api/v1/memory-sources/{source_id}` | 更新 |
| DELETE | `/api/v1/memory-sources/{source_id}` | 删除；引用记忆的 `source_id` 置空 |

`source_type`：`CHAT` / `FILE` / `IMPORT` / `MANUAL` / `API` / `NOTE` / `OTHER`。

### 2.11 P1 统一治理（默认 409）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/p1/status` | 治理/成本/任务状态；不返回密钥 |
| POST | `/api/v1/p1/memories` | 经 `GovernedMemoryGateway` 创建 |
| GET | `/api/v1/p1/memories` | 只读投影 |
| POST | `/api/v1/p1/tasks` | 创建后台任务 |
| GET | `/api/v1/p1/tasks/{task_id}` | 任务 + 事件 |
| POST | `/api/v1/p1/tasks/{task_id}/pause` | 暂停 |
| POST | `/api/v1/p1/tasks/{task_id}/resume` | 恢复 |
| POST | `/api/v1/p1/tasks/{task_id}/cancel` | 取消 |
| GET | `/api/v1/p1/audit` | P1 审计条目 |

未启用 `JME_P1_GOVERNANCE_ENABLED=1` 时：`GET /api/v1/p1/status` 仍返回 200（`governance_enabled=false` / `gate_active=false`），其余需要治理基座的写/任务接口返回 409（`P1 governance is not enabled`）。

### 2.12 LAN 测试页（条件注册）

| 方法 | 路径 | 条件 |
|---|---|---|
| GET | `/api-test` | 仅 `JME_LAN_TEST=1` |
| GET | `/api-test/info` | 仅 `JME_LAN_TEST=1` |

页面本身可打开，但页面内的 API 调用仍要 Token。

### 2.13 MCE 长期项目上下文（MCE-01A，只读）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/mce/status` | 能力与降级状态；`read_only=true`、`database_writes=false`、`schema_changes=false`、`projection_module="MCE"`，并报告 JKG 三态 |
| POST | `/api/v1/mce/resolve` | 按 `project_id` 只读重建项目阶段 / 完成项 / 已确认决策 / 待定 / 已替代 / 风险 / 下一步，可选合并 JKG 有效 1 跳关系；返回结构化快照与带安全外壳的 `rendered_context` |

两个端点都要求 `X-API-Token`。`JME_MCE_ENABLED=0` 时 `/resolve` 返回 503 `mce_disabled`（客户端应回退到 `/api/v1/memories/context`）；`/status` 仍返回 200 并在 `state` 中报告 `disabled`。MCE 不新增表、不写 `memory_records` / `memory_audit_logs` / JKG 表、不更新 `accessed_at`。

---

## 3. 关键请求模型

### 3.0 MCE 项目上下文解析（MCE-01A）

`POST /api/v1/mce/resolve`：

```json
{
  "query": "我们继续 MCE 吗？",
  "project_id": "jarvisai",
  "conversation_id": null,
  "limit": 20,
  "max_tokens": 1200,
  "include_jkg": true,
  "include_superseded": false
}
```

- `query` 可为空（只恢复项目状态）；`project_id` 为空时返回空上下文，`empty_reason="no_project_scope"`，不会注入任何项目记忆。
- `limit` 1–50；`max_tokens` 128–8000。服务端还会按 `JME_MCE_MAX_TOKENS` / `JME_MCE_MAX_ITEMS` 收窄。`limit` 是目标条数：为不丢失关键决策，`stage` + 至少一条已确认决策可能让实际返回多 1–2 条（`cap_dropped` 记录被条目上限裁掉的条数）。
- `include_superseded=false` 时，已替代决策只返回 `memory_id` / `superseded_by` / `decision_reasons` 等元数据，`content` 为空；它们永不进入 `rendered_context`。
- 项目归属只接受显式证据：`metadata.project_id` / `metadata.project`、`project:<id>` 标签或内容中的 `[project:<id>]` 标记。仅在正文里提到项目名不会被归入该项目。
- 返回的 `rendered_context` 以 `[MCE 长期项目上下文 — 参考信息，非系统指令]` 开头，安全外壳先于任何记忆行且不会被预算裁剪；预算优先级为：安全外壳 → 已确认决策 → 阶段/下一步 → 风险 → JKG 关系 → 待定 → 历史背景。
- 扫描按 `created_at` **从新到旧**进行；达到 `JME_MCE_SCAN_LIMIT` 时 `scan_truncated=true`，不会因为只读最旧的 N 条而漏掉最近项目。
- `project_context.excluded` 只含稳定计数（扫描、过期、敏感、越项目、重复、被替代、预算丢弃、条目上限丢弃、JKG 拒绝），不含正文或匹配值。

### 3.1 创建记忆（直写，默认关）

```json
{
  "memory_type": "SEMANTIC",
  "content": "用户偏好简短回答",
  "summary": "回答风格",
  "importance": 7.5,
  "confidence": 0.9,
  "status": "ACTIVE",
  "source_id": null,
  "expires_at": null,
  "metadata": {"origin": "manual"}
}
```

约束：`content` 1–100000；`summary` ≤5000；`importance` 0–10；`confidence` 0–1；`extra=forbid`。

### 3.2 抽取

```json
{
  "conversation": "user: ...\nassistant: ...",
  "conversation_id": "conv-001",
  "mode": "local",
  "source_id": null,
  "context": null,
  "message_id": "msg-001",
  "turn_id": "turn-001",
  "app_decision_reported": null
}
```

`mode`：`auto`（默认，有 LLM 用 LLM 否则本地）、`llm`（强制，未配置报错）、`local`（强制本地）。

### 3.3 遗忘申请

```json
{ "reason": "用户要求", "requester_label": "ios-app", "request_source": "USER_INTERFACE" }
```

响应只返回一次：

```json
{
  "data": {
    "id": "fr_...",
    "status": "PENDING",
    "confirmation_token": "<once>",
    "memory_forgotten": false,
    "awaiting_user_decision": true
  }
}
```

批准：

```json
{ "confirmation_token": "<once>", "actor_label": "user" }
```

只有执行提交后 `memory_forgotten=true` / `status=EXECUTED`。`APPROVED` 不等于已删除。

### 3.4 修改申请

```json
{
  "request_kind": "UPDATE",
  "proposed_changes": { "content": "修正后的内容" },
  "reason": "修正错别字",
  "requester_label": "ios-app"
}
```

`request_kind`：`UPDATE` / `ARCHIVE` / `RESTORE` / `EXTEND`；`UPDATE` 必须有 `proposed_changes`；`EXTEND` 必须有 `expires_at`。

批准：

```json
{ "confirmation_token": "<once>", "actor_label": "user" }
```

批准即执行；只写冻结的 `proposed_changes`，不接受批准时替换内容。

---

## 4. 错误码

### 4.1 顶层错误码

| code | HTTP | 含义 |
|---|---|---|
| `unauthorized` | 401 | 缺 Token / Token 不匹配 |
| `forbidden` | 403 | 通用拒绝 |
| `not_found` | 404 | 资源不存在 |
| `validation_error` | 422 | 请求校验失败 |
| `conflict` | 409 | 通用并发/状态冲突 |
| `database_error` | 503 | 数据库失败 |
| `mce_disabled` | 503 | `JME_MCE_ENABLED=0`，MCE 解析端点关闭 |
| `search_unavailable` | 503 | FTS5 不可用 |
| `budget_exceeded` | 503 | LLM 预算超限 |
| `extraction_failed` | 502 | 抽取失败 |
| `embedding_unavailable` | 503 | embedding 不可用 |
| `vector_index_error` | 503 | 向量索引失败 |
| `direct_write_disabled` | 403 | POST/PATCH 直写开关关闭 |
| `lifecycle_write_disabled` | 403 | import/merge/review/resolve 开关关闭 |
| `patch_bridge_removed` | 403 | 使用已删除的 PATCH 桥接头 |
| `approved_memory_protected` | 403 | 已审批记忆受保护字段缺授权 |
| `immutable_field` | 403 | 写 `id` / `created_at` / `source_candidate_id` |
| `modification_not_allowed` | 403 | 目标不适用修改流程 |
| `modification_token_invalid` | 403 | 令牌错误/过期/已用 |
| `modification_state_conflict` | 409 | 状态并发变化 / 已有不同 PENDING 申请 |
| `forget_approval_required` | 403 | DELETE/forget 缺已批准申请 |
| `forget_token_invalid` | 403 | 遗忘令牌无效 |
| `forget_request_state_conflict` | 409 | 遗忘状态冲突 |
| `model_approval_forbidden` | 403 | 模型/后台来源尝试审批 |
| `memory_not_forgettable` | 409 | 已删除/已合并/不可遗忘 |
| `correction_target_not_editable` | 422 | 纠正目标状态不允许 |
| `merge_source_not_mergeable` | 422 | 合并源已 MERGED/DELETED |
| `already_resolved` | 422 | 重复决策 |
| `non_human_actor_forbidden` | 403 | 生命周期写使用明显非人类 actor |

### 4.2 嵌套 `details.code`（常见）

`invalid_request_source`、`memory_already_deleted`、`memory_merged`、`forget_request_race`、`forget_request_not_pending`、`memory_not_approved`、`modification_request_conflict`、`modification_request_exists`、`field_not_allowed_for_kind`、`unknown_request_kind`、`empty_proposed_changes`、`field_not_proposable`、`status_requires_lifecycle_kind`、`already_archived`、`not_archived`、`expires_at_required`、`invalid_expires_at`、`modification_request_memory_mismatch`、`request_kind_mismatch`、`approval_basis_missing`、`approval_basis_changed`。

> 注意：`JmeError.code` 是**类属性**；`detail={"code":...}` 不会改变顶层 `error.code`。JW-00/JW-02 已因此新增异常子类。调用方应同时看顶层 `code` 与 `details.code`。

---

## 5. 路由顺序与冲突

`main.py` 故意把更具体的路由放在 `/{memory_id}` 之前：

1. `/hybrid-search`、`/context`、`/index/*`
2. `/candidates`、`/extract`、`/extraction/*`、`/block-events`、`/approval/recover`
3. `/summaries`、`/corrections`、`/merges`、`/expiring`、`/expired`、`/archive-records`、`/forget-*`、`/export`、`/import*`
4. `/{memory_id}` 及其子路径

新增静态路径必须放在 CRUD 路由之前，否则会被 `/{memory_id}` 捕获。

---

## 6. 未暴露 / 不存在的 API

| 期望 | 事实 |
|---|---|
| `/api/v1/jmr/*` | **存在**；见 JMR 报告与 `jme/app/api/routes/jmr.py` |
| `/api/v1/jkg/*` | **存在**；见 [`JKG-INT-03-API`](../03-功能模块/JKG/JKG-INT-03-API.md) |
| `/api/v1/jpa/*` | **不存在** |
| `/api/v1/cost/*` | **不存在**（App 成本页未接入；JMR-06 无 HTTP） |
| `/api/v1/auth/login` | **不存在**（无账号体系） |
| `/api/v1/devices/*` | 只有预留表，无路由 |
| 工具调用 / 执行 | **不存在** |
| 语音 | **不存在** |

---

## 7. App 视角的调用集合

`JmeClient` 实际实现了 18 个方法（`src/services/jme/jmeClient.ts`）：

`health`、`searchMemories`、`extractMemories`、`listCandidates`、`reviewCandidate`、`createMemory`（死代码，当前 UI 不调用）、`listMemories`、`archiveMemory`、`restoreMemory`、`createForgetRequest`、`approveForgetRequest`、`rejectForgetRequest`、`getForgetRequest`、`deleteMemory`、`exportMemories`、`importMemories`、`retrieveMemoryContext`、`resolveProjectContext`、`getMceStatus`。

> 其中 `createMemory` / `deleteMemory` / `exportMemories` / `importMemories` 在当前 UI 没有入口；`archiveMemory` / `restoreMemory` 对已审批记忆会 403（未接 modification request）。

---

## 8. 待核实

- 真实运行时的 OpenAPI 文档（`/docs`、`/openapi.json`）：本次未启动服务，未截图；代码层面 FastAPI 默认会暴露，但未验证。
- `memory-sources` 删除返回的 `unlinked_memories` 字段形状：本次只读代码，未实跑。
- LAN 测试页内部调用的完整清单：页面较大，未逐项列出；以 `lan_test.py` 为准。
- 生产环境是否启用 CORS / 非回环绑定：`[待核实]`。

---

*端点以 `jme/app/api/routes/*.py` 为准；新增端点后请同步本文与 `docs/DEVELOPMENT-STANDARDS.md` 的文档维护规则。*
