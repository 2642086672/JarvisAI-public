# JKG-INT-04 · JME 生命周期同步 —— 阶段报告

> 阶段：JKG-INT-04
> 状态：**已实现，主 Agent 待验收**
> 设计依据：`docs/03-功能模块/JKG/JKG-INT-00-Integration-Design.md` §9 阶段 3、§10 D7/D8/D9/D17
> 说明文档：`docs/03-功能模块/JKG/JKG-INT-04-Lifecycle.md`

本报告不声称独立审计通过。所有结论都是本阶段的实现者视角，等主 Agent 验收。

---

## 1. 文件清单与行数

### 1.1 新增文件

| 路径 | 行数 | 说明 |
|---|---|---|
| `jme/app/jkg/extraction.py` | 667 | 交付物 A：纯规则抽取 + 隐私门（纯函数，零 I/O） |
| `jme/app/jkg/lifecycle.py` | 851 | 交付物 C：`JkgLifecycleSync`（被动 tick / reconcile） |
| `jme/tests/test_jkg_extraction.py` | 722 | 抽取器回归（66 用例） |
| `jme/tests/test_jkg_lifecycle.py` | 1274 | 六类生命周期 + 游标/幂等/失败隔离（74 用例） |
| `jme/tests/test_jkg_sync_api.py` | 406 | INT-04 HTTP 面（32 用例） |
| `jme/tests/test_jkg_audit_feed.py` | 272 | 只读审计 feed 边界（25 用例） |
| `docs/03-功能模块/JKG/JKG-INT-04-Lifecycle.md` | — | 交付物 F：说明文档 |
| `docs/04-开发记录/JKG/JKG-INT-04-Report.md` | — | 本文件 |

### 1.2 修改文件 —— 逐行性质

下面每个文件都明确区分「**纯追加**」（只有 `+` 行，没有 `-` 行）与「**修改既有行**」。
`git diff --stat` 的实测结果（`--stat` 的每行数字是新增+删除的**合计**，不是纯新增行数）：

```
 jme/app/api/routes/jkg.py        | 103 +++++++++++++++++
 jme/app/container.py             |  16 +++
 jme/app/governance/projection.py |  86 ++++++++++++++
 jme/app/jkg/repository.py        |  23 ++++
 jme/app/schemas/jkg.py           | 239 +++++++++++++++++++++++++++++++++
 jme/tests/test_jkg_api.py        |  57 +++++++++-
 6 files changed, 519 insertions(+), 5 deletions(-)
```

（`test_jkg_api.py` 行的 57 = 52 新增 + 5 删除，与短统计 519 一致：
103+16+86+23+239+52 = 519。）

| 文件 | 新增行 | 删除行 | 性质 |
|---|---|---|---|
| `jme/app/governance/projection.py` | 86 | **0** | **纯追加** |
| `jme/app/jkg/repository.py` | 23 | **0** | **纯追加** |
| `jme/app/schemas/jkg.py` | 239 | **0** | **纯追加** |
| `jme/app/api/routes/jkg.py` | 103 | **0** | **纯追加** |
| `jme/app/container.py` | 16 | **0** | **纯追加** |
| `jme/tests/test_jkg_api.py` | 52 | 5 | **修改既有行**（见下） |

验证方式（只读）：`git diff <file> | grep -E "^-[^-]"` 对前五个文件返回空，对
`test_jkg_api.py` 返回 5 行，全部落在被替换的两个测试函数体内。

> **后续注记（INT-04 验收后的文档修正）：** 上面这张表记录的是**本阶段自身的 diff**。
> 验收阶段修正了 `jme/app/api/routes/jkg.py` 的模块 docstring（原文写着「GET only /
> No POST/PATCH/DELETE is registered」，在引入两个 POST 后已不成立），因此**当前工作区**
> 跑 `git diff` 会看到该文件 `+117 / −6`，不再是「纯追加」。这 6 行删除全部落在模块
> docstring 内，**没有任何函数体、装饰器、类型或路由路径被改**；本阶段自身确实是纯追加。
> 同理，全量测试数后来从 1942 变为 1947（新增用例，不是本阶段报告的改动）。

#### `jme/app/governance/projection.py` —— 纯追加，86 行

