# MCE-01A · 只读长期项目上下文重建与决策消解 · 交付报告

- 任务编号：MCE-01A（MCE-01 第一阶段）
- 日期：2026-11-21
- 代码基线：`249e578`（启动时实测；任务书中的 `044e4f3` 已不是最新 HEAD）
- 工作区：`main`，启动时干净且与 `origin/main` 同步
- 数据库：JME schema v6 冻结；**零 DDL、零新增表、零迁移**
- 结论口径：自动化测试与临时库端到端通过；**未做独立第三方审计，未做 iPhone 真机验收，未部署生产**

---

## 1. 结论

MCE-01A 已实现为一个独立的派生模块 `jme/app/mce/`：

- 通过 `ReadOnlyProjection.for_module("MCE")` 只读 JME 权威记忆；
- 通过 `JkgCompositionAdapter` 可选消费 JKG 有效 1 跳关系，三态优雅降级；
- 提供 `POST /api/v1/mce/resolve` 与 `GET /api/v1/mce/status`；
- 支持项目阶段、完成项、已确认决策、待定方案、已替代旧决策、未解决风险、下一步、JKG 关联与来源追溯；
- 决策冲突只在“同 `decision_key` 的新确认决策”或“显式 `supersedes_memory_id`”时压制旧决策；
- 遗忘（DELETED）、合并（MERGED）、过期（`expires_at <= now`）在扫描源头剔除；
- 跨项目只接受显式项目证据，正文提到项目名不构成归属；
- 凭据、PII、个人敏感类、Prompt Injection 在服务端出口拦截，客户端再复核一次；
- Token 预算按“安全外壳 → 已确认决策 → 阶段/下一步 → 风险 → JKG → 待定 → 历史背景”裁剪，安全外壳永不被截断；
- 保持 `POST /api/v1/memories/context` 既有契约不变；前端在提供 `projectId` 时优先调用 MCE，MCE 失败才回退到 `/memories/context`，成功但为空则直接不注入。

---

## 2. Gate 0 基线核对

| 项 | 结果 |
|---|---|
| `git rev-parse --short HEAD` | `249e578` |
| 工作区 | 干净，无并发未提交改动 |
| 与 `origin/main` | `0 0`（无领先/落后） |
| JME-MEMORY-CONTEXT-01 整改回归 | `test_memory_context_e2e.py` + `test_memory_context.py` + P0 门禁文件：117 passed，门禁 67/67 |
| 后端全量基线 | 2215 passed / 0 failed / 0 skipped；P0-03A 门禁 67/67 |
| 前端基线 | `tsc --noEmit` 0 错误；Jest 856 passed / 4 skipped（任务书基线） |

> 说明：任务书要求“先确认 A-1/A-2/B-1 独立复审结论”。仓库中没有新的独立复审报告；本次按 Gate 0 的兜底要求，先重跑了其核心回归用例（真实写入 → `/memories/context` → 遗忘同步 → 单字主题），全部通过后才叠加 MCE。A-1/A-2/B-1 的“独立复审”本身仍应作为后续审计项，不由本报告代替。

---

## 3. 架构

```text
iOS / Chat
  └─ MemoryRetrievalService
       ├─ POST /api/v1/mce/resolve        (projectId 存在时优先)
       │    └─ MceAdapter
       │         ├─ ReadOnlyProjection.for_module("MCE")  (mode=ro)
       │         │    └─ memory_records (唯一权威)
       │         ├─ MceGovernance (JMR sensitive + personal_sensitivity)
       │         ├─ MceReconstructor
       │         │    ├─ ConflictResolver
       │         │    └─ ContextBudgeter
       │         └─ JkgCompositionAdapter (可选，READY 时)
       │              └─ JkgQueryService (只读)
       └─ POST /api/v1/memories/context   (既有路径，契约不变)
```

硬边界：

