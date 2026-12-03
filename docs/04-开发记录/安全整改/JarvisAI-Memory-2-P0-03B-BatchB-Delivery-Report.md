# JarvisAI Memory 2.0 · P0-03A 批次 B 交付报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A 批次 B（第一阶段安全冻结 · 测试补强收口） |
| 上游输入 | `JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md`、`JarvisAI-Memory-2-P0-03-Implementation-Report.md`、`JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md` |
| 执行模式 | 软件开发团队部分工作流：团队 `software-jarvisai-p0ab`；架构师裁定 v1.0 / v1.1 → 工程师实现 → QA 两轮独立回归；主理人汇编 |
| 执行时间 | 2026-11-12 14:42 – 16:22 GMT+8 |
| 工作区 | `D:\JarvisAI` |
| 生产库基线 | v5，三件套 `jme.db` 245760 B / `-wal` 914672 B / `-shm` 32768 B |
| 本轮代码改动 | **3 个文件**，零新增文件、零生产代码改动、未提交 Git |
| 测试状态 | 安全专项 `27 passed`；全量干净态 `332 passed / 0 failed / 0 error`；QA 路由 **NoOne** |
| 已知问题 | 1 项待用户裁定 + 5 项既有残留 |
| 批次 C | **未实施、未授权** |

---

## 0. 标注体系

| 标注 | 含义 |
| --- | --- |
| `[源码]` | 逐行读取到的源码事实，附 `文件:行号` |
| `[实测]` | 本轮本机真实命令回显（pytest / 哈希 / stat / git 只读） |
| `[基线]` | 前半段 QA 自跑的批次 A 后基线 |
| `[风险]` | 残留缺口 / 证明边界 / 待裁决事项 |

---

## 1. TL;DR

批次 A 的 13 例安全专项扩展为 **27 例**，测试侧加上 R-1~R-4 长效防护与 5 个共用 helper，全量从 318 增至 **332 passed**，生产库三件套字节、mtime、目录清单全程未变。生产代码一行未改，迁移冻结保持冻结。

## 2. 交付概览

| 维度 | 结果 |
| --- | --- |
| 交付状态 | 完成。QA 第 1 轮独立回归 + 第 2 轮修复后复核，2 轮硬上限用满 |
| 测试通过率 | 安全专项 **27/27**；全量干净态 **332/332**（0 failed / 0 error / 0 skipped） |
| 档1 AST | 扫描 109（干净态）/ 110（最终态）个 `.py`；命中 **29**，**豁免后违规 0** |
| 档2 已知风险 | **33 条 / 12 文件**，只记录不阻断 |
| 边界判据 | `-k "not startup"` **EXIT=2**；`--confcutdir=tests` **EXIT=2**；单文件调试放行 `3 passed` |
| 生产库 | 三件套 SHA-256 / size / mtime_ns 前后**逐项全等**，无 `[P0-03 GUARD FAILED]` |
| 环境变量 | `JME_*` / `PYTEST_ADDOPTS` / `PYTEST_PLUGINS` / `PYTEST_DISABLE_PLUGIN_AUTOLOAD` 跑前跑后全 UNSET |
| 已知问题数 | **1 项待用户裁定**（越界第 4 文件）+ 5 项既有残留 + 3 项观察项 |
| 智能路由 | **NoOne**（无源码 Bug、无测试代码 Bug、不返工） |

## 3. 文件清单

| 文件 | 最终态 | 内容 |
| --- | --- | --- |
| `jme/tests/conftest.py` | 46449 B / 1150 行 / 16:10:06 | R-1 可选 `symbols` 豁免收窄、R-2 计数判定 + `trylast`、R-3 逐例违规复核、R-4 confcutdir 防御；`P0_ALLOWLIST` 中 `app/database/migrations.py` 条目改回 `known_risk` |
| `jme/tests/test_startup_safety.py` | 36180 B / 976 行 / 15:45:20 | 13 既有 + 14 新增 = 27 例；`_SqlCounter` 双挂 `before_cursor_execute`；G-1 窗口只读副本 `integrity_check` |
| `jme/tests/_fixtures/schema_factory.py` | 26947 B / 715 行 / 15:45:27 | `p0_safe_ro_connect` / `p0_capture_five_way` / `p0_make_ro_snapshot_copy` / `p0_load_script_module` / `_p0_ro_conn` + `p0_bind_tmp_config` |
| `jme/tests/test_p0_defense_selfcheck.py` | 7830 B / 15:59:20 | **非本批次产物**，外部并行工作线写入，10 例；本轮零改动处置，去留待裁定 |

