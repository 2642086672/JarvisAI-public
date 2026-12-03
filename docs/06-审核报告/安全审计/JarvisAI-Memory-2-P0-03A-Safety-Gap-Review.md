# JarvisAI Memory 2.0 · P0-03A 实施后安全缺口独立评审报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A（P0-03 实施后缺口复核 / 方案收口） |
| 上游输入 | `JarvisAI-Memory-2-P0-03-Implementation-Report.md`、`P0-02A-Final-Safety-Remediation-Plan.md`、`P0-02-Safety-Remediation-Review.md`、`P0-01-Startup-Migration-Safety-Audit.md` |
| 执行模式 | **只读评审**；唯一写入为本报告（新建，写入前已确认目标不存在） |
| 执行方式 | 软件开发团队部分工作流：团队 `software-jarvisai-p0gap`；架构师高见远 + QA 工程师严过关独立产出，主理人齐活林汇编与复核 |
| 执行时间 | 2026-11-12 13:54 – 14:10 GMT+8 |
| 工作区 | `D:\JarvisAI` |
| 生产库基线 | v5（`[基线]`，未通过副本独立验证） |
| 本轮文件改动 | **0 个创建 / 0 个修改 / 0 个删除**（报告除外） |
| 本轮测试执行 | **0 次 pytest**（QA 连单文件也未运行，避免 `__pycache__` / `.pytest_cache` 写入） |
| 实施状态 | **未实施任何修复**，等待用户与 ChatGPT 审批 |

---

## 0. 标注体系（强制区分，不得混用）

| 标注 | 含义 |
| --- | --- |
| `[源码]` | 逐行读取到的源码事实，附 `文件:行号` |
| `[实测]` | 本轮本机真实命令输出（Grep / git 只读 / 环境变量 / 文件元数据），**未打开数据库连接** |
| `[测试·源码]` | 测试代码中写死的断言（本轮**未运行**） |
| `[测试·上游]` | P0-03 报告记录的 318 / 13 passed 回显；本轮**未复现** |
| `[文档结论]` | 只读阅读既有报告得到的结论 |
| `[实测·上游]` | 上游报告记录的实测（三件套 SHA-256、Git 状态），本轮引用但不冒充自测 |
| `[未验证]` | 推论或需执行才能确认 |
| `[风险]` | 残留风险 / 覆盖缺口 / 需裁决事项 |

**关键声明**：本轮两名成员均**未运行任何程序、测试、数据库操作**，凡「318 passed / 13 passed / 三件套哈希前后全等 / 生产库 v5」均为上游 `[测试·上游]` / `[实测·上游]` / `[基线]`，本轮未复验。主理人亲自做的唯一核验是只读 `ls` + `cat` + `grep`（第 10 章）。

---

## 1. 任务目标

对 P0-03 第一阶段安全阻断实施后的完整问题清单（P0 五项 / P1 七项 / P2 七项）与两个关键风险做独立评审，明确：

1. 哪些已解决、哪些仍存在、哪些部分解决、哪些属误判、哪些已排期
2. 「阻断迁移 / 阻断数据库访问 / 文件系统零副作用」三层分别验证
3. 运行级启动保护是否需要代码级 fail-closed
4. 测试隔离本身能否防绕过

最高原则不变：已有记忆数据是最高优先级资产；未经明确授权不得自动迁移、自动回滚、自动删除、自动重建或覆盖已有数据。

---

## 2. 审查范围与合规声明

### 2.1 纳入

`jme/app/database/migrations.py`、`jme/app/main.py`、`jme/app/init_db.py`、`jme/app/database/connection.py`、`jme/app/services/system_service.py`、`jme/app/api/routes/health.py`、`jme/app/schemas/system.py`、`jme/app/config.py`、`jme/app/database/backup.py`、`jme/app/services/initial_import.py`、`jme/app/database/models.py`、`jme/scripts/*.ps1` / `*.py`、`jme/tests/**`（含 `conftest.py`、`_fixtures/schema_factory.py`、`test_startup_safety.py`、`test_health.py`、`test_backup_restore.py`）、`jme/` 根目录 `*.py`、`src/services/database/migrate.ts`、既有四份 P0 报告。

### 2.2 明确未执行

| 操作 | 状态 |
| --- | --- |
| 修改 / 新建 / 删除任何业务代码、配置、测试、数据库文件 | 未执行（报告除外） |
| 数据库迁移 / 回滚 / 备份 / 恢复 | 未执行 |
| 启动或重启 JME 服务、调用生产 API、执行 `.ps1` | 未执行 |
| 对 `jme/data/jme.db*` 的连接、SELECT / PRAGMA / 任何 SQL | 未执行 |
| pytest（含单文件、单用例） | 未执行 |
| Git 写操作 | 未执行（仅 `git status` / `git diff` / `git log` 只读） |

`[实测]` `JME_*` 环境变量在两位成员的 shell 中全部 UNSET；生产库三件套 size 与基线一致（`jme.db` 245760 / `-shm` 32768 / `-wal` 914672），本轮**未计算哈希、未打开**。

---

## 3. 上游基线核对与描述修正

`[实测]` `git status --short` 核实：P0-03 的 9 文件范围无误 —— 7 个 `M`（`migrations.py`、`main.py`、`init_db.py`、`export_memories.py`、`import_initial_memories.py`、`start.ps1`、`conftest.py`）+ 2 个 `??`（`tests/_fixtures/` 仅 `schema_factory.py`、`tests/test_startup_safety.py`）。`[源码]` `test_startup_safety.py` 用例构成 8+2+1+1+1 = 13，与上游一致。

`[实测]` **工作区同时混有 44 个其他阶段的 `M` 与大量 `??`** —— 「9 文件」是范围口径，不是 git 全量 diff。审批 diff 时必须按 P0-03 报告 §3/§14 清单严格分离。

`[源码]` `models.py:100 source_candidate_id`、`:135 scan_status`、`:136 decision_version` 已映射 v6 列 —— 这是 v5 库首个 ORM 请求报 `no such column` 的根因（该文件不在 P0-03 的 9 文件内，属更早阶段改动）。

### 3.1 需修正的三处上游描述

| # | 上游描述 | 修正 | 证据 |
|---|---|---|---|
| M-1 | 「两个脚本均有 dry-run 保护」 | **`export_memories.py` 没有 `--dry-run` 参数**（`dry-run\|dry_run` 0 命中）；只有 `import_initial_memories.py:32,37-39` 有提前返回。导出非 dry-run 路径会 `load_settings()` → `DatabaseManager` → `MemoryService.export_memories()` 连库 | `[源码]` `export_memories.py:29-36,39,49-51` |
| M-2 | 「启动入口是 `start.ps1:55`」 | **存在第二条 `-m app` 入口**：`start_lan_test.ps1:756-761` `Start-Process -ArgumentList "-m","app"`，且 `-RedirectStandardOutput/-RedirectStandardError` 会写日志。启动保护只改 `start.ps1` 会留盲区 | `[源码]` |
| M-3 | 「`MIGRATION_V6_ROLLBACK_SQL` 无任何执行语句 / 无可执行路径」 | 生产代码零执行路径 ✅，但 `tests/_fixtures/schema_factory.py:23` import，`:121-122` 与 `:167-168` 以 `for statement in MIGRATION_V6_ROLLBACK_SQL: conn.execute(statement)` **遍历执行**全部 DROP/DELETE。独立验收只查 `.execute()` 字面量 → 静态检查盲区 | `[源码]`；详见 §7 P2-01 |