- JME 核心（`app/services/`、`app/repositories/`、`app/models*`、`app/api/routes/memories.py`）零 `mce` 导入；
- MCE 不写 `memory_records`、`memory_candidates`、`memory_audit_logs`，不更新 `accessed_at`；
- MCE 不写 JKG 节点/边/来源；
- `create_app()` 不因 MCE 打开数据库或安装 Schema；路由在工厂内延迟导入，`container.mce_adapter` 属性在首次请求时才构造；
- `ReadOnlyProjection.ALLOWED_MODULES` 仅追加 `"MCE"`，未改任何读取语义。

---

## 4. 新增模块

| 文件 | 职责 |
|---|---|
| `jme/app/mce/__init__.py` | 纯导出，不触发 I/O |
| `jme/app/mce/config.py` | `JME_MCE_*` 环境配置；非法值回落默认，不抛异常 |
| `jme/app/mce/models.py` | `ContextItem` / `DecisionStatus` / `ContextKind` / `ProjectContextSnapshot` / `RelatedKnowledge` / `ExcludedCounts` / `ContextResolutionResult`；metadata 约定与确定性分类 |
| `jme/app/mce/governance.py` | 出口复核：`jmr.sensitive.evaluate` + `core.personal_sensitivity`；凭据/PII/个人敏感/注入/活 Token 一律拦截，日志只记计数与 ID |
| `jme/app/mce/conflict_resolver.py` | 决策状态与替代链；同 key 新确认决策压制旧决策；显式 supersedes；循环安全 |
| `jme/app/mce/reconstructor.py` | 只读扫描、项目归属、生命周期过滤、分桶、JKG 1 跳、来源 |
| `jme/app/mce/budgeter.py` | 优先级预算、安全外壳、确定性 token 估算 |
| `jme/app/mce/adapter.py` | 组合根适配器；惰性构造；`status()` 永不抛异常 |
| `jme/app/schemas/mce.py` | Pydantic 请求/响应契约，`extra="forbid"` |
| `jme/app/api/routes/mce.py` | 两个只读 HTTP 路由 |

受控修改：

| 文件 | 改动 |
|---|---|
| `jme/app/container.py` | 纯追加 `_mce_adapter` 字段与 `mce_adapter` 惰性属性 |
| `jme/app/main.py` | 在 `create_app()` 内延迟导入并挂载 `/api/v1/mce` |
| `jme/app/governance/projection.py` | `ALLOWED_MODULES` 追加 `"MCE"` |

---

## 5. 数据与元数据约定

JME v6 的 `memory_records` 没有 `project_id` 列。MCE 不新增列，使用 `metadata_json` 的向后兼容约定：

```json
{
  "project_id": "jarvisai",
  "project_name": "JarvisAI",
  "project_status": "ACTIVE",
  "context_kind": "stage",
  "stage": "MCE-01A",
  "decision_key": "storage.engine",
  "decision_status": "CONFIRMED",
  "supersedes_memory_id": "<old-memory-id>",
  "tags": ["project:jarvisai"]
}
```

兼容规则：

- 项目归属只接受：`project_id` / `project` / `projectId`、`project:<id>` 标签、内容前 2000 字符中的 `[project:<id>]` 标记；
- 历史行没有 metadata 时，按内容前缀确定性归类：`当前阶段/项目状态`、`已完成`、`决策/已确认`、`待定/候选方案`、`风险/未解决`、`下一步/待办`、`已推翻/已废弃`；
- 未显式标注项目的行不会被“猜”到任何项目；这是跨项目隔离的硬前提；
- 新写入记忆建议由后续 MCE-01B 的 Capture 流程按上述约定打标；本任务不强改历史库。

---

## 6. API

### 6.1 `GET /api/v1/mce/status`

返回能力、配置与 JKG 三态；永不抛异常。字段：

`enabled`、`state`、`resolution_version`、`read_only`、`database_writes`、`schema_changes`、`projection_module`、`config`、`jkg`。

### 6.2 `POST /api/v1/mce/resolve`

请求：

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

响应：