另新建 `D:\JarvisAI\.workbuddy\memory\2026-11-12.md`（工作日志）。

## 4. 架构裁定与规格收口

### 4.1 v1.0 → v1.1 的关键修正

| # | 修正 | 原因 |
| --- | --- | --- |
| M-1 | R-1 的 `symbols` 改为**可选字段**，只给 2 条 `call:sqlite3.connect` 加（`schema_factory.py` / `test_startup_safety.py`） | v1.0 原文自相矛盾：既写「所有 exempt 必须带 symbols」，又写「其余 8 条不动」。按前者实现会让 7 条 `call:db_manager` 豁免全部失配 → 档1 `exit(2)`，会话一条用例都跑不了 |
| M-2 | R-2 从「27 例精确 nodeid 白名单常量」收窄为**计数判定** | 计数判定同样达成「`-k`/`--ignore`/`-m` 无法绕过」，且不受参数化 ID 格式与用例改名影响 |
| M-3 | 验收命令**不带 `-q`** | `jme/pytest.ini` 已有 `addopts = -q`，命令行再加会变 `-qq`，吞掉 `N passed in Xs` 汇总行 |
| M-4 | 全量以 **332 collected** 为主判据 | 跨环境若触发 fastembed / FTS5 条件 skip，collected 仍须 332，skip 另记不判失败 |
| M-5 | 档2 的 33 处按 **L1~L4** 分层 | 真 P0 只有 L1 裸 `sqlite3.connect`；L2 有 A-3 guard、L3 有 A-4 白名单、L4 字面量不执行 |

### 4.2 hook 绕过判定纠正 `[源码]`

| 手段 | 能否绕过 |
| --- | --- |
| `-k` / `--ignore` / `--ignore-glob` / `-m` / `--deselect` / `-p no:...` | **不能**。`pytest_sessionstart` 早于 collection；conftest 以绝对路径注册，`consider_conftest` 不查 `is_blocked` |
| `--noconftest`、`--confcutdir` 设到 `jme/tests` 之下、换 rootdir / `-c 其他 ini` | **能**。conftest 根本不加载，代码层面无法自防 |

报告 `§9.3:264` / `§9.2:252` 中「`-p no:...` 可绕过」的表述已纠正。R-2 / R-3 补的是「扫描跑了但安全用例被 deselect」的回归证据缺失，不是这类绕过。

## 5. 实现落地

### 5.1 `conftest.py` · R-1~R-4

| 项 | 落地 |
| --- | --- |
| R-1 | `_p0_enclosing_symbols()` 用 AST 栈映射 `id(Call) → 最内层函数名`（模块级 `<module>`）；`p0_scan_source` 仅为 `call:sqlite3.connect` / `call:db_manager` 产出 `enclosing`；`_p0_is_exempt` 命中带 `symbols` 的条目时校验 `enclosing in symbols`，不匹配直接 `return False`（无 continue 兜底）；不带 `symbols` 的条目维持 `(file, rule)` 放行并打印已知风险提示。最终态 `exempt=10 / unbound=8 / bound=2 / symbols_defs=2` |
| R-2 | `_P0_SAFETY_CASE_COUNT = 27`（注释构成 `8+2+1+1+1+14`）；`pytest_collection_modifyitems` 先复核 `config._p0_scan_violations` 为空，再统计 nodeid 含 `test_startup_safety.py` 的用例数；全量或显式指向专项时要求 ≥27，不足打印缺失清单并 `exit(2)`；单文件调试放行并打印警告 |
| R-3 | autouse `_p0_test_isolation_gate` 开头 `assert not getattr(request.config, "_p0_scan_violations", ())` |
| R-4 | `pytest_configure` 检查 `confcutdir` 是否设到 `jme/tests` 之下、`PYTEST_ADDOPTS` / `PYTEST_PLUGINS` 是否注入 `--noconftest`；docstring 逐字写明 `--noconftest` 让 conftest 根本不加载、代码层面无法自防 |