新增三处，既有方法 / 常量 / `_READ_COLUMNS` 一行未改：

1. 模块级 `_AUDIT_PAGE_MAX = 1000`（分页硬上限）；
2. 模块级私有 `_query_audit_by_token(...)` 与 `_read_audit_entries(db_path, ...)`，
   沿用既有的 token → `_path_for` → `_open_readonly`（`mode=ro`）路径；
3. `ReadOnlyProjection.read_audit_entries(...)`（走自己的 `_db_path`）与
   `ModuleProjection.read_audit_entries(...)`（走自己的 token）。

`assert_read_only()` 的两个方法体**都没改**：新方法名 `read_audit_entries` 不以
write/save/create/update/delete/insert 开头，因此 `write_methods` 仍为 `[]`、
`read_only` 仍为 `True`，有测试锁住。

#### `jme/app/jkg/repository.py` —— 纯追加，23 行

只新增 `distinct_source_memory_ids_after(after_memory_id, limit)`。
既有 `distinct_source_memory_ids(limit)` **未改**：它仍是一次有界全扫，被既有的
`JkgService.reconcile` 使用，语义不能漂移。

#### `jme/app/schemas/jkg.py` —— 纯追加，239 行

只追加新模型：

* `JkgSyncStatusResponse` / `JkgSyncTickResponse` / `JkgSyncReconcileResponse`
* `JkgSyncErrorItem` / `JkgSyncCursor`
* `JkgExtractionPrivacy` / `JkgExtractionNode` / `JkgExtractionEdge`
  / `JkgExtractionRejection` / `JkgExtractionPreviewResponse`

既有的 7 个响应模型一行未改。

#### `jme/app/api/routes/jkg.py` —— 纯追加，103 行

只追加 4 个路由（既有 7 个 GET 的装饰器与函数体一行未改）：

| 方法 | 路径 |
|---|---|
| `GET` | `/sync/status` |
| `POST` | `/sync/tick` |
| `POST` | `/sync/reconcile` |
| `GET` | `/extraction/preview/{memory_id}` |

全部走既有的 `token_dependency`，`main.py` 里的 router 注册处未动（不重复注册）。

#### `jme/app/container.py` —— 纯追加，16 行

只新增 `jkg_lifecycle_sync` 惰性属性（与既有 `jkg_adapter` / `jkg_service` 同一写法）。

#### `jme/tests/test_jkg_api.py` —— 修改既有行，+52 / −5

改动落在**两个**测试函数体里：`test_router_exposes_only_get_methods`（删 4 行、改写断言）
与 `test_all_jkg_paths_are_registered_under_the_expected_prefix`（删 1 行、把路径白名单
从 7 条扩到 11 条）。

被删的 5 行：

```
-    """JKG 路由表里不存在任何写方法：结构上就无法建表或改图。"""
-    methods = set()
-        methods.update(getattr(route, "methods", set()) or set())
-    assert methods == {"GET"}
-        assert set(schema["paths"][path]) == {"get"}
```

**没有删除该测试**，只把断言换成更精确的三条（并在 docstring 里写明放宽理由）：

1. 图**数据**端点（`/nodes*`、`/edges*`、`/overview`、`/status`、`/extraction/preview*`）
   全部只有 `GET`；
2. `POST` 只出现在 `/sync/tick` 与 `/sync/reconcile`，**数量正好 2**；
3. 没有任何 `PUT` / `PATCH` / `DELETE`。

同时把 `test_all_jkg_paths_are_registered_under_the_expected_prefix` 里的路径白名单
从 7 条扩到 11 条（新增的 4 个路径），并逐条断言方法集合 —— 这是既有测试的必要更新，
否则它会因为「路径列表变长」而失败。

---

## 2. 测试尾行（原样粘贴）

### 2.1 后端全量

```
$ cd jme && ./.venv/bin/python -m pytest -p no:cacheprovider -q
[P0-03A GATE(plugin)] RESULT collected=1942 executed=1942 passed=1942 failed=0 skipped=0 collect_only=False
```

### 2.2 新增套件 + 安全/整改套件（P0-03A 门禁要求一起跑）

单文件运行会被 P0-03A 门禁拒绝（它同时要求安全 27 条与整改 40 条在场），退出码 2。
所以必须把安全与整改套件一起带上：

