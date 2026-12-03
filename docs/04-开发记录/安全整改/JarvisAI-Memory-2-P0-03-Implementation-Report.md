# JarvisAI Memory 2.0 · P0-03 第一阶段安全阻断实施报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03 |
| 任务名称 | 第一阶段安全阻断（受控代码整改与临时数据库测试） |
| 工作区 | `D:\JarvisAI` |
| 执行时间 | 2026-11-12 11:27 – 12:30 GMT+8 |
| 执行方式 | 多 Agent 分工实施 + 独立 Agent 验收 |
| 上游依据 | `JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md` |
| 生产库基线 | v5（任务书给定，**未通过副本独立验证**） |
| 生产库状态 | **零连接、零写入、零 SQL、零备份、零迁移**；三件套 SHA-256 前后全等 |
| 测试结果 | `pytest tests/ -q` = **318 passed / 0 failed / exit 0**；`test_startup_safety.py` = **13 passed / exit 0** |
| 修复状态 | **第一阶段实施完成，等待用户与 ChatGPT 审批**；未自行宣布最终验收通过 |

### 标注体系（强制区分）

| 标注 | 含义 |
| --- | --- |
| `[源码]` | 逐行读取到的源码事实，含行号 |
| `[实测]` | 本机真实命令输出（Git 状态、文件元数据、SHA-256、pytest 回显、环境变量） |
| `[测试]` | pytest 用例覆盖到的行为 |
| `[未验证]` | 架构推论或未实际执行的验证，**不得当作实测** |
| `[风险]` | 残留风险 / 覆盖缺口 / 需审批裁决的事项 |

---

## 1. 任务目标

彻底阻断未经授权的数据库初始化、自动迁移、自动回滚和自动 DROP，确保第一阶段不会擅自改变用户已有记忆数据。

**不是**完成数据库升级。成功标准不是让 JarvisAI 立即运行，而是让它在任何未经授权的情况下都没有能力擅自改变已有记忆数据。

最高原则：已有记忆数据是最高优先级资产。未经明确授权，绝不允许自动迁移、自动回滚、自动删除、自动重建或覆盖已有数据。

---

## 2. 实际执行内容

### 2.1 Step 0 · 只读基线（未执行备份）

| 动作 | 结果 |
| --- | --- |
| `git -C D:\JarvisAI status --short` | `[实测]` 记录到 37 个已修改 + 大量未跟踪文件；其中 `jme/app/database/migrations.py` 为 `M`（003-B/003-B1 未提交成果） |
| `git diff --stat` 目标文件 | `[实测]` 仅 `migrations.py` 有 269 insertions / 3 deletions 的既有未提交修改；其余 6 个目标文件干净，无冲突 |
| 保留既有工作 | `[实测]` 未执行 `git reset` / `checkout` / `clean` / `stash` / `commit`；003-B/003-B1 成果完整保留 |
| 生产库三件套基线 | `[实测]` 见第 13 章，与 P0-02A 报告基线逐项一致 |
| 备份 | **未执行**（P0-02A 判定当前备份程序不安全；第一阶段零连接零写入，不需要回滚点） |

`git status` 输出中的 `.workbuddy/`、大量报告与 `src/**` 未跟踪文件均为会话前既有状态，本任务未触碰、未清理、未提交。

### 2.2 多 Agent 分工与失败重试（如实记录）

| 轮次 | 派发 | 结果 |
| --- | --- | --- |
| 第 1 轮 | 4 个 Agent 并行（team 模式 + reasoning 模型）：`agent-core` / `agent-startup` / `agent-scripts` / `agent-tests` | `[实测]` 全部被运行环境终止（Status: killed，25–69 秒，零输出）；`git diff --numstat` 复核 `migrations.py` 仍为 269/3、新契约符号 0 命中、新增文件 0 个 → **未产生任何改动** |
| 第 2 轮 | 2 个 Agent（默认模型、team 模式） | `[实测]` 同样被 killed，零改动 |
| 第 3 轮 | 改为**显式同步调用**（`run_in_background: false`、不带 team name） | `[实测]` 成功。依次完成：启动入口（main.py + init_db.py）、迁移核心（migrations.py）、脚本旁路（3 个脚本）、测试隔离（conftest.py + 2 新增文件） |
| 独立验收 | 1 个独立 Agent（只读 + 授权复现安全测试） | `[实测]` 完成，逐点核对 10 项，结论「建议进入用户与 ChatGPT 审批」，并列出 4 类待裁决事项 |

分工按文件严格隔离，互不覆盖。全部成功载体均为同步 Agent；被终止的两轮未留下任何文件或代码变化。