**两处必要实现细化 `[源码]`**

1. `@pytest.hookimpl(trylast=True)`：pytest 自带 `-k` 反选也实现在同名 hook，普通 conftest hook 按 LIFO 先跑，看到的是未过滤的 27 例 → 放过 `-k`。**实测对照**：未加时 `305 passed, 27 deselected, EXIT=0`；加后 `EXIT=2`。
2. `config.args` 全量识别：`pytest.ini` 固定 `testpaths = tests`，全量运行时 `config.args` 是 `['tests']` 而非空；故把「args 为空 **或** args 全等于 ini testpaths」同等视作全量，否则 `-k` 会把全量伪装成单文件调试而漏检。

### 5.2 `schema_factory.py` · 5 个 helper

| helper | 职责 |
| --- | --- |
| `p0_safe_ro_connect(db_path)` | 连接前断言 `resolve().is_relative_to(pytestconfig._p0_tmp_root)`（取不到退回 `tempfile.gettempdir()`），再 `sqlite3.connect("file:...?mode=ro", uri=True)` |
| `p0_capture_five_way(db_path)` | ① 三件套 SHA-256 ② `sqlite_master` ③ 逐表 `COUNT(*)` ④ 目录清单 ⑤ token 文件 exists/size/SHA；全部连接走 `p0_safe_ro_connect` |
| `p0_make_ro_snapshot_copy(src, dst)` | 源恒 `mode=ro` → `src.backup(dst)`；断言 dst 在 tmp root 且 `dst != src`；**禁止** `app.database.backup.create_backup()`（其源连接可写） |
| `p0_load_script_module(...)` | `importlib.util` 三件套；`replacements` 每 key `setattr` 并断言已替换；`sys.modules` 用 `monkeypatch.setitem/delitem` 注册清理；无 subprocess |
| `_p0_ro_uri` / `_p0_ro_conn` | 下沉去重，`test_startup_safety.py` 保留薄封装 `_ro_conn` 供 R-1 symbols 精确匹配 |

`.jme_token` / `JME_DATA_DIR` 名字一律分片拼接构造，避免档1 `literal:*` 规则自触发。

### 5.3 `test_startup_safety.py` · 14 例 + P1-06/07

| 组 | 用例 |
| --- | --- |
| P1-01 | `test_init_db_main_exits_2_with_policy_text` / `test_init_db_main_has_zero_file_side_effects` |
| P1-02 | `test_import_script_dry_run_five_way_zero_side_effects` / `test_import_script_dry_run_never_reaches_config_or_db` |
| P1-03 | `test_export_script_never_initializes_or_rebuilds` / `test_export_script_runs_only_on_tmp_db` |
| P1-04 | `test_health_connect_and_session_call_counts` / `test_health_does_not_create_schema_migrations` / `test_health_fires_global_connect_pragmas` / `test_health_degraded_still_opens_session` |
| P1-05 | `test_g5_lazy_import_resolves_to_stand_in` / `test_g5_new_module_imported_after_setup_is_covered` / `test_g5_alias_binding_boundary_is_documented_and_banned` / `test_g5_autouse_fixture_precedes_lazy_fixture` |

- **P1-06**：`_SqlCounter` 双挂 `event.listen(engine, "before_cursor_execute")` 与 `event.listen(Engine, "before_cursor_execute")`，嵌入 `_assert_all_entries_blocked` 与 `test_auto_drop_is_blocked` 窗口，断言 `ddl==0 and dml==0`。docstring 逐字写明六条「不能证明」：① 原始 `sqlite3.connect` 写入 ② 全局 connect 的 `PRAGMA journal_mode=WAL` ③ 只开连接不执行语句造成的 `-wal/-shm`/mtime/文件头变化 ④ 其他进程或线程上非该 Engine 的连接 ⑤ `PRAGMA` 内部写副作用 ⑥ 不能替代 `sqlite_master` 快照 + 文件 SHA-256 + `schema_version` + P1-07 的 `integrity_check`。
- **P1-07**：G-1 窗口前后各生成 `copy-before.db` / `copy-after.db`，断言两份 `PRAGMA integrity_check == "ok"`、两份 SHA-256 字节全等，`after == before` 自证副本生成未改原库。docstring 写明边界：副本只校验临时场景库，生产库禁止连接/复制，`integrity_check` 结论不能外推。
- **P1-04 定性**：把第一阶段当前实际行为锁定为回归基线，**不是零连接期望**；不使用 `client` fixture（其 manager 会建全表导致假阴性），不断言三件套 SHA 全等（`PRAGMA journal_mode=WAL` 会改库头并创建 `-wal/-shm`）。四例 docstring 均写明：若批次 C / T-D 把 health 拆成 `/livez` 零 DB，本组断言必须同步修改，不得静默跳过。
- 14 例通用约束：`subprocess` / `multiprocessing` / `os.system` / `os.popen` 0 命中；无 `allow_load_settings` marker；无无参 `create_app()`；动态加载脚本显式 patch 5 符号，不依赖 A-3 的 `sys.modules` 遍历兜底。