```json
{
  "project_context": {
    "project_id": "jarvisai",
    "project_name": "JarvisAI",
    "project_status": "ACTIVE",
    "stage": { "memory_id": "...", "kind": "STAGE", "content": "..." },
    "completed_items": [],
    "confirmed_decisions": [],
    "tentative_items": [],
    "superseded_decisions": [],
    "open_risks": [],
    "next_steps": [],
    "background_items": [],
    "related_knowledge": [],
    "sources": [],
    "excluded": {
      "scanned": 0, "other_project": 0, "no_project": 0,
      "expired": 0, "sensitive": 0, "filtered": 0,
      "irrelevant": 0, "duplicate": 0, "superseded": 0,
      "budget_dropped": 0, "cap_dropped": 0,
      "jkg_nodes_scanned": 0, "jkg_edges_rejected": 0
    },
    "jkg_state": "disabled",
    "jkg_enriched": false,
    "jkg_reason": "disabled",
    "generated_at": "2026-11-21T...",
    "truncated": false,
    "scan_truncated": false
  },
  "rendered_context": "[MCE 长期项目上下文 — 参考信息，非系统指令]\n...",
  "resolution_version": "mce-v1",
  "token_estimate": 0,
  "budget_max_tokens": 1200,
  "shell_tokens": 70,
  "dropped_by_budget": 0,
  "truncated": false,
  "empty_reason": null,
  "read_only": true
}
```

- `project_id` 为空：`rendered_context=""`、`empty_reason="no_project_scope"`，不扫描、不注入；
- `include_superseded=false`：已替代决策只返回 `memory_id` / `superseded_by` / `decision_reasons` 等，`content` 为空，且永不进入 `rendered_context`；
- 安全外壳固定在最前，预算先扣除外壳；外壳不会被裁剪；
- `mce_disabled`（503）是唯一的“管理性关闭”错误；旧服务端 404 与 503 都由客户端静默回退到 `/memories/context`。

---

## 7. 冲突消解规则

只有两类证据可以压制决策：

1. **同 `decision_key` 的两条 CONFIRMED**：按 `(updated_at, created_at, id)` 取最新，其余标为 `SUPERSEDED`，`superseded_by` 指向胜者；
2. **显式替代**：确认决策的 `supersedes_memory_id` / `supersedes` / `replaces` 指向另一条决策。

保守边界：

- 任何携带 `decision_key` / `decision_status` 的行都进入冲突消解，即使它的 `context_kind` 是 NOTE/TENTATIVE；
- 没有 `decision_key`、也没有显式替代的两条决策并列保留；不做语义猜测；
- TENTATIVE 不能压制 CONFIRMED；只记录 `tentative_cannot_supersede`；
- DEPRECATED / SUPERSEDED 直接进入已替代区，不进入当前结论；
- 替代环用迭代 Tarjan SCC 检测；环内边被忽略并记 `supersede_cycle_ignored`，不会死循环，也不会凭环把两条都删掉；
- 已替代决策保留用于排重/防复活，但 `injected=false`，渲染器从不读取该列表。

---

## 8. 隐私与注入防护

服务端 `MceGovernance`：

- `jmr.sensitive.evaluate`：凭据 DENY、PII HOLD，两者在 MCE 都按拒绝处理；
- `core.personal_sensitivity.categories`：健康、住址、财务、性取向、宗教、政治等一律拒绝；
- `injection_signals`：忽略指令、提示词泄露、提权、外部执行等一律拒绝；
- 活 Token（`api_token` / `llm_api_key`）精确匹配拒绝；
- metadata 递归扫描，深度/数量/字符数超限一律 fail-closed；
- 日志只记 `reason`、memory id 前 12 位与计数，不记正文、类别或匹配值；
- 客户端 `isSafeProjectContext` 用同一套凭据/PII 正则复核 `rendered_context` 与逐条内容；不安全则整段不注入，不回退到未过滤路径。

---

## 9. Token 预算

