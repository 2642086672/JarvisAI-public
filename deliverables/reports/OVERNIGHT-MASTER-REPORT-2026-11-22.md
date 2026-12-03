# OVERNIGHT-MASTER 晨间执行总报告

- 任务：`OVERNIGHT-MASTER-2026-11-22`（审计清零 + JKG 软失效 + JMR 治理 + 统一闭环）
- 执行窗口：2026-11-21 17:00 → 2026-11-22（本地，无人值守）
- 启动基线：`3d6b23b`（任务书基线 `6e71cf6` + 1 个既有 docs 提交）
- 结束 HEAD / origin/main：`9f3fbb4`（一致，已推送）
- 结论：**5 个阶段全部完成并逐个提交；干净 worktree 全量 2465 passed / 0 failed / 0 skipped，P0-03A 67/67 `collect_only=False`。**

---

## 1. 五阶段完成状态与提交

| 阶段 | 内容 | Commit |
|---|---|---|
| 1 | A-1 JKG 游标停摆 + C-1 孤儿向量复活 | `45f3b59` |
| 2 | B 级缺陷清零（A-2 / B-1a / C-2 / D-1~D-4 / A-5 / MCE B-2） | `e8d6366` |
| 2 | 前端 MCE 项目作用域 fail-closed（B-1） | `9aac904` |
| 3 | JKG 陈旧派生节点可逆软失效（方案 B） | `d4b09d7` |
| 4 | 治理启用分层事实 + 启用条件/迁移方案（方向 D） | `9b26ab8` |
| 5 | 统一 JME-JMR-JKG-MCE 闭环 e2e（方向 F） | `9f3fbb4` |

### 1.1 阶段 1（`45f3b59`）

- **A-1**：`lifecycle.tick()` 在 60s 重叠窗口内以「页末行 + 同 tick 续读」推进游标；`initializer._hand_over` 的排空判据改为真实排空（不再以 `entries_read < page` 判定）。
- **C-1**：`AutoMemoryService` 注入已接线的 `memory_service`（`container.py`），`auto_merge`/`auto_expire` 真实删除/重索引向量；`hybrid_search` 融合阶段对所有 vector-only 命中复核 `rec.status == requested_status`。
- 回归：`test_burst_inside_overlap_window_advances_cursor_and_consumes_tail`、`test_continuation_drains_multiple_pages_in_one_tick`、`test_vector_only_hit_cannot_revive_a_retired_memory`（ACTIVE/ARCHIVED/MERGED/DELETED 四态参数化）、`test_container_auto_memory_shares_the_wired_vector_backend`、`test_container_auto_merge_really_cleans_vector_points`。

### 1.2 阶段 2（`e8d6366` + `9aac904`）

| 缺陷 | 修复 | 回归用例 |
|---|---|---|
| A-2 | lifecycle `_state()` 传入 `JME_JKG_ENABLED` | `test_env_only_enablement_makes_lifecycle_ready`、`test_env_kill_switch_disables_lifecycle_without_consuming_feed` |
| B-1a | 单字主题需「框架词 + 独立词边界」 | `test_single_char_topic_rejects_compound_words`、`test_single_char_topic_keeps_independent_word_hits`、`test_compound_words_with_frame_are_not_injected` |
| B-doc | MEMORY-CONTEXT-01 报告 §12/16/17 计数更正 + 新增 §18 | — |
| C-2 | 数值/金额/日期更正优先于 DUPLICATE 捷径 | `test_numeric_correction_is_not_a_duplicate`、`test_numeric_facts_canonicalise_amounts_and_dates`、`test_auto_remember_numeric_correction_is_held_not_discarded`、`test_auto_remember_marked_numeric_correction_updates` |
| D-1 | 非法 `status`/`rule`/`conflict_class` → 422 | `test_invalid_proposal_filters_return_422`、`test_invalid_conflict_class_returns_422` |
| D-2 | `/jmr/status` 实读自动执行授权；审计 `NOT_VERIFIED` + 独立 `automation_policy` | `test_status_reflects_real_auto_execute_state`、`test_automated_review_audit_is_honest_about_verification`、`test_human_review_has_no_automation_policy` |
| D-3 | 容器路径 token/call/rate/task_budget env 真实生效 + JMR-06 文档更正 | `test_container_path_p1_env_limits_take_effect`、`test_container_path_jmr_cost_env_wins_over_p1`、`test_container_path_unset_env_keeps_zero_limits` |
| D-4 | 隐私/安全闸门统一 `exact_tokens` | `test_run_memory_type_with_live_token_is_blocked`、`test_pause_reason_with_live_token_is_blocked`、`test_review_reason_with_live_token_is_blocked`、`test_review_corrected_content_with_live_token_is_blocked` |
| A-5 | `config.py` 行尾 CR 清理 | — |
| MCE B-2 | `truncated` 保留 cap/scan 标志 | `test_cap_only_truncation_keeps_project_context_truncated_true`、`test_tight_budget_empty_query_drops_background_by_budget` |
| MCE B-1 | 项目作用域 MCE 失败 fail-closed | `memoryRetrievalService.test.ts` 404/503/500/timeout/network 五例（`retrieveMemoryContext` 未被调用） |