`[文件系统只读观察]` `-shm` mtime（Nov 11 23:52）晚于 `jme.db`（11:28）与 `-wal`（19:14），提示 19:14 后曾有进程打开过该 WAL 库；`[未验证推论]` 不作结论，仅记录会话守卫只覆盖测试会话窗口这一事实。

---

## 4. 【核心】三层安全级别 · 必须分别验证

> **阻断迁移 ≠ 阻断数据库访问 ≠ 保证文件系统零副作用**

| 层 | 定义 | 判定标准 | 当前达成 | 缺口 |
|---|---|---|---|---|
| **L1 阻断迁移**<br>Block Schema Migration | 不执行任何改变 schema、版本标记、索引/触发器、业务行内容的 DDL/DML | ① 4 个迁移入口无条件拒绝；② 生产代码零调用者；③ 自动 DROP 分支删除；④ `MIGRATION_V6_ROLLBACK_SQL` 生产代码零执行路径；⑤ `sqlite_master` 快照前后全等 | **✅ 已达成（生产路径）** `[源码]` `migrations.py:742,728,746,751` + 全仓 Grep 零生产调用者 + `main.py` diff 删除启动调用 | A 判据**部分达成**：缺 SQL 事件钩子（无法逐语句证明零写）；`PartialMigrationDetected` 能力仅存在于 `inspect_schema()` 返回值，无离线诊断入口消费 |
| **L2 阻断数据库访问**<br>Block DB Access | 不建立任何到目标库的连接（**含只读连接**），不触发任何 PRAGMA | ① `create_app()` 零连接；② 启动期零 `engine.connect()` / `session()` / `sqlite3.connect()`；③ 进程不监听任何可触发连接的路由 | **⚠️ 部分达成（仅启动期）** `[测试·源码]` G-2 只 mock 了 `DatabaseManager.session` 与 `Engine.connect` | `/health`、任一业务路由（~100 处 `.session()`）、导出/导入脚本、`current_version()` 均会连接；服务一旦启动并收到请求即破防；`inspect_schema()` 与 `backup.py` 的裸 `sqlite3.connect` 不受 G-2 覆盖 |
| **L3 文件系统零副作用**<br>Zero FS Side-Effects | 主库 / `-wal` / `-shm` 及 `data_dir` 下所有文件，在**整个操作窗口**内字节、mtime、目录清单完全不变 | ① SQL 事件钩子逐语句审计；② 副本 `integrity_check` + `foreign_key_check`；③ 前后 SHA-256 + mtime_ns + 目录清单；④ 无 `mkdir` / `write_text` / `unlink` | **❌ 未达成 / 仅弱证明** | 见下 |

### 4.1 L3 的具体反证（全部 `[源码]`）

1. `connection.py:36` `settings.data_dir.mkdir(parents=True, exist_ok=True)` —— 构造 `DatabaseManager` 即可能创建目录。
2. `config.py:143-144` `mkdir` + `write_text(.jme_token)`；`load_settings()` 在 `main.py:38,133`、`export_memories.py:39` 等处被调用。
3. `migrations.py:672` `sqlite3.connect(mode=ro)` 打开库文件；`:647-652` docstring 自认「可能触碰 `-shm`」；`apply_pending():731` 会走到它。
4. `connection.py:25` `PRAGMA journal_mode=WAL` —— **写操作**，对非 WAL 库会改库头并创建 `-wal/-shm`；`:56 session.commit()` 亦可能落盘。
5. `backup.py:121` `side.unlink()` 删除 `-wal/-shm`；`:165` 覆盖目标库。
6. `start_lan_test.ps1:760-761` 重定向 stdout/stderr 写日志文件。
7. `conftest.py:37-39` **自认**：会话守卫「只能证明检测结束时状态与开始时一致，不能单独证明整个过程从未访问过这些文件」。

> **核心判定**：P0-03 达成的是 **L1（生产路径）+ L2 的启动期子集**。上游「生产库三件套哈希前后全等」是 `[实测·上游]`（会话窗口首尾快照相等），**不等于 L3 成立**；「`create_app()` 零连接」不能外推为「服务不连接数据库」。

---

## 5. P0 级逐项判定（5 项）

| 编号 | 状态 | 结论与证据 |
|---|---|---|
| **P0-01** `apply_pending()` 先 `inspect_schema()` 再拒绝 | **部分解决** | `[源码]` `migrations.py:728-740`（`:731 inspection = self.inspect_schema()`）、`:644-726`、`:672 sqlite3.connect(mode=ro)`；docstring `:647-652` 自认可能触碰 `-shm` → 「零数据库访问 / 文件系统零副作用」不成立。**但** `[实测]` 全仓 Grep 显示生产代码（`jme/app/**`、`jme/scripts/**`）**零调用者**，属当前生产路径不可达的潜在缺口，不是活跃写路径。用户「改为立即拒绝」方向正确：改动仅 `:728-740`（12 行 → 1 行 `raise MigrationBlocked`），`test_startup_safety.py:178-179` 已是 `pytest.raises((MigrationBlocked, PartialMigrationDetected))`，测试无需改。**副作用**：`PartialMigrationDetected`（`:591-592`）将无生产抛出处，须归位给 `inspect_schema()`（已能算出 `partial_v6` `:702` 与 `status="PARTIAL_V6"` `:707-708`）+ 第二阶段离线诊断 CLI。建议与 P2-02 接口分离同批设计，不建议在冻结窗口单独改 |
| **P0-02** `current_version()` 仍用可写 Session | **部分解决** | `[源码]` `:627-642` `with self.manager.session()`；**唯一生产调用者** `system_service.py:24` → `health.py:13-15` → `main.py:77`；`create_app()` 已不调用（全文无 `MigrationRunner`）。DDL 副作用已消除（`:628` docstring + `:631-642` 纯 SELECT，表不存在返回 0）。**但** `/health` 仍会连接并触发 WAL pragma。四条解法：① 拆分 `/livez`（零 DB）/`/readyz`（连库+认证）；② `HealthResponse` 两字段改 `Optional=None`；③ 第一阶段最小：`main.py:77` 不注册 `health_router`（破坏 `test_health.py` 3 例）；④ 运行纪律（当前采用，非代码级保证） |
| **P0-03** `_ensure_migrations_table()` 死代码 | **仍存在（低危技术债）** | `[源码]` 定义 `:529-530`；全仓 Grep **零调用者**，仅 `:628` docstring 提及；`schema_factory.py:34-40` 自带 `_SCHEMA_MIGRATIONS_DDL`，不 import 它。三方案：删除（推荐，后续任务）/ 隔离（需新增文件，越清单）/ 保留（现状）。建议与 `_applied_versions`、`_column_already_present`、`_v6_partial_objects`、`_supports_fts5` 及 `MIGRATION_V6_ROLLBACK_SQL` 统一清理，本轮不动 |
| **P0-04** 全局 connect 事件的 WAL pragma | **部分解决** | `[源码]` `connection.py:19-28`（`:25 PRAGMA journal_mode=WAL` 为写操作，`:24 foreign_keys`、`:26 busy_timeout` 为连接级）。**就「所有迁移相关入口能否触发该连接链路」这一问：均不触发** ✅ —— 4 个 `raise` 零连接、`inspect_schema` 走裸只读连接不经 Engine、`create_app()` 惰性构造、`Container` 全为懒加载 property、`init_db.py` 零 DB。**但**所有正常 ORM / health / 导出连接仍触发该监听。逐入口表见 §5.1 |
| **P0-05** `start.ps1` / `main.py` 缺代码级 fail-closed | **仍存在（最实质缺口）** | `[源码]` `start.ps1:55`、`start_lan_test.ps1:756-757`、`main.py:132-140` 无条件 `uvicorn.run`、`:77-128` 路由全注册、`__main__.py:1-4`。误启动 → 服务监听 → 首个请求即建连接 → v5/v6 不匹配 500。人工纪律不可审计、不可验证。推荐方案 B，详见 §8 |

