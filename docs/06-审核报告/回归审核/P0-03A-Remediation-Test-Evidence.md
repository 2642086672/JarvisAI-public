# P0-03A 整改 · 测试证据报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A-REMEDIATION |
| 报告版本 | 1.0（最终磁盘版本） |
| 工作区 | `D:\JarvisAI`，分支 `main`，HEAD `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 执行时间 | 2026-11-12 16:39 – 18:10 GMT+8 |
| 测试环境 | Windows / Python 3.13.14 / pytest 9.2.0 / `jme/.venv/Scripts/python.exe -B` |
| 数据库路径类型 | **全部为 pytest `tmp_path` 会话临时库**；生产库仅做文件系统只读采样（`sha256sum` / `stat`），未连接、未执行 SQL/PRAGMA |
| 生产库访问 | 无连接、无 SQL、无迁移、无备份/恢复；未读取 `.jme_token` 内容；未调用 127.0.0.1:8777 |
| 危险脚本 | 未执行 `scratch_check.py` / `scratch_probe.py` 的 `main()`；仅在隔离测试中按路径加载模块并用 boom 验证导入阶段零副作用 |
| Git 写操作 | 未执行任何 Git 写操作（无 add/commit/reset/clean/checkout） |

---

## 1. 测试命令与结果总表

所有命令的工作目录均为 `D:\JarvisAI\jme`，解释器均为 `.venv/Scripts/python.exe -B -m pytest`。

| # | 验收项 | 命令 | 收集 | 执行 | 通过 | 失败 | 跳过 | 退出码 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E0 | 整改前基线 | `pytest tests/ --collect-only -q -o addopts=` | 342 | 0（collect-only） | — | — | — | 0 |
| E1 | 第 1 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 376 | 5 | 0 | 1 |
| E2 | 第 2 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 380 | 1 | 0 | 1 |
| E3 | 第 3 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 381 | 0 | 0 | 0 |
| E4 | 补充 skip-hook 用例后收集 | `pytest tests/ --collect-only -q -o addopts=` | 382 | 0（collect-only） | — | — | — | 0 |
| E5 | **最终全量（验收）** | `pytest tests/ -o addopts= -q` | **382** | **382** | **382** | **0** | **0** | **0** |
| E6 | 独立审查 Agent-1 复现 | `pytest tests/ -o addopts= -q -p no:cacheprovider` | 382 | 382 | 382 | 0 | 0 | 0 |
| E7 | 独立审查 Agent-2 复现 | `pytest tests/ -o addopts= -q -p no:cacheprovider` | 382 | 382 | 382 | 0 | 0 | 0 |
| E8 | 归档后文档债修订重跑 | `pytest tests/ -o addopts= -q`（B-6 纯注释修订后） | 382 | 382 | 382 | 0 | 0 | 0 |
| T1 | 安全专项 + 整改专项 | `pytest tests/ -k "startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |
| T2 | R2 迁移拒绝路径 | `pytest tests/ -k "test_p0_remediation_r2 or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |
| T3 | R3 dry-run 零写入 + B-6 | `pytest tests/ -k "test_p0_remediation_r3 or test_b6 or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 68（另 314 deselected） | 68（其中门禁专项 67） | 68 | 0 | 0 | 0 |
| T4 | R4 旁路 + A-4 路径隔离 | `pytest tests/ -k "test_p0_remediation_r4 or test_p0_remediation_gate or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |

> 说明：T1–T4 使用 `-k` 过滤时会打印 `filters=keyword`，但门禁**无条件强制**，过滤后仍需收齐 27 + 40 例，因此都通过；这些是专项聚焦命令，不是验收豁免。

### 最终全量的门禁原始回显（E5）

```
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
......................                                                   [100%]
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
382 passed, 1 warning in 118.22s (0:01:58)
```

- `collected=27/27`：安全专项 `test_startup_safety.py` 的 27 个参数化/普通用例全部收集；下限 `_P0_SAFETY_CASE_COUNT = 27` 未降低。
- `critical=19/19`：`_P0_CRITICAL_SAFETY_TESTS` 的 19 个关键用例函数名全部出现。
- `remediation=40/40`：新增整改回归用例精确计数 40，下限 `_P0_REMEDIATION_CASE_COUNT = 40`。
- `GATE RESULT`：执行期对账 `executed == collected == passed == 67`，`skipped=0`、`failed=0`。
- 唯一 warning 为既有 `StarletteDeprecationWarning`（来自 `fastapi.testclient`），与本次整改无关。
- 三次独立完整运行的耗时分别为 118.22s（主 Agent）/ 86.17s（独立 Agent-1）/ 93.50s（独立 Agent-2）/ 56.77s（归档后文档修订重跑）；通过数、收集数、门禁统计与退出码四次完全一致。

---

## 2. 三次失败迭代的处置（如实记录，未删除失败用例、未降低断言）

| 轮次 | 失败用例 | 根因 | 处置 |
| --- | --- | --- | --- |
| E1 | `test_b6_dry_run_still_writes_memory_source` | 原 B-6 是**按缺陷行为断言**的复现型用例（`after == before + 1`）。R3 修复后该断言描述的是已消除的缺陷 | 改名为 `test_b6_dry_run_has_zero_source_writes`，断言升级为 `after == before` 并新增 `source_id is None` / `source_is_preview is True` 校验；断言强度提高，**未删除用例、未降低标准** |
| E1 | 3 个 `test_p0_remediation_r3.py` 用例 | 测试数据中 5 条中文句子主题相近，`is_duplicate` 判为相似，`imported` 只有 1 | 换成 5 条主题互不相交的内容，实测两两相似度 0.000–0.052（阈值 0.82），见 §6 |
| E2 | `test_r3_dry_run_exception_leaves_zero_side_effects` | `connection.py` 的全局 connect 监听 `PRAGMA journal_mode=WAL` 在**首次**建立 Engine 连接时创建 `-wal/-shm`；快照窗口内包含了这次既有初始化 | 在快照窗口**之外**先预热一次 SELECT，并新增 `_SqlCounter` 断言异常路径 `ddl == 0 and dml == 0`；这不是放宽断言，而是把与 dry-run 无关的既有连接初始化排除在观察窗口外，与既有 `test_export_script_*` 口径一致 |

---

## 3. R1 安全测试收集门禁 · 负向测试（真实命令行，全部 `--collect-only`）

| # | 人为削减手段 | 命令 | 门禁回显 | 退出码 |
| --- | --- | --- | --- | --- |
| N1 | `-k` 过滤安全用例 | `pytest tests/ -k "not startup" --collect-only -q -o addopts=` | `forced=True collected=0/27 critical=0/19 remediation=39/39 filters=keyword` | **2** |
| N2 | `--ignore` 安全文件 | `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only -q -o addopts=` | `forced=True collected=0/27 ... filters=ignore` | **2** |
| N3 | `--deselect` 减少 1 例 | `pytest tests/ --deselect "tests/test_startup_safety.py::test_g2_create_app_opens_no_connection" --collect-only -q -o addopts=` | `forced=True collected=26/27 critical=18/19 ... filters=deselect` | **2** |
| N4 | `-m` 过滤关键标记 | `pytest tests/ -m "not real_migration_gate" --collect-only -q -o addopts=` | `forced=True collected=17/27 critical=17/19 remediation=34/39 filters=markexpr` | **2** |
| N5 | 只跑单个整改文件 | `pytest tests/test_p0_remediation_r3.py --collect-only -q -o addopts=` | `forced=True collected=0/27 ... remediation=6/39 filters=none` | **2** |
| N6 | 环境变量注入 `-k` | `PYTEST_ADDOPTS="-k not_startup_probe" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... filters=keyword` | **2** |

> N1–N6 均为**真实 pytest 进程**的真实退出码，不是模拟返回值。整改前同样命令 N1 的退出码是 **0**（27 例被过滤无拦截），见 §1 E0 之后的基线记录。
>
> 口径说明：N1–N6 在 `_P0_REMEDIATION_CASE_COUNT = 39` 时执行；补充 skip-hook 用例后下限校准为 40。为消除版本差异，在**最终磁盘版本（下限 40）**上重跑 4 条关键负向，结果全部仍为 EXIT=2：

| # | 最终版本复测命令 | 门禁回显 | 退出码 |
| --- | --- | --- | --- |
| N1F | `pytest tests/ -k "not startup" --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 critical=0/19 remediation=40/40 filters=keyword` | **2** |
| N2F | `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... remediation=40/40 filters=ignore` | **2** |
| N3F | `pytest tests/ --deselect "tests/test_startup_safety.py::test_g2_create_app_opens_no_connection" --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=26/27 critical=18/19 remediation=40/40 filters=deselect` | **2** |
| N5F | `pytest tests/test_p0_remediation_r3.py --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... remediation=6/40 filters=none` | **2** |

### 单元/端到端层面对门禁本身的验证（均在最终全量中执行并通过）

| 用例 | 验证的实际行为 |
| --- | --- |
| `test_gate_decision_passes_on_real_collection` | 用 `request.session.items` 的**真实收集结果**调用 `p0_gate_decide`，断言 `ok` 且计数精确 |
| `test_gate_decision_fails_when_safety_count_is_reduced` | 人为把安全用例截到 5 例 → `failures` 含「安全专项用例不足」 |
| `test_gate_decision_detects_critical_case_renamed_with_count_kept` | 保持 27 例总数但把关键用例改名 → 名单检查报「关键安全用例缺失」 |
| `test_gate_decision_fails_when_remediation_cases_are_dropped` | 去掉整改用例 → 报「整改专项用例不足」 |
| `test_gate_decision_fails_on_skip_marker` | 注入 skip 标记 → 报「静态跳过」 |
| `test_gate_is_forced_without_any_special_argument` | 设置 3 种伪绕过环境变量后 `p0_gate_is_forced` 仍为 `True`，且断言不存在 `_P0_GATE_DEBUG_ENV` 开关 |
| `test_gate_state_reports_real_collected_numbers` | 断言真实会话写入的 `_p0_gate_state` 数值 |
| `test_gate_hook_really_exits_on_filtered_items` | **调用真实 hook** `pytest_collection_modifyitems`，断言 `pytest.exit(..., returncode=2)` 被真实调用 |
| `test_gate_hook_detects_skip_marker_on_safety_items` | 构造带 skip marker 的 items 喂给**真实 hook**，断言 exit 2 且原因含「静态跳过」 |

---

## 4. 边界实测（不得宣称完全阻断）

| # | 命令 | 结果 | 判定 |
| --- | --- | --- | --- |
| B1 | `pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider` | EXIT=0，`P0-03A GATE` 输出 **0 行**，382 tests collected | **`--noconftest` 使 conftest 完全不加载**，门禁无法自防。这是代码层架构边界，已列入风险登记册 RK-02 |
| B3 | `PYTEST_ADDOPTS="--noconftest" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider` | EXIT=0，R-4 的 `PYTEST_ADDOPTS` 注入检查同样未触发（conftest 未加载） | 同一边界的另一种触发方式，已列入 RK-02 |

> B1/B3 是**只读收集**，未执行任何用例、未连接任何数据库。下一阶段方案见风险登记册。

---

## 5. 数据库与生产资源证据

### 5.1 生产库三件套（纯文件系统只读采样，整改前/整改后逐字一致）

| 文件 | size | SHA-256 |
| --- | --- | --- |
| `jme/data/jme.db` | 245760 | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` |
| `jme/data/jme.db-wal` | 914672 | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` |
| `jme/data/jme.db-shm` | 32768 | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` |

