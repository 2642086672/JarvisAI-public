# JarvisAI Memory 2.0 · P0-01 启动迁移安全保护审查报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-01 |
| 任务级别 | P0（工程安全） |
| 执行模式 | **严格只读审查** |
| 执行时间 | 2026-11-12 10:24 GMT+8 起 |
| 工作区 | `D:\JarvisAI` |
| 代码版本基线 | v6（`MIGRATIONS` 最后一项 `version=6`） |
| 生产数据库版本基线 | v5（任务书给定，本次**未连接、未读取、未验证**） |
| 唯一写入 | 本报告文件 `deliverables/reports/JarvisAI-Memory-2-P0-01-Startup-Migration-Safety-Audit.md`（新建，目标文件写入前不存在） |
| 修复状态 | **未实施任何修复** |

标注约定：`[源码]` = 直接读到的代码行；`[实测]` = 本机只读命令输出；`[基线]` = 任务书给定；`[推演]` = 基于源码/实测的架构推断，未做运行验证。

---

## 1. 任务目标

排查 JME 启动流程中未经用户审批自动执行数据库迁移的问题，明确：

1. 自动迁移的触发路径
2. 执行条件
3. 影响范围
4. 阻断方案

为后续安全修复提供依据。本任务**不实施修复**，任何代码修改等待用户与 ChatGPT 审核批准。

---

## 2. 审查范围

### 2.1 纳入

| 范围 | 路径 |
| --- | --- |
| JME Python 服务全部启动入口 | `jme/app/main.py`、`jme/app/__main__.py`、`jme/app/init_db.py` |
| 数据库连接与会话 | `jme/app/database/connection.py` |
| 迁移管理器 | `jme/app/database/migrations.py` |
| 启动期数据写入 | `jme/app/database/search_index.py` |
| 配置与环境变量 | `jme/app/config.py`、`jme/requirements.txt` |
| Windows 启动脚本 | `jme/scripts/start.ps1`、`start_lan_test.ps1`、`backup.ps1` |
| 运维脚本 | `jme/scripts/export_memories.py`、`import_initial_memories.py`、`backup_db.py`、`restore_db.py` |
| 备份/恢复能力 | `jme/app/database/backup.py` |
| API 侧迁移相关路径 | `jme/app/api/routes/health.py`、`system.py`、`lifecycle.py`、`jme/app/services/system_service.py` |
| 数据导入导出服务 | `jme/app/services/migration_service.py` |
| 现有测试 | `jme/tests/conftest.py`、`test_db.py`、`test_migration.py`、`test_security_fix_b1.py` |
| App（Expo/TS）侧并行迁移链 | `src/services/database/connection.ts`、`migrate.ts`、`migrations/*` |
| 生产库文件元数据 | `jme/data/` 目录（仅文件名/大小/时间） |

### 2.2 排除

- `node_modules/`、`jme-backups/`、`*.pyc`
- 任何业务代码、配置、数据库的写操作
- 任何数据库迁移执行、任何服务启动/重启
- 任何 Git 写操作（`add` / `commit` / `reset` / `checkout` / `clean` / `stash`）
- 生产数据库 `jme/data/jme.db` 的连接、SQL 查询、内容读取（包括 `PRAGMA` / `schema_migrations` 读取）
- 任何以验证迁移为目的的临时库构造

---

## 3. 实际执行内容

| # | 操作 | 类型 | 结果 |
| --- | --- | --- | --- |
| 1 | 枚举 `jme/**/*.py` 文件清单 | 只读 | 107 个 Python 文件在范围 |
| 2 | 逐文件读取第 2.1 节列出的源码 | 只读 | 取得全部迁移相关函数与行号 |
| 3 | 全量检索 `initialize_database` / `apply_pending` / `MigrationRunner` / `rollback_v6` / `create_all` / `rebuild_search_index` / `schema_version` | 只读 | 定位全部 7 类迁移入口 |
| 4 | 检索 `jme/scripts/*.ps1` 中的 `-m app` / `init_db` | 只读 | 确认 Windows 双重触发 |
| 5 | 检索 `src/**/*.ts*` 中的 `migrate` / `PRAGMA user_version` / `CREATE TABLE` | 只读 | 发现 App 侧独立自动迁移链 |
| 6 | 检索 `getDatabase()` / `initializeJmeRuntime()` 调用点 | 只读 | 确认 App 侧 JME Runtime 只构建客户端，不启动 JME 服务 |
| 7 | 只读列 `jme/data`、`D:\JarvisAI\data` 文件元数据 | 只读 | `jme.db` 245760 B、`jme.db-wal` 914672 B、`jme.db-shm` 32768 B；两处均有 `.jme_token` |
| 8 | 检查 `deliverables/reports` 与目标报告文件存在性 | 只读 | 目录存在；目标文件写入前不存在 |

### 3.1 明确未执行的操作

| 操作 | 状态 | 原因 |
| --- | --- | --- |
| `pytest` / 任何 Python 代码执行 | **未执行** | 会构造临时库并执行迁移，超出只读边界 |
| 连接 / 读取 / 操作生产数据库 | **未执行** | 任务书明令禁止 |
| 执行 `python -m app`、`python -m app.init_db`、任何 `.ps1` 启动脚本 | **未执行** | 任务书禁止启动服务 |
| 执行 `git status` 等 Git 命令 | **未执行** | 工作区基线采信任务书描述，避免索引刷新带来的写副作用 |
| 任何文件修改 / 删除 / 移动 / 覆盖 | **未执行** | 唯一写入为本报告新建 |
| 任何代码修复 | **未执行** | 等待用户与 ChatGPT 批准 |

---

## 4. 涉及文件