### 5.1 P0-04 逐入口「是否会打开连接」

| 入口 | 打开连接 | 触发 WAL pragma |
| --- | --- | --- |
| `create_app()` / `Container` 构造 / `init_db.py` | **否** ✅ | 否 ✅ |
| `initialize()` / `apply_pending()` / `rollback_v6()` / `initialize_database()` | **否**（无条件 raise）✅ | 否 ✅ |
| `inspect_schema()` | 打开只读文件（裸 `sqlite3`，不经 Engine） | **不触发** ✅（但可能触碰 `-shm`） |
| `current_version()` / `verify_connection()` / `GET /health` | **是** ⚠️ | **是** ⚠️ |
| 任一业务路由首个 ORM 请求（~100 处 `.session()`） | **是** ⚠️ | **是** ⚠️ |
| `export_memories.py` / `import_initial_memories.py`（非 dry-run） | **是** ⚠️ | **是** ⚠️ |
| `backup.py` / `verify_backup` / `restore_backup` | 打开（裸 `sqlite3`，**可写**源连接） | 不触发，但自身可写打开源库 ⚠️ |
| `restore_db.py --dry-run` | 对生产库否；`load_settings()` 在 return 之前 | 否 |
| `start.ps1` / `start_lan_test.ps1` | 启动期否；**请求期是** ⚠️ | 请求期是 ⚠️ |

`connection.py` 不在 P0-03 允许修改清单内，本轮只做评审。

---

## 6. P1 级逐项判定与补测设计（7 项，QA 严过关）

| 编号 | 状态 | 当前证据 | 关键缺口 |
|---|---|---|---|
| **P1-01** `init_db.py` 运行时拒绝 | **有缺口** | `[源码]` `init_db.py:7-20` 仅 `print` + `sys.exit(2)`；`app/__init__.py:1-3` 惰性；P0-03 报告 §8 自认 `[未验证]` | 运行时 0 用例；G-3 只扫字符串且不扫 `init_db.py` 行为 |
| **P1-02** `--dry-run` | **部分覆盖** | `[源码]` `import_initial_memories.py:37-39` 早返回；`[测试·源码]` `test_initial_import.py:46` 是**服务层** `run_import(dry_run=True)`，非脚本入口 | 脚本层 0 用例；五项前后判据 0 用例；服务层 dry-run 并非零写（见 §6.1） |
| **P1-03** `export_memories.py` | **有缺口** | `[实测·git diff]` 已删两 import + 两调用；`[测试·源码]` `test_export.py` 只测 `MemoryService.export_memories()` | 脚本 `main()` 0 用例；「导出期间不迁移/不重建索引」无锁定 |
| **P1-04** health 路由 | **部分覆盖** | `[测试·源码]` `test_health.py` 3 例测 status/字段；`[源码]` §9 调用链 | 连接次数 / `schema_migrations` / 全局 connect pragma 三判据 0 覆盖 |
| **P1-05** `sys.modules` 遍历 | **部分覆盖** | `[源码]` `schema_factory.py:196-225` **原地 patch 模块属性** + 遍历 `sys.modules` 修顶层绑定；`[实测]` 现存 1 处延迟 import `test_lan_test_page.py:28`（fixture 体内） | 无专用探针；别名绑定 / setup 后新增模块 / 遍历时机边界未验证 |
| **P1-06** SQL 事件计数 | **有缺口** | `[实测]` `before_cursor_execute` 全库 0 命中；P0-03 报告 §12 自认 A 级「部分达成」 | 语句级 DDL/DML 计数缺失 |
| **P1-07** `integrity_check` | **有缺口** | `[实测]` `PRAGMA integrity_check` 仅存于 `backup.py:34`（生产备份链路，其 `create_backup()` 用可写 `sqlite3.connect` `:78-79`）；测试侧 0 命中 | 临时副本完整性校验缺失 |
| 「318 passed ⇒ 未来新增测试也安全」 | **属误判** | 见 §9.3 | 安全性依赖 fixture 时序、字符串匹配、当前 `sys.modules` 快照 |

### 6.1 附加发现：服务层 dry-run 并非零写（非 P0-03 引入）

`[源码]` `app/services/initial_import.py:40-42` 的 `_ensure_source()` 在 `run_import` 中**无条件先执行**，且 `dry_run` 判断在 `:65`；`_ensure_source` 找不到来源时 `:27` 调 `service.create(...)` ⇒ **`run_import(..., dry_run=True)` 会 INSERT 一行 `memory_sources`**。`test_initial_import.py:46` 只断言 memory 计数为 0，未检查 sources。因此**不能用服务层 dry-run 用例替代脚本层 `--dry-run` 的零副作用证明**；脚本 `:37-39` 早返回确实在 `run_import` 之前，脚本层是真零写。建议单独排期（`initial_import.py` 越清单），不据此判 P0-03 失败。

### 6.2 逐项补测用例设计（最小 14 例）