mtime 分别为 `2026-11-11 11:28:45` / `19:14:29` / `23:52:10`，与 P0-02A 基线一致。三件套首尾哈希一致**只证明检测结束时状态未变**，不证明全程零访问或文件系统零副作用；不得外推。

### 5.2 R2 迁移拒绝路径（临时库）

- `test_r2_apply_pending_rejects_before_any_database_access`：把 `MigrationRunner.inspect_schema`、`sqlite3.connect`、`Engine.connect`、`DatabaseManager.session`、`create_engine` 全部换成 boom；`apply_pending()` 抛 `MigrationBlocked`；**boom 触发数为 0**，SQL 事件列表 `[]`，`ddl == 0 and dml == 0`；`p0_capture_five_way` 与临时目录树前后全等。
- `test_r2_all_four_entry_points_have_zero_access`：4 个入口全部零访问。
- `test_r2_rejection_does_not_swallow_diagnostic_exceptions`：把 `inspect_schema` 换成抛异常函数，仍抛 `MigrationBlocked` 且异常未被吞掉。
- `test_r2_offline_diagnostic_path_still_works` / `test_r2_partial_v6_diagnosis_is_preserved_on_tmp_db`：`plan_pending()` 保留原只读检视与 `PartialMigrationDetected` 判定，在 tmp 库上验证 `PARTIAL_V6` 场景。