```
$ cd jme && ./.venv/bin/python -m pytest -p no:cacheprovider \
    tests/test_jkg_lifecycle.py tests/test_jkg_extraction.py \
    tests/test_startup_safety.py tests/test_p0_remediation_gate.py \
    tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py \
    tests/test_p0_remediation_r4.py -q
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=207 executed=207 passed=207 failed=0 skipped=0 collect_only=False
```

同样的组合加上 `test_jkg_sync_api.py` / `test_jkg_audit_feed.py` 后：

```
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=264 executed=264 passed=264 failed=0 skipped=0 collect_only=False
```

（264 = 66 抽取 + 74 生命周期 + 32 同步 API + 25 审计 feed + 27 安全 + 40 整改）

### 2.3 前端（本轮不改后端共享类型，仅作回归证明）

```
$ npx tsc --noEmit
（无输出，退出码 0）

$ npx jest
Test Suites: 1 skipped, 88 passed, 88 of 89 total
Tests:       4 skipped, 807 passed, 811 total
```

---

## 3. 总数 / 通过 / 失败 / 跳过

| 口径 | 总数 | 通过 | 失败 | 跳过 |
|---|---|---|---|---|
| 后端全量 | 1942 | 1942 | **0** | **0** |
| 本轮新增 | 197 | 197 | 0 | 0 |
| 前端 jest | 811 | 807 | 0 | 4（既有跳过，非本轮引入） |

新增 197 用例的来源：

| 文件 | 用例数 |
|---|---|
| `test_jkg_extraction.py` | 66 |
| `test_jkg_lifecycle.py` | 74 |
| `test_jkg_sync_api.py` | 32 |
| `test_jkg_audit_feed.py` | 25 |

基线 1745 → 1942，差值 197，与上表一致。

---

## 4. 六类生命周期：测试名与结论

### 4.1 新增（`CREATE`）

| 测试 | 结论 |
|---|---|
| `test_create_audit_is_processed_by_the_tick` | `entries_read=1`、`memories_processed=1`、memory 在 `processed_memory_ids` 里 |
| `test_create_does_not_write_the_graph` | 三张 `jkg_*` 表行数前后都是 0 —— **无自动写图** |
| `test_create_does_not_touch_the_authority_table` | `memory_records` 摘要不变 |
| `test_create_advances_the_cursor` | `cursor_after.id` 等于该审计行 id，且已落 `system_settings` |
| `test_create_reports_no_unknown_actions` | `unknown_actions == []` |

### 4.2 修改（`UPDATE` / `CORRECTION_*`）

| 测试 | 结论 |
|---|---|
| `test_update_marks_every_source_stale` | 全部来源 `invalidated_at` 非空、`invalidation_reason == "CONTENT_UPDATED_STALE"` |
| `test_update_turns_the_edge_invalid` | 关联边 `status == "INVALID"` |
| `test_stale_reason_does_not_start_with_the_auto_prefix` | `not STALE_REASON.startswith("MEMORY_")` |
| `test_a_second_sync_memory_does_not_revive_a_stale_source` | **关键**：再调 `sync_memory` 也不清 stale，边仍 `INVALID` |
| `test_a_second_tick_does_not_double_count_stale` | 第二次 `marked_stale == 0`（幂等） |
| `test_correction_action_is_treated_as_content_changing` | `CORRECTION_RESOLVE` 同样触发 stale |
| `test_correction_actions_are_not_reported_as_unknown` | 前缀类不进 `unknown_actions` |
| `test_update_on_a_memory_without_sources_marks_nothing` | 无派生行时空操作，不报错 |

### 4.3 遗忘（`FORGET_*`，走真实批准链）

| 测试 | 结论 |
|---|---|
| `test_forget_approval_invalidates_the_source` | 经 `ForgetApprovalService.approve` 真实两步批准 → `DELETED` → tick → 来源失效、边 `INVALID` |
| `test_forget_is_idempotent_across_two_ticks` | 第二次 tick `sources_invalidated == 0` |
| `test_api_no_longer_reports_a_forgotten_relation_as_valid` | `GET /edges/{id}` 的 `is_valid == False`、来源 `is_valid == False` |
| `test_forget_hides_the_relation_from_the_default_edge_list` | `GET /edges` 默认列表不再返回它 |