| 编号 | 用例 | 新增数 | 核心断言 |
|---|---|---|---|
| P1-01 | `test_init_db_main_exits_2_with_policy_text` / `test_init_db_main_has_zero_file_side_effects` | **2** | 直接 `import` 调 `main()`（**不用** `python -m app.init_db` 子进程，避免继承生产环境变量），`pytest.raises(SystemExit)` code=2；capsys 逐字命中 5 条禁止项 + 「必须等待后续独立审批」；`_snapshot_tree(tmp_path)` 前后全等；patch `sqlite3.connect` / `create_engine` / `Path.write_text` / `Path.mkdir` / `builtins.open` 为 `boom`，断言 0 触发 |
| P1-02 | `test_import_script_dry_run_five_way_zero_side_effects` / `test_import_script_dry_run_never_reaches_config_or_db` | **2** | `importlib.util.spec_from_file_location` 动态加载（不新增 `scripts/__init__.py`）；`monkeypatch.chdir(tmp_path)`、`sys.argv=["...","--dry-run"]`；5 个 `boom` 替身（`load_settings`/`configure_logging`/`load_document`/`DatabaseManager`/`run_import`）0 触发；**五项前后全等**：① 三件套哈希 ② `sqlite_master` 表结构 ③ 逐表 `COUNT(*)` ④ 目录文件清单 ⑤ `.jme_token`（均在预先造好的真临时库上，非空目录） |
| P1-03 | `test_export_script_never_initializes_or_rebuilds` / `test_export_script_runs_only_on_tmp_db` | **2** | 直接构造 `Settings(data_dir=tmp_path/"data")`，**连接白名单** `guarded_mgr` 断言 `database_path.is_relative_to(tmp_path)`；三层锁定：① `not hasattr(mod,"initialize_database")` / `rebuild_search_index` + 模块属性 `boom` ② `before_cursor_execute` DDL/DML 计数 = 0 ③ `sqlite_master` / `schema_version` / `schema_migrations` 行数 / `jme.db` SHA-256 前后全等；输出 `format=="jme-export"`、`counts` 与种子一致 |
| P1-04 | `test_health_connect_and_session_call_counts` / `test_health_does_not_create_schema_migrations` / `test_health_fires_global_connect_pragmas` / `test_health_degraded_still_opens_session` | **4** | 做**特征刻画**测量，断言当前实际连接数（`verify_connection>=1`、`current_version>=1`）；用 `boom` 替换 `session`/`Engine.connect` 后 `/health` 抛错，与 G-2 对照；空临时库请求后断言 `schema_migrations` 不在表集合、`schema_version==0`；`event.remove` + `spy` 捕获全局 connect 的三条 PRAGMA。**断言取值须等架构裁定**，本轮不强行写「零连接」期望 |
| P1-05 | `test_g5_lazy_import_resolves_to_stand_in` / `test_g5_new_module_imported_after_setup_is_covered` / `test_g5_alias_binding_boundary_is_documented_and_banned` / `test_g5_autouse_fixture_precedes_lazy_fixture` | **4** | 用例体内延迟 import 解析到替身；setup 后动态 `importlib` 注册新模块仍被原地 patch 覆盖；别名绑定如实记录漏洞存在但调用 `mod._init()` 仍抛 `MigrationBlocked`（**漏网不等于写库**）；fixture 时序验证 |
| P1-06 | **0 新增**（推荐） | **0** | 把 `_SqlCounter`（`before_cursor_execute`，Engine 实例 + 类级 `Engine`）嵌入现有 `_assert_all_entries_blocked` 与 `test_auto_drop_is_blocked` 窗口，断言 `ddl==0 and dml==0` |
| P1-07 | **0 新增**（推荐） | **0** | `src = sqlite3.connect("file:<tmp>/...?mode=ro", uri=True)` → `src.backup(dst)` 生成 tmp 副本（**禁止** `backup.create_backup()`，其源连接可写）；G-1 窗口前后各一份，两份 `PRAGMA integrity_check=="ok"` 且 SHA-256 字节全等；自证副本生成未改原库 |

**P1-04 关键提醒** `[风险]`：`verify_connection()` 触发的 `PRAGMA journal_mode=WAL` 会把 DELETE 模式的新库切成 WAL，主库字节与 `-wal/-shm` 会变 → 「无建表」与「零文件副作用」是两个判据，必须分开写。此外三条 PRAGMA 走原始 `dbapi_connection.cursor()`，**`before_cursor_execute` 钩子抓不到**，不能用 P1-06 代替。

**P1-06 必须写入 docstring 的六条「不能证明」**：① 抓不到绕开 SQLAlchemy 的原始 `sqlite3.connect()` 写入；② 抓不到全局 connect 监听里的 `PRAGMA journal_mode=WAL`；③ 抓不到「只打开连接不执行语句」产生的 `-wal/-shm` / mtime / 文件头变化；④ 抓不到其他进程/线程上非该 Engine 的连接；⑤ 抓不到 `PRAGMA` 内部写副作用；⑥ 不能替代 `sqlite_master` 快照 + 文件 SHA-256 + `PRAGMA schema_version` + P1-07 的 `integrity_check`。

**P1-07 证明边界** `[风险]`：副本只校验**临时场景库**；生产库本轮禁止连接/复制，故 `integrity_check` 永远无法外推到生产库。

**预期**：安全专项 13 → **27**（独立诊断版 29），全量 318 → **332**（或 334）`[未验证·需实跑确认]`。改动文件 3 个（`test_startup_safety.py`、`conftest.py`、`_fixtures/schema_factory.py`），全在允许清单内；新增 0 文件；生产代码 0 改动。

---

## 7. P2 级逐项判定（7 项）

| 编号 | 状态 | 本轮处理 | 核心证据与建议 |
|---|---|---|---|
| **P2-01** `MIGRATION_V6_ROLLBACK_SQL` 保留 DROP | **部分解决 / 上游措辞属误判** | 否（仅修订措辞） | `[源码]` 定义 `:496-516`（10 DROP INDEX + 8 DROP TABLE + `DELETE FROM schema_migrations`），`:734` 仅注释；**生产代码零执行路径 ✅**。但 `tests/_fixtures/schema_factory.py:23,121-122,167-168` 遍历执行全部语句，受 `_assert_temp_db()`（`:47-53`）临时库护栏 + G-3（生产代码零 `test_only`）约束。P0-03 报告 `:119/:175` 需改为「生产代码零执行路径；测试夹具保留遍历执行，受临时库守卫约束」 |
| **P2-02** 职责边界 | **有计划（需后续任务）** | 否 | `[源码]` 同一 `MigrationRunner` 混了三件事，且版本读取走可写 Session、结构检查走裸只读 URI。目标分层：`SchemaVersionReader`（纯读 MAX(version)，注入只读连接）/ `SchemaInspector`（唯一允许打开库文件的检视入口，输出 `SchemaInspection`）/ `MigrationGate`（fail-closed 判定）/ `MigrationExecutor`（第二阶段：必填审批凭据 + 显式事务 + 副本验证 + `integrity_check`）。一次性收敛 P0-01/02/03 |
| **P2-03** `.jme_token` 写入 | **仍存在（条件性）** | 否 | `[源码]` `config.py:133-151`（`:143 mkdir` + `:144 write_text` + `:146 chmod`）、`:181 load_settings()`；调用者 `main.py:38,133`、`export_memories.py:39`、`import_initial_memories.py:41`、`restore_db.py:42`。当前 `jme/data/.jme_token` 已存在（43 B）→ 走 `:138-141` 只读返回，**不会重复写**；但新目录/token 被删/新部署会写。另 `start.ps1:43` 硬编码 `data\.jme_token` 与 `_resolve_data_dir()`（`:126-130`）不一致。建议改为缺 token 即 `sys.exit` 或显式 CLI 生成 |
| **P2-04** 备份 / 恢复风险 | **仍存在** | 否（生产迁移硬前置） | `[源码]` `backup.py:78` 可写源连接、`:42` 裸连、`:109-125` `_remove_stale_wal` `:121 unlink()`、`:128-175` 覆盖目标；`restore_db.py:42 load_settings` 在 `--dry-run`（`:50-52`）之前。整改门槛：① 源连接改 `mode=ro` ② 禁止对生产库 `restore_backup` ③ `-wal/-shm` 删除前原子快照+校验 ④ `restore_db.py --dry-run` 前移 ⑤ 备份先于任何迁移并在**副本**上 `integrity_check` + `foreign_key_check` |
| **P2-05** App 侧 `migrate.ts` | **仍存在（口径不一致）** | 否 | `[源码]` `connection.ts:11-23 getDatabase()` `:17 await migrate(database)`；`migrate.ts:61-158` 自动 `pendingSteps`（`:117-134`）、`PRAGMA user_version`（`:124`）、`journal_mode=WAL`（`:66`）、`foreign_keys OFF/ON`（`:63/:156`）。`[未验证推论]` 作用于 App 私有库而非 `jme/data/jme.db`（路径在 `expoSqlDb.ts`，本轮未读）→ **不构成对生产 jme.db 的直接风险**，但形成「服务端已冻结、App 侧仍默认自动迁移」的治理不一致 |
| **P2-06** v5 未副本验证 | **仍存在** | 否（硬前置） | `[文件系统只读观察]` 三件套字节与上游一致；`[源码]` `conftest.py:83-101` 只比首尾哈希、`:37-39` 自认不能证明过程零访问；`test_startup_safety.py:157-166` 全部在 `tmp_path` 临时库，非生产库副本 |
| **P2-07** 审批口径不一致 | **仍存在，需裁定** | **需用户/ChatGPT 决策** | `[文档结论]` P0-02A `:325`「必须带审批参数」、`:332` G-1「抛 `MigrationNotApproved`」；P0-02 `:382,407,443,477,480` 同类；P0-03 报告 `:177` 已自承差异。**建议统一为 P0-03 的「无条件拒绝 / `MigrationBlocked`」**：① 第一阶段目标是冻结，任何「必填审批参数」都引入可被误传、需额外鉴权的攻击面（P0-02 `:382` 自己论证过）；② 审批机制属第二阶段；③ 保持更严格口径，避免为对齐旧文档而降低安全强度。需修订：P0-02A §7/§9/§10、P0-02 相关段标注「历史方案，已被 P0-03 取代」、P0-03 `:177` 改为「已裁定」并附裁定记录、`:119/:175` 按 P2-01 修正 |