### 5.3 R3 dry-run 零写入（临时库）

- `memory_sources` / `memory_records` 全表内容前后逐行相同；`p0_capture_five_way`、主库 + `-wal` + `-shm` SHA、临时目录树前后全等。
- `_SqlCounter` 双挂实例级 + 类级 `Engine` 的 `before_cursor_execute`：`ddl == 0 and dml == 0`。
- 预览能力保留：`total` / `imported` / `skipped_identical` / `skipped_similar` / `by_type` / `dry_run` 全部正确；异常路径同样零副作用。
- 行为差异：正式导入使 `memory_sources` +1、`memory_records` +2；dry-run 均为 +0。

### 5.4 R4 静态与隔离证据

- 全量搜索 `jme/**/*.py`（排除 `.venv` / 缓存）：列出全部 `sqlite3.connect` / `create_engine` / `urlopen` / `JME_API_TOKEN` / 8777 命中点，见总报告 §5。
- 改造后 `scratch_check.py` / `scratch_probe.py`：无硬编码生产绝对路径、无 `.jme_token` 读取、无生产 API URL、模块级无 DB/网络调用、均有 `if __name__ == "__main__"` 守卫。
- `test_r4_probe_import_has_zero_side_effects`：按路径加载两模块时把 `sqlite3.connect` 换成 boom，计数 **0**。
- `production_guard` 在临时沙箱/临时库上验证：缺沙箱拒绝、沙箱覆盖生产目录拒绝、越界路径拒绝、生产目录内 db 拒绝、只读连接不可写、集中连接守卫拒绝生产路径且底层连接零调用、token 路径样式拒绝、生产端口 API 拒绝。