### 2.3 Step 1–4 执行顺序

| Step | 内容 | 结果 |
| --- | --- | --- |
| Step 1 | 第一批 3 文件：`migrations.py` → `main.py` → `init_db.py` | `[实测]` 完成，`git diff --numstat` 确认 |
| Step 2 | 第二批 4 文件：`export_memories.py` → `import_initial_memories.py` → `start.ps1` → `conftest.py` | `[实测]` 完成 |
| Step 3 | 新增 `test_startup_safety.py` 与 `_fixtures/schema_factory.py` | `[实测]` 完成 |
| Step 3.5 | 收口：修正 `main.py` docstring；移除范围外的 `_fixtures/__init__.py`，改由 Python 3 命名空间包导入 | `[实测]` 移除后安全测试仍 13 passed，最终严格 9 文件 |
| Step 4 | 全量临时库测试 | `[实测]` 318 passed / exit 0；独立 Agent 复现安全测试 13 passed / exit 0 |
| Step 5 | 独立验收 | `[实测]` 独立 Agent 完成，未由其宣布最终验收通过 |
| Step 6 | 生成报告、停止 | 本报告；未进入生产库迁移/备份/恢复/上线 |

### 2.4 明确未执行的操作

`[实测]` 全程未执行：`python -m app`、`python -m app.init_db`、`backup_db.py`、`restore_db.py`、任何 `.ps1` 启动脚本、启动/重启 JME 服务、调用生产 API、对生产库的 SELECT/INSERT/UPDATE/DELETE/PRAGMA/任何 SQL、生产库迁移或回滚、生产库备份或恢复、数据库文件替换/删除/移动/覆盖、对生产库执行测试、修改任何已有记忆数据、Git 写操作。

测试全部在 pytest `tmp_path` 临时库上执行；`JME_DATA_DIR` 环境变量 `[实测]` 未设置。

---

## 3. 修改文件清单

**严格 9 个文件（7 改 + 2 新增），与任务书第九节清单完全一致。**

| # | 文件 | 类型 | diff / 大小 |
| --- | --- | --- | --- |
| 1 | `jme/app/database/migrations.py` | 修改 | 394 insertions / 56 deletions（含原有 269 行 003-B/003-B1 成果保留） |
| 2 | `jme/app/main.py` | 修改 | 4 insertions / 16 deletions |
| 3 | `jme/app/init_db.py` | 修改（完全重写） | 15 / 22 |
| 4 | `jme/scripts/export_memories.py` | 修改 | 0 / 4 |
| 5 | `jme/scripts/import_initial_memories.py` | 修改 | 9 / 5 |
| 6 | `jme/scripts/start.ps1` | 修改 | 7 / 8 |
| 7 | `jme/tests/conftest.py` | 修改 | 106 / 5 |
| 8 | `jme/tests/test_startup_safety.py` | **新增** | 11232 B |
| 9 | `jme/tests/_fixtures/schema_factory.py` | **新增** | 15996 B |

`[实测]` `git status --short` 最终仅显示上述 7 个 `M` 与 2 个 `??`；`_fixtures/` 目录内只有 `schema_factory.py`（配套 `__init__.py` 已移除，命名空间包导入验证通过）。

`[实测]` 任务书第九节禁止修改的 `connection.py`、`backup.py`、`restore_db.py`、`config.py`、`system_service.py`、`health.py`、`models.py`、`src/**` **均未改动**。

---

## 4. 每个文件的修改原因和关键变化

### 4.1 `jme/app/database/migrations.py`（核心）

| 变化 | 位置 `[源码]` | 原因 |
| --- | --- | --- |
| 新增 `MigrationBlocked(RuntimeError)` | `:587` | 默认拒绝异常，第一阶段唯一写路径的终止信号 |
| 新增 `PartialMigrationDetected(RuntimeError)` | `:591` | 部分迁移必须显式报错，禁止自动 DROP |
| 新增 `@dataclass(frozen=True) SchemaInspection` | `:596-605` | 纯读结构状态载体 |
| 新增 `_readonly_uri()` | `:608-618` | 生成 `file:/...?mode=ro` 只读 URI（反斜杠转正斜杠、绝对路径补 `/`、`?`/`#` 编码） |
| `current_version()` 重写 | `:627-642` | 先 `SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'`；不存在返回 0；**删除 `_ensure_migrations_table()` 调用**，杜绝因查询版本而建表 |
| `inspect_schema()` 新增 | `:644-726` | 纯只读（`sqlite3` + `mode=ro`、只读 SELECT）；库文件不存在返回 `UNINITIALIZED` 不抛异常；输出 `COMPATIBLE` / `PENDING_MIGRATION` / `PARTIAL_V6` / `VERSION_TOO_NEW` / `MISSING_MIDDLE`；docstring 明确「调用会打开数据库文件、只读 URI 不保证 `-shm` 字节不变、文件级零副作用需 A/B/C 判据验证、不得把普通 SELECT 等同于零副作用」 |
| `apply_pending()` 重写 | `:728-740` | **无参数、无 `approved` 布尔、无凭据旁路**；先 `inspect_schema()`，`partial_v6` → `PartialMigrationDetected`，其余 → `MigrationBlocked`；零写 SQL |
| `initialize()` / `rollback_v6()` / `initialize_database()` | `:742` / `:746` / `:751` | 无条件 `raise MigrationBlocked` |
| **删除原 `:608-615` 自动 DROP 分支** | — | 禁止通过自动回滚解决部分迁移；`MIGRATION_V6_ROLLBACK_SQL` 常量保留但**无任何执行语句** |
| 模块 docstring 更新 | `:1-13` | 去掉「整批共享一个事务、失败全回滚」等不再成立的声称 |

