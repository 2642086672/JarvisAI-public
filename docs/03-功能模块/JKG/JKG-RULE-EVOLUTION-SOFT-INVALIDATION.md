# JKG 规则演化软失效（方向 B）

- 日期：2026-11-22
- 范围：`jme/app/jkg/{service,repository,ingestor,query}.py`、`jme/app/api/routes/jkg.py`、`jme/app/schemas/jkg.py`
- 迁移：**零 DDL**。复用 `jkg_nodes.status` / `jkg_edges.status` / `metadata_json`，Schema 仍 v6。

## 问题

`jkg-rules/2` 上线后，v1 遗留的 12/14 个派生节点不再被当前规则产出，但系统没有清理路径：
`sync_memory` 只处理边与来源失效，从不判断“节点是否还应存在”。用户仍会看到
「用户在物流快运行业」这类 PERSON 节点。

## 机制

`JkgService.reconcile_stale_nodes(limit=200, dry_run=True, extractor=None)`

1. 扫描至多 `limit` 个 `ACTIVE` 节点；
2. 收集每个节点的候选来源记忆 = 建立该节点的 `source_memory_id` ∪ 所有关联边的来源记忆；
3. 经 `ReadOnlyProjection` 读取每条记忆，用**当前规则**重新抽取；
4. 判定：
   - 任一可评估来源仍产出该节点（按 `(entity_type, normalized_key)` 或 `match_key` 比对）→ 保持 `ACTIVE`；
   - 全部可评估来源都不产出 → 节点与所有关联边标记 `INVALID`；
   - 没有可评估来源（记忆已遗忘/不存在/非有效状态）→ **不判定**，计入 `skipped.no_evaluable_source`；
5. 写入 `metadata_json.stale_invalidation = {reason, rule_version, invalidated_at}`；
6. `dry_run=true`（默认）只读不写，报告 `nodes_invalidated` / `edges_invalidated`。

可逆恢复：`upsert_node` 命中 `INVALID` 节点时翻回 `ACTIVE`；`JkgIngestor._write`
对已存在节点调用 `reactivate_node(node_id)`，因此“新规则/新记忆再次产出该节点”
即自动恢复，并在 `metadata_json` 记录 `reactivated_at`。

## 只读查询契约

不改变既有的“节点永不隐藏”契约（`/nodes` 默认仍返回全部节点，携带
`source_memory_status`）。新增的是**清晰区分**：

- `/overview → counts.active_nodes / counts.invalid_nodes`（精确 `COUNT(*)`）；
- `/nodes?status=ACTIVE|INVALID` 显式筛选（原已存在）；
- 节点 payload 的 `status` 字段（原已存在）。

## 运维入口

`POST /api/v1/jkg/sync/reconcile-stale-nodes?dry_run=true&limit=200`

- 默认 `dry_run=true`（预览）；
- `dry_run=false` 才会写入；
- 幂等：第二次执行对已 `INVALID` 的节点不再重复处理。

## 回归测试

`jme/tests/test_jkg_stale_nodes.py`（7 例）：

- `test_twelve_v1_garbage_nodes_are_soft_invalidated` —— 12 类 v1 垃圾全部 `INVALID`，
  2 个合法节点保持 `ACTIVE`，关联边级联失效，二次执行幂等；
- `test_unevaluable_sources_are_skipped_not_invalidated` —— 遗忘记忆不构成陈旧证据；
- `test_reactivation_via_upsert_restores_active` / `test_reactivation_via_ingest_restores_active`
  —— 可逆恢复（含 `reactivated_at` 标记）；
- `test_http_preview_then_apply_and_overview_counts` —— HTTP 预览/执行 + overview 计数；
- `test_stale_reconcile_requires_token` —— 需要共享 Token。

## 已知边界

- 只处理“当前规则不再产出”的节点；规则**改名**（同名不同 key）会表现为旧节点失效 +
  新节点新增，属于预期语义。
- 抽取使用空 `exact_tokens`：含活凭据的记忆不会因隐私原因被判为“不再产出”，
  方向保守（宁可保留，不误失效）。
- 单次最多扫描 1000 个节点、每节点最多 200 条关联边；`truncated` / `scanned_total`
  如实报告窗口是否覆盖全表。