## 6. 实测数据

### 6.1 基线 `[基线]`

QA 前半段自跑（批次 A 后、批次 B 前）：安全专项 `13 passed`；全量 `318 passed / 0 failed / 0 skipped / exit 0`；`318 tests collected in 1.91s`；档1 命中 19 / 违规 0；档2 风险 33；三件套前后全等。因 `-m pytest -q` 叠加 ini 的 `addopts=-q` 变 `-qq` 吞掉汇总行，318 由 `PROGRESS_CHARS={'.':318}` / `PROGRESS_TOTAL=318` 与 `--collect-only` **双证**得出。

### 6.2 QA 两轮独立回归 `[实测]`

工作目录 `D:/JarvisAI/jme`，解释器 `.venv/Scripts/python.exe`，命令一律不带 `-q`。

| # | 命令 | 真实回显 | EXIT |
| --- | --- | --- | --- |
| 1 | `python -m pytest tests/test_startup_safety.py` | `27 passed, 1 warning in 3.91s` | 0 |
| 2 | `python -m pytest` | `332 passed, 1 warning in 128.75s (0:02:08)` | 0 |
| 3 | `python -m pytest -o addopts="" --collect-only` | `342 tests collected in 2.57s` | 0 |
| 4 | `python -m pytest -k "not startup"` | `[P0-03A R-2] 安全专项用例被过滤：期望 >= 27，实际收集 0，缺失 27 例`；`27 deselected` | **2** |
| 5 | `python -m pytest tests/test_health.py` | `[P0-03A] 安全专项未收集，当前为单文件调试模式`；`3 passed` | 0 |
| 6 | `python -m pytest --confcutdir=tests --collect-only` | `[P0-03A R-4] confcutdir 被显式设到 jme/tests 之下，会截断 conftest 加载` | **2** |
| 7 | `PYTEST_ADDOPTS=--noconftest python -m pytest --collect-only` | `AST_PRESENT=False`、`342 tests collected` | 0 |
| 8 | `python -m pytest --confcutdir=tests/_fixtures --collect-only` | `AST_PRESENT=False`、`342 tests collected` | 0 |
| 9 | `python -m pytest --ignore=tests/test_p0_defense_selfcheck.py` | `扫描 110 个 .py；档1 命中 29（豁免后违规 0）；档2 已知风险 33`；`332 passed, 1 warning in 106.33s` | 0 |

第 9 条为裁定 c 唯一授权的 `--ignore` 例外。AST 是全树扫描，`--ignore` 只影响 pytest 收集、不影响扫描范围，故仍扫描 110；R-2 未 `exit(2)` 是因 `config.args` 仍为 `['tests']` 走 forced 分支且 27 例安全用例未被 ignore。

工程师自测（对照，不冒充 QA 实测）：专项 `27 passed`；全量 `332 passed`（302.47s / 122.62s）；`332 tests collected`。

### 6.3 双数字并列（不合并、不省略）