### 4.4 软删除 / 自动过期（`SOFT_DELETE` / `AUTO_EXPIRE`）

| 测试 | 结论 |
|---|---|
| `test_soft_delete_invalidates_the_source` | `sources_invalidated == 1`、边 `INVALID` |
| `test_auto_expire_invalidates_the_source` | 同上 |
| `test_a_physically_removed_memory_cannot_leave_orphan_sources` | 契约断言：`ON DELETE CASCADE` 让孤儿来源行在库里无法存在（详见 §6.2） |

### 4.5 归档 / 恢复（`ARCHIVE` / `RESTORE`）—— 锁住「归档≠删除」

| 测试 | 结论 |
|---|---|
| `test_archive_keeps_the_source_valid` | `invalidated_at is None`、`invalidation_reason is None`、边仍 `ACTIVE`、`sources_invalidated == 0` |
| `test_archived_source_is_reported_as_archived_but_valid` | 节点 API：`source_memory_status == "ARCHIVED"` 且 `source_memory_valid is True` |
| `test_restore_from_archive_changes_nothing` | `ARCHIVED → ACTIVE` + `RESTORE` → 来源仍有效、`sources_reactivated == 0`（无多余变更） |
| `test_archive_after_delete_does_not_resurrect` | 先删后归档 → 边恢复 `ACTIVE`（归档是合法状态，不是复活旧事实） |

### 4.6 合并（`MERGE_CONFIRM`）

| 测试 | 结论 |
|---|---|
| `test_merge_invalidates_the_absorbed_memory_only` | 被并记忆的边 `INVALID`，产品记忆的边仍 `ACTIVE` |
| `test_merge_leaves_the_product_memory_valid` | 产品来源 `invalidated_at is None` |
| `test_merge_actions_are_not_reported_as_unknown` | `MERGE_CONFIRM` / `MERGE_SOURCE` 都被识别 |

### 4.7 跨类共性要求

| 要求 | 测试 |
|---|---|
| 多来源：遗忘 A 后边仍 `ACTIVE`、`valid_source_count=1` | `test_one_of_two_sources_forgotten_keeps_the_edge_active`、`test_one_of_two_sources_forgotten_reports_one_valid_source`、`test_both_sources_forgotten_invalidates_the_edge` |
| 单条失败隔离 | `test_one_failing_memory_does_not_stop_the_batch`、`test_a_failure_still_advances_the_cursor`、`test_the_error_record_never_contains_the_exception_text`、`test_failure_does_not_abort_the_stale_pass_for_other_memories` |
| 游标 / 幂等 / 恢复 / 重放 | `test_two_ticks_do_not_reprocess_the_same_entries`、`test_a_corrupt_cursor_is_recovered_from_the_beginning`、`test_a_cursor_with_the_wrong_shape_is_also_recovered`、`test_an_absent_cursor_is_not_reported_as_recovered`、`test_rebuild_cursor_replays_history` |
| 重叠窗口 | `test_an_entry_inside_the_overlap_window_is_not_missed`、`test_an_entry_outside_the_overlap_window_is_not_replayed`、`test_overlap_seconds_is_reported_in_the_payload` |
| dry_run | `test_dry_run_writes_no_cursor`、`test_dry_run_writes_no_graph_rows`、`test_dry_run_still_reports_what_it_would_do`、`test_dry_run_leaves_the_authority_table_untouched` |
| 关闭态 / 未装表 | `test_disabled_adapter_skips_the_tick_and_touches_nothing`、`test_disabled_adapter_writes_no_cursor`、`test_schema_not_ready_skips_without_raising_or_creating_tables`、`test_status_creates_no_tables_when_they_are_absent` |
| reconcile 游标 | `test_reconcile_walks_all_memories_in_pages`、`test_reconcile_reports_has_more_correctly`、`test_reconcile_next_cursor_advances_monotonically`、`test_reconcile_isolates_a_failing_memory`、`test_reconcile_does_not_reuse_the_unpaginated_service_method` |
| B-3 读时一致 | `test_read_side_validity_matches_the_authority_after_a_tick`、`test_node_detail_validity_is_consistent_after_an_archive` |
| 不写权威 | `test_create_does_not_touch_the_authority_table`、`test_dry_run_leaves_the_authority_table_untouched`、`test_the_tick_writes_only_the_three_sync_keys` |
| B-2 日志 | `test_logs_never_contain_the_memory_body`、`test_redact_for_log_is_actually_used_by_the_tick`、`test_logs_carry_the_run_id_and_counters`、`test_logs_do_not_contain_the_actor_text` |