---

## 8. 关键风险 1 · 运行级启动保护（P0-05）

### 8.1 问题确认

`[源码]` `start.ps1:55` 与 `start_lan_test.ps1:756-757` 均无守卫；`main.py:132-140` 无条件 `uvicorn.run(create_app(settings))`。启动后 `create_app()` 零连接 ✅，但路由已全部注册（`main.py:77-128`），一旦收到任何请求（含未认证 `/health`）即建立连接并触发 WAL pragma；首个 ORM 请求因 `models.py:100/135/136` 映射 v6 列而生产库为 v5 → 500 + 已建立数据库连接。**人工纪律不可审计、不可验证**，且 `start.ps1` 是常规运维入口，误启动概率高。

**P0-03 允许清单界定**：`main.py`、`start.ps1` 在 9 文件内；`connection.py`、`__main__.py`、`schemas/system.py`、`system_service.py`、`health.py`、`start_lan_test.ps1`、`config.py`、`backup.py`、`migrate.ts` 不在。但 P0-03 任务书只要求「**删除**启动期调用」，**新增 fail-closed 守卫属改变意图，须授权**。

### 8.2 候选方案对比

| 方案 | 原理 | 改动范围 | 对 318 测试影响 | 能否阻止首个 ORM 请求 | 新副作用 |
|---|---|---|---|---|---|
| **A. schema 状态文件** | 离线审批写 `schema_state.json`（版本+哈希），`main()` 读它，缺失/不匹配 → `exit(2)` | `main.py` + **新增**状态文件规范与生成脚本 | 守卫在 `main()`，测试直调 `create_app()` 不受影响 → 318 可保持 | **能** | 无 DB 连接；只读一文件、不存在则拒绝不创建；但引入状态文件生命周期治理 |
| **B. 显式启动标记（env opt-in）— 推荐** | `main()` 检查 `JME_START_ALLOWED=1`，未设置即打印中文提示 + `sys.exit(2)` | **仅 `main.py:132-140` 一处** + 两个 ps1 注释 | 守卫在 `main()`，`conftest.py:156` 直调 `create_app()` 与全部 318 用例完全不受影响 | **能**（`uvicorn.run` 之前退出，路由不注册） | **零 DB 连接、零文件写、零新依赖、零新文件** |
| **C. 启动前只读版本探测** | `sqlite3.connect(mode=ro)` 读版本，≠ code_version → `exit(2)` | `main.py` + 复用 `inspect_schema()` | tmp_path 行为可能与生产不同；`migrations.py:654` docstring 明确「第一阶段不得在生产启动入口调用」 | 能 | **有**：打开库文件，可能触碰 `-shm`，与 L3 直接冲突 → **不推荐**（为阻断连接而先建立连接，逻辑自相矛盾） |
| **D. 不改 `main.py`/`start.ps1`** | ① `-m app` 换前置 guard 脚本；② 改 `__main__.py`；③ 文件权限锁；④ 只改 `start.ps1` 加检查 | ①② 需改 `__main__.py` 或**新增文件**（越清单）；④ 漏掉 `start_lan_test.ps1:757` | ①② 同 B；③ 非代码级 | ①② 能；③ 弱；**④ 不能** | ④ 有覆盖盲区 |

### 8.3 明确推荐：**方案 B**，第二阶段叠加方案 A 形成双因子

1. **改动最小**：仅 `main.py` 一个函数；两个 ps1 只需注释。
2. **零新副作用**：不连库、不读库文件、不写文件、不建目录（守卫可设计在 `load_settings()` 之前，顺带规避 P2-03）。
3. **真正 fail-closed**：进程在 `uvicorn.run` 之前退出，路由不注册、端口不监听 → 首个 ORM 请求**不可能发生**。
4. **覆盖所有 `-m app` 路径**：守卫在 `main()`，无论从 `start.ps1:55`、`start_lan_test.ps1:757` 还是命令行直接运行都被拦。
5. **对 318 测试零影响**：测试从 `conftest.py:156` 直接调 `create_app(settings, manager=...)`，不经过 `main()`。
6. **可审计、可撤销**：显式运维动作强于人工纪律；缺点（可被误设）属软标记，第二阶段叠加 A 的哈希状态文件缓解。

**架构判断**：技术上应当落地且低风险；**但程序上需用户/ChatGPT 授权**（超出 P0-03 既定意图、改变第一阶段行为契约）。本轮不实施。

---

## 9. 关键风险 2 · 测试隔离防绕过

### 9.1 六个检查点逐一结论