| 维度 | 干净态（3 文件 = 批次 B 交付物） | 最终工作树（含外部并发第 4 文件） |
| --- | --- | --- |
| collected | **332** | **342** |
| 全量结果 | **332 passed / 0 failed / 0 error**（第 1 轮全量 + 第 2 轮隔离复核，两次独立实跑） | 未跑含 10 例的全量（按要求不混入） |
| 安全专项 | **27 passed** | 27 passed（`SAFETY27=27`） |
| AST 扫描 `.py` | **109**（第 4 文件出现前的 sessionstart 快照） | **110**（+1 即第 4 文件） |
| 档1 命中 / 违规 | 29 / **0** | 29 / **0** |
| 档2 已知风险 | 33 / 12 文件 | 33 / 12 文件 |
| 三件套 | 前 = 后 全等 | 前 = 后 全等 |

`342 = 332 + 10`，`EXTRA_FILE_CASES=10`。「332 collected 主判据」在 3 文件态成立；两个扫描数来源不同、并不矛盾。

### 6.4 档1 逐条取证（最终态）

AST 隔离复刻自证：`SELF_CHECK scanned=110 tier1=29 violations=0 tier2=33`；`ALLOWLIST exempt=10 unbound=8 bound=2 symbols_defs=2`；`TIER1_ALL_EXEMPT=True`；`TIER1_SYMBOL_MATCHED=6`；`TIER1_RULE_COUNTS={'call:db_manager':22, 'call:sqlite3.connect':7}`。

- 6 处新增裸连接位于 `tests/_fixtures/schema_factory.py:172/183/291/295/298/345`，`enclosing` 分别为 `_p0_ro_conn` / `p0_safe_ro_connect` / `p0_make_ro_snapshot_copy`×3 / `_connect`，**6/6 MATCH**。
- 其余 23 处为 `exempt`（无 symbols），覆盖 `conftest.py:1096`、`test_backup_restore.py:49`、`test_db.py` 8 处、`test_hybrid_search.py:30/193`、`test_index_lifecycle.py:27`、`test_lan_test_page.py:32`、`test_security_fix_b1.py:119`、`test_startup_safety.py` 8 处。
- 29/29 `exempt=True` → **豁免后违规 0**。
- `app/database/migrations.py` 属档2，不在档1 29 处内；allowlist 条目已修回 `known_risk`，档2 清单仍打印 `672:call:sqlite3.connect`。

**9 → 8 的来源**：风险提示按 `status == "exempt" and "symbols" not in entry` 过滤；把 `migrations.py` 条目从 `exempt` 改回 `known_risk` 后，exempt 条目 11→10、未绑定 9→8。**不是补了第 3 条 `symbols`**，v1.1 口径未变。

### 6.5 生产库三件套 `[实测]`

before `14:46:58`（前半段）/ 复核 `15:57:29` / 最终 after `16:18:51`：