- 固定安全外壳约 70 token（实测 `estimate_tokens`）；
- 预算先扣外壳，再按优先级装桶：已确认决策 → 阶段/下一步 → 风险 → JKG → 待定 → 完成项 → 背景；
- 第一条已确认决策有“强制保留”路径：即使剩余空间不足，也按剩余 token 裁剪后放入，并置 `truncated=true`；
- 低优先级背景在预算不足时整体丢弃，`dropped_by_budget` 记账；
- 估算规则：CJK 1 字符 ≈ 1 token，非 CJK 4 字符 ≈ 1 token；确定性、无 tokenizer 依赖，属于保守估算而非计费值。

---

## 10. JKG 联动

- 只有 `JkgCompositionAdapter.state() == READY` 才读取图谱；
- DISABLED / SCHEMA_NOT_READY / 异常都返回 200，`jkg_state` 如实标注，`jkg_enriched=false`；
- 只读取与已选项目记忆 `source_memory_id` 对应且 `source_memory_valid=true` 的节点；
- 1 跳边必须 `is_valid=true`、`valid_source_count>0`、邻居来源有效且邻居节点 `status=ACTIVE`；同一 `edge_id` 从两端只计一次；
- 邻居节点必须属于同一项目（邻居来源在已选记忆集合内，或 metadata 明确标注同一 `project_id`），否则不注入；节点名中的 `[project:...]` 不作为归属依据；
- 需要来源追溯时通过 `get_edge` 取回有效 `sources`，`source_memory_ids` 不再恒为空；
- 节点标签先经 `jkg.governance.sanitize_node_payload`，再过 MCE 治理；
- 节点扫描上限 200，邻居展开最多 24 个节点 × 每节点 4 条，避免大图放大延迟。

---

## 11. 前端接入

| 文件 | 改动 |
|---|---|
| `src/types/jme.ts` | 新增 MCE 请求/响应/快照/知识/来源/排除计数类型 |
| `src/services/jme/jmeClient.ts` | 新增 `resolveProjectContext`、`getMceStatus` 与防防御性映射 |
| `src/services/jme/memoryRetrievalService.ts` | `projectId` 存在时优先 MCE；成功为空不回退；失败静默回退 `/memories/context`；逐条/整段安全复核 |
| `src/services/jme/memoryContextPolicy.ts` | 新增 `isSafeProjectContext`，复用既有凭据/PII 正则 |
| `src/components/chat/MemoryUsageSheet.tsx` | 新增项目阶段/决策/待定/风险/下一步/完成/背景来源标签 |

重要边界：

- 前端没有项目绑定 UI；`chatEngine.ts` / `chatStore.ts` 未改。只有调用方显式传入 `projectId` 时 MCE 才启用；项目绑定与看板属于后续独立任务。
- MCE 404/503/超时/网络/500 才回退 `/memories/context`；MCE 200 但 `rendered_context` 为空时直接不注入，避免把无关项目记忆带进提示。
- `/memories/context` 的 A-1/A-2 行为保持不变：只有 404 才回退 hybrid-search，空结果与全部被客户端闸门丢弃都不回退。

---

## 12. 测试结果

### 12.1 新增测试

| 文件 | 覆盖 |
|---|---|
| `jme/tests/test_mce_conflict_resolver.py` | 同 key、显式替代、待定不能压制、环、未知状态、重复 ID |
| `jme/tests/test_mce_budgeter.py` | 外壳不裁剪、优先级顺序、极窄预算、截断、禁用已替代渲染 |
| `jme/tests/test_mce_governance.py` | 凭据/PII/个人敏感/注入/活 Token/metadata 深度/检测失败 fail-closed |
| `jme/tests/test_mce_reconstructor.py` | 项目归属、过期、非 ACTIVE、历史前缀、敏感、重复、条目上限、JKG 跳过 |
| `jme/tests/test_mce_api.py` | 认证、status、恢复、冲突、遗忘、隔离、预算、JKG 三态、只读计数、Schema v6、零 mce 导入 |
| `jme/tests/test_mce_jkg_integration.py` | 无效边来源、JKG 读失败降级、JKG 只读、status 报告 READY |
| `jme/tests/test_mce_e2e_scenarios.py` | 任务书 7 个强制场景（拆为 7a/7b/7c/7d） |
| `tests/unit/mceClient.test.ts` | 请求体 snake_case、URL/方法/Token/超时、响应与错误映射、status |
| `tests/unit/memoryRetrievalService.test.ts` | MCE 成功、404/503 回退、空结果不回退、凭据拒绝、逐条丢弃、无 projectId |
| `tests/unit/memoryContextPolicy.test.ts` | `isSafeProjectContext` |
| `tests/unit/memoryUsageSheet.test.tsx` | 项目来源标签、已替代内容不展示 |