### 1.3 阶段 3（`d4b09d7`）

- `JkgService.reconcile_stale_nodes(limit, dry_run=True, extractor)`：节点候选来源 = 建立来源 ∪ 关联边来源；当前规则全部不再产出 → 节点与关联边 `INVALID`（零 DDL、不删除、`metadata_json.stale_invalidation` 留痕）。
- 可逆：`upsert_node` / `JkgIngestor._write → reactivate_node()` 恢复 ACTIVE（记录 `reactivated_at`）。
- 只读契约：`/overview → active_nodes / invalid_nodes`；`/nodes?status=INVALID` 显式筛选（默认仍不隐藏，保持既有分页/统计契约）。
- 入口：`POST /api/v1/jkg/sync/reconcile-stale-nodes`（默认 `dry_run=true`）。
- 回归（7 例）：`test_twelve_v1_garbage_nodes_are_soft_invalidated`、`test_unevaluable_sources_are_skipped_not_invalidated`、`test_reactivation_via_upsert_restores_active`、`test_reactivation_via_ingest_restores_active`、`test_http_preview_then_apply_and_overview_counts`、`test_stale_reconcile_requires_token`（+ 路由清单/计数契约 4 处更新）。
- 文档：`docs/03-功能模块/JKG/JKG-RULE-EVOLUTION-SOFT-INVALIDATION.md`。

### 1.4 阶段 4（`9b26ab8`）

- `/api/v1/p1/status` 与 `/api/v1/jmr/status` 分层暴露：`p1_schema_installed` / `governance_runtime_active` / `activation_source` / `settings_schema_flag`（+ `install_marker_not_activation` 语义标注）；单一事实来源 `p1_gate.activation_source()`。
- 临时库兼容性：JME 写入 → JMR run → JKG tick → 三端点一致，全部通过；裸 SQL 写被门禁拒绝（预期）。
- **发现阻塞项 B-1**：门禁激活后，引用 `memory_records` 的 DDL（含 `CREATE TABLE IF NOT EXISTS`）被连接级门禁拒绝 → 必须先装 schema 再启用。已用 `test_schema_install_after_activation_is_refused_by_the_gate` 钉死，并在迁移文档写入强制顺序。
- 回归（4 例）+ 文档：`docs/04-开发记录/JME-AUTO-MEMORY-LOOP-01/JMR-GOVERNANCE-READINESS-AND-MIGRATION.md`（启用条件清单、迁移步骤、回滚、阻塞项）。

### 1.5 阶段 5（`9f3fbb4`）

- 新增 `jme/tests/test_unified_memory_loop_e2e.py`（4 例，全临时库、核心链零 mock）：
  1. `test_graph_build_from_real_writes_survives_a_large_audit_batch`（260 条真实审计行 + 两 tick 游标推进到 feed 末尾）；
  2. `test_mce_restores_project_state_with_jkg_one_hop`（决策/风险/阶段恢复 + WORKS_ON 1 跳注入）；
  3. `test_auto_governance_retirement_never_resurrects_memories`（merge/expire 后 ACTIVE 检索不复活）；
  4. `test_two_step_forget_clears_memory_graph_and_mce_injection`（真实两步遗忘 → 边全失效 → MCE 不再注入）。
- 顺带修复集成缺口 G-1：ingestor 把记忆的显式 `project_id` 传播到节点 `metadata_json`，MCE 1 跳不再只能依赖手工写入的节点元数据。

---

## 2. 最终验证（干净 worktree + 前端）