| 文件 | 角色 | 是否触发迁移 | 关键行 |
| --- | --- | --- | --- |
| `jme/app/main.py` | FastAPI 应用工厂 / 进程入口 | **是（无条件）** | `:41`、`:50` |
| `jme/app/__main__.py` | `python -m app` 入口 | 间接（→ `main.main`） | `:1` |
| `jme/app/init_db.py` | 显式初始化入口 | **是（无条件）** | `:18` |
| `jme/app/database/migrations.py` | 迁移定义与执行器 | **是（执行体）** | `:598`、`:674`、`:679` |
| `jme/app/database/connection.py` | Engine / Session / PRAGMA | 提供事务与连接 | `:34`、`:50` |
| `jme/app/database/search_index.py` | 启动期数据回填与 FTS 重建 | 数据写（非 schema） | `:34` |
| `jme/app/config.py` | 配置；**无任何迁移开关** | 决定库路径 | `:126`、`:133`、`:154` |
| `jme/scripts/start.ps1` | Windows 启动脚本 | **是（双重）** | `:40`、`:56` |
| `jme/scripts/start_lan_test.ps1` | LAN 测试启动脚本 | **是（一次）** | `:756` |
| `jme/scripts/export_memories.py` | JSON 导出脚本 | **是（导出前）** | `:53` |
| `jme/scripts/import_initial_memories.py` | 初始记忆导入脚本 | **是（`--dry-run` 亦然）** | `:43`、`:44`、`:46` |
| `jme/scripts/backup_db.py` | 人工备份 | 否 | `:42` |
| `jme/scripts/restore_db.py` | 人工恢复 | 否 | `:47`–`:58` |
| `jme/app/database/backup.py` | 备份/校验/恢复能力 | 否（未被迁移链调用） | `:13`、`:38`、`:72`、`:128` |
| `jme/app/services/system_service.py` | health/info | **只读接口含 DDL 副作用** | `:24` |
| `jme/app/api/routes/health.py` | 未认证 `/health` | 间接（→ `current_version`） | `:13` |
| `jme/app/services/migration_service.py` | JSON 导入导出（非 schema 迁移） | 否 | `:44`、`:232` |
| `jme/tests/conftest.py` | 测试夹具 | 是（临时库） | `:48` |
| `src/services/database/connection.ts` | App 本地库懒加载 | **是（独立库）** | `:17` |
| `src/services/database/migrate.ts` | App 本地库迁移执行体 | **是（独立库）** | `:61` |

---

## 5. 完整启动调用链

### 5.1 主链（服务启动）

```mermaid
flowchart TD
    A["python -m app<br/>jme/app/__main__.py:1"] --> B["main.main()<br/>jme/app/main.py:144"]
    B --> C["load_settings()<br/>config.py:154"]
    C --> C1["_load_token() 写 .jme_token（若缺失）<br/>config.py:133-151"]
    C --> D["uvicorn.run(create_app(settings))<br/>main.py:147-152"]
    D --> E["create_app()<br/>main.py:32"]
    E --> F["DatabaseManager(settings)<br/>main.py:40 → connection.py:34-42"]
    F --> F1["data_dir.mkdir() + create_engine()<br/>connection.py:36-42"]
    E --> G["initialize_database(manager)<br/>main.py:41  ← 无开关 / 无审批 / 无条件"]
    G --> H["MigrationRunner(manager).initialize()<br/>migrations.py:679-681 → :674-676"]
    H --> I["MigrationRunner.apply_pending()<br/>migrations.py:598"]
    I --> J["_ensure_migrations_table(session)<br/>migrations.py:602 → :526-527<br/>CREATE TABLE IF NOT EXISTS"]
    I --> K["_applied_versions(session)<br/>migrations.py:603 → :530-534"]
    I --> L["for m in MIGRATIONS: if m.version in done: continue<br/>migrations.py:605-607"]
    L --> M["v6 部分对象检测 → 自动 DROP 重建<br/>migrations.py:608-615"]
    M --> N["session.execute(text(statement)) 逐条 DDL<br/>migrations.py:616-622"]
    N --> O["INSERT schema_migrations + system_settings<br/>migrations.py:623-653"]
    O --> P["session.commit()<br/>connection.py:56"]
    E --> Q["rebuild_search_index(manager)<br/>main.py:50（try/except 吞异常）"]
    Q --> R["UPDATE memory_records SET search_text<br/>search_index.py:36-51"]
    E --> S["Container / FastAPI / routers<br/>main.py:55-141"]
```

### 5.2 主链逐步证据

| 步 | 函数 | 位置 | 行为 |
| --- | --- | --- | --- |
| 1 | `main()` | `main.py:144-152` | `load_settings()` → `uvicorn.run(create_app(settings))` `[源码]` |
| 2 | `create_app()` | `main.py:32-41` | `manager = DatabaseManager(settings)`；随后**直接** `applied = initialize_database(manager)` `[源码]` |
| 3 | `DatabaseManager.__init__` | `connection.py:34-42` | `data_dir.mkdir(parents=True, exist_ok=True)` + `create_engine()`（库文件不存在时创建） `[源码]` |
| 4 | `initialize_database()` | `migrations.py:679-681` | 仅一行：`return MigrationRunner(manager).initialize()` `[源码]` |
| 5 | `MigrationRunner.initialize()` | `migrations.py:674-676` | 仅一行：`return self.apply_pending()` `[源码]` |
| 6 | `apply_pending()` | `migrations.py:598-654` | 建 `schema_migrations` 表 → 读已应用版本集合 → 遍历 `MIGRATIONS` → 执行所有未标记版本的 SQL `[源码]` |
| 7 | `session.commit()` | `connection.py:50-59` | 正常退出上下文即 commit；异常 rollback 后 re-raise `[源码]` |
| 8 | `rebuild_search_index()` | `main.py:49-53` → `search_index.py:34-51` | 启动后无条件回填 `search_text` 并 `INSERT ... VALUES('rebuild')`；异常被 `logger.exception` 吞掉，服务继续启动 `[源码]` |

### 5.3 会触发迁移的函数清单