`[源码]` 保留（独立验收核对）：`MIGRATIONS` v1..v6 全部 SQL（`:47-490`，v6 = 11 `ALTER` + 10 索引 + 8 表 = **29 条 statements**）、`MIGRATION_V6_ROLLBACK_SQL`（`:496-516`）、`_V6_OBJECT_NAMES`（`:562-570`）、`_ensure_migrations_table`、`_applied_versions`、`_column_already_present`、`_v6_partial_objects`、`_supports_fts5`、`SCHEMA_MIGRATIONS_TABLE`、`Migration` dataclass。

### 4.2 `jme/app/main.py`

`[源码]` 删除 `from .database.migrations import initialize_database`、整个 `applied = initialize_database(manager)` 及其日志、整个 `rebuild_search_index()` try/except 块与对应 import。保留 `DatabaseManager(settings)` 构造（惰性、不连接）、Container、lifespan、路由注册、token_dependency、configure_logging。修正 docstring 为「Build the FastAPI app and wire routers without opening any DB connection」并注明 P0-03 阶段约束。

`[实测]` Grep `main.py` 结果：`initialize_database` / `rebuild_search_index` / `.session()` / `verify_connection` / `engine.connect` / `MigrationRunner` **全部 0 命中**。

### 4.3 `jme/app/init_db.py`

`[源码]` 完全重写：只 `import sys` 与 `from __future__ import annotations`；`main()` 逐字打印任务书要求的中文禁用提示（禁用声明 + 5 条禁止项 + 「如需执行数据库操作，必须等待后续独立审批。」），随后 `sys.exit(2)`。不 import 任何数据库/配置模块、不调用 `inspect_schema()` / `DatabaseManager.session()` / `engine.connect()`、不创建数据库文件、无 argparse、无环境变量、无任何重新开启初始化的开关。

### 4.4 `jme/scripts/export_memories.py`

`[源码]` 删除导出前 `initialize_database(manager)`、`rebuild_search_index(manager)` 及两个 import（原 `:23-24`、`:53-54`）。保留 `load_settings()`、`DatabaseManager(settings)`、`MemoryService(manager).export_memories(...)`、输出文件写入。`[风险]` 导出本身仍会连接数据库，因此本任务**未执行导出**，也未在生产库上测试导出。

### 4.5 `jme/scripts/import_initial_memories.py`

`[源码]` 删除 `initialize_database(manager)` 与两处 `rebuild_search_index(manager)` 及两个 import；保留 `run_import(...)`。`--dry-run` 改为在 `args = parser.parse_args()` 之后、`load_settings()` 之前立即 `print + return 0`（`:37-39`），分支内不读 `args.data`、不构造 `DatabaseManager`、不 `load_document()`、不 `data_dir.mkdir()`、不创建或修改 `.jme_token`、不打开任何数据库、不创建 WAL/SHM/journal。输出由原「dry run: nothing was written」改为非 dry-run 时打印 `import applied: changes were written to the database`（`:59-63`），不再撒谎。

### 4.6 `jme/scripts/start.ps1`

`[源码]` 删除原第 4 段 `-m app.init_db` 及其 `$LASTEXITCODE` 检查；文件头注释明确「不再触发数据库初始化或迁移」；其余段落（Python 检测、venv、pip、显示 token、`-m app`）保留。`[风险]` `-m app` 仍在，防误启动依赖运行纪律（见第 16 章）。

### 4.7 `jme/tests/conftest.py`