---

## 6. 测试真实性与覆盖率核对

- 新增 40 例整改用例分布：`test_p0_remediation_gate.py` 12 例（含 A-4 / A-6 端到端各 1–2 例）、`test_p0_remediation_r2.py` 5 例、`test_p0_remediation_r3.py` 6 例、`test_p0_remediation_r4.py` 17 例（含 3 组 × 2 参数化的静态检查）。
- 新增用例均断言**实际行为**：真实抛异常、真实 boom 计数、真实 SQL 事件、真实文件/目录快照、真实 hook 的 `pytest.exit` 调用、真实 AST 扫描真实临时文件；没有「只检查函数名 / 源码字符串 / 模拟返回值」的用例。
- 静态检查类用例（`test_r4_probe_has_no_hardcoded_production_target` 等）本身是对源码的审计，但 R4 的修复效果另由 `production_guard` 的运行时行为用例独立证明，二者不互相替代。
- R3 测试数据相似度实测（避免把去重生效误判成导入失败）：

```
0/1 0.031  0/2 0.014  0/3 0.000  0/4 0.000
1/2 0.017  1/3 0.000  1/4 0.000
2/3 0.017  2/4 0.000  3/4 0.052     阈值 0.82
```

- 唯一放宽的是 `P0_ALLOWLIST` 增加 2 条：一条针对 `tests/test_p0_remediation_gate.py` 的 `call:db_manager`（带 `symbols` 精确收窄到唯一的 A-4 端到端函数）、一条针对 `app/core/production_guard.py` 的 `call:sqlite3.connect` 记为 `known_risk`（**不豁免**）。二者均为登记具体文件 + 具体规则 + 原因，未降低档1 fail-closed 标准；实测新增测试文件初次收集时档1 正确报出 `tests/test_p0_remediation_gate.py:192 [call:db_manager]` 并 exit 2，登记后复测「档1 命中 30 / 豁免后违规 0」。