| 函数 | 位置 | 触发方式 |
| --- | --- | --- |
| `create_app()` | `main.py:32` / `:41` | 服务启动、TestClient 构造、任何 `import` 后调用 |
| `main()` | `main.py:144` | `python -m app` |
| `init_db.main()` | `init_db.py:13` / `:18` | `python -m app.init_db` |
| `initialize_database()` | `migrations.py:679` | 上述入口及 3 个脚本 |
| `MigrationRunner.initialize()` | `migrations.py:674` | `initialize_database()` |
| `MigrationRunner.apply_pending()` | `migrations.py:598` | 实际执行 DDL 的唯一函数 |
| `MigrationRunner.rollback_v6()` | `migrations.py:656` | 人工/测试显式调用，执行 `DROP` 与 `DELETE`（**也是结构写入口**） |
| `MigrationRunner.current_version()` | `migrations.py:590` | **名义只读，实际调用 `_ensure_migrations_table()` 执行 DDL** |

### 5.4 绕过用户审批的其他迁移入口（全部）

| # | 入口 | 位置 | 说明 | 等级 |
| --- | --- | --- | --- | --- |
| E1 | `python -m app` | `__main__.py:1` → `main.py:41` | 主服务启动 | P0 |
| E2 | `python -m app.init_db` | `init_db.py:18` | 显式初始化，无任何交互确认 | P0 |
| E3 | `scripts/start.ps1` | `:40` 显式 `init_db` + `:56` `-m app` | **Windows 每次启动触发两次入口** | P0 |
| E4 | `scripts/start_lan_test.ps1` | `:756-757` `-m app` | LAN 真机测试启动 | P0 |
| E5 | `scripts/export_memories.py` | `:53-54` | **导出/备份动作本身先升级库** | P0 |
| E6 | `scripts/import_initial_memories.py` | `:43-46` | **`--dry-run` 仍执行迁移 + 两次索引重建**，`:59` 却打印 "dry run: nothing was written" | P0 |
| E7 | `MigrationRunner.apply_pending()` 直接调用 | `migrations.py:598` | 公共方法，无鉴权、无开关 | P1 |
| E8 | `migrate(db)`（App 侧，独立库） | `src/services/database/connection.ts:17` → `migrate.ts:61` | App 冷启动懒加载本地库时自动跑 v1→v6，同样无审批 | P1（同工程同类风险） |
| E9 | 未认证 `GET /health` | `health.py:13` → `system_service.py:24` → `migrations.py:590` | 只读端点隐含 `CREATE TABLE IF NOT EXISTS` 写副作用 | P1 |

`[源码]` E1–E9 全部为直接读到的调用点。

> 说明：`jme/app/services/migration_service.py` 名为 "migration"，实为 JSON 导出/导入（`SUPPORTED_SCHEMA_VERSION = 5`，`:44`），**不执行 schema 迁移**；`GET /api/v1/memories/export` 与 `POST /api/v1/memories/import`（`lifecycle.py:377-402`）走该服务，不是 schema 迁移入口。App 侧 `initializeJmeRuntime()`（`src/services/jme/jmeProvider.ts:94`）只装配 HTTP 客户端，未发现拉起 JME 服务端进程的代码。

---

## 6. 自动迁移触发条件逐项确认

| # | 条件 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 首次启动（无库文件）是否迁移 | **是**。`mkdir` + `create_engine` 建库 → `_ensure_migrations_table` → `done=∅` → 顺序执行 v1..v6 全部 6 个迁移 | `connection.py:36`；`migrations.py:602-607`、`:616-622` `[源码]` |
| 2 | 数据库版本低于代码版本是否迁移 | **是**。v5 库缺 version=6 记录 → `apply_pending()` 执行 v6 全部 48 条 DDL（`ALTER TABLE` × 12、唯一索引/普通索引 × 10、`CREATE TABLE` × 8 等） | `migrations.py:330-486`、`:605-607` `[源码]`；基线 v5 `[基线]` |
| 3 | 数据库版本不一致是否迁移 | **取决于记录集合，不是数值比较**。判定为 `if m.version in done: continue`（集合成员判断），不是 `m.version <= current_version` | `migrations.py:603-607` `[源码]` |
| 3a | └ 库版本 **高于** 代码（如存在 version=7） | **不阻断、静默启动**。`apply_pending()` 无上界检查，无 `VERSION_TOO_NEW` 保护。对比 App 侧 `migrate.ts:73-78` 有该保护 | `migrations.py:598-654` vs `migrate.ts:72-78` `[源码]` |
| 3b | └ 中间版本记录缺失（如缺 v3 但表已存在） | **自动补齐并可能失败**。v3 的 `CREATE TABLE memory_candidates` 无 `IF NOT EXISTS`，会抛错 → 整批 rollback → `create_app()` 异常 → 进程启动失败 | `migrations.py:179-199`、`:605-607` `[源码]` |
| 4 | 缺失迁移记录是否自动补齐 | **是**（见 3b）。且 `_ensure_migrations_table` 在 `schema_migrations` 表缺失时会先 `CREATE TABLE IF NOT EXISTS`，把"无版本记录"直接当作 v0 处理 | `migrations.py:526-527`、`:601-603` `[源码]` |
| 5 | 重启服务是否重复触发 | **已完整迁移后不会重跑 DDL**（`done` 含 1..6，`applied=0`）；但重启仍执行 `current_version()` 的 `_ensure_migrations_table`（DDL no-op）和 `rebuild_search_index()`（可能 `UPDATE` 行） | `migrations.py:590-596`；`main.py:50`；`test_db.py:41-46` 幂等用例 `[源码]` |
| 6 | Windows 环境是否存在不同迁移行为 | **是，三处差异**：① `start.ps1:40` 在 uvicorn 之前显式跑 `init_db`，`:56` 再跑一次 → 双入口；② `start.ps1:34-35` 每次启动 `pip install -r requirements.txt`，而依赖为无上界 `>=`（`requirements.txt:4` `SQLAlchemy>=2.0`），驱动行为可随升级变化；③ `config.py:126-130` 用 `Path.cwd()` 解析相对 `JME_DATA_DIR`，`start.ps1:14` 会 `Set-Location` 到 `jme/`，但手动从 `D:\JarvisAI` 执行会指向 `D:\JarvisAI\data`（实测该目录只有 `.jme_token`、无 `jme.db`）→ 空库全量迁移 | `[源码]` + `[实测]` |
| 7 | 是否存在绕过用户审批的其他迁移入口 | **是，共 9 个**（见 5.4 E1–E9）。其中 E5 导出脚本、E6 `--dry-run` 导入脚本最隐蔽 | `[源码]` |
| 8 | 是否存在任何迁移开关 / 审批参数 | **否**。`config.py` 的 `Settings` 全部字段与 `load_settings()` 全部环境变量中，无 `AUTO_MIGRATE` / `ALLOW_MIGRATION` / `MIGRATION_MODE` / `REQUIRE_APPROVAL` 之类字段；`create_app()` 无对应参数 | `config.py:63-124`、`:154-208` `[源码]` |