| # | 检查点 | 当前实测结论 | 真实旁路 | 长效防护 |
|---|---|---|---|---|
| 1 | 直接 `sqlite3.connect(...)` | `[实测]` `jme/tests/**` 3 处：`schema_factory.py:58`（可写，有 `_assert_temp_db` 护栏）、`test_startup_safety.py:53`（`mode=ro` URI）、`test_backup_restore.py:49`（`tmp_path/"empty.db"`）；`jme/app/**`：`migrations.py:672`（`mode=ro`）、`backup.py:42/78/79/162/163`（可写） | **范围外有真实旁路**（`jme/scratch_check.py:2`，见 §10） | ① 会话级**全 `jme/**/*.py` AST 扫描**（现 G-3 只扫 `tests/**`+`app/**`+`scripts/**`，**漏 `jme/` 根**）② 统一 `_safe_sqlite_connect(path)` ③ 禁用测试代码直接 `sqlite3.connect` |
| 2 | 其他 `create_engine` / Engine 实例 | `[实测]` 全 `jme/**` `create_engine` **仅 1 处** `connection.py:37`；`engine.connect()` 见 `connection.py:66` 与 `test_db.py` 5 处（均 `manager.engine`）；10 处 `Settings(` 均显式 `data_dir=tmp_path...` | **当前无** | ① autouse patch `DatabaseManager.__init__` 断言 `database_path.resolve()` 在 session tmp root 内 ② 静态扫描断言 `create_engine` 只允许出现在 `connection.py` ③ 类级 `Engine` 监听挂路径检查 |
| 3 | 延迟 import 使 `sys.modules` 遍历失效 | `[实测]` 现存 1 处迁移符号延迟 import `test_lan_test_page.py:28`（fixture 体内）；顶层绑定 3 处 `test_hybrid_search.py:7`、`test_index_lifecycle.py:6`、`test_security_fix_b1.py:31`。`[源码]` 覆盖靠**模块属性原地 patch**，非遍历 | **当前无真实绕过**；`[风险]` 别名绑定 / dict 引用 / setup 后动态注册模块 / 用例外执行代码 4 类模式无探针 | ① P1-05 的 4 个探针 ② `pytest_collection_modifyitems` AST 钩子禁用 `import ... as <别名>` 与顶层 `from ... import` 迁移入口 ③ 迁移入口改由唯一契约对象暴露 |
| 4 | 绕开 `DatabaseManager` 建连接 | `[实测]` 是：检查点 1 的 3 处；`test_backup_restore.py` 还调用 `backup.py` 的可写源连接。护栏不统一：仅 `schema_factory._assert_temp_db` 有运行时拒绝，`_ro_conn` 与 `test_verify_rejects_missing_tables` 无路径校验 | 范围内有旁路但均指向 tmp_path；`[风险]` 护栏不统一 | 统一 `_safe_sqlite_connect` + 静态扫描 + 连接白名单（均在允许清单内） |
| 5 | 直接读默认配置 | `[实测]` `jme/tests/**`：`load_settings(` 0、`JME_DATA_DIR` 0、`.jme_token` 0、`os.environ`/`os.getenv` 0；所有 `JME_*` UNSET。`[源码]` `conftest.py:41` `_PROD_DATA_DIR` 与 `schema_factory.py:32` `_PROD_DB` 是路径拼接（守卫/护栏用） | **当前无**；`[风险]` 未来误调 `load_settings()` 且 CWD=`jme/` 会写生产 `.jme_token`；G-3 字面量匹配可被 `getattr`/拼接绕过 | ① session 起删净 `JME_*`，`JME_DATA_DIR` 指向 session tmp，每用例前复核 ② session 级 patch `app.config.load_settings` 为 `raise`，opt-in marker 才放行 ③ AST 禁用动态调用 |
| 6 | 子进程继承生产环境变量 | `[实测]` `jme/tests/**` 对 `subprocess\|os.system\|multiprocessing\|Popen\|os.popen\|check_output\|check_call\|os.exec\|os.spawn` **0 命中**；`TestClient` 为进程内 `conftest.py:161` | **当前无**；`[风险]` **零防护** —— 未来 `subprocess.run([... "-m","app.init_db"])` 会继承 `JME_*`/CWD | ① 会话级 AST 在 `tests/**` 禁用 subprocess/multiprocessing/os.system/os.popen（**优于写成用例**：用例可被 `-k`/`--ignore` 跳过，session hook 不能）② autouse 环境清理 ③ 必须起子进程时强制 env 白名单 + CWD=tmp_path + 显式 marker |

**「属误判」判定**：上游「测试代码零硬编码生产路径字面量」在 `jme/tests/**` 范围内成立，但作为**仓库级**结论属误判 —— `jme/scratch_check.py:2` 与 `scratch_probe.py:3` 都存在硬编码生产路径。G-3 扫描范围 `test_startup_safety.py:288-301` 为 `tests_root.rglob + app_root/scripts_root.rglob`，**不含 `jme_root.glob("*.py")`**，正是漏检根因。

### 9.2 长效防护机制（按优先级）

| 优先级 | 机制 | 落点 | 越清单 | 覆盖未来新增测试 |
|---|---|---|---|---|
| **P0** | 会话级 fail-closed **全 `jme/**/*.py` AST 扫描**：生产库路径字面量、`JME_DATA_DIR`/`.jme_token`、`load_settings(`、测试内 `sqlite3.connect`/`create_engine`/`subprocess`/`multiprocessing`/`os.system`、迁移入口别名与顶层 `from ... import`；命中即 `session.exitstatus=1` + 打印文件:行号 | `conftest.py` | ❌ | ✅ 每次会话自动纳入新文件 |
| **P0** | autouse 环境变量强制清理/重定向 + `load_settings` 默认 patch 为 raise | `conftest.py` | ❌ | ✅ |
| **P0** | 连接工厂白名单：patch `DatabaseManager.__init__` 断言路径在 session tmp root 内；类级 `Engine` 挂路径检查 | `conftest.py` | ❌ | ✅ |
| **P1** | `pytest_collection_modifyitems` AST 钩子（延迟 import 别名、用例体内 import、默认 `Settings()` 未带 `data_dir`） | `conftest.py` | ❌ | ✅ |
| **P1** | 统一 `_safe_sqlite_connect(path, *, readonly)` | `schema_factory.py` + `test_startup_safety.py` | ❌ | ✅ |
| **P1** | P1-05 四个探针用例 | `test_startup_safety.py` | ❌ | ⚠️ 部分 |
| **P2** | 删除或改写 `jme/scratch_check.py` / `scratch_probe.py` | `jme/*.py` | ✅ **需单独审批** | ✅ |
| **P2** | 统一 `test_backup_restore.py` / `test_db.py` 护栏；`pytest.ini` 加 `--strict-markers` / 插件白名单 / `confcutdir` | 其他 `tests/*.py`、`pytest.ini` | ✅ | ✅ |

**关键设计取舍**：P0 三项全部落在 `conftest.py`，**零新增文件、零生产代码改动**，且是 hook/fixture 级（不可被 `-k` 跳过）。当前 G-3 是普通用例（`test_startup_safety.py:272`），可被 `pytest -k "not g3"` 或 `--ignore` 绕过 —— 这是「能否覆盖未来新增测试」的分水岭。

### 9.3 「318 passed」与会话守卫的证明边界

**318 passed 证明了** `[测试·上游，本轮未复现]`：当前工作树里被收集到的 318 个用例，在当前 `conftest.py` 隔离配置下全部无断言失败/无 error；G-1 在 8 个 tmp_path 场景库上 4 个写入口全部抛阻断且前后状态全等；G-2 在 `session`/`Engine.connect` 换成 `boom` 时 `create_app()` 仍成功；G-3 在采样那一刻无禁用字面量；G-4 守卫已注册；旧 305 例在替身 runner 下仍通过。