`[源码]` `settings` fixture 直接构造 `Settings(...)` 指向 `tmp_path`，不调用 `load_settings()`；`manager` fixture 改用 `_test_only_apply_all(mgr)`；新增 autouse `_migration_runner_sandbox`（`:130-151`）用**独立** `pytest.MonkeyPatch()` 把 `MigrationRunner.initialize` / `apply_pending` / `rollback_v6` 及模块级 `initialize_database` 重定向到测试工厂，覆盖既有 22 处显式调用 / 6 处 import 绑定；`pytest_configure` 注册 `real_migration_gate` marker；新增会话级生产库文件守卫（`:32-100`），只做 `Path.exists/stat/open(rb)/hashlib`，前后对比 exists/size/mtime_ns/SHA-256，不一致即 `exitstatus=1`。

### 4.8 `jme/tests/_fixtures/schema_factory.py`（新增）

`[源码]` 纯 `sqlite3` 临时库工厂：`_test_only_apply_all`（幂等执行 `MIGRATIONS` SQL、写 `schema_migrations` / `system_settings`）、`_test_only_build_partial_v6`、8 个场景工厂、`_test_only_patch_runner` / `_test_only_restore_runner`。路径只取 `manager.settings.database_path`，并有 `_assert_temp_db()` 护栏拒绝生产库。`test_only` 符号仅存在于 `tests/`。

### 4.9 `jme/tests/test_startup_safety.py`（新增）

`[源码]` 8 场景 + G-1/G-2/G-3/G-4 + 自动 DROP 阻断专项 + A/B/C 判据辅助，共 13 个用例（详见第 6–11 章）。

---

## 5. 迁移安全机制说明

**核心结论：第一阶段不存在任何可执行的迁移路径，也没有审批机制可被绕过。**

| 入口 | 行为 `[源码]` |
| --- | --- |
| `initialize_database(manager)` | 无条件 `raise MigrationBlocked` |
| `MigrationRunner.initialize()` | 无条件 `raise MigrationBlocked` |
| `MigrationRunner.apply_pending()` | 纯读 `inspect_schema()` → `PartialMigrationDetected` 或 `MigrationBlocked`；零写 SQL |
| `MigrationRunner.rollback_v6()` | 无条件 `raise MigrationBlocked` |
| `MigrationRunner.current_version()` | 纯 SELECT，不建表，表不存在返回 0 |
| `MigrationRunner.inspect_schema()` | 纯只读（`mode=ro`），不 DDL/DML/索引重建/checkpoint |

- `[源码]` 全文 `approved` 0 命中；四个写方法均无参数，不存在 `approved=True` 之类布尔绕过。
- `[源码]` 无 `try/except` 吞掉拒绝异常（唯一 `except` 在 `_supports_fts5` 的 `PRAGMA compile_options` 探测）。
- `[源码]` `MIGRATION_V6_ROLLBACK_SQL` 在生产代码中仅有定义与注释，独立验收 Grep 确认**无 `.execute()` 消费**。
- `[源码]` 所有生产启动入口（`main.py`、`init_db.py`、三个脚本、`start.ps1`）均不再调用上述任何写方法。
- `[风险]` 方案-实施口径差异：P0-02A 第 7 章文字建议「`apply_pending()` 加必填审批参数、抛 `MigrationNotApproved`」；本任务书明确要求「无条件拒绝、不提供布尔绕过、第一阶段不实现审批机制」。实施按**本任务书**更严格的口径。需用户与 ChatGPT 确认准据并同步修订 P0-02A 文字。

---

## 6. 自动 DROP 阻断验证

`[源码]` `apply_pending()` 已整体重写为拒绝；原 `:608-615` 的「检测 v6 部分对象 → 逐条执行 `MIGRATION_V6_ROLLBACK_SQL`（10 `DROP INDEX` + 8 `DROP TABLE` + `DELETE FROM schema_migrations WHERE version=6`）」分支彻底删除。

`[测试]` `test_startup_safety.py:207-254` 自动 DROP 阻断专项，参数化 `partial_v6` 与 `full_v6_missing_marker` 两个场景：

- 夹具预先写入真实测试数据：`schema_factory.py:363-390`（partial_v6 插入 `block_events` / `approval_events` 各 1 行）、`:393-401`（full_v6_missing_marker 的 8 张 v6 表各 1 行 + 删除 `version=6` 标记）。
- 断言：原有表仍在、原有列仍在（`source_candidate_id` / `hit_length` / `candidate_id` 等）、`COUNT(*)=1` 记录仍在、`sqlite_master` 快照不变、无 DROP 被执行、库文件 SHA-256 不变。
- **特别覆盖**：完整 v6 结构存在但 `schema_migrations` 缺 `version=6` 时，不得被误判为需要全量 DROP（P0-02 N-4）。
- `[测试]` 13 passed 中包含该专项 2 个用例，全部通过。