---

## 7. 数据安全风险

### 7.1 风险清单与等级

| ID | 风险 | 等级 | 证据 / 影响 |
| --- | --- | --- | --- |
| R-01 | **v5 生产库在启动时被直接升级到 v6** | **P0** | `main.py:41` 无条件调用；v5→v6 会 `ALTER TABLE memory_records ADD COLUMN source_candidate_id`、`ALTER TABLE memory_candidates ADD COLUMN ...` × 11、建 8 张新表与 10 个索引（`migrations.py:330-486`）。生产库基线 v5 `[基线]`，任何一次按现有流程启动即触发 `[推演]` |
| R-02 | **备份动作本身触发迁移，破坏"先备份再迁移"的顺序** | **P0** | `export_memories.py:53` 在导出 JSON 前先 `initialize_database()`。运维想备份 v5 时会先把库改成 v6 |
| R-03 | **`--dry-run` 不只读** | **P0** | `import_initial_memories.py:43-46` 无条件迁移 + 两次索引重建，`:59` 输出 "dry run: nothing was written" 与事实不符 |
| R-04 | **事务保护不完备，可能存在半迁移状态** | **P0** | `migrations.py:543-547` 源码注释自认："A failed v6 migration can leave a column behind even after the transaction rolls back on some drivers"。`connection.py:50-59` 的 Session commit/rollback 是 Python 层事务，SQLite DDL 是否受其保护取决于 pysqlite 驱动行为；代码注释（`:4-6`）声称"整批共享一个事务、失败全回滚"，与 003-B1 引入的部分状态恢复逻辑（`:608-615`）互相印证保护并非绝对 `[源码 + 推演]` |
| R-05 | **自动重试会静默删除审批/阻断账本数据** | **P0** | `apply_pending()` 在检测到 v6 部分对象时自动执行 `MIGRATION_V6_ROLLBACK_SQL`（`:608-615`），该元组含 `DROP TABLE IF EXISTS block_events / extraction_events / approval_events / grants / device_registry / pairing_codes / memory_rejections / secret_key_versions`（`:504-511`）与 `DELETE FROM schema_migrations WHERE version = 6`（`:512`）。若这些表中已有行，会被无提示删除。注释 `:610-612` 只保证"memory/candidate 行不动"，未覆盖事件账本 |
| R-06 | **无自动回滚、无迁移前备份检查** | **P0** | 全链无 `create_backup` / `verify_backup` 调用。唯一回滚 `rollback_v6()`（`:656-672`）是人工/测试入口，需显式调用，且自身不校验备份 |
| R-07 | **无迁移审计日志** | **P1** | 迁移只写 `schema_migrations(version,name,applied_at)` 与 `system_settings('jme.schema_version')`（`:623-653`）；无操作者、无批准凭据、无变更计划、无失败记录。`schema_migrations` 只是版本标记，不是审计日志 |
| R-08 | **无版本上界保护（VERSION_TOO_NEW）** | **P1** | `migrations.py:598-654` 不检查 `MAX(version) > 6`，未知更高版本库会以 v6 代码静默运行 `[推演]`；App 侧 `migrate.ts:73-78` 有此保护 |
| R-09 | **只读接口含 DDL 写副作用，且 `/health` 未认证** | **P1** | `system_service.py:24` → `migrations.py:590-596` → `_ensure_migrations_table` (`CREATE TABLE IF NOT EXISTS`)；`health.py:13` 无 token 依赖（`main.py:89` 未挂 `dependencies`）。仅移除 `create_app()` 的迁移调用不足以做到"默认零结构写" |
| R-10 | **启动期无条件数据写入且异常被吞** | **P1** | `main.py:49-53` 的 `rebuild_search_index()` 会 `UPDATE memory_records SET search_text`（`search_index.py:42-46`），异常仅 `logger.exception` 后继续启动；`zh_index_available(manager)` 在已开 session 内再开一个 session（`:47` → `:23`） |
| R-11 | **WAL 未 checkpoint，人工复制主文件会丢数据** | **P1** | `[实测]` `jme.db` 245760 B、`jme.db-wal` **914672 B**、`jme.db-shm` 32768 B。若用文件复制代替 `backup.py` 的 SQLite online backup API（`backup.py:81`），备份将不含 WAL 中的最新页。迁移在 WAL 模式下执行（`connection.py:25`） |
| R-12 | **`verify_backup()` 只校验 v1 的 5 张表** | **P1** | `backup.py:13-19` `REQUIRED_TABLES` 仅 `schema_migrations / system_settings / memory_records / memory_sources / memory_audit_logs`；不校验 v5/v6 新增表，也不校验目标 schema 版本，一份结构不完整的备份会被判为有效 |
| R-13 | **CWD 误指导致空库全量迁移** | **P1** | `config.py:126-130` + `[实测]` 根目录 `data/` 只有 `.jme_token`；脚本内有 `Set-Location`，手工命令没有 |
| R-14 | **JSON 导出/导入的结构版本不一致** | **P2** | `migration_service.py:44` `SUPPORTED_SCHEMA_VERSION = 5`；`export_document()`（`:182-228`）不含 v6 的 8 张表；`_validate()`（`:240-242`）只校验 `schema_version` 是正整数，**不校验上界/不校验与当前库匹配**；`--force` 恢复后若导入 v6 文档会缺表 `[推演]` |
| R-15 | **每次启动升级依赖，迁移行为不可复现** | **P2** | `start.ps1:34-35` + `requirements.txt` 全为 `>=` 无上界（`SQLAlchemy>=2.0`、Python 内置 sqlite3 随解释器变） |
| R-16 | **`_column_already_present()` 只查列名不查定义** | **P2** | `migrations.py:542-554`：列存在即跳过，不校验类型/默认值/`NOT NULL`，外部改过列定义时静默继续 `[推演]` |