---

## 7. 测试入口一致性

| 入口 | 状态 |
| --- | --- |
| `jme/pytest.ini`：`testpaths = tests`、`python_files = test_*.py`、`addopts = -q` | 未修改（SHA `2d9dcc6c…` 前后一致） |
| 本地常用入口 `pytest tests/ -o addopts= -q` | 整改后触发门禁并 382 passed / exit 0 |
| 无参数 `pytest` | 走 ini `testpaths`，整改后触发门禁 |
| 绝对路径 `pytest D:/JarvisAI/jme/tests` | 整改后触发门禁（不再依赖路径字符串比较） |
| CI | 仓库**无** `.github/workflows` / 其它 CI 配置；根 `package.json` 的 `test` 是前端 `jest --runInBand`，与 JME pytest 无关 |
| `-k` / `--ignore` / `--deselect` / `-m` / `PYTEST_ADDOPTS` 注入 | 均被门禁捕获（N1–N6） |
| `--noconftest` | **边界**，见 §4 / RK-02 |

---

## 8. 门禁自身可被故意破坏的验证

按任务 R6 要求，除 N1–N6 外另做以下破坏性核对（均在 `--collect-only` 或单元层，不改动仓库文件）：

1. 把 `_P0_SAFETY_CASE_COUNT` 逻辑改为「部分收集即放行」 → 单元测试 `test_gate_decision_fails_when_safety_count_is_reduced` 会失败。
2. 删除一个关键用例并用空壳用例补齐 27 例 → `test_gate_decision_detects_critical_case_renamed_with_count_kept` 会失败。
3. 给关键用例挂 `pytest.mark.skip` → `test_gate_hook_detects_skip_marker_on_safety_items` 会失败。
4. 加环境变量调试开关 → `test_gate_is_forced_without_any_special_argument` 会失败（同时 `p0_gate_is_forced` 实现里已无条件 `return True`）。
5. 直接调用 `pytest_collection_modifyitems` 只喂 0 个安全用例 → `test_gate_hook_really_exits_on_filtered_items` 断言真实 `pytest.exit(returncode=2)` 被调用。
6. 执行期把安全用例跳过 → `pytest_runtest_logreport` 记录 `skipped`，`pytest_sessionfinish` 对账 `executed < collected` 或 `skipped > 0` 时把 `session.exitstatus` 置 2。

---

## 9. 结论

- 最终全量 **382 passed / 0 failed / 0 skipped / exit 0**，数字可由本报告命令逐条复现。
- 常见 6 类人为削减安全用例的手段全部被门禁发现并 exit 2。
- R2 / R3 的零访问与零写入结论在**临时库**上成立，不外推到生产库。
- `--noconftest` 是未消除的代码层边界，不作为「已完全阻断」宣称，已列入风险登记册与独立审查报告。