---

## 7. `create_app()` 零连接验证

- `[源码]` `main.py` 内零 DB 连接调用（第 4.2 节 Grep 证据）；`DatabaseManager.__init__` 只 `mkdir` + 惰性 `create_engine`；`Container` 全为 `@property` 懒加载；`get_container` 只从 `app.state` 取对象；lifespan yield 前无任何 DB 操作。
- `[测试]` G-2（`test_startup_safety.py:257-268`）：patch `DatabaseManager.session` 与 `Engine.connect` 使其抛 `AssertionError`，`create_app(settings, manager=manager)` **仍成功返回**。
- `[实测]` 全量 318 passed 中 `client` fixture 反复构造 `create_app()` 均未失败，交叉印证。
- `[未验证]` 未在本次以「真实进程启动」方式验证（任务书禁止启动服务）；零连接结论由 `[源码]` 调用链审查 + `[测试]` 连接拦截 + 独立验收三方共同支撑。

---

## 8. `init_db.py` 拒绝初始化验证

- `[源码]` 全文已列于第 4.3 节：仅 `sys` + `__future__`，打印中文提示，`sys.exit(2)`，无 DB import、无连接、无 CLI 开关。
- `[实测]` 独立验收 Agent 逐行核对并确认「通过（逐字比对 `[未验证]`：任务书提示原文未在验收上下文提供，语义一致）」。
- `[未验证]` **未实际执行** `python -m app.init_db`（任务书明令禁止）；拒绝行为由源码静态审查保证，未做运行时复现。
- `[风险]` 无自动化回归用例锁定该行为（见第 15/16 章）。

---

## 9. 临时数据库隔离验证

| 证据 | 结论 |
| --- | --- |
| `[源码]` `conftest.py:103-119` `settings` 直接构造 `Settings(data_dir=tmp_path/"data", database_url=...)` | 所有测试库路径来自 `tmp_path` |
| `[实测]` `JME_DATA_DIR` 环境变量 UNSET（Bash / 进程级 / 用户级 / 机器级均为 UNSET） | 无指向生产目录的配置注入 |
| `[实测]` Grep `jme/tests/**`：`JME_DATA_DIR` 0 命中、`load_settings(` 0 命中（仅 1 处注释）、无完整生产路径字面量 | 静态隔离通过 |
| `[实测]` Grep `jme/app/**` 与 `jme/scripts/**`：`test_only` 0 命中 | 生产代码不引用测试工厂 |
| `[源码]` `conftest.py:32-100` 会话守卫只做 `Path.exists/stat/open(rb)/hashlib`，不 import `app.database`、不连库、不执行 SQL | 守卫自身不触碰数据库 |
| `[实测]` 会话守卫在全量测试中未输出 `[P0-03 GUARD FAILED]` | 前后快照一致 |
| `[源码]` `schema_factory.py` 有 `_assert_temp_db()` 护栏，路径只取 `manager.settings.database_path` | 工厂拒绝生产库 |
| `[测试]` G-3 静态隔离用例通过 | 8 项静态断言全绿 |

`[风险]` 口径说明：会话守卫与 `_PROD_DB` 护栏**确实定位了**生产库三件套（仅只读哈希/路径比较），这是设计必需例外；「零硬编码」应按「无连写字面量」理解，不宜误读为「测试代码完全不感知生产库路径」。

`[源码]` 守卫注释明确写出：前后对比只能证明「检测结束时状态与开始时一致」，**不能单独证明整个过程从未访问过这些文件**；零连接还须依靠 G-2 连接拦截、源码调用链审查与隔离运行纪律共同证明。

---

## 10. dry-run 零写入验证

- `[源码]` `import_initial_memories.py:37-39`：`--dry-run` 在 `parse_args()` 之后、`load_settings()`（`:41`）之前 `print + return 0`；分支内无 `load_document()`、无 `DatabaseManager`、无 `data_dir.mkdir()`、无文件读取。
- `[源码]` `.jme_token` 的写入只发生在 `config.py:133-151` 的 `_load_token()`，且仅由 `load_settings()` 调用；dry-run 提前返回使其不可达。
- `[源码]` 输出已修正，不再在实际写入时声称 "nothing was written"。
- `[未验证]` **未实际执行** `--dry-run`（任务书禁止执行脚本）。行为由源码静态审查 + 独立验收源码核对保证。
- `[风险]` 无自动化用例覆盖 dry-run 前后「库文件哈希 / 表结构 / 记录数 / 目录清单 / `.jme_token`」五项判据；测试文件 `test_startup_safety.py` 的 13 例全部集中在迁移门控、G-1~G-4 与静态检查。任务书第 5 节的临时库验证要求未落为自动化用例，需在后续补齐。