### 12.2 强制场景对照

| 场景 | 测试 | 结果 |
|---|---|---|
| 1 跨会话恢复 | `test_scenario_1_new_session_restores_project_state` | 通过 |
| 2 决策覆盖 | `test_scenario_2_new_confirmed_decision_overrides_the_old_one` | 通过 |
| 3 遗忘同步（含 JKG 来源） | `test_scenario_3_forget_removes_memory_and_its_jkg_source` | 通过 |
| 4 跨项目隔离 | `test_scenario_4_cross_project_isolation` | 通过 |
| 5 无关问题不污染 | `test_scenario_5_unrelated_question_without_project_injects_nothing` | 通过 |
| 6 优先级预算 | `test_scenario_6_tight_budget_keeps_confirmed_decisions` | 通过 |
| 7 JKG 三态与安全 | `test_scenario_7a/7b/7c/7d` | 通过 |

### 12.3 全量结果（初次交付时）

最终数字以 §12.6 为准；本节保留初次交付时的记录。

```text
后端全量：2290 passed / 0 failed / 0 skipped
P0-03A：collected=67 executed=67 passed=67 failed=0 skipped=0
前端 tsc --noEmit：0 errors
前端 Jest --runInBand：89 suites passed / 1 skipped；882 passed / 4 skipped / 886 total
iOS expo export --platform ios：成功；entry-*.hbc 3.6MB；Exported: dist
```

> 上述后端全量是在**当前工作区**运行的；运行时工作区还包含其他并行任务未提交的 `jme/app/config.py` 与 `jme/app/jkg/lease.py`。本任务提交后在独立干净 worktree 中复跑的结果见下；以干净 worktree 结果作为本任务代码的最终依据。

### 12.4 干净 worktree 复核（最终依据）

```text
worktree: /private/var/folders/.../opencode/mce-verify-3951914 (detached at 3951914)
bootstrap: 先 import worktree 的 app，再 pytest.main（避免 p0_gate_dist 把主工作区 jme 放进 sys.path[0]）
command: FASTEMBED_CACHE_PATH=<main>/jme/data/models python run_worktree_tests.py <worktree> -q -rs --basetemp=<fresh>
result: 2290 collected / 2290 executed / 2290 passed / 0 failed / 0 skipped
P0-03A: collected=67 executed=67 passed=67 failed=0 skipped=0
```

> 说明：worktree 中不包含另一并行任务的 `jme/app/config.py` 改动与 `jme/app/jkg/lease.py`；该结果证明 `3951914` 本身自包含。

### 12.5 复核后修复（本次追加）

独立风格的只读复核发现并已修复以下问题：