---

## 5. B-1 / B-2 / B-3 落点

### B-1 · 宽容凭证形态必须 DENY

落点：抽取模块把 `evaluate()` 作为**准入前置**（不是后置过滤器）。

```python
decision = _body_decision(text)      # 整条正文
if decision.decision != "ALLOW":     # DENY / HOLD 都整条排除
    ...eligible=False, nodes=(), edges=()
```

测试：`test_wide_credential_shapes_are_denied_and_extract_nothing` 参数化三条样本
（`密码 hunter2` / `密码是 hunter2` / `passwd=abc12345`），断言 `decision == "DENY"` 且零候选。

### B-2 · prompt 隔离 + 日志脱敏的真实生产调用点

**prompt 隔离**：抽取模块不构造 prompt、不 import provider。
`test_extraction_module_imports_no_network_or_model_dependency` 用**源码静态断言**，
理由写在测试 docstring 里：`sys.modules` 断言只反映断言那一刻的导入状态，会被测试顺序与
惰性 import 影响；源码断言锁住的是模块文本里根本没有这些名字。

**日志脱敏的真实接线点**（本阶段唯一）：

`jme/app/jkg/lifecycle.py` 的每一处 `logger.*` payload 都先过 `redact_for_log`：

```python
logger.info("jkg.sync.tick %s", redact_for_log({...}))
logger.warning("jkg.sync.memory_failed %s", redact_for_log({...}))
logger.info("jkg.sync.reconcile %s", redact_for_log({...}))
```

证明：`test_redact_for_log_is_actually_used_by_the_tick` 用计数包装 monkeypatch
`lifecycle_module.redact_for_log`，断言它在 tick 路径上确实被调用（不是只写在 import
列表里）；`test_logs_never_contain_the_memory_body` 与
`test_logs_do_not_contain_the_actor_text` 用 `caplog` 断言正文标记与 actor 文本不出现。

另外，错误记录**刻意不用** `safe_error_message`：它脱敏的是*密钥*，而记忆正文不是密钥，
会原样通过并落进 HTTP 响应。`_error_record` 只保留异常类名与 `JmeError.code`。

### B-3 · 读时有效性一致

tick 之后 `list_nodes` / `get_node` / `list_edges` / `get_edge` 的
`source_memory_valid` / `source_memory_status` / `valid_source_count` 与权威表一致，
由两条 `test_*_validity_*` 锁住。

---

## 6. 实现中遇到的两个需要说明的点

### 6.1 `_is_auto_reason` 决定 stale 原因码

`JkgService.sync_memory` 的复活条件是 `invalidated_at is not None and
_is_auto_reason(reason)`，而 `_is_auto_reason` 就是 `startswith("MEMORY_")`。

如果 stale 用 `MEMORY_CONTENT_UPDATED`，那么「改一条记忆 → 下一次任何同步」就会让旧事实
复活，整个机制失效。所以必须用 `CONTENT_UPDATED_STALE`。
`test_stale_reason_does_not_start_with_the_auto_prefix` +
`test_a_second_sync_memory_does_not_revive_a_stale_source` 一起钉死它。

### 6.2 「记忆行消失」这一场景在库里不存在

原计划有一条「记忆物理删除后，残留来源行应被失效」的用例。实测发现
`jkg_edge_sources.memory_id` 的外键是 `REFERENCES memory_records(id) ON DELETE CASCADE`
（`jme/app/jkg/schema.py:83`），删记忆会连带清掉来源行 —— 孤儿来源行在库里无法存在。

因此该用例改写为契约断言：`test_a_physically_removed_memory_cannot_leave_orphan_sources`
断言级联行为本身。这不是「绕过测试」，而是承认数据模型已经消除了这个场景；如果以后有人
改外键，这条用例会红。