**没证明** `[风险]` / `[未验证]`：
- 不证明任何未来新增测试安全 —— 安全性依赖 autouse fixture 时序、模块属性原地 patch、setup 瞬间 `sys.modules` 快照、字符串字面量匹配、当前 10 处 `Settings(` 都给了 tmp_path。未来可用别名绑定、`getattr` 动态调 `load_settings`、默认 `Settings()`、`sqlite3.connect(生产路径)`、`import scratch_check`、`subprocess`、把文件放到 `tests/` 外使 conftest 不生效等模式绕开，且其中数种**不会让会话守卫报错**。
- 不证明 `/health`、`init_db.main()`、`--dry-run` 脚本入口、`export_memories.main()`、`start.ps1` 的行为。
- 不证明语句级 DDL/DML=0、不证明副本 `integrity_check=ok`。
- 不证明生产库全程未被打开/未被执行 SELECT；不证明其他进程会话期间没碰库。
- 不证明独立方复现过全量结果（P0-03 报告 §11.1 明确独立验收只授权安全专项 13）。
- 不证明 `pytest -k ...` / `-m ...` / `-p no:...` / 不同 rootdir / `--confcutdir` 下的行为；conftest autouse 仅对 `jme/tests/` 子树生效。

**会话守卫证明边界** `[源码·conftest.py:41-100]`：证明 sessionfinish 采样时刻三件套四元组与 sessionstart 相同、守卫已启用；**不能证明**：① 首尾一致 ≠ 全程未访问（未采集 atime；瞬态写被回滚/还原不可检出；文件创建后再删除四元组复原也不可检出）② 不覆盖 `.jme_token`、`backups/**`、`exports/**`、`logs/**` 等其他文件 ③ 不检出只读打开（可能触碰 `-shm`）④ 不检出纯 SELECT ⑤ 不检出硬链接/其他路径访问 ⑥ 守卫自身可被换 rootdir / `--confcutdir` / `-p no:...` 禁用，且 `session.exitstatus=1` 可能被后续 hook 覆盖 ⑦ G-4 只是第三个采样点，非连续监控。

> 结论：零连接/零访问的证明必须由 **① 源码调用链审查 ② G-2 类连接拦截 ③ 运行纪律 ④ 首尾哈希** 四者共同构成，不能单靠守卫。

---

## 10. 主理人亲自核验的 P0 级旁路

QA 报告后，主理人以只读 `ls` / `cat` / `grep` 复核，结论属实 `[实测]`：

| 文件 | 内容 | 风险 |
|---|---|---|
| `jme/scratch_check.py:2` | `con = sqlite3.connect(r"D:\JarvisAI\jme\data\jme.db")` —— **可写、硬编码生产库路径、绕开 DatabaseManager**；随后 `SELECT COUNT(*) FROM memory_records`、`PRAGMA table_info(memory_records)`、`SELECT * FROM vector_index_meta` 等 | 直接打开生产库并执行 SQL |
| `jme/scratch_probe.py:3` | `tok = open(r"D:\JarvisAI\jme\data\.jme_token", ...)` 并 HTTP 调用 `http://127.0.0.1:8777/api/v1/memories/hybrid-search` | 读取生产凭据 + 调生产 API |

`[实测]` 两文件均存在（999 B / 591 B，Nov 11 13:15 / 13:19）；`[实测]` `jme/tests/**` 中 `scratch_check|scratch_probe` **0 命中 import**，故**尚未造成实际访问**。

`[源码]` `conftest.py:19-20` 把 `JME_ROOT`（= `jme/`）插入 `sys.path` → 未来任一用例 `import scratch_check` 会在**导入瞬间**打开生产库；而 `test_startup_safety.py:288-301` 的 G-3 扫描范围不含 `jme/` 根 → **结构性缺口**。

处置：把这两个文件纳入 `conftest.py` 会话级 AST 黑名单（不越清单）即可 fail-closed；文件本身的删除/改写越清单，列为可排期。

---

## 11. 健康检查调用链（P1-04 架构侧，单独判定）

> **`create_app()` 不连接数据库 ≠ 所有路由都不连接。**

`[源码]` 逐步链路：

1. `main.py:77` `app.include_router(health_router)` 已注册，且**未挂** `Depends(token_dependency)`（对比 `:89-128` 其余 7 组路由均挂）→ **`GET /health` 未认证可达**。
2. `health.py:13-15` → `container.system_service.health()`；`container.py:62-66` 惰性 property，构造 `SystemService` 不连库。
3. `system_service.py:22-30` 两条路径：`:23 verify_connection()` → `connection.py:63-70` `engine.connect()` + `SELECT 1`；`:24 MigrationRunner.current_version()` → `migrations.py:629 manager.session()` → `:631-636 SELECT sqlite_master` + `:639-641 SELECT MAX(version)`。
4. `connection.py:19-28` 类级全局监听在每次新建 DBAPI 连接时执行 `PRAGMA foreign_keys=ON` / **`PRAGMA journal_mode=WAL`** / `PRAGMA busy_timeout=5000`（走原始 DBAPI cursor）。
5. `schemas/system.py:9-13` `HealthResponse` 四字段全必填无默认值 → 这是 health 必然探测 DB 的**契约根因**；`tests/test_health.py:9-10` 硬断言 `database_connected is True` / `schema_version >= 1`。

| 问题 | 答案 |
|---|---|
| health 是否连接数据库 | **是**（两条路径） |
| 是否执行 DDL / 建表 | **否** —— `current_version()` 已去 `_ensure_migrations_table`，`verify_connection()` 只 `SELECT 1`；但 `PRAGMA journal_mode=WAL` **不是 DDL 却是写操作** |
| 是否触发全局 connect pragma | **是** |
| 文件系统层是否可能变化 | **是** —— WAL pragma 对非 WAL 库改库头并创建 `-wal/-shm`；`session.commit()` 可能落盘；`load_settings()` 条件性写 `.jme_token` + `mkdir`。`[未验证推论]` 具体字节变化量取决于库当前 journal mode |

`[源码]` 补充：`test_health.py:19-24` 的 `test_health_degraded_when_db_down` 只 patch `verify_connection`，但 `current_version()` 仍走 `manager.session()` ⇒ 所谓 degraded 路径**依然连库**（对应 P1-04 第 4 个补测用例）。

架构级建议（本轮不实施）：① 拆分 `/livez`（纯进程、零 DB、无需 token）+ `/readyz`（连库、需认证或仅内网）；② `HealthResponse` 两字段改 `Optional[...] = None`；③ DB 探测显式化 `?probe=db` + token 依赖，或 health 只回报静态值；④ 第一阶段最小：`main.py:77` 不注册 `health_router`（代价：破坏 3 个用例与运维探活，且只解决 health 不解决业务路由）；⑤ `connection.py:19` 全局 pragma 监听改实例级，`journal_mode=WAL` 改为一次性显式设置。

---

## 12. 最小收口清单与实施批次（**本轮不实施**）

| 批次 | 内容 | 文件 | 越清单 |
|---|---|---|---|
| **A · 长效防护（最高优先级）** | 全量 AST fail-closed 扫描 / `JME_*` 环境清理 autouse / `DatabaseManager.__init__` 连接白名单 / `pytest_collection_modifyitems` 钩子 / scratch 文件黑名单 | 仅 `conftest.py` | ❌ |
| **B · 补测 14 例** | P1-01(2) + P1-02(2) + P1-03(2) + P1-04(4) + P1-05(4)；P1-06/07 原地增强 0 新增 | `test_startup_safety.py`、`conftest.py`、`_fixtures/schema_factory.py` | ❌ |
| **C · 启动保护（待授权）** | 方案 B：`main()` env 守卫 + 两个 ps1 注释 | `main.py`、`start.ps1`、`start_lan_test.ps1` | 需授权 |
| **D · 措辞与口径修订** | P0-03 报告 `:119/:175`（P2-01）、`:177`（P2-07）；P0-02A §7/§9/§10；P0-02 相关段标注历史 | 既有报告 | — |