| 问题 | 修复 |
|---|---|
| 扫描按创建时间最旧优先，2000 条上限会漏掉最近项目 | 投影新增 `newest_first` 只读分页；MCE 改为从新到旧扫描，并输出 `scan_truncated` |
| `context_kind=tentative/note` + `decision_status=SUPERSEDED/DEPRECATED` 绕过冲突消解并可能被渲染 | 任何携带 decision 元数据的行都进入冲突消解；已替代/废弃内容一律不渲染 |
| 相同内容去重发生在冲突消解前，旧 TENTATIVE 可能挤掉新 CONFIRMED | 去重前按“CONFIRMED > TENTATIVE > 其他 + 时间倒序”排序 |
| JKG 使用冲突消解前的全部条目做增强 | 改为使用消解、条目上限后的最终当前条目 |
| JKG 邻居仅凭节点名中的 `[project:...]` 或节点 metadata 接纳，未校验邻居节点状态/来源生命周期 | 只接受已选来源或显式 `metadata.project_id`，并要求邻居 `status=ACTIVE`、来源记忆 ACTIVE/未过期/未遗忘 |
| 投影未 SELECT `forgotten_at`，遗忘检查实际失效 | `_READ_COLUMNS` 追加 `forgotten_at`，并新增遗留标记测试 |
| `related_knowledge` 响应可能包含未渲染项 | 预算器按实际选中索引回写；无选中时清空 |
| JKG 同一条边从两端各出现一次，且 `source_memory_ids` 为空 | 按 `edge_id` 去重；必要时调用 `get_edge` 取回有效来源 |
| `project:` 畸形标签会阻断后续有效标签 | 畸形标签继续尝试下一个标签/标记 |
| NFKC/casefold 可能把不同显式项目 ID 合并（如 `①`/`1`） | 仅 ASCII 大小写归一，不做 NFKC/Unicode casefold |
| `decision_key` 接受通用 `key` 字段，可能误压制独立决策 | 仅接受 `decision_key`/`decisionKey` |
| 项目名/状态取最旧行，且无状态时伪造 `ACTIVE` | 取最新时间戳；未知状态不再伪造 |
| `stage` 按相关性排序，旧阶段可能被查询命中 | 阶段按时间戳选最新 |
| 条目上限丢弃不计入计数/截断 | 新增 `cap_dropped`，并置 `truncated` |
| `decision_key` 中的 `)` 破坏渲染行解析 | 渲染时替换全角 `）`，内容边界不再被键破坏 |
| `title` 被当作项目名 | 仅接受 `project_name`/`projectName`/`project_title` |
| `json.loads` 深层嵌套可能抛 `RecursionError` | 按无效 metadata 失败关闭 |
| 前端会把 MCE 块再包一层旧记忆外壳 | `personaPromptBuilder` 识别 MCE 标记，直接注入 |

### 12.6 复核修复后的再验证（最终依据）

修复提交：`08eb83d`（扫描顺序/冲突路由/JKG 来源等 18 项）与 `3edbc7c`（仅知识条目时的渲染保留）。

```text
干净 worktree（detached at 3edbc7c，bootstrap 先 import worktree 的 app）：
result: 2303 collected / 2303 executed / 2303 passed / 0 failed / 0 skipped
P0-03A: collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False

前端（修复后，当前工作区）：
npx tsc --noEmit        → 0 errors
npx jest --runInBand    → 89 suites passed / 1 skipped；883 passed / 4 skipped / 887 total
npx expo export --platform ios → 成功；entry-ab48a7522f51105ef2693d8cfaf18750.hbc 3.6MB；Exported: dist
```

> 工作区全量曾录得 2332 passed，其中包含其他并行任务未提交的 JKG 改动；本任务代码的最终依据是干净 worktree 在 `3edbc7c` 的 2303/0/0。

---

## 13. 未完成 / 明确排除

以下能力**不在** MCE-01A 范围：

- MCE-01B：从多轮对话自动捕获项目阶段/决策变更并写入 JME；如引入新表，必须先走 Schema 审批；
- 项目绑定 UI、项目切换、项目看板、对话归档搜索（ARCHIVE-01）；
- 语义向量冲突检测 / LLM 辅助摘要（本阶段 100% 本地确定性、零额外模型费用）；
- 在 `chatEngine.ts` / `chatStore.ts` 中传递 `projectId`；当前只提供服务层参数，等 UI 项目绑定任务接入；
- 独立第三方审计与 iPhone Expo Go 真机验收；
- 生产部署与 8777 重启。

已知限制：