---

## 7. 未做的事

**未执行的写操作（全部遵守）**：

1. **未做任何 git 写操作**。没有 `add` / `commit` / `push` / `reset` / `clean` /
   `checkout` / `stash`。只用了只读的 `git status --porcelain` 与 `git diff`。
2. **未做 DDL**。没有 `CREATE TABLE` / `ALTER` / `DROP`（测试里的 `DROP TABLE
   memory_audit_logs` 是 `test_jkg_audit_feed.py` 在会话临时库上跑的一次性探针，
   不在生产库，也不改 schema 定义）。
3. **未改 `MIGRATIONS` 版本号**（仍 v6）。
4. **未重建数据库**，未操作真实生产库。全部测试跑在共享 `manager` fixture 的会话临时库。
5. **未新增数据库表**。游标与同步状态只写 `system_settings` 的 `jkg.sync.*` 三个键。
6. **未改 JME 核心**。`lifecycle_service.py` / `forget_service.py` / `memory_service.py` /
   `memory_repository.py` / `models.py` 一行未动。
7. **未让 JME import JKG**。同步完全由 JKG 侧主动拉取。
8. **未在 JME 侧写** `memory_records` / `memory_candidates` / `jkg_*`。
9. **未启动守护线程 / asyncio 后台任务 / 定时器 / APScheduler**。只有被动 `tick()`。
10. **未调 LLM、未发网络请求、未做 embedding**。
11. **未新建持久化候选表**。候选只在内存中形成并返回（C3）。
12. **未在「新增/修改」路径自动写 `jkg_*`**。`CREATE` 之后的图仍是空的（有测试）。
13. **未改** `jme/tests/conftest.py`、`jme/tests/test_startup_safety.py`、`P0_ALLOWLIST`。
    零新增豁免。
14. **未在测试/docstring/注释里写** `load_settings(` / `create_engine(` / `SessionLocal(` /
    `subprocess` 四个裸字面量（P0-03A 静态原文扫描 0 新增违规，见门禁输出
    「档1 命中 32（豁免后违规 0）」）。

---

## 8. 已知风险

| 风险 | 影响 | 现状 |
|---|---|---|
| `CONTENT_UPDATED_STALE` 只让旧事实失效，**不补新事实** | 修改一条记忆后，旧边 `INVALID`，新事实要等后续抽取流程才回来 —— 存在一段「知识真空」 | 本阶段接受；后续阶段做 stale 后重抽取 |
| 重叠窗口固定 60 秒 | 若一次 tick 耗时超过 60 秒，或时钟漂移，仍可能漏行 | 幂等让重复读无代价，但漏读有代价；合适值需观测数据 |
| 多实例并发 tick 无互斥 | 两个实例会重复处理同一批 | 幂等所以结果正确，但计数会重复；当前假设单写者 |
| 抽取规则窄 | 大量真实记忆不会被抽取 | 设计如此（「不猜」）。宁可少抽，不臆造关系 |
| `assert_read_only()` 仍是自证式断言 | 单进程内无法绝对隔离任意 Python | 既有已知边界（P2 记录），本阶段未改变；不把 `read_only=True` 当隔离证据 |
| reconcile 不跑 stale | 一次 reconcile 不能修正「内容变了但游标已过」的情况 | 有意为之：reconcile 没有审计窗口，无证据判断正文变了 |
| 抽取器对子句歧义整条拒绝 | `Alice 负责 X 负责 Y` 一类的句子零产出 | 有意为之：不猜方向 |

---

## 9. 一句话总结

本阶段把 JME 的生命周期变化（六类：新增 / 修改 / 遗忘 / 软删除+自动过期 / 归档恢复 /
合并）接进了 JKG 的派生图，方式是**单向被动拉取** `memory_audit_logs` 的只读投影，
用 `system_settings.jkg.sync.*` 三个键做游标，`sync_memory` 作为幂等下限，
`CONTENT_UPDATED_STALE`（不带 `MEMORY_` 前缀）作为「修改后旧事实不得继续有效」的实现点。
没有守护线程、没有 LLM、没有 DDL、没有新增表、没有改 JME 核心、没有自动写图。