| 文件 | SHA-256（前 = 后） | size 前→后 | mtime_ns 前→后 | 判定 |
| --- | --- | --- | --- | --- |
| `jme.db` | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` | 245760 → 245760 | 1794367725606753100 → 同 | **全等** |
| `jme.db-wal` | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` | 914672 → 914672 | 1794395669477678800 → 同 | **全等** |
| `jme.db-shm` | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` | 32768 → 32768 | 1794412330018978300 → 同 | **全等** |

`TRIPLET_ALL_EQUAL=True`；全部会话无 `[P0-03 GUARD FAILED]`。零连接生产库、零打到生产库的 SQL/PRAGMA、零迁移、零回滚、未启动 JME 服务、未调用生产 API、未执行任何 `.ps1`；所有测试库位于 `tmp_path`。

## 7. 残留缺口与 Known Issues

### 7.1 唯一待决项

`jme/tests/test_p0_defense_selfcheck.py`（7830 B，15:59:20，10 例：`test_a6_01..09` + `test_b6_dry_run_still_writes_memory_source`）为**越界新增 / 外部并行工作线写入**，非批次 B 交付物、非工程师产物。其 docstring 自称「用户授权后改为隔离写入面」不属本会话授权。本轮**零改动处置**（不删 / 不移 / 不改，md5 与 mtime 未变）。

| 选项 | 后果 |
| --- | --- |
| 保留（当前默认） | 最终工作树 `342 collected / 扫描 110`，验收以 3 文件态 332 为准 |
| 删除 | 需用户明确指令；执行前先备份 |
| 纳入规格 | 把 A-6 自检 9 例 + B-6 复现 1 例正式收编，规格改为 342 |

### 7.2 既有残留 `[风险]`

| ID | 缺口 | 等级 |
| --- | --- | --- |
| RK-01 | 档2 只记录不阻断；L1 裸 `sqlite3.connect` 无 A-3/A-4 兜底，且 `JME_ROOT` 在 `sys.path`（`conftest.py:47-49`）—— `scratch_check.py:2` 可写直连生产库 | P0 |
| RK-02 | `--noconftest` / `--confcutdir` 让 conftest 根本不加载，代码层面无法自防；`jme/pytest.ini` 越清单，只能靠固定验收命令 + 命令行白名单 + `PYTEST_*` UNSET 的运行纪律 | P0 |
| RK-03 | 类级 `Engine` "connect" 事件路径检查未实现 | P0 |
| RK-04 | scratch 两文件清理、`pytest.ini` 治理（`--strict-markers` / `confcutdir` / 插件白名单）未授权 | P1 |
| RK-05 | `/health` 未认证、连库两次、触发 `PRAGMA journal_mode=WAL`；`P0-05` 无代码级启动 fail-closed | P0 |

批次 A 结论统一表述为「**②达成、①③部分达成**」，不宣称完全 fail-closed。

### 7.3 观察项（登记，不判异常）

- 档1 命中 29 vs 工程师对照 28：finding 数增加 ≠ 违规，判据只看「豁免后违规 == 0」。
- 全量耗时 128.75s / 106.33s vs 工程师 302.47s / 122.62s：环境差异。
- 1 条 `StarletteDeprecationWarning`（fastapi/testclient 使用 httpx），无害。
- `test_startup_safety.py` 的 `symbols=('_ro_conn',)` 在最终态无对应 finding（`_ro_conn` 改用 `p0_safe_ro_connect`），属预防性收窄。

## 8. 批次 C 声明

`jme/app/main.py`（12:26:36）、`jme/scripts/start.ps1`（11:45:48）、`jme/scripts/start_lan_test.ps1`（11-11 18:11:52）、`jme/pytest.ini`（11-10 18:11:19）、`jme/scratch_check.py`、`jme/scratch_probe.py` mtime 全部早于批次 B 落盘窗口（15:39–16:10），**本轮无新改动**。`jme/app/**`、`jme/scripts/**` 零改动。第一阶段迁移冻结仍冻结，生产库 v5 未被连接 / 复制 / 迁移 / 回滚。

批次 C（`main()` env 守卫、health 拆 `/livez` 零 DB、启动链改造）**仍需单独授权**，本次无任何越界实施。

## 9. 复现命令

```bash
cd D:/JarvisAI/jme

# 安全专项（27）
.venv/Scripts/python.exe -m pytest tests/test_startup_safety.py

# 全量（干净态 332）
.venv/Scripts/python.exe -m pytest --ignore=tests/test_p0_defense_selfcheck.py

# 权威收集数
.venv/Scripts/python.exe -m pytest -o addopts="" --collect-only

# R-2 反选拦截，期望 EXIT=2
.venv/Scripts/python.exe -m pytest -k "not startup"

# 单文件调试放行，期望 3 passed + 警告
.venv/Scripts/python.exe -m pytest tests/test_health.py

# R-4 confcutdir 拦截，期望 EXIT=2
.venv/Scripts/python.exe -m pytest --confcutdir=tests --collect-only
```

命令一律**不带 `-q`**。跑前确认 `JME_*` / `PYTEST_ADDOPTS` / `PYTEST_PLUGINS` 全 UNSET，`rootdir` 固定为 `jme/`。

## 10. 下一步

1. 裁定 `test_p0_defense_selfcheck.py` 去留（当前默认保留）。
2. 审批 diff 严格按 3 文件清单分离 —— 工作区混有大量历史 `M` / `??`。
3. 批次 C 单独授权后再动 `main.py` 与两个 `.ps1`；推荐方案 B（`JME_START_ALLOWED=1` env opt-in），第二阶段叠加状态文件形成双因子。
4. 任何生产迁移审批前，先完成 T-F 备份整改 + T-H 副本独立验证。
5. 加固项排期：类级 `Engine` 路径检查、档2 fail-closed、scratch 清理、`pytest.ini` 治理；后续把剩余 8 条 exempt 也按具名函数绑定 `symbols`。