### 7.2 逐项问答（任务书第四节第 3 小节）

| 问题 | 结论 |
| --- | --- |
| v5 数据库启动时是否可能被直接升级 | **是**，且是默认行为，见 R-01 |
| 迁移是否具有事务保护 | **有 Python 层 Session 事务**（`connection.py:50-59`），但**DDL 原子性未被代码证实**，源码自认存在半迁移残留，见 R-04 |
| 迁移失败后是否可能留下半迁移状态 | **可能**，见 R-04、R-05；003-B1 的 `_v6_partial_objects()` 恢复分支正是为此而加 |
| 是否存在自动回滚 | **否**。仅 `session.rollback()` 与人工 `rollback_v6()`；无"失败→自动恢复原库"流程 |
| 是否存在备份检查 | **否**。迁移链完全不调用 `backup.py`；备份能力存在但未接线 |
| 是否可能造成现有记忆丢失或结构不兼容 | **记忆行本身**：v6 的 DDL 全为 `ADD COLUMN` / `CREATE TABLE` / `CREATE INDEX`，注释明确"不删除或改写历史记忆行"（`migrations.py:335-344`、`:610-612`），直接删行风险低 `[源码]`。**但**：R-05 会丢事件账本；R-11 人工备份方式会丢 WAL 数据；R-08/R-14/R-16 会造成结构不兼容；`CREATE UNIQUE INDEX uq_memory_records_candidate` 与 `uq_approval_success`（`:338-340`、`:418-421`）若历史数据违反唯一性会令整批失败 → 启动失败 `[推演]` |

---

## 8. 推荐的安全保护机制

### 8.1 P0 必须实施（阻断上线前）

| # | 措施 | 最小实现要点 |
| --- | --- | --- |
| P0-1 | **默认禁止自动迁移** | `Settings` 新增 `migration_mode: Literal["CHECK_ONLY","APPROVED"]`，默认 `CHECK_ONLY`。`create_app()` 在 `CHECK_ONLY` 下**只做版本比对**，不匹配即抛 `MigrationRequired` 并以明确非零退出码终止启动（fail-closed），不执行任何 DDL |
| P0-2 | **迁移必须经过明确授权** | 授权必须是**带外、一次性、可核验**的凭据，而不是仅一个环境变量：独立 CLI `python -m app.migrate --approve-token <nonce> --plan <plan.json> --backup <path>`；凭据由人工在交互确认后生成，一次性消费、带过期时间、写入审计记录。仅 `JME_ALLOW_MIGRATION=1` 这类常驻开关不够 |
| P0-3 | **迁移前检查数据库版本** | 比对 `schema_migrations` 集合、`MAX(version)` 与 `MIGRATIONS[-1].version`：① 缺中间版本 → 拒绝；② `MAX > code_version` → 拒绝（补上 R-08）；③ 版本集合与代码不一致 → 拒绝并输出差异。检查逻辑必须**纯 SELECT / `sqlite_master` 查询**，不得调用 `_ensure_migrations_table` |
| P0-4 | **迁移前验证备份** | 强制传入备份路径，调用现有 `verify_backup()`（`backup.py:38`）：`integrity_check == 'ok'`、必需表齐全、`schema_version == 迁移前版本`、备份时间不早于本次计划生成时间。同时补齐 `REQUIRED_TABLES` 到 v6 清单（R-12）。备份必须用 `create_backup()` 的 online backup API，禁止复制主文件（R-11） |
| P0-5 | **迁移前展示变更计划** | 生成 `MigrationPlan{v5→v6}`：逐条列出待执行 SQL、对象名、影响表、预估行数、是否改写历史行、回滚方式；先 `--plan` 输出、人工确认、再 `--apply` 执行；`--apply` 校验 plan 指纹与目标库指纹一致 |
| P0-6 | **迁移过程记录审计日志** | 独立 `migration_audit` 表或仅追加文件（迁移前创建，不依赖待迁移 schema）：时间戳、源/目标版本、plan 指纹、备份路径与校验值、批准凭据 ID、操作者、每条 DDL 结果、最终结果 `SUCCEEDED/FAILED/ROLLED_BACK/UNKNOWN`。现有 `schema_migrations` 不能替代 |
| P0-7 | **迁移失败时保护原数据库** | 在临时副本上执行迁移并验证，成功后再原子替换；或至少做到：单事务 + 失败立即 `rollback` + 记录 `UNKNOWN` 状态并**锁定后续启动**（禁止自动重试）。**删除** `apply_pending()` 中对 `MIGRATION_V6_ROLLBACK_SQL` 的自动 `DROP TABLE` 分支（R-05），改为人工显式恢复命令 |
| P0-8 | **提供明确的人工恢复路径** | 复用 `restore_db.py --force`（会先做 safety copy，`backup.py:143-155`）；文档化完整命令序列：停服 → `backup_db.py` → `restore_db.py <backup> --dry-run` → `--force` → `verify` → 以 `CHECK_ONLY` 启动 |
| P0-9 | **堵死全部旁路入口** | E2/E5/E6/E7/E9 统一走同一个 `MigrationGate`；`--dry-run` 必须真正只读（不得调用 `initialize_database` 或 `rebuild_search_index`）；`current_version()` 去掉 DDL 副作用；`export_memories.py` 删除迁移调用；`start.ps1:40` 删除显式 `init_db` |