预期：安全专项 13 → 27，全量 318 → 332 `[未验证]`；生产代码 0 改动、新增 0 文件。

**可排期任务**：T-A（P0-01 立即拒绝 + `PartialMigrationDetected` 归位）、T-B（P2-02 接口分离）、T-C（死代码统一清理）、T-D（health 拆分 + 全局 pragma 改实例级，越清单需授权）、T-E（token 显式化 + `start.ps1:43` 路径对齐）、T-F（P2-04 备份整改，**生产迁移硬前置**）、T-G（P2-05 App 侧治理）、T-H（P2-06 副本独立验证，**生产迁移硬前置**）、T-I（P2-01 措辞修订）、T-J（scratch 文件清理，越清单）。

---

## 13. A / B / C 级验收达成与补齐路径

| 级别 | 判据 | 判定 | 说明 |
|---|---|---|---|
| **A** | `sqlite_master` 快照 / `PRAGMA schema_version` | **达成** | `[测试·源码]` `_capture_state` 已比对；仅作用于 **tmp_path 场景库** |
| | DDL 计数 = 0 | **部分达成** | `[源码]` 写入口在发 SQL 前即 raise（强证据），无语句级计数 → P1-06 |
| **B** | DML 计数 = 0 | **部分达成** | 同上 → P1-06 |
| | 主库 / WAL SHA-256、关键表逻辑校验和 | **达成（临时库）** | `[测试·源码]` G-1 + DROP 专项 |
| | 临时副本 `integrity_check = ok` | **未达成** | → P1-07 |
| **C** | 三件套 SHA/size/mtime 前后一致 | **达成（前后状态）** | `[实测·上游]` P0-03 §13；本轮只核 size，未复算哈希 |
| | 目录清单不变、无新增删除 DB 文件 | **达成** | `[测试·源码]` `_capture_state` 含 `dir_listing` |

**补齐路径**：① P1-06 把 `before_cursor_execute`（Engine 实例 + 类级 `Engine`）计数器嵌入现有窗口，docstring 写明六条「不能证明」；② P1-07 用 `mode=ro` 源 + `Connection.backup()` 生成前后两份副本，`integrity_check=="ok"` 且字节全等，自证副本生成未改原库；③ **A/B 证据范围声明不可省**：生产库本轮禁止连接/复制，A/B 只能在临时场景库副本上完整达成，对生产库的证据天花板永远是 **C 级首尾一致性 + 源码调用链 + 运行纪律**，不得外推；④ 补上批次 A 的 P0 三项，否则 A/B/C 即使补齐也只描述「这一版测试」。

---

## 14. 需用户与 ChatGPT 决策的事项

1. **P0-05 是否在第一阶段落地代码级 fail-closed**（推荐方案 B），是否允许修改启动入口 `main.py` / `start.ps1` / `start_lan_test.ps1`。这是本轮最关键待决项。
2. 若同意落地，采用 A / B / C / D 哪个方案；选 B 时标记变量名与放行流程由谁持有。
3. **P2-07 口径统一准据**：建议裁定为「无条件拒绝 / `MigrationBlocked`」，并授权修订 §7 列出的三份报告章节。
4. **是否授权后续任务触碰范围外文件**：`connection.py`、`__main__.py`、`schemas/system.py`、`system_service.py`、`health.py`、`start_lan_test.ps1`、`config.py`、`backup.py`、`restore_db.py`、`jme/scratch_*.py`、`src/services/database/migrate.ts`。
5. **批次 A+B 是否立即实施**，以及是否与 C 合并为一个受控回归批次（避免冻结窗口内多次回归）。
6. **P2-06 副本验证的执行授权与隔离流程**（须明确「只读复制 + 独立目录 + 禁止回写」）。
7. 是否授权独立方复现全量 332（或现 318）。
8. **补充说明**：用户任务书写「三个容易遗漏的关键风险」，但消息里只完整列出第 1、2 项；**第 3 项待用户补充**，本报告未臆断。

---

## 15. 风险清单与下一步建议

| ID | 风险 | 等级 | 缓解 |
|---|---|---|---|
| RK-01 | 误启动：`start.ps1` 与 `start_lan_test.ps1` 两条 `-m app` 入口均可启动，仅靠人工纪律 | **P0** | 方案 B；未获批前硬纪律「不启动服务、不调 API、不跑导出/备份脚本」 |
| RK-02 | `jme/scratch_check.py` 可写直连生产库，且在 `sys.path` 上、G-3 扫不到 | **P0** | 纳入 `conftest.py` 会话级 AST 黑名单；文件清理另批 |
| RK-03 | `/health` 未认证、连库两次、触发 WAL pragma | **P1** | liveness/readiness 拆分；第一阶段不调用 |
| RK-04 | 测试隔离无长效机制，未来新增测试可绕过 | **P1** | 批次 A 三项 hook |
| RK-05 | A/B 判据缺语句级计数与副本完整性 | **P1** | P1-06 / P1-07 |
| RK-06 | dry-run / export / init_db / health 无自动化回归锁定 | **P1** | 批次 B 14 例 |
| RK-07 | P2-01 / P2-07 报告措辞与口径不一致 | **P2** | 批次 D |
| RK-08 | v5 未副本验证、备份程序未整改 | **P1** | 任何生产迁移的硬前置 |
| RK-09 | 工作区混有 44 个其他阶段 `M` 与大量 `??` | **P2** | 审批 diff 按 9 文件清单分离 |

**下一步建议**：
1. 先裁定 §14 的 8 项，再启动任何代码改动；本报告可直接作为审批输入。
2. 若同意 A+B，让团队在同一批次交付 `conftest.py` 四项 hook + 14 个补测用例，并授权独立方复现 332。
3. 启动保护单独批次，避免与测试隔离改动混在同一次回归。
4. 任何生产迁移审批前，先完成 T-F 备份整改 + T-H 副本独立验证。
5. 全程保持「零连接、零写入、零 SQL」纪律；审批 diff 严格按 9 文件清单分离。

---

## 16. 交付声明与成员合规确认

- 本任务只做**只读评审与方案收口**，未实施任何修复，未提前进入 P0-04/P0-03B 实施。
- 两名成员均确认：未修改/新建/删除任何文件、未落盘报告、未运行任何 pytest（含单文件）、未连接 `jme/data/jme.db*`、未执行任何 SQL/PRAGMA/迁移/回滚/备份/恢复、未启动服务、未执行 git 写操作、未联系其他团队成员。
- 主理人只做编排、汇编与 §10 的只读核验，未代写任何成员的专业产出；所有跨成员信息流经主理人中转。
- **唯一写入为本报告文件**（新建；写入前已确认 `JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md` 不存在）。
- 上游 318/13 passed、三件套 SHA-256、生产库 v5 均为 `[测试·上游]` / `[实测·上游]` / `[基线]`，本轮未复验、未冒充自测。
- 最终修改方案等待用户与 ChatGPT 审核批准。