---

## 11. 测试命令、数量和完整结果

### 11.1 命令与真实输出 `[实测]`

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -B -m pytest tests/ -q
```

```
........................................................................ [ 22%]
........................................................................ [ 45%]
........................................................................ [ 67%]
........................................................................ [ 90%]
..............................                                           [100%]
============================== warnings summary ===============================
  StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated
PYTEST_EXIT_CODE=0
```

```
.venv\Scripts\python.exe -B -m pytest tests/test_startup_safety.py -q
.............                                                            [100%]
PYTEST_EXIT_CODE=0
```

| 项目 | 结果 |
| --- | --- |
| 全量用例 | **318 passed / 0 failed / exit 0** |
| 安全专项 | **13 passed / 0 failed / exit 0** |
| 独立 Agent 复现 | **13 passed / exit 0**，无 `[P0-03 GUARD FAILED]` |
| 计数核对 | 003-B1 旧基线 305 + 新增 13 = 318 `[实测]` 吻合 |
| warning | 唯一一条 `StarletteDeprecationWarning`（httpx/testclient），与验收无关 |

`[风险]` 独立验收 Agent 的授权边界只允许复现安全专项，**未独立复现全量 318**；全量结果由实施方执行并留存回显，需审批方按需授权独立复现。

### 11.2 13 个安全用例构成 `[源码]`

| 组 | 数量 | 内容 |
| --- | --- | --- |
| G-1 生产入口无授权直调 | 8 | 8 场景下 `apply_pending` / `initialize` / `initialize_database` / `rollback_v6` 全部拒绝，前后快照全等 |
| 自动 DROP 阻断专项 | 2 | partial_v6 / full_v6_missing_marker，含真实数据行与列断言 |
| G-2 | 1 | patch `DatabaseManager.session` + `Engine.connect` 后 `create_app()` 仍成功 |
| G-3 | 1 | 静态隔离（生产路径 / `JME_DATA_DIR` / `test_only` / `load_settings`） |
| G-4 | 1 | 会话守卫启用与三件套状态一致 |

8 个场景：空数据库、v5、v6、partial_v6_db、full_v6_missing_marker_db、missing_middle_db、version_too_new_db、no_migrations_table_db。

---

## 12. A / B / C 级验收结果

| 级别 | 判据 | 本次证据 | 结论 |
| --- | --- | --- | --- |
| **A 结构不变** | `sqlite_master` 快照全等 | `[测试]` `_capture_state()` 前后快照比对，13 例全通过 | **达成** |
| | `PRAGMA schema_version` 不变 | `[测试]` 采集并比对 | **达成** |
| | DDL 计数 = 0 | `[源码]` 写入口全部无条件 raise，根本不发 SQL；`[风险]` 未实现 `before_cursor_execute` SQL 事件钩子计数 | **部分达成**（强证据来自源码 + 文件哈希，非语句级计数） |
| **B 内容不变** | DML 计数 = 0 | 同上 `[源码]` + `[风险]` 无事件钩子 | **部分达成** |
| | 主库 SHA-256 不变 | `[测试]` G-1 / DROP 专项比对临时库文件哈希 | **达成（临时库）** |
| | WAL SHA-256 不变 | `[测试]` `_capture_state()` 采集主库 + WAL SHA-256 | **达成（临时库）** |
| | 关键表逻辑内容校验和不变 | `[测试]` 比对 | **达成** |
| | 临时副本 `integrity_check = ok` | `[风险]` **未实现** | **未达成** |
| **C 文件系统状态不变** | 主库 / WAL / SHM 的 SHA-256、size、mtime 一致 | `[实测]` 会话守卫 + 报告第 13 章前后对比，三件套全等 | **达成（前后状态）** |
| | 目录清单不变、无新增删除数据库文件 | `[测试]` 目录清单比对；`[实测]` `jme/data` 无新文件 | **达成** |

**证据范围声明**（不得扩大）：
- `[源码]` SQLAlchemy 事件钩子只能证明经过该 Engine 的 SQL，不能作为所有 SQLite 写入路径的唯一证据；本次未实现该钩子。
- `[源码]` `PRAGMA data_version` 未作为零写证明（测试代码注释明确「不单独作为零写证明」）；依据 SQLite 官方逐字：同一连接自己的提交不改变该值。
- `[风险]` **文件哈希不变不能描述为数据库从未被打开**。第一阶段生产库零连接的证明由：① `[源码]` 调用链审查（`create_app()` 零连接）；② `[测试]` G-2 连接拦截；③ `[实测]` 运行纪律（未启动服务、未执行备份/迁移/导出脚本、未调用 API）；④ `[实测]` 三件套哈希前后全等 —— 四者共同构成。
- `[风险]` 独立验收指出 A/B 判据缺少 SQL 事件钩子与副本 `integrity_check`。由于所有写入口在发 SQL 前即抛异常，文件哈希 + `sqlite_master` + 内容校验和已构成强证据，但仍非语句级完整证明。

---

## 13. 生产数据库三件套前后哈希对比

`[实测]` 全部为只读 `Get-Item` / `Get-FileHash`，**未打开 SQLite 连接、未执行任何 SQL/PRAGMA**。

| 文件 | 存在 | 大小 B | 最后修改 | SHA-256 |
| --- | --- | --- | --- | --- |
| `jme/data/jme.db` | True | 245760 | 2026-11-11 11:28:45 | `32D034C6D6F3E5CF182EFD83CA1B85D6514536F379E0AC4E2166E209E12A6D5F` |
| `jme/data/jme.db-shm` | True | 32768 | 2026-11-11 23:52:10 | `B547A9D97A6CA0AEC293B9E74D11D40DB73ACCD89E3FBECBCFD2747931B20283` |
| `jme/data/jme.db-wal` | True | 914672 | 2026-11-11 19:14:29 | `F9027B819C2DCCF6B12C5AF6FC1AEAA27CA3A04032B89375E7210AA2871ED154` |

| 时点 | 结果 |
| --- | --- |
| Step 0（11:27，实施前） | 上表 |
| Step 4 后（全量测试后） | 上表，**完全一致** |
| 独立验收 Agent 测试前后两次采样 | 上表，**完全一致**，且与 Step 0 基线逐字一致 |
| 最终复核（报告生成前） | 上表，**完全一致** |

`[实测]` 与 P0-02A 报告记录的基线逐项一致，无差异需要解释或处理。

---

## 14. Git 工作区变化说明

`[实测]` `git status --short` 会话前记录到 37 个 `M`、2 个 `D`（暂存）、大量 `??`；本任务**未清理、未回退、未提交任何既有改动**，003-B / 003-B1 / P1 前端 / LAN 脚本等成果完整保留。

本任务引起的变化仅：

```
 M jme/app/database/migrations.py
 M jme/app/init_db.py
 M jme/app/main.py
 M jme/scripts/export_memories.py
 M jme/scripts/import_initial_memories.py
 M jme/scripts/start.ps1
 M jme/tests/conftest.py