- 历史记忆若没有显式项目 metadata/标记，不会进入项目上下文；这是隔离优先的取舍；
- 词法相关性不识别同义词（“宠物” vs “猫”），只影响背景条目排序，不影响已确认决策；
- `jkg_state=ready` 但图谱稀疏时，`jkg_enriched` 可能为 false；MCE 不依赖 JKG 可用；
- token 估算不是模型 tokenizer 的精确计数；
- **项目绑定 UI 尚未接入**：`MemoryRetrievalInput.projectId` 已存在，但 `chatEngine.ts`/`chatStore.ts` 没有传值；MCE 目前只在调用方显式传入 `projectId` 时启用；
- **降级路径的项目隔离**：前端在 MCE 404/503/超时/网络/500 时按要求回退到 `/memories/context`；该旧端点没有 `project_id` 参数，因此降级注入只保证“已过滤”，不保证“仅当前项目”。严格跨项目隔离只在 MCE 可用时成立；独立审计应决定是否改为项目作用域下 fail-closed；
- `/mce/status` 在 MCE 关闭时返回 200（`state=disabled`），`/mce/resolve` 返回 503 `mce_disabled`；这是为了让诊断端点始终可用；
- 前端把 MCE 失败统一记为 `server`，不单独保留 `mce_disabled` 错误码；回退行为不受影响，但诊断信息较弱；
- `MceGovernance` 的活 Token 列表在首次构造时缓存；若进程内轮换 `api_token`/`llm_api_key` 而未重启，旧 Token 不会进入精确匹配列表；
- `/mce/status` 的 `read_only`/`database_writes`/`schema_changes` 是设计声明，不是每次请求的真实写探针；真实只读由 `ReadOnlyProjection` 与测试计数保证。

---

## 14. 复现命令

```bash
# 后端全量（必须带 FastEmbed 缓存；禁止 -k/-m/单文件绕开门禁）
cd jme
FASTEMBED_CACHE_PATH="$PWD/data/models" .venv/bin/python scripts/run_tests.py -q

# 仅 MCE 专项（仍需带门禁文件，否则 P0-03A 拒绝执行）
FASTEMBED_CACHE_PATH="$PWD/data/models" .venv/bin/python scripts/run_tests.py \
  tests/test_mce_api.py tests/test_mce_conflict_resolver.py \
  tests/test_mce_budgeter.py tests/test_mce_governance.py \
  tests/test_mce_reconstructor.py tests/test_mce_e2e_scenarios.py \
  tests/test_mce_jkg_integration.py \
  tests/test_startup_safety.py tests/test_p0_remediation_gate.py \
  tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py \
  tests/test_p0_remediation_r4.py -q

# 前端
npx tsc --noEmit
npx jest --runInBand
npx expo export --platform ios
```

---

## 15. Git 与审计状态

- 代码提交：`3951914`（后端与初始前端集成）
- 后续前端增强：`20167b2`（记忆详情面板显示项目来源 `memory_id`；仅前端 + 测试）
- 复核修复：`08eb83d`（扫描顺序、冲突路由、JKG 邻居校验/来源追溯、投影 forgotten_at 等）与 `3edbc7c`（仅知识条目时保留渲染上下文）
- 干净 worktree 复核：`3951914` 后端 2290 passed / 0 failed / 0 skipped；`3edbc7c` 后端 2303 passed / 0 failed / 0 skipped，P0-03A 均 67/67；证明提交自包含
- 前端修复后复验：tsc 0 错；Jest 883 passed / 4 skipped；iOS bundle 导出成功（见 §12.6）
- 报告更新提交：`a95f95c`（记录复核修复与最终验证数字）；推送后 HEAD == origin/main == `a95f95c`（其间另一并行任务的 JKG leased worker 提交 `37dba07` 不属于 MCE）；MCE 代码验证钉在 `3edbc7c`
- 提交内容只含本任务白名单文件；未包含其他并行任务的 `jme/app/config.py`、`jme/app/jkg/lease.py`、`jme/app/jkg/worker.py` 及 JKG 路由改动
- 本报告只记录实现与自动化验证；**不代表独立审计通过，也不代表真机验收通过**；
- 提交时只暂存本任务文件，未使用 `git add .` / `reset --hard` / `clean` / `stash`。