### 8.2 后续增强（P1/P2，不阻塞本次阻断）

- P1：迁移 dry-run 在影子副本上完整预演并输出 diff
- P1：`sqlite3` / SQLAlchemy 版本锁定与迁移事务行为回归测试（R-04、R-15）
- P1：`migration_audit` 的 HMAC 链式防篡改、跨设备同步时迁移状态协商
- P1：App 侧 `migrate.ts` 接入同一审批语义（当前独立自动迁移，R-08 对照项）
- P2：JSON 导出补齐 v6 八张表并把 `SUPPORTED_SCHEMA_VERSION` 与 `MIGRATIONS` 单一来源化（R-14）
- P2：健康检查拆出 `GET /health/live`（纯进程存活，零 DB 访问）与 `GET /health/ready`（版本检查，带 token）
- P2：迁移前自动 `PRAGMA wal_checkpoint(TRUNCATE)` 或强制 online backup，消除 R-11 的人为失误空间

---

## 9. 推荐的最小化阻断方案

**目标：只改最少代码，让"启动 = 零结构写"，并把迁移收敛到唯一显式入口。**

### 9.1 方案骨架

新增单一模块 `jme/app/database/migration_gate.py`（新文件），对外仅暴露 4 个函数：

```
check_only(manager) -> MigrationStatus       # 纯 SELECT / sqlite_master，零 DDL
build_plan(status) -> MigrationPlan          # 只读，生成变更计划 + 指纹
apply_approved(manager, plan, approval, backup_path) -> Result
                                              # 唯一允许写 DDL 的路径
verify_backup_for(backup_path, status) -> bool
```

四处调用改造：

1. `main.py:41` — `initialize_database(manager)` 换成 `gate.check_only(manager)`；不一致时 `raise MigrationRequired(status)` 并让 `main()` 打印计划路径后 `sys.exit(2)`。**保留 `main.py:50` 的索引重建但加 `if status.compatible:` 门控**（不兼容时不做任何数据写）。
2. `migrations.py:590-596` — `current_version()` 内删除 `_ensure_migrations_table(session)`；表不存在时返回 `0`，由 `check_only()` 判定为"未初始化"。
3. `migrations.py:598-654` — `apply_pending()` 增加必填参数 `approval: MigrationApproval`；无凭据直接抛 `MigrationNotApproved`。删除 `:608-615` 的自动 v6 部分对象 DROP 分支，改为 `raise PartialMigrationDetected` 交人工处理。
4. `scripts/*.py` — `export_memories.py:53`、`import_initial_memories.py:43-46` 删除 `initialize_database()` / `rebuild_search_index()` 调用；脚本改为先 `check_only()`，不兼容就退出并提示运行迁移 CLI。`--dry-run` 分支完全跳过所有 DB 写路径。

### 9.2 启动脚本最小改动

- `start.ps1:40` 删除 `& $VenvPython -m app.init_db`（第 38-41 行整段），只保留 `:56` 的 `-m app`；或改为 `& $VenvPython -m app.migrate --check-only`。
- `start_lan_test.ps1` 不改启动方式，但启动前的检查同样由 `check_only()` 承担。
- 新增独立 `jme/scripts/migrate.ps1` 作为唯一的人工授权入口（内部调用 `python -m app.migrate`）。

### 9.3 关键不变量（验收口径）

1. 任何启动路径在 `CHECK_ONLY` 下对数据库执行 `CREATE/ALTER/DROP/INSERT/UPDATE/DELETE` 的次数 = **0**
2. `schema_migrations` 表不存在时，`/health` 不创建它
3. `--dry-run` 对数据库与索引文件的写入次数 = **0**
4. 无批准凭据时 `apply_pending()` 不可达
5. v5 库在阻断后仍为 v5，记忆行数不变

---

## 10. 推荐修改文件清单

| # | 文件 | 修改类型 | 内容 |
| --- | --- | --- | --- |
| 1 | `jme/app/database/migration_gate.py` | **新增** | 4 个函数 + `MigrationStatus` / `MigrationPlan` / `MigrationApproval` / 异常类 |
| 2 | `jme/app/database/migrations.py` | 修改 | `current_version()` 去 DDL；`apply_pending()` 强制 approval；删自动 DROP 分支；`initialize_database()` 降为内部函数或改为抛错 |
| 3 | `jme/app/config.py` | 修改 | 新增 `migration_mode`（默认 `CHECK_ONLY`）、`migration_approval_path`、`migration_backup_path`；不引入"常驻允许迁移"开关 |
| 4 | `jme/app/main.py` | 修改 | `:41` 换 `check_only()`；`:49-53` 索引重建加兼容门控；`main()` 处理 `MigrationRequired` 退出码 |
| 5 | `jme/app/init_db.py` | 修改 | 改为 `--check-only` 展示计划 / `--apply` 才迁移，移除无条件 `initialize_database()` |
| 6 | `jme/app/migrate.py` | **新增** | 唯一显式迁移 CLI：`--plan` / `--verify-backup` / `--apply --approve-token` |
| 7 | `jme/app/services/system_service.py` | 修改 | `health()` 改走 `check_only()`，去掉 `MigrationRunner.current_version()` 的写副作用 |
| 8 | `jme/app/database/backup.py` | 修改 | `REQUIRED_TABLES` 补齐 v6 表；`verify_backup()` 增加期望版本参数与备份新鲜度校验 |
| 9 | `jme/scripts/export_memories.py` | 修改 | 删除 `:53-54` |
| 10 | `jme/scripts/import_initial_memories.py` | 修改 | 删除 `:43-46`，`--dry-run` 真只读；修正 `:59` 输出 |
| 11 | `jme/scripts/start.ps1` | 修改 | 删除 `:38-41` 显式 init_db；`:34-35` 依赖安装改为锁定版本（可选） |
| 12 | `jme/scripts/migrate.ps1` | **新增** | 人工授权入口封装 |
| 13 | `jme/requirements.txt` | 修改（可选，P1） | 锁定 `SQLAlchemy` 与 Python 版本范围 |
| 14 | `jme/tests/test_migration_gate.py` | **新增** | 第 12 节测试用例 |
| 15 | `jme/tests/conftest.py` | 修改 | 夹具显式构造已迁移临时库，不经 `create_app()` 自动路径 |
| 16 | `src/services/database/migrate.ts` | 修改（P1） | App 侧接入同一审批语义 |