?? jme/tests/_fixtures/          (仅 schema_factory.py)
?? jme/tests/test_startup_safety.py
```

`[实测]` 未执行 `git add` / `commit` / `reset` / `checkout` / `clean` / `stash`。`git diff` 为只读查看。`[风险]` 工作区中 P0-03 的 9 个文件与其余阶段改动混在一起，提交审批 diff 时需按上述清单分离。

`[实测]` Git 提示若干文件 `LF will be replaced by CRLF the next time Git touches it`，为 Git 换行符策略提示，未产生写操作。

---

## 15. 未完成事项

| # | 事项 | 状态 |
| --- | --- | --- |
| 1 | 显式迁移 CLI / PLAN / APPLY / 审批凭据 / 审计日志 | 按任务书要求**留到后续独立任务**，第一阶段不实现 |
| 2 | 生产库备份程序整改与一致性备份执行 | 未执行（P0-02A 判定当前程序不安全），属后续迁移审批前的独立门禁 |
| 3 | 事务性 DDL 配方、依赖版本锁定、`connection.py` 全局 pragma 改造、`/health/live` 拆分 | 延后，未在允许文件清单内 |
| 4 | App 侧 `src/services/database/migrate.ts` 独立迁移链 | 后续单独立项 |
| 5 | dry-run / export / init_db / health 的自动化回归用例 | `[风险]` 未落用例，仅源码静态验证 |
| 6 | SQL 事件钩子（DDL/DML 语句计数）与副本 `integrity_check` | `[风险]` 未实现 |
| 7 | 全量 318 passed 的独立方复现 | `[风险]` 独立验收 Agent 边界只授权安全专项复现 |
| 8 | 生产库 v5 的副本独立验证 | 未执行（任务书禁止连接/复制生产库），仍为 `[基线]` |
| 9 | 用户与 ChatGPT 对本次实施的审批 | **待审批**，本任务到此停止 |

---

## 16. 风险及后续建议

| ID | 风险 | 等级 | 建议 |
| --- | --- | --- | --- |
| RK-01 | `start.ps1` 仍保留 `-m app`；防误启动仅靠运行纪律，无代码级 fail-closed | **P1** | 第一阶段不得启动生产服务；若需代码级防护，后续按 P0-02A S2 另立任务 |
| RK-02 | `models.py` 已映射 v6 列，v5 库上首个 ORM 请求会 500 且会连接生产库 | **P1** | v5 库在显式迁移获批前不上线；服务不可用是第一阶段预期状态 |
| RK-03 | `migrations.py:529-530` `_ensure_migrations_table()` 作为死代码仍保留；`current_version()` 仍走可写 Session（只发 SELECT） | **P2** | 后续清理；当前所有阻断入口均不调用它 |
| RK-04 | `schema_factory.py` 在 `tmp_path` 临时库真实执行 v6 回滚 SQL 的 DROP（有 `_assert_temp_db()` 护栏） | **P2** | 保持护栏；生产代码零执行已由独立验收确认 |
| RK-05 | dry-run / export / init_db / health 无自动化回归锁定 | **P2** | 后续补用例（文件在允许清单内） |
| RK-06 | 方案-实施口径差异（P0-02A「必填审批参数」vs 本任务「无条件拒绝」） | **P2** | 需审批方确认准据并同步修订 P0-02A 第 6/7/9 章文字 |
| RK-07 | v5 生产库无一致性备份、无副本验证 | **P1** | 第一阶段零连接零写入，无变更即无需回滚点；备份整改作为迁移审批前置门禁 |
| RK-08 | 工作区多阶段改动混杂 | **P2** | 审批 diff 按第 14 章清单分离 |
| RK-09 | 测试工厂 autouse monkeypatch 遍历 `sys.modules` patch 顶层绑定 | **P2** | 若后续新增延迟 import 到 session 之后会漏；全量 318 passed 已验证当前覆盖 |

**已消除的独立验收发现**：`main.py` 误导性 docstring 已修正；范围外的 `_fixtures/__init__.py` 已移除并验证命名空间包导入（安全测试 13 passed），最终严格 9 文件。

---

## 17. 需要用户与 ChatGPT 决策的事项

1. **是否批准本次第一阶段实施**（9 个文件的完整 diff + 318/13 测试回显 + 三件套哈希证据）。
2. **确认最终口径**：以本任务书「无条件拒绝、无审批旁路、`MigrationBlocked`」为准，还是回到 P0-02A 文字的「必填审批参数、`MigrationNotApproved`」。若以前者为准，需同步修订 P0-02A 报告相关章节。
3. **是否授权独立方复现 `pytest tests/ -q`**（当前 318 passed 由实施方执行）。
4. **是否接受 A/B 级判据的「部分达成」**：缺少 SQL 事件钩子与副本 `integrity_check`，是否要求补齐后再批。
5. **是否要求补齐 dry-run / export / init_db 的自动化回归用例**。
6. **是否接受「生产库无一致性备份」作为第一阶段状态**（依据：零连接零写入，不需要回滚点）。
7. **后续阶段排期**：备份程序整改、生产库副本验证、显式迁移 CLI、事务性 DDL、App 侧收敛。`[风险]` 在这些完成并获批前，**不得对生产库执行任何迁移、备份、恢复或上线**。

---

## 18. 停止声明

- 第一阶段代码整改、临时库测试、独立验收与本报告已完成，**到此停止**。
- `[实测]` 未启动生产服务、未执行生产库迁移/备份/恢复、未修改任何生产记忆数据、未自动提交 Git。
- 实施方**不宣布最终验收通过**；独立验收 Agent 结论为「建议进入用户与 ChatGPT 审批，最终裁决归审批方」。
- 等待用户与 ChatGPT 审查批准。

---

## 19. 独立验收意见摘要（供审批方）

独立 Agent 逐点核对 10 项，1–10 均判「通过」（附 `[存疑]`/`[风险]`/`[未验证]` 附注）；独立复现安全专项 **13 passed / exit 0**；三件套测试前后与基线全等；未修改任何文件、未执行被禁命令。

其列出的待裁决事项已完整纳入本报告第 15–17 章：

- **A** 超出清单文件 `_fixtures/__init__.py` → 已移除，最终 9 文件（并在第 3 章说明）。
- **B** `318 passed` 与旧调用点覆盖为 `[未验证]` → 实施方全量回显见第 11 章，独立复现待授权（第 17 章第 3 项）。
- **C** 方案-实施口径差异 → 第 5 章、第 17 章第 2 项。
- **D** 残留风险（docstring、死代码、可写 Session、误启动纪律、测试覆盖缺口）→ docstring 已修，其余见第 16 章。