后端（detached worktree @ `9f3fbb4`，bootstrap 将 worktree `jme` 置于 `sys.path[0]` 并先 import `app`）：

```
[bootstrap] app package pinned to .../jarvisai-final-wt/jme/app/__init__.py
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=2465 executed=2465 passed=2465 failed=0 skipped=0 collect_only=False
2465 passed, 1 warning in 237.73s
```

前端（同一 HEAD 干净 worktree，`node_modules` 只读软链）：

```
npx tsc --noEmit      → 0 错误
npx jest --runInBand  → 89 suites passed（1 skipped）；886 passed / 4 skipped / 0 failed
npx expo export --platform ios → Exported: .../ios-bundle-final（entry-*.hbc 3.6MB）
```

> 说明：主工作树 `npx tsc` 会被未跟踪的 `JarvisMind/` 目录报错；该目录非本任务产出、未被提交、未被修改，因此最终 tsc 在干净 worktree 中验证。

---

## 3. 安全核验

| 项 | 结果 |
|---|---|
| 生产库 `jme/data/jme.db` | 零触碰（全部测试为会话临时库） |
| 8777 服务 | 未重启、未操作 |
| `.jme_token` / `.p1_grant_key` | 未读取、未打印 |
| `migrations.py` | 未修改；Schema 仍 v6，零 DDL、零新增表 |
| `conftest.py` / `test_startup_safety.py` / `p0_gate_dist/` | 未修改 |
| 生产治理开关 | 保持关闭（`governance_active` 未开启；`JME_P1_GOVERNANCE_ENABLED` 未设置） |
| JMR 自动执行 | 未开启（仅测试内临时库验证） |
| 无关文件 | `JarvisMind/`、两份审计报告等未跟踪内容全部原样保留；每次提交均显式列文件 |
| 既有测试 | 无删除、无弱化、无 skip；仅 3 处“路由清单/计数契约”随新能力同步更新 |

---

## 4. 未完成项与 Qwen4-Max 复审建议范围

1. **B-1（阻塞，需安全专项）**：门禁激活后拒绝一切引用 `memory_records` 的 DDL。当前以“先装表、后启用”规避；是否把纯 DDL 排除出门禁需独立安全评审。
2. **JKG 软失效未对生产数据执行**：机制与测试完成，但按安全铁律未触碰生产库。生产 12 个 v1 垃圾节点仍需一次显式 `POST /sync/reconcile-stale-nodes?dry_run=false`（建议先 dry_run 复核）。
3. **`test_mce_api.py` 顺序依赖**：静态排查未发现共享全局状态；同一棵树连续 4 次全量绿。未做随机顺序（未装 `pytest-randomly`），建议复审时加 `-p randomly` 独立验证。
4. **A-1 语义边界**：同一 60s 窗口内的数据会被后续 tick 幂等重读（游标已到末尾、不丢行）。复审可确认该行为与 worker/finalizer 的排空判据一致。
5. **MCE 1 跳起点约束**：知识只从“被选入项目上下文的记忆节点”出发（设计如此）。e2e 用 `context_kind=completed` 覆盖；复审可评估是否需要扩展到全部项目记忆。
6. **G-1 遗留**：本次之前创建的节点不会自动补 `project_id` 元数据，需重新 ingest 或另行回填。
7. **JMR-06 §19.1**：`JME_JMR_COST_GLOBAL_BUDGET_CNY` 在容器路径仍被 `JME_LLM_BUDGET_CNY` 遮蔽（文档已注明，未改代码）。
8. 建议复审顺序：`45f3b59`（A-1/C-1 正确性）→ `e8d6366`（B 级闭环）→ `d4b09d7`（软失效可逆性/不误伤）→ `9b26ab8`（治理分层与 B-1）→ `9f3fbb4`（闭环真实性）。

---

## 5. 复现命令

```bash
cd jme
FASTEMBED_CACHE_PATH=$PWD/data/models .venv/bin/python scripts/run_tests.py -rs -p no:cacheprovider
cd ..
npx tsc --noEmit && npx jest --runInBand
npx expo export --platform ios --output-dir "$TMPDIR/ios-bundle"
```

干净 worktree 终验：`git worktree add --detach <tmp> HEAD`，用 bootstrap 将 `<tmp>/jme` 置于 `sys.path[0]` 并先 `import app`，再运行同一命令。