---

## 11. 修改前后预期行为对比

| 场景 | 修改前（现状） | 修改后（预期） |
| --- | --- | --- |
| v5 库执行 `python -m app` | 静默执行 v6 全部 DDL，日志记录 "N migration(s) applied"，服务正常起 | 启动前 `check_only()` 判定 5≠6 → 打印差异与计划路径 → 退出码 2，库保持 v5 |
| v5 库执行 `scripts/start.ps1` | 先在 `init_db` 升级、再在 `-m app` 二次检查，两次入口 | 只做一次只读检查 → 拒绝启动并提示运行迁移 CLI |
| 空库 / 无 `jme.db` 首次启动 | 自动创建库并执行 v1..v6 全套 | 拒绝启动，报告 "未初始化数据库"，由显式 CLI 创建（仍可拒绝） |
| 执行 `export_memories.py` 做备份 | 先把库升级到 v6，再导出 | 只做版本检查 → 不兼容则退出；兼容则直接导出，零 DDL |
| `import_initial_memories.py --dry-run` | 迁移 + 两次索引重建，输出 "nothing was written" | 零写；输出真实变更计划与 "nothing was written" |
| 未认证 `GET /health` | 可能 `CREATE TABLE IF NOT EXISTS schema_migrations` | 纯 SELECT / `sqlite_master`，零写 |
| 迁移失败 | Session rollback，可能残留列/对象；下次启动自动 DROP 重建并可能丢事件账本 | 在副本上执行；失败即标记 `UNKNOWN`、锁定启动、保留原库与账本，人工按恢复路径处理 |
| 版本记录缺中间版本 | 自动补齐，可能因 `CREATE TABLE` 冲突导致启动失败 | 明确拒绝并输出缺失版本清单 |
| 库版本 > 代码版本 | 不阻断，静默以 v6 代码运行 | 明确拒绝（`VERSION_TOO_NEW`） |
| 审计可追溯性 | 只有 `schema_migrations(version,name,applied_at)` | 完整审计记录：批准凭据、plan 指纹、备份校验值、逐条结果、最终状态 |
| 人工恢复 | 可行（`restore_db.py --force` 带 safety copy），但无文档化串联 | 串联为固定 6 步命令序列，恢复后以 `CHECK_ONLY` 启动验证 |

---

## 12. 测试方案

> **本次未执行任何测试**（只读审查限制，见 3.1）。以下为修复批准后应执行的用例，**全部在 `tmp_path` 临时库上跑，禁止连接 `jme/data/jme.db`**。

### 12.1 阻断行为用例（新增 `tests/test_migration_gate.py`）

| # | 用例 | 前置 | 预期 |
| --- | --- | --- | --- |
| T-01 | `check_only()` 对 v5 临时库零写 | 构造 v1..v5 库 | `status.compatible=False`；`sqlite_master` 快照前后完全一致；`schema_migrations` 无新行 |
| T-02 | `create_app()` 对 v5 库不升级 | v5 临时库 + `migration_mode=CHECK_ONLY` | 抛 `MigrationRequired`；`PRAGMA` 与表清单不变；`memory_records` 行数不变 |
| T-03 | 空库启动不建 schema | 空 `tmp_path` | 抛 `MigrationRequired`；不产生 `schema_migrations`；`jme.db` 不被写入（`[推演]`：Engine 可能仍建空文件，用例应断言"无用户表"） |
| T-04 | `/health` 无认证且无 DDL | 无 `schema_migrations` 表 | 返回 200/降级态；`sqlite_master` 快照不变 |
| T-05 | `apply_pending()` 无凭据被拒 | 直接调用 | 抛 `MigrationNotApproved`；零 DDL |
| T-06 | 缺中间版本记录被拒 | 手工删 `schema_migrations` 中 v3 行 | `check_only()` 返回缺失清单；`apply_approved()` 拒绝 |
| T-07 | 库版本 > 代码版本被拒 | 插入 `version=7` | 抛 `VersionTooNew` |
| T-08 | 备份校验 | 传入 mismatched / 过期 / 缺表备份 | `verify_backup_for()` 返回 False；`apply_approved()` 拒绝 |
| T-09 | plan 指纹绑定 | 篡改 plan 后 `--apply` | 抛 `PlanMismatch`；零 DDL |
| T-10 | 授权凭据一次性 | 复用同一 `approve_token` | 第二次拒绝 |
| T-11 | 失败保护 | 注入一条必然失败的 DDL | 原库表清单/行数不变；审计状态 `FAILED`/`UNKNOWN`；后续启动被锁定 |
| T-12 | 部分 v6 对象不自动 DROP | 预置 `block_events` 表并写入 1 行 | 抛 `PartialMigrationDetected`；该行仍在 |
| T-13 | `export_memories.py` 只读 | v5 临时库 + `JME_DATA_DIR` 指向 tmp | 导出成功，库版本仍 5 |
| T-14 | `import_initial_memories.py --dry-run` 零写 | v5 临时库 | 库文件 mtime/`sqlite_master`/行数均不变 |
| T-15 | 启动期索引重建被门控 | v5 临时库 | `rebuild_search_index()` 未被调用（mock 断言） |
| T-16 | 显式 CLI 全链路成功 | v5 库 + 有效备份 + 有效凭据 | `apply_approved()` 完成；`MAX(version)=6`；记忆行数不变；审计记录 `SUCCEEDED` |
| T-17 | 恢复路径 | 使用 T-16 前备份 | `restore_db.py --force` 后版本回 5、行数一致、safety copy 存在 |
| T-18 | Windows 路径隔离 | 不同 CWD 下 `load_settings()` | 断言 `database_path` 解析为预期绝对目录，避免 R-13 |

### 12.2 回归命令（批准后执行，非本次）

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m pytest tests/ -q
.venv\Scripts\python.exe -m pytest tests/test_migration_gate.py -q
```

现有 `tests/conftest.py:45-50` 的 `manager` 夹具会先 `initialize_database(mgr)` 再 `create_app()`，因此**现有 305 个用例测不到"启动自动迁移被阻断"**；修复时必须同步调整夹具（第 10 节第 15 项），否则 T-02 类断言会被夹具掩盖。

### 12.3 只读验证命令（不启动服务、不迁移，可在批准前执行）

```
cd D:\JarvisAI\jme
findstr /S /N /C:"initialize_database" /C:"apply_pending" /C:"-m app.init_db" *.py *.ps1
```

用于复核第 5.4 节 E1–E9 是否全部收敛到 `MigrationGate`。

---

## 13. 尚未确认的问题

| # | 问题 | 状态 | 下一条可复现动作 |
| --- | --- | --- | --- |
| U-01 | 生产库 `jme/data/jme.db` 实际 `schema_migrations` 内容与 `MAX(version)` | **未确认**（禁止连接生产库；v5 仅来自任务书基线） | 获批后在**副本**上执行：`python scripts/backup_db.py -o <tmp>\probe.db` → 对副本 `SELECT version,name,applied_at FROM schema_migrations ORDER BY version` |
| U-02 | 生产库 v6 部分对象是否已存在（决定 R-05 是否已经发生过） | **未确认** | 在副本上 `SELECT name,type FROM sqlite_master WHERE name IN (...)`（`_V6_OBJECT_NAMES`，`migrations.py:559-567`） |
| U-03 | `jme.db-wal` 914672 B 中是否含未 checkpoint 的记忆行 | **未确认**（`[实测]` 仅拿到文件大小） | 副本上 `PRAGMA wal_checkpoint(PASSIVE)` + `PRAGMA integrity_check`；禁止在主库执行 |
| U-04 | pysqlite / SQLAlchemy 实际版本下 DDL 是否真正受 Session 事务保护（R-04 的根因） | **未确认**（`[推演]`，未运行验证） | 临时库注入失败 DDL，检查 `sqlite_master` 是否残留对象；记录 `SQLAlchemy.__version__` 与 `sqlite3.sqlite_version` |
| U-05 | 是否存在计划任务 / 服务 / 外部守护进程自动重启 JME | **未确认**（未枚举本机服务与计划任务） | 只读 `Get-ScheduledTask` / `Get-Service` 过滤 JME 关键字 |
| U-06 | Git 工作区当前具体改动与未跟踪文件清单 | **未确认**（未执行任何 Git 命令） | 只读 `git -C D:\JarvisAI status --short` |
| U-07 | App 侧是否存在未发现的 JME 服务端进程拉起逻辑 | **未确认**（Grep 范围内未发现） | 全仓检索 `spawn` / `child_process` / `start.ps1` 引用 |
| U-08 | `D:\JarvisAI\data` 与 `jme\data` 两份 `.jme_token` 是否对应同一套凭据 | **未确认**（未读取内容，凭据不输出） | 不读取，作为配置项登记即可 |
| U-09 | 003-C 预埋的 8 张表在生产库中是否已有数据 | **未确认** | 副本上 `SELECT COUNT(*)` 各表 |
| U-10 | 用户与 ChatGPT 对修复方案的审批结论 | **待批准** | 本报告提交后进入审批流程 |

---

## 14. 后续建议

1. **立即冻结启动路径**：在 P0-1/P0-9 批准前，不执行 `scripts/start.ps1`、`python -m app`、`python -m app.init_db`、`export_memories.py`、`import_initial_memories.py`（含 `--dry-run`）。这些命令中的任意一个都会把 v5 生产库升级。
2. **先做一次纯备份**：`python scripts/backup_db.py -o <外部路径>\jme-v5-<时间戳>.db`（该脚本**不触发迁移**，见 `backup_db.py:42`），随后用 `python scripts/restore_db.py <该备份> --dry-run` 校验。必须用 online backup API，不要复制 `jme.db` 主文件。
3. **审批顺序**：先批准"阻断"（第 9 节 + 第 10 节 #1–#12），再批准"迁移执行"（第 8.1 节 P0-2/P0-4/P0-5），两者不要合并成一次改动。
4. **独立验收**：修复由实施方完成，验收由独立 Agent 按第 12.1 节 T-01–T-18 执行，不由实施方自验收。
5. **Git 基线**：Git 工作区当前有大量修改/未跟踪文件（任务书基线）；在改动前用只读 `git status --short` 固化快照，避免 P0-01 的改动与既有 003-B/003-B1 改动混淆。
6. **关联项登记**：App 侧 `migrate.ts` 的独立自动迁移链、`migration_service.py` 的 v5 导出格式，纳入 Memory 2.0 Phase 0 后续任务，不在本次 P0-01 阻断范围内一并改动。

---

## 15. 交付声明

- 本任务**只做只读审查**，未实施任何修复。
- 未修改任何业务代码、配置文件、数据库。
- 未执行任何数据库迁移、未启动或重启任何服务、未连接或操作生产数据库。
- 未执行任何 Git 写操作，未删除、移动或覆盖任何文件。
- 唯一写入为本报告文件（新建）。
- 报告中的 v5 生产库版本、`Phase 0-A 已完成只读审计`、Git 工作区状态均为任务书基线 `[基线]`，本次未做独立验证。
- 任何代码修改等待用户与 ChatGPT 审核批准。
