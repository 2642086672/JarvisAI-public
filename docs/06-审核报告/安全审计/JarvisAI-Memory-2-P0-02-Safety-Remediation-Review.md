# JarvisAI Memory 2.0 · P0-02 安全整改方案二次审查报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-02（第二轮独立技术审查） |
| 上游输入 | `deliverables/reports/JarvisAI-Memory-2-P0-01-Startup-Migration-Safety-Audit.md`（435 行） |
| 执行模式 | **严格只读审查**；唯一写入为本报告（新建，写入前已确认目标不存在） |
| 执行时间 | 2026-11-12 10:48 GMT+8 起 |
| 工作区 | `D:\JarvisAI` |
| 代码基线 | v6（`MIGRATIONS[-1].version == 6`） |
| 生产库基线 | v5（**任务书给定，未通过副本独立验证**） |
| 生产库三件套 | `jme.db` 245760 B、`jme.db-shm` 32768 B、`jme.db-wal` 914672 B（审查开始时只读元数据） |
| 修复状态 | **未实施任何修复**，等待用户与 ChatGPT 审核批准 |

### 标注体系（本报告强制区分证据等级）

| 标注 | 含义 |
| --- | --- |
| `[源码P0-02]` | 本轮重新逐行读取的源码，含精确行号 |
| `[实测P0-02]` | 本机只读命令的真实输出（文件元数据 / 包版本），**未连接数据库** |
| `[文档]` | 外部官方文档，附 URL 与逐字引用；属于查证，**不是本机实测** |
| `[P0-01]` | 引用 P0-01 报告结论 |
| `[基线]` | 任务书给定，未独立验证 |
| `[未验证]` | 架构推演，**本机未做任何实验**，不得当作实测结论 |
| `[实测]` | 仅指 P0-01 第 3 节记录的文件元数据实测，本报告沿用 |

> **总声明**：本报告未执行任何数据库迁移、未启动/重启服务、未执行会初始化数据库的脚本、未对任何数据库执行 SQL、未执行 Git 写操作、未删除/移动/覆盖任何文件。第 6 章关于事务的全部结论均为 `[文档]` + `[源码P0-02]` 层面的分析，**未做迁移实验**。

---

## 1. 审查目标

基于 P0-01 报告，对拟定的迁移安全整改方案做第二轮独立技术审查，确认四件事：

1. P0-01 的发现是否存在遗漏或技术误判
2. 推荐方案是否真正能实现"启动零结构写入"
3. 备份、迁移、回滚方案是否安全
4. 如何以最小修改范围完成第一阶段安全阻断

本任务**不是实施修复**。

---

## 2. 审查范围

### 2.1 本轮重新逐行复核的源码

| 文件 | 复核区间 | 目的 |
| --- | --- | --- |
| `jme/app/database/connection.py` | 1–74 全文 | Engine 创建、全局 connect 事件、PRAGMA、session 事务 |
| `jme/app/database/migrations.py` | 330–486（v6 全部 SQL）、489–682（回滚/检测/apply/initialize） | 逐条清点 DDL、DROP 清单、部分迁移逻辑 |
| `jme/app/database/backup.py` | 13–19、38–106、109–175 | Online Backup API、verify、restore |
| `jme/scripts/backup_db.py` | 23–56 全文 | 备份脚本完整调用链 |
| `jme/scripts/restore_db.py` | 27–74 全文 | dry-run 边界 |
| `jme/app/main.py`、`init_db.py`、`config.py` | 关键行 | 启动链与 CWD/token 副作用 |
| `jme/app/services/system_service.py`、`api/routes/health.py` | 全文 | 只读端点 DDL 副作用 |
| `jme/scripts/export_memories.py`、`import_initial_memories.py`、`start.ps1` | 关键行 | 旁路入口 |
| `jme/tests/conftest.py` | 45–55 | 夹具对阻断的影响 |
| `src/services/database/migrate.ts` | 61–158 | App 侧对照 |
| P0-01 报告 | 1–435 全文 | 发现复核 |

### 2.2 外部文档查证（只读网络检索）

| # | 来源 | 查证点 |
| --- | --- | --- |
| D-1 | `https://docs.sqlalchemy.org/en/20/dialects/sqlite.html` | pysqlite 事务性 DDL、`isolation_level=None` + `BEGIN` 配方、`mode=ro` URI 写法 |
| D-2 | `https://www.sqlite.org/wal.html` | `-wal`/`-shm` 只读约束、WAL 持久性、WAL 文件属于持久状态 |
| D-3 | `https://www.sqlite.org/uri.html` | `immutable=1`、`mode=ro` 语义 |
| D-4 | `https://www.sqlite.org/pragma.html#pragma_query_only` | `query_only`、`journal_mode=WAL` 持久性 |
| D-5 | `https://www.sqlite.org/backup.html` | Online Backup API 一致性快照、并发写重启 |
| D-6 | `https://docs.python.org/3/library/sqlite3.html` | `Connection.backup()` 的 `pages=-1` 单步复制 |

### 2.3 本机只读实测（`[实测P0-02]`）

```
Test-Path 目标报告                       -> False
Get-ChildItem jme\data -Filter jme.db*  -> jme.db / -shm / -wal 三件套元数据
.venv\Scripts\python.exe -c "import sys,sqlite3,importlib.metadata as m; ..."
                                        -> python 3.13.14
                                        -> sqlite3_lib 3.50.4
                                        -> sqlalchemy 2.1.8
```

最后一条**仅导入模块并读取包元数据**，未连接数据库、未创建数据库文件、未执行迁移或任何 SQL，不属于"会初始化数据库的脚本"。

### 2.4 明确未执行

| 操作 | 状态 |
| --- | --- |
| 连接 / 读取 / 操作生产数据库（含副本） | 未执行 |
| 任何数据库迁移、pytest、临时库构造 | 未执行 |
| 实际执行 `backup_db.py` / `restore_db.py`（含 `--dry-run`） | 未执行 |
| 服务启动 / 重启 / `.ps1` 启动脚本 | 未执行 |
| Git 任何命令 | 未执行 |
| 业务代码 / 配置 / 数据库修改、文件删除移动覆盖 | 未执行 |

---

## 3. P0-01 发现复核结果

### 3.1 确认成立（维持原判）

| P0-01 项 | 复核结论 |
| --- | --- |
| E1–E6 六个自动迁移入口（`main.py:41`、`init_db.py:18`、`start.ps1:40/56`、`start_lan_test.ps1:756`、`export_memories.py:53`、`import_initial_memories.py:43-46`） | **确认**，调用点逐行可复现 `[源码P0-02]` |
| R-01 v5 库启动即升级 v6 | **确认** `[源码P0-02]`；v5 仍是 `[基线]`，未验证 |
| R-02 导出脚本先升级再导出 | **确认** `[源码P0-02]` |
| R-03 `--dry-run` 仍迁移 + 两次索引重建，`:59` 输出与事实不符 | **确认** `[源码P0-02]` |
| R-05 自动 DROP 8 张表 + `DELETE version=6` | **确认**，且第 6 章会指出触发条件比 P0-01 描述的更宽 |
| R-06 无自动回滚、迁移链不调用 `backup.py` | **确认** `[源码P0-02]` |
| R-08 无版本上界保护；App 侧 `migrate.ts:73-78` 有 `VERSION_TOO_NEW` | **确认** `[源码P0-02]` |
| R-09 `current_version()` → `_ensure_migrations_table()` 含 DDL；`/health` 无 token | **确认** `[源码P0-02]` |
| R-10 启动期 `rebuild_search_index()` 会 `UPDATE memory_records`，异常被吞 | **确认** `[源码P0-02]` |
| R-11 WAL 914672 B，禁止复制主文件 | **确认并加强**，见第 5 章 `[文档 D-2]` 逐字依据 |
| R-12 `verify_backup()` 只校验 5 张 v1 表 | **确认**，并补充更多遗漏（第 5 章） |
| R-13 CWD 误指导致空库全量迁移 | **确认** `[源码P0-02]` |
| R-16 `_column_already_present()` 只查列名 | **确认** `[源码P0-02]` |
| 现有 305 个测试测不到"启动自动迁移被阻断"（`conftest.py:48` 先初始化） | **确认** `[源码P0-02]` |

### 3.2 必须更正的技术误判

| # | P0-01 原文 | 更正 | 依据 |
| --- | --- | --- | --- |
| **C-1** | 「v6 全部 **48 条 DDL**（`ALTER TABLE × 12`、索引 × 10、`CREATE TABLE × 8`）」（第 6 节第 2 行、R-01） | **实际为 29 条 statements**：`ALTER TABLE ADD COLUMN` **11** 条、`CREATE [UNIQUE] INDEX IF NOT EXISTS` **10** 条、`CREATE TABLE IF NOT EXISTS` **8** 张；合计 29。v6 无 `fts5_statements` | `[源码P0-02]` `migrations.py:337-484` 逐条清点：337(1) + 338(1) + 345–354(10) + 355(1) + 359/369/371(3) + 375/388/391(3) + 395/418/422/423(4) + 426/451(2) + 452/465/472/478(4) = 29 |
| **C-2** | 「`check_only()` 纯 SELECT / `sqlite_master` 查询，零写」「启动 = 零结构写」 | **混淆了 A/B/C 三级只读**。P0-01 的 `check_only(manager)` 复用 `DatabaseManager` → 必然触发 `connection.py:19-28` 的全局 connect 事件（`PRAGMA journal_mode=WAL`）与 `:36` 的 `mkdir()`；`main.py:50` 的索引重建仍是数据写。其验收口径只覆盖 **A 级**，连 **B 级** 都未达到 | 第 4 章 `[源码P0-02]` + `[文档 D-1/D-2/D-4]` |
| **C-3** | P0-7「在临时副本上执行迁移并验证，成功后**再原子替换**」 | **必须否定**。替换主库而不处理 `-wal`/`-shm`，残留 WAL 会被新库读取 → 数据损坏；Windows 上文件被占用时 `os.replace` 会失败；与任务书"三件套视为整体"直接冲突 | `[文档 D-2]`："The WAL file is part of the persistent state of the database... If a database file is separated from its WAL file, then transactions that were previously committed to the database might be lost, or the database file might become corrupted." |
| **C-4** | P0-6「独立 `migration_audit` **表**」 | 与"零结构写"自相矛盾：在待迁移库里新建审计表本身就是 DDL。第一阶段应改为**仅追加的本地日志文件** | `[源码P0-02]` + 架构分析 |
| **C-5** | 9.1 第 2 点「`current_version()` 内删除 `_ensure_migrations_table`；表不存在时返回 0」 | **实现缺一步**。`:593-595` 的 `SELECT MAX(version) FROM schema_migrations` 在表不存在时会抛 `OperationalError: no such table`，不能"直接返回 0"。必须先 `SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'`，存在才 SELECT | `[源码P0-02]` `migrations.py:590-596`、`:530-534` |
| **C-6** | T-03「空库启动 … `jme.db` 不被写入」 | 只要发生连接，当前 `create_engine("sqlite+pysqlite:///<path>")`（无 `mode=ro`）就会创建库文件。除非改用只读 URI，否则该断言必然失败。P0-01 自己标了 `[推演]`，应改写为明确前置条件 | `[源码P0-02]` `connection.py:37-42` + `[文档 D-1]` |
| **C-7** | 8.1 P0-8 与 14 节建议 `restore_db.py --dry-run` 为「真只读」「校验」 | **对生产库确实零写**，但不是文件系统级零写：`:42` 的 `load_settings()` → `config.py:133-151` 的 `_load_token()` 在 token 缺失时会**写 `.jme_token`**；`backup.py:42` 的 `verify_backup()` 以**可读写**方式 `sqlite3.connect()` 打开备份文件 | `[源码P0-02]` `restore_db.py:42-47`、`backup.py:42`、`config.py:133-151` |
| **C-8** | 第 9.3 节不变量把"零写"整体定义为「`CREATE/ALTER/DROP/INSERT/UPDATE/DELETE` 次数 = 0」 | 该定义等价于 **A 级**，不能支撑"零结构写入"这一表述在 WAL 场景下的完整含义；`PRAGMA journal_mode=WAL`、checkpoint、WAL/SHM 文件变更均不在该计数内 | 第 4 章 |

### 3.3 P0-02 新发现（P0-01 遗漏）

| # | 发现 | 等级 | 依据 |
| --- | --- | --- | --- |
| **N-1** | `connection.py:19` 是 `@event.listens_for(Engine, "connect")` —— **监听 Engine 类全局**，不是实例。任何新建的只读 Engine 也会被注入 `PRAGMA journal_mode=WAL`。因此"另建一个只读 Engine"若不先改这个监听器，会在只读连接上执行持久化 journal 设置 | **P0** | `[源码P0-02]` `connection.py:19-28` + `[文档 D-4]` |
| **N-2** | `PRAGMA journal_mode=WAL` 是**持久化**设置，不是连接级设置（`foreign_keys=ON` 与 `busy_timeout` 才是连接级）。对已处于 WAL 的库重复设置可能 no-op，但官方文档未承诺其零写 | **P0** | `[文档 D-2]`："Unlike the other journaling modes, PRAGMA journal_mode=WAL is persistent."；`[文档 D-4]` 同句 |
| **N-3** | `backup.py:78` 的 `create_backup()` 用 `sqlite3.connect(str(db_path))` 以**默认可读写**方式打开生产库（未用 `mode=ro`）。按 `[文档 D-2]`，最后一个连接正常关闭时 SQLite 会自动 checkpoint 并删除 `-wal`/`-shm`。**备份动作本身可能改变生产库三件套** | **P0** | `[源码P0-02]` `backup.py:78-81,98-100` + `[文档 D-2]` §4 `[未验证：本机未实测该 checkpoint 是否发生]` |
| **N-4** | `_v6_partial_objects()`（`:570-581`）只判断"任一 v6 对象名存在"，**不区分部分迁移与完整 v6**。若一个**完整 v6 库**因任何原因缺 `version=6` 记录（人工 DELETE、备份恢复、写标记失败），`apply_pending()` 会执行全量 `DROP`，把 8 张表连同数据全部删掉 | **P0** | `[源码P0-02]` `:608-615`、`:666-667` |
| **N-5** | `rollback_v6()`（`:656-672`）是**公共方法、无审批、无备份检查**，直接执行 `MIGRATION_V6_ROLLBACK_SQL` 全量 DROP + `DELETE system_settings`。P0-01 最小修改清单（第 10 节）**没有纳管它** | **P0** | `[源码P0-02]` |
| **N-6** | `MigrationRunner.initialize()`（`:674-676`）与 `initialize_database()`（`:679-681`）是公共旁路；`tests/conftest.py:48` 直接调用。只给 `apply_pending()` 加审批参数而不处理这两个包装函数与测试夹具，仍可绕过或导致全量测试失败 | **P1** | `[源码P0-02]` |
| **N-7** | `MIGRATION_V6_ROLLBACK_SQL`（`:493-513`）**不含任何 `DROP COLUMN`**。本机 SQLite 3.50.4 支持 `DROP COLUMN`（3.35+），但回滚脚本未用，因此 11 条 `ALTER TABLE ADD COLUMN` 加的列在 rollback 后永久残留在 `memory_records` / `memory_candidates` 上 | **P1** | `[源码P0-02]` + `[实测P0-02]` sqlite3 3.50.4 |
| **N-8** | `INSERT INTO schema_migrations` 在**每个 migration 循环内**（`:623-633`）写入，不是整批最后；模块 docstring `:4-7` 的 "which is why the version marker is written last" 易被误读为整批原子标记。配合 DDL autocommit（第 6 章），会出现"结构已改、版本标记未写"的组合 | **P1** | `[源码P0-02]` `migrations.py:3-7`、`:623-653` |
| **N-9** | `create_backup()` 无防呆：`db_path == dest_path` 时会备份到自身；`dest_path` 已存在时会被静默覆盖（`sqlite3.connect` 不会拒绝） | **P1** | `[源码P0-02]` `backup.py:72-100` |
| **N-10** | `verify_backup()` 遗漏：`PRAGMA foreign_key_check`、`schema_migrations` 版本集合连续性、v6 对象是否部分存在、备份新鲜度/时间戳、备份文件哈希、`counts` 只统计 5 张表、不校验期望 schema 版本 | **P1** | `[源码P0-02]` `backup.py:13-19,38-69` |
| **N-11** | `restore_backup()` → `_remove_stale_wal()`（`:109-125`）会 `unlink()` **删除 `-wal`/`-shm`**；`:160` 在 force 路径调用。若有其他进程仍持有 WAL，删除会造成数据丢失 | **P1** | `[源码P0-02]` + `[文档 D-2]` |
| **N-12** | WAL 模式库在最后一个连接关闭时可能自动 checkpoint 并删除 `-wal`/`-shm`，因此"只读连接 + 正常关闭"仍可能改变三件套 | **P1** | `[文档 D-2]` §4 逐字："Usually, the WAL file is deleted automatically when the last connection to the database closes." `[未验证：本机未实测]` |
| **N-13** | `immutable=1` 不能用于本生产库。`[文档 D-3]` 逐字："SQLite always opens immutable database files read-only and it skips all file locking and change detection... If this query parameter asserts that a database file is immutable and that file changes anyhow, then SQLite might return incorrect query results and/or SQLITE_CORRUPT errors." 在 914672 B 未 checkpoint WAL 存在时启用会读到不含 WAL 提交内容的快照 | **P0** | `[文档 D-3]` + `[文档 D-2]` §5 + `[实测]` WAL 大小 |
| **N-14** | `PRAGMA query_only=ON` **不是真只读**。`[文档 D-4]` 逐字："However, the database is not truly read-only. You can still run a checkpoint or a COMMIT and the return value of the sqlite3_db_readonly() routine is not affected." 文档明确列出的被阻止动作只有 `CREATE, DELETE, DROP, INSERT, UPDATE`，**未列 `ALTER`** | **P1** | `[文档 D-4]` |
| **N-15** | 本机实测 Python **3.13.14** / SQLite **3.50.4** / SQLAlchemy **2.1.8**。Python 3.13 仍使用 pysqlite legacy 事务模式（官方称 3.16 才移除），当前代码未采用 `isolation_level=None` + `BEGIN` 或 `autocommit=False` 配方 → 第 6 章结论直接适用 | **P0** | `[实测P0-02]` + `[文档 D-1]` + `[源码P0-02]` `connection.py:37-42` |
| **N-16** | P0-01 第 10 节列 16 个修改文件（含 4 个新增模块、`requirements.txt`、TS 侧），对第一阶段是过度设计；新 token/指纹/审计表会引入新的失败面与可用性风险 | **P1** | 第 7 章 |

---

## 4. SQLite 只读边界分析

### 4.1 三级定义（必须分开，不能混用）

| 级别 | 定义 | 被禁止的动作 | 验收判据 |
| --- | --- | --- | --- |
| **A. 不执行 DDL** | 不发出 `CREATE` / `ALTER` / `DROP` / `CREATE VIRTUAL TABLE` / `CREATE TRIGGER` / `VACUUM` / `PRAGMA journal_mode=<change>` | 结构变更语句 | `SELECT name,type,sql FROM sqlite_master` 前后快照全等 |
| **B. 不改变数据库内容** | A + 不含任何 `INSERT/UPDATE/DELETE`、不含 `search_text` 回填、不含 FTS `rebuild`、不含 checkpoint 造成的页内容变化 | 数据变更与页内容变化 | A 判据 + `PRAGMA data_version` 不变 + 关键表 `COUNT(*)`/内容校验和不变 + `PRAGMA integrity_check=ok` + 主库 SHA-256 不变 |
| **C. 不创建或修改任何数据库文件** | B + `jme.db`、`jme.db-wal`、`jme.db-shm`、`jme.db-journal` 及所在目录的**字节、大小、mtime、目录项**全部不变，且不被删除/替换 | 任何文件系统层面的变化 | B 判据 + 三件套 SHA-256 / size / mtime 前后全等 + 目录清单不变 |

**包含关系：C ⊃ B ⊃ A。** P0-01 用"零写 / 零结构写"一个词覆盖了三者，是本次复核发现的口径问题。`[源码P0-02]` + 架构定义。

### 4.2 现状逐项复核

| 检查点 | 现状 | 对 A/B/C 的影响 |
| --- | --- | --- |
| `create_engine` 创建时机 | `connection.py:37-42`：`create_engine(settings.database_url, ...)` 是 lazy，构造时不连接 | 构造本身不写 `[源码P0-02]` |
| 数据库 URL | `config.py:183` = `f"sqlite+pysqlite:///{db_path.as_posix()}"`，**无 `uri=true`、无 `mode=ro`** | 首次 connect 在文件不存在时会**创建数据库文件** → 破坏 C；也破坏 B（空库） `[源码P0-02]` |
| `data_dir.mkdir()` | `connection.py:36`，无条件 `parents=True, exist_ok=True` | 目录项写副作用 → 严格 C 级下不成立 `[源码P0-02]` |
| `_load_token()` | `config.py:133-151`，token 文件缺失时 `write_text()` + `os.chmod()` | 非数据库文件写副作用；实测两处 `.jme_token` 均存在，通常不触发 `[源码P0-02]` + `[实测]` |
| **全局 connect 监听** | `connection.py:19` `@event.listens_for(Engine, "connect")` 挂载在 **Engine 类**上，任何 Engine 的首次连接都会执行 `:24-26` | 只读 Engine 也被污染（N-1） `[源码P0-02]` |
| `PRAGMA foreign_keys=ON` | 连接级、非持久化 | 不写数据库文件；`[文档 D-1]` 明确"must be emitted on all connections" `[文档]` |
| `PRAGMA journal_mode=WAL` | **持久化**设置（`[文档 D-2/D-4]` 逐字："PRAGMA journal_mode=WAL is persistent"）。对已是 WAL 的库重复设置是否完全零写，官方文档未承诺 | 破坏 B/C 的潜在风险；本机**未实测** `[文档]` + `[未验证]` |
| `PRAGMA busy_timeout=5000` | 连接级 | 不写文件 `[源码P0-02]` |
| SQLAlchemy Session | `connection.py:50-59`：`session.commit()` 无条件执行；异常 `rollback()`；`with` 退出 `close()`。纯 SELECT 时通常无 DBAPI 写，但连接关闭在 WAL 库上可能触发 checkpoint（N-12） | 不满足 C 的保证 `[源码P0-02]` + `[文档 D-2]` + `[未验证]` |
| `sqlite_master` 是否够用 | 足以判断表/索引/触发器/列（`PRAGMA table_info`）是否存在，也足以判断 `schema_migrations` 表是否存在 | **不足以**证明内容一致：① 版本标记行可能被篡改；② 不反映 WAL 中未 checkpoint 的页；③ `immutable=1` 下会忽略 WAL；④ 不能替代 `foreign_key_check` / `integrity_check` `[源码P0-02]` + `[文档 D-2/D-3]` |
| WAL / SHM 是否变化 | `[实测]` 三件套都存在（`-shm` 32768 B、`-wal` 914672 B）。`[文档 D-2]` 逐字："It is not possible to open read-only WAL databases. The opening process must have write privileges for the `-shm` wal-index shared memory file... or else write access on the directory"；3.22.0 起放宽为"`-shm` 和 `-wal` 已存在且可读 / 目录可写可创建 / immutable" | 本机 SQLite 3.50.4 满足放宽条件，但仍不能保证 `-shm` 字节不变 → **C 级无法由代码保证** `[文档]` + `[实测P0-02]` + `[未验证]` |

### 4.3 明确结论

1. **A 级可实现**：删除全部 DDL 调用即可。
2. **B 级可实现**：A + 删除启动期 `rebuild_search_index()` + 删除 `session.commit()` 路径中的写 + 独立只读连接（`mode=ro`）+ 全局 pragma 监听改实例级。
3. **C 级在"必须用 SQLite 打开生产库读取真实版本"的前提下不可保证**：WAL 库只读打开需要访问 `-shm`，且最后一个连接关闭可能 checkpoint（N-12）。`query_only=ON` 不是真只读（N-14），`immutable=1` 会忽略 WAL 且有 CORRUPT 风险（N-13）——两者都不能作为 C 级保证。
4. 因此第一阶段的诚实验收目标应定为 **A + B**；C 级要么通过"启动流程完全不打开生产库"实现，要么降级为"不创建/删除/替换任何数据库文件、不修改主库与 WAL 内容，允许 `-shm` 共享内存的正常访问"，并在报告中明示该边界。

### 4.4 实现真正只读检查的技术方案

**（a）独立只读连接，不复用 `DatabaseManager`**（避免 N-1 的全局 pragma 污染）

```
# SQLAlchemy 2.0 官方写法，[文档 D-1] 逐字：
#   create_engine("sqlite:///file:path/to/database?mode=ro&uri=true")
#   "The 'uri=true' parameter must appear in the query string of the URL."
# Windows 路径：反斜杠转正斜杠，? 与 # 需 %HH 编码，绝对路径写作 /D:/...
ro_url = "sqlite+pysqlite:///file:/D:/JarvisAI/jme/data/jme.db?mode=ro&uri=true"
ro_engine = create_engine(ro_url, connect_args={"check_same_thread": False})
```

配套**必须**做的三件事：

1. 把 `connection.py:19` 的 `@event.listens_for(Engine, "connect")` 改为**实例级监听**（`@event.listens_for(engine, "connect")`），并让 pragma 注入只对可写 Engine 生效；否则只读连接上会执行 `PRAGMA journal_mode=WAL`。
2. 在只读连接上追加 `PRAGMA query_only=ON` 作为第二道保险，但**只当作防御，不当作 C 级依据**（N-14）。
3. `mode=ro` 在文件不存在时直接报错 → 正好满足"空库不得被自动创建"。

**（b）版本检查的纯读步骤**

```
SELECT name, type, sql FROM sqlite_master            -- 判断 schema_migrations 是否存在
-- 若存在：
SELECT version, name, applied_at FROM schema_migrations ORDER BY version
SELECT name FROM sqlite_master WHERE name IN (<_V6_OBJECT_NAMES>)   -- 部分/完整 v6 对象
PRAGMA table_info(memory_records) / table_info(memory_candidates)   -- 11 条 ALTER 列残留
-- 严禁：_ensure_migrations_table() / 任何 INSERT / rebuild_search_index()
```

**（c）若必须达到严格 C 级：启动流程不打开生产库**

由运维先用 Online Backup API 生成一致性副本（第 5 章命令），在**副本**上执行上述只读检查，把结果写成 `data/schema_state.json`（版本集合、对象清单、副本 SHA-256、生成时间）。启动流程只读这个 JSON 并与 `MIGRATIONS` 比对，不打开生产库；DB 连接延迟到首次 API 请求。代价：状态文件可能过期，需带时间戳与 fail-closed 过期策略。

**（d）明确禁止**

- `immutable=1`（忽略 WAL，N-13）
- 直接复制 `jme.db` 主文件（`[文档 D-2]`：WAL 与主库分离会丢已提交事务或损坏）
- 对生产库执行 `PRAGMA wal_checkpoint(...)` / `VACUUM` / `VACUUM INTO`
- 删除 `-wal` / `-shm`

---

## 5. 备份安全性分析

### 5.1 `backup_db.py` 完整调用链（`[源码P0-02]`）

```
backup_db.main()                                  backup_db.py:23
 ├─ load_settings()                             :33 -> config.py:154
 │   ├─ _resolve_data_dir()                     config.py:126-130（用 Path.cwd() 解析相对路径）
 │   └─ _load_token()                           config.py:133-151（token 缺失时写 .jme_token）
 ├─ configure_logging()                         :34
 ├─ 计算 destination                            :36-40
 └─ create_backup(settings.database_path, destination)   :42 -> backup.py:72
     ├─ if not db_path.exists(): raise          backup.py:74-75
     ├─ dest_path.parent.mkdir(...)             :76            （目录写）
     ├─ source = sqlite3.connect(str(db_path)) :78            （默认可读写打开生产库）
     ├─ target = sqlite3.connect(str(dest_path)) :79          （目标已存在则打开并覆盖）
     ├─ source.backup(target)                  :81            （Online Backup API，pages=-1 单步）
     ├─ PRAGMA integrity_check / 表检查 / counts / MAX(version)  :82-96
     ├─ target.commit()                        :97
     └─ close() both                           :98-100
```

### 5.2 逐项回答

| 问题 | 结论 |
| --- | --- |
| 备份过程是否调用 `initialize_database()` | **否**。全链无 `migrations` 导入，无 `MigrationRunner` `[源码P0-02]` |
| 备份过程是否执行索引重建 | **否**。无 `rebuild_search_index` / FTS rebuild 调用 `[源码P0-02]` |
| Online Backup API 使用方式 | `sqlite3.Connection.backup(target)`，`pages` 用默认 `-1`。`[文档 D-6]` 逐字："If equal to or less than 0, the entire database is copied in a single step." `[文档 D-5]` 逐字："The effect of completing the backup call sequence is to make the destination a bit-wise identical copy of the source database as it was when the copying commenced. (The destination becomes a 'snapshot.')" |
| WAL 数据能否完整包含 | **能包含已提交的逻辑内容**：backup API 复制的是数据库的逻辑内容快照，不是主文件字节；`[文档 D-5]` 逐字："the backup database contains a consistent and up-to-date snapshot of the original"。官方文档**没有逐字提到 `-wal` 文件名**，此处为 `[文档]` + `[未验证]` 的架构结论，本机未做副本实验 |
| 并发写时的行为 | `[文档 D-5]` 逐字："If another thread or process writes to the source database while this function is sleeping, then SQLite detects this and usually restarts the backup process... If the backup process is restarted frequently enough it may never run to completion"。`backup_db.py` 用 `pages=-1` 单步复制，持有源读锁时间短，但仍应停服 |
| `verify_backup()` 遗漏 | `REQUIRED_TABLES` 仅 5 张 v1 表（`backup.py:13-19`）；`counts` 只统计这 5 张（`:51-54`）；不校验期望 schema 版本、版本集合连续性、v6 对象是否部分存在、`PRAGMA foreign_key_check`、备份新鲜度/时间戳、备份文件哈希；`sqlite3.connect(str(path))` 以**可读写**方式打开备份文件（`:42`） `[源码P0-02]` |
| `restore_db.py --dry-run` 是否真只读 | **对生产库零写**：`:47` `verify_backup()` + `:50-52` 直接 return，不进 `restore_backup()`。**但非文件系统级零写**：`:42` `load_settings()` 可能生成 `.jme_token`；`verify_backup()` 以可读写方式打开备份文件；不删除 `-wal`/`-shm`（那是 `restore_backup()` 的 `:160`） `[源码P0-02]` |
| 备份动作本身对生产库的副作用 | **N-3**：`:78` 以默认可读写方式打开生产库；`[文档 D-2]` §4 说明最后一个连接正常关闭时 SQLite 会 checkpoint 并删除 `-wal`/`-shm`。因此备份可能改变三件套（主库字节、WAL/SHM 存在性）。**本机未实测该 checkpoint 是否发生** `[文档]` + `[源码P0-02]` + `[未验证]` |
| 防呆 | **N-9**：无 `db_path == dest_path` 检查、无目标已存在确认 `[源码P0-02]` |

### 5.3 未来可安全执行的备份命令（**本次未执行**）

```
cd /d D:\JarvisAI\jme
set JME_DATA_DIR=D:\JarvisAI\jme\data
.venv\Scripts\python.exe scripts\backup_db.py -o D:\JarvisAI\jme-backups\jme-v5-20261112-1100.db
```

**执行前置条件（必须全部满足，缺一不可）**

1. JME 服务与任何持有 `jme.db` 的进程**已全部停止**；`[文档 D-5]` 说明并发写会导致 backup 反复重启甚至不收敛。
2. 显式设置 `JME_DATA_DIR` 为**绝对路径** `D:\JarvisAI\jme\data`。`config.py:126-130` 用 `Path.cwd()` 解析相对路径，CWD 错会指向 `D:\JarvisAI\data`（实测该目录只有 `.jme_token`，无 `jme.db`）→ 备份报错或建空库。
3. 目标文件 `D:\JarvisAI\jme-backups\jme-v5-20261112-1100.db` **确认不存在**；`create_backup()` 会静默覆盖已存在的目标。
4. 目标路径与源路径**不同**、位于可写目录且磁盘空间充足（主库 245760 B + WAL 914672 B 起）。
5. 确认 `jme\data\.jme_token` 已存在（实测存在），避免 `load_settings()` 生成新 token。
6. 明确接受 N-3：该脚本以可读写方式打开生产库，可能触发 checkpoint 并改变 `-wal`/`-shm`。若要求"备份过程也不触碰三件套"，必须先把 `backup.py:78` 改为 `sqlite3.connect("file:...?mode=ro", uri=True)` 的只读源连接（属于后续改动，非本次）。
7. 备份完成后用 `restore_db.py <备份> --dry-run` 校验，并**核对输出里的 `schema_version`**；但 `[基线]` v5 仍需通过副本的 `SELECT version,name,applied_at FROM schema_migrations` 独立验证，`verify_backup()` 的输出不足以替代。
8. 记录备份路径与 SHA-256 作为迁移审批凭据之一。

**禁止**：`copy jme.db ...`、`robocopy` 主库文件、`immutable=1`、对主库 `wal_checkpoint`、手工删除 `-wal`/`-shm`。

### 5.4 恢复路径的额外约束（P0-01 未强调）

`restore_backup()`（`backup.py:128-175`）在 `force=True` 时：

- 先用 `create_backup(db_path, safety_path)` 做 safety copy（`:143-155`，Online Backup API，含 WAL 逻辑内容）——这一步是可逆性保障，**不得省去**；
- `_remove_stale_wal()`（`:109-125`）会 `unlink()` 删除 `-wal` / `-shm`（`:160`）——**必须有停服前提**；
- 若 side file 被其他进程持有，`except OSError: continue`（`:123-124`）会静默跳过，随后 `sqlite3.connect(db_path)` 可能读到残留 WAL → 风险。

因此恢复命令序列之前，必须确认无进程持有库文件。

---

## 6. 事务与部分迁移分析

> **本章限定**：未执行任何迁移实验、未连接任何数据库。结论为 `[文档]` + `[源码P0-02]` 的架构分析；凡涉及本机实际行为的判断一律标 `[未验证]`。

### 6.1 当前事务能否保证整个 v6 迁移原子性？

**不能。** 依据链：

1. `[实测P0-02]` 本机 Python **3.13.14** / SQLite **3.50.4** / SQLAlchemy **2.1.8**。
2. `[文档 D-1]` 逐字："The `sqlite3` driver ... **does not 'begin' a transaction automatically** as dictated by PEP 249 **except in the case of DML statements**, e.g. INSERT, UPDATE, and DELETE"；以及 "**Incorrect support for transactional DDL** - statements like CREATE TABLE, ALTER TABLE, CREATE INDEX etc. **will not automatically BEGIN a transaction** if one were not started already, leading to the changes by each statement being **'autocommitted' immediately** unless BEGIN were otherwise emitted first."
3. `[文档 D-1]` 给出的修复配方是 `connect` 事件设置 `dbapi_connection.isolation_level = None` + `begin` 事件 `conn.exec_driver_sql("BEGIN")`，或 Python 3.12+ 的 `connect_args={"autocommit": False}`。
4. `[源码P0-02]` `connection.py:37-42` 的 `connect_args` 只有 `check_same_thread=False`，**未设置 `autocommit=False`、未设置 `isolation_level=None`、未注册 `begin` 事件**；`_set_sqlite_pragmas` 只发三个 PRAGMA。
5. `[源码P0-02]` `connection.py:50-59` 的 `session.commit()` / `rollback()` 是 SQLAlchemy Session 层的逻辑事务，无法覆盖 DBAPI 层已 autocommit 的 DDL。
6. `[源码P0-02]` `migrations.py:543-547` 的注释自认："A failed v6 migration can leave a column behind **even after the transaction rolls back on some drivers**"；`:608-615` 的自动恢复分支正是为此存在。
7. `[源码P0-02]` 模块 docstring `:3-7` 声称"ALL pending migrations in one `apply_pending()` call share ONE session/transaction: a failure rolls back the entire batch" —— **该声称在当前驱动配置下不成立**。

**推论 `[未验证]`**：v6 的 29 条 DDL 逐条 autocommit；`INSERT INTO schema_migrations`（`:623-633`）与 `INSERT INTO system_settings`（`:634-642`, `:644-653`）是 DML，按 legacy 行为会隐式 BEGIN 并可能留在 Session 事务中，因此失败时可被 rollback → 出现"结构已落地、版本标记未写"的组合，正好触发 `_v6_partial_objects()`。这一具体交互**未在本机实验验证**。

补充：`[文档 D-1]` 基于 SQLAlchemy 2.0 文档；本机为 **2.1.8**，版本差异未实测，结论以 `[文档]` + `[未验证]` 限定。

### 6.2 哪些 DDL 可能在失败后留下残留

`[源码P0-02]` `migrations.py:337-484`，共 **29 条**（更正 P0-01 的 48 条误计）：

| 类别 | 条数 | 具体对象 | 残留后能否由 `MIGRATION_V6_ROLLBACK_SQL` 清除 |
| --- | --- | --- | --- |
| `ALTER TABLE ADD COLUMN` | **11** | `memory_records.source_candidate_id`；`memory_candidates` 的 `scan_status`、`decision_version`、`content_fingerprint`、`ruleset_version`、`required_grants_json`、`message_id`、`turn_id`、`app_decision_reported`、`server_security_result`、`final_result` | **不能**。回滚元组 `:493-513` 无任何 `DROP COLUMN`（N-7）。本机 SQLite 3.50.4 支持 `DROP COLUMN`，但脚本未用 |
| `CREATE [UNIQUE] INDEX IF NOT EXISTS` | **10** | `uq_memory_records_candidate`、`idx_candidates_scan_status`、`uq_block_events_turn`、`idx_block_events_message`、`uq_extraction_events_turn`、`idx_extraction_events_conversation`、`uq_approval_success`、`idx_approval_unknown`、`idx_approval_idem`、`idx_grants_candidate` | 能（`:494-503` 逐条 DROP）。但 `uq_memory_records_candidate` / `uq_approval_success` 是**部分唯一索引**，历史数据违反唯一性时创建会失败 → 前序 DDL 已落地 |
| `CREATE TABLE IF NOT EXISTS` | **8** | `block_events`、`extraction_events`、`approval_events`、`grants`、`device_registry`、`pairing_codes`、`memory_rejections`、`secret_key_versions` | 能（`:504-511` 逐条 DROP），但 **DROP 会删除表内全部数据** |
| `INSERT` / `UPDATE` (DML) | 3 组 | `schema_migrations`、`system_settings('jme.fts5_enabled')`、`system_settings('jme.schema_version')` | 可能被 rollback，也可能不（`[未验证]`） |

`_column_already_present()`（`:542-554`）在重跑时跳过已存在的列，**只比列名不比定义**（R-16），因此残留列的类型/默认值/NOT NULL 与代码不一致时会被静默接受。

### 6.3 自动 DROP 为什么不安全

`[源码P0-02]` `apply_pending():608-615` → `MIGRATION_V6_ROLLBACK_SQL:493-513`（10 条 `DROP INDEX`、8 条 `DROP TABLE`、1 条 `DELETE FROM schema_migrations WHERE version=6`）。

1. **触发条件过宽（N-4）**：`_v6_partial_objects()` 只做 `SELECT COUNT(*) FROM sqlite_master WHERE name IN (...)> 0`。一个**完整 v6 库**只要缺 `version=6` 标记行，也会被判定为"部分应用"，从而删除 8 张表。标记行缺失的可能来源：人工 DELETE、备份恢复、`INSERT` 被 rollback（第 6.1 节推论）、`rollback_v6()` 已执行过一次。
2. **删除的是账本数据，不只是结构**：`approval_events`（审批账本）、`block_events` / `extraction_events`（安全事件）、`grants` / `device_registry` / `pairing_codes` / `secret_key_versions`（003-C 设备与密钥生命周期）。注释 `:610-612` 只保证 "Historical memory rows ... never touched"，**未覆盖这些表**。
3. **DROP 自身也可能 autocommit**：按第 6.1 节，`DROP` 是 DDL，在默认 pysqlite 下立即生效；若后续 `CREATE` 失败，`session.rollback()` 无法恢复已 DROP 的表 → **数据永久丢失** `[文档 D-1]` + `[未验证]`。
4. 无用户确认、无备份校验、无审计记录、无失败锁定。
5. `DELETE FROM schema_migrations WHERE version = 6` 抹掉版本证据，使后续无法判断是否曾完整迁移。

**结论：第一阶段必须彻底删除 `:608-615` 分支，改为 `raise PartialMigrationDetected` 并拒绝任何迁移/启动；同时给 `rollback_v6()` 加同样的审批闸门（N-5）。**

### 6.4 不触碰原库的影子副本验证

```
Step 1  停服；确认无进程持有 jme.db / -wal / -shm
Step 2  用 Online Backup API 生成一致性副本（源连接用 file:...?mode=ro，目标为 tmp 路径）
        sqlite3.connect("file:/.../jme.db?mode=ro", uri=True)  ->  Connection.backup(dst)
        依据 [文档 D-5]："destination becomes a 'snapshot'"
        注意 [文档 D-2]：mode=ro 打开 WAL 库要求 -shm/-wal 已存在且可读（本机满足）
Step 3  在【副本】上执行完整 apply_pending() + PRAGMA integrity_check + PRAGMA foreign_key_check
        + 关键表 COUNT(*)/内容校验和对比
Step 4  输出 diff：新增对象、新增列、索引、行数变化、失败点
Step 5  副本验证通过 ≠ 原库迁移成功（锁、并发写、磁盘、驱动版本差异）
        正式迁移仍需：独立备份 -> 显式审批 -> 原库执行 -> 失败即停、禁自动重试 -> 人工按备份恢复
```

**明确禁止**：把验证通过的副本 `os.replace()` 回主库（C-3）；在副本验证流程里保留 `_v6_partial_objects()` 的自动 DROP（会先删副本数据，虽然不伤原库，但会让 diff 失真）。

### 6.5 六个明确回答

| # | 问题 | 答案 |
| --- | --- | --- |
| 1 | 当前事务能否保证整个 v6 迁移原子性 | **不能**（`[文档 D-1]` + `[源码P0-02]` + `[实测P0-02]` 版本；本机行为 `[未验证]`） |
| 2 | 哪些 DDL 可能残留 | 11 条 `ALTER`（**不可回滚**）、10 条索引、8 张表（可 DROP 但丢数据）、版本标记 INSERT 可能未写 |
| 3 | 自动 DROP 为什么不安全 | 触发条件过宽（完整 v6 也触发）、删账本数据、DROP 自身可能 autocommit 无法回滚、无审批/备份/审计 |
| 4 | 如何影子副本验证 | 见 6.4，用 Online Backup API 只读源 → 副本 → 副本上完整预演 → 输出 diff；**不替换原库** |
| 5 | 是否实测 | **否**，全部标 `[未验证]` |
| 6 | 是否需要改驱动事务配置 | 第一阶段**不需要**（目标是阻断，不是修事务）；第二阶段若要支持安全迁移，按 `[文档 D-1]` 采用 `autocommit=False`（Python 3.12+）或 `isolation_level=None` + `BEGIN` 事件，并锁定依赖版本 |

---

## 7. 原方案问题及调整意见

| P0-01 措施 | 可行性 | 问题 / 新风险 | 第一阶段调整 |
| --- | --- | --- | --- |
| 默认禁止自动迁移 | **可行** | 用 `Settings.migration_mode` 开关实现反而增加"被误开"的攻击面；默认禁止只需**删除调用** | 不改 `config.py`，直接删除 `main.py:41` 等调用；`apply_pending()` 加必填审批参数 |
| `CHECK_ONLY` | **可行但口径错误** | 复用 `DatabaseManager` 会触发全局 pragma（N-1）与 `mkdir`（C-2）；`check_only()` 不是 A/B/C 中的任何一档保证 | 用独立 `mode=ro` 连接 + 实例级 pragma 监听；或第一阶段直接"不连库、只比对版本状态文件" |
| `PLAN` | 可行 | plan 指纹依赖 `MIGRATIONS` SQL 文本稳定；任何微调都会使指纹失配，阻断合法迁移（可用性） | 第一阶段**取消指纹**，只做静态打印待执行 SQL 列表 + 对象名 + 影响表 |
| `APPLY` | 可行 | 独立 CLI 是正确方向 | 保留，但简化为 `--apply --confirm`，不用一次性 nonce/token |
| 迁移前备份 | 可行 | 必须补 5.3 的 8 条前置条件；备份脚本本身有 N-3 副作用与 N-9 无防呆 | 作为**人工步骤**（操作清单），不写进自动流程；第一阶段不改 `backup.py` |
| 迁移审批 | **过度设计** | 带外一次性 token + 过期 + nonce 存储引入密钥管理、时钟、状态存储，且不解决"启动不迁移"这个 P0 | 第一阶段用**交互式确认 + 显式命令行参数**即可；token/跨设备审批留到第二阶段 |
| 迁移审计 | **自相矛盾** | 在待迁移库建 `migration_audit` 表本身就是 DDL（C-4）；HMAC 链更是过度设计 | 改为**仅追加的本地日志文件**（时间戳、源/目标版本、结果），零 DDL |
| 迁移失败保护 | **部分不可行** | "在副本执行后原子替换原库"违反 WAL 三件套整体（C-3）；Windows 文件占用下 `os.replace` 会失败 | 第一阶段：失败即抛错 + 禁自动重试 + 保留原库 + 人工按备份恢复。**取消原子替换** |
| 版本上界检查 | **可行且必须** | P0-01 已列 R-08，方向正确 | 纳入第一阶段，与"缺中间版本拒绝""部分对象拒绝"合并为一个纯读校验函数 |
| 部分迁移隔离 | **可行但范围不足** | P0-01 只删 `apply_pending()` 的自动 DROP 分支；`rollback_v6()`（N-5）仍是未受控的结构写入口 | 两个入口一起加闸门；`initialize()` / `initialize_database()` 同步收敛（N-6） |
| 旁路入口收敛 | **可行，是第一阶段主体** | P0-01 清单漏了 `main.py:50` 索引重建（仍是数据写，B 级不满足）、`current_version()` 的实现细节（C-5） | 删除索引重建的启动调用；`current_version()` 先查 `sqlite_master` |
| 新增 4 个模块 + `requirements.txt` + TS 侧 | 过度设计 | 16 个文件的改动面本身就是风险；`start.ps1:34-35` 的 pip 升级属 P2，TS 侧是独立库、不在 JME 启动链 | 第一阶段**0 个新增业务模块**，只新增 1 个测试文件 |

**汇总**：P0-01 的方向（阻断 + 收敛 + 显式 CLI）正确，但存在 1 处量化误判（C-1）、1 处口径混淆（C-2）、1 处不安全方案（C-3）、1 处自相矛盾（C-4）、4 处实现细节缺失（C-5~C-8），以及 16 项遗漏（N-1~N-16）。第一阶段应砍掉 token/指纹/HMAC/跨设备/原子替换/`requirements.txt`/TS 侧，只保留"删除调用 + 纯读校验 + 拒绝 + 阻断 DROP"。

---

## 8. 最小修改文件清单

**目标**：只实现 8 项第一阶段能力，不引入新的认证/审计/替换机制。

### 8.1 必须修改（8 个已有文件）

| # | 文件 | 具体改动 | 对应目标 |
| --- | --- | --- | --- |
| 1 | `jme/app/database/migrations.py` | ① `current_version()` 删 `_ensure_migrations_table()`，改为先查 `sqlite_master` 判断表存在；② 新增纯读 `inspect_schema()`：版本集合、`MAX(version) > 6` 拒绝、缺中间版本拒绝、v6 对象清单、11 条 ALTER 列残留；③ `apply_pending()` 增加**必填**审批参数，无凭据抛 `MigrationNotApproved`；④ **删除 `:608-615` 自动 DROP 分支**，改 `raise PartialMigrationDetected`；⑤ `rollback_v6()` 同样加审批闸门；⑥ `initialize()` / `initialize_database()` 改为显式抛错或转发带审批的调用 | 未授权迁移全部拒绝、自动 DROP 阻断、高版本拒绝、健康检查零 DDL |
| 2 | `jme/app/main.py` | ① 删除 `:41` `initialize_database(manager)`；② 改为调用纯读 `inspect_schema()`，不兼容时抛 `MigrationRequired`，`main()` 以退出码 2 终止；③ **删除 `:49-53` 启动期 `rebuild_search_index()`**（不是"加门控"，是彻底移除，否则 B 级不成立）；④ 把 `connection.py:19` 的全局 pragma 监听改为实例级（可与 #1 同批改，也可放 `connection.py`） | 服务启动不自动迁移、B 级零内容写 |
| 3 | `jme/app/database/connection.py` | `@event.listens_for(Engine, "connect")` → 实例级监听；只读连接路径不注入 `PRAGMA journal_mode=WAL`（N-1/N-2） | 支撑真正的只读检查 |
| 4 | `jme/app/init_db.py` | 删除 `:18` 无条件 `initialize_database()`，改为只读打印 `inspect_schema()` 结果，任何迁移都需显式 CLI | 初始化入口不自动迁移 |
| 5 | `jme/app/services/system_service.py` | `health()` 改走纯读 `inspect_schema()` / `current_version()`（已无 DDL） | 健康检查不产生 DDL |
| 6 | `jme/scripts/export_memories.py` | 删除 `:53-54` 的 `initialize_database()` 与 `rebuild_search_index()` | 导出不自动迁移 |
| 7 | `jme/scripts/import_initial_memories.py` | 删除 `:43-46` 全部迁移与索引重建调用；`--dry-run` 分支不触碰数据库；修正 `:59` 输出 | Dry-run 零写入 |
| 8 | `jme/scripts/start.ps1` | 删除 `:38-41` 显式 `python -m app.init_db`（Windows 双触发之一） | 启动不自动迁移 |

**新增（1 个测试文件）**：`jme/tests/test_startup_safety.py`，覆盖第 10 章 A/B/C 判据与 8 项目标。

**夹具配套**：`jme/tests/conftest.py:48` 必须同步调整（N-6）——否则 `apply_pending()` 加审批后全量测试直接失败。这一处是 #1 的连带改动，不单独计入新模块。

### 8.2 明确**不**修改（第一阶段）

| 文件 | 不改的理由 |
| --- | --- |
| `jme/app/config.py` | 默认禁止靠删除调用实现，不需要开关；加开关反而可被误开。`JME_DATA_DIR` 用命令行显式设置即可 |
| `jme/app/database/backup.py` | 备份命令可作为人工步骤使用，前置条件写进操作清单；N-3/N-9/N-10 列入第二阶段 |
| `jme/scripts/backup_db.py` / `restore_db.py` | 同上，不改 |
| `jme/app/api/routes/health.py` | `system_service.health()` 改完即无 DDL，路由无需改 |
| `jme/app/__main__.py` / `container.py` / `migration_service.py` | 不在 schema 迁移链上 |
| `jme/scripts/start_lan_test.ps1` | 走 `-m app`，`main.py` 改完自动收敛 |
| `jme/requirements.txt` | 驱动版本锁定属第二阶段；先靠第 10 章版本验收发现偏差 |
| `src/services/database/migrate.ts` | App 侧是**独立数据库**，不在 JME 启动链，登记为后续任务 |
| 新建 `migration_gate.py` / `app/migrate.py` / `migrate.ps1` | 第一阶段不需要；纯读校验放进 `migrations.py` 已有模块即可 |

**对比：P0-01 建议 16 个文件（含 4 个新增），P0-02 收敛为 8 改 + 1 新测试 + 1 夹具连带。**

---

## 9. 推荐实施顺序

| Step | 内容 | 前置 / 门禁 |
| --- | --- | --- |
| **0** | **先做一致性备份**：按 5.3 的命令与 8 条前置条件执行 `backup_db.py`，记录备份路径与 SHA-256；再用 `restore_db.py <备份> --dry-run` 校验 | 用户批准"仅备份"这一步；服务已停；目标文件不存在；`JME_DATA_DIR` 显式绝对路径。备份结果**不得**被当作 v5 已验证的证明 |
| **1** | 改 `migrations.py` + `connection.py`：纯读 `inspect_schema()`、审批闸门、删除自动 DROP、`rollback_v6()` 加闸门、pragma 监听改实例级 | 单模块改动，先跑 `tests/test_db.py`、`test_security_fix_b1.py` 相关用例（注意夹具需显式传审批或走测试专用工厂） |
| **2** | 改 `main.py` + `init_db.py` + `system_service.py`：删除启动迁移、删除启动期索引重建、health 走纯读 | 验收"v5 库启动退出码 2、三件套不变" |
| **3** | 改 `export_memories.py` / `import_initial_memories.py` / `start.ps1` | 验收 dry-run 与导出零写 |
| **4** | 同步 `conftest.py` 夹具，新增 `tests/test_startup_safety.py` | 验收第 10 章 A/B/C 判据 |
| **5** | 全量回归 `pytest tests/ -q`，并做只读证据复核：改动前后 `jme.db`/`-wal`/`-shm` 的 size + mtime + SHA-256 对比 | 由**独立 Agent** 验收，不由实施方自验收 |
| **6** | 提交第一阶段 diff + 本报告给用户与 ChatGPT 审批 | **未经批准不得迁移生产库** |
| **7** | （第二阶段，另行审批）显式迁移 CLI、备份防呆、只读源连接、驱动版本锁定、事务性 DDL 配方、App 侧收敛 | 不在本次范围 |

顺序理由：Step 0 在任何代码改动前固化数据；Step 1 是其余改动的地基（所有入口最终都调到 `migrations.py`）；Step 2/3 是删除调用，风险最低；Step 4/5 验证；Step 6 审批。

---

## 10. 测试验收标准

> **本次未执行任何测试。** 以下为修复批准后的判据，全部在 `tmp_path` 临时库或**生产库副本**上进行，禁止连接 `jme/data/jme.db`。

### 10.1 A / B / C 三级判据（必须与第 4 章定义对应）

| 级别 | 判据 | 采集方式 |
| --- | --- | --- |
| **A** | `SELECT name,type,sql FROM sqlite_master` 前后快照**全等**；SQL 事件钩子中 `CREATE/ALTER/DROP/CREATE VIRTUAL TABLE/CREATE TRIGGER/VACUUM` 计数 = 0 | 快照比对 + SQLAlchemy `before_cursor_execute` 钩子 |
| **B** | A 全部满足 + `PRAGMA data_version` 不变 + `memory_records` / `memory_candidates` / `system_settings` / `schema_migrations` 的 `COUNT(*)` 与内容校验和不变 + `PRAGMA integrity_check = ok` + 主库文件 SHA-256 不变 | 同上 + 文件哈希 |
| **C** | B 全部满足 + `jme.db` / `jme.db-wal` / `jme.db-shm` 三者的 SHA-256、size、mtime 前后全等 + 目录清单不变 + 无新文件产生/被删除 | 三文件哈希 + 目录快照 |

**第一阶段承诺 A + B**；C 级按 4.3 的两种口径之一显式声明，不得默认宣称达成。

### 10.2 八项第一阶段目标逐项验收

| # | 目标 | 用例 | 预期 |
| --- | --- | --- | --- |
| 1 | 服务启动不自动迁移 | v5 临时库 + `create_app()` | 抛 `MigrationRequired` 或退出码 2；A/B 判据通过；`MAX(version)` 仍 5 |
| 2 | 初始化入口不自动迁移 | `python -m app.init_db` 等价调用 | 只打印状态；A/B 判据通过 |
| 3 | 导出不自动迁移 | `export_memories.py` + v5 临时库 | 导出成功；版本仍 5；`sqlite_master` 不变 |
| 4 | Dry-run 零写入 | `import_initial_memories.py --dry-run` | 库文件哈希、`sqlite_master`、行数、`.jme_token` 全部不变；输出不再声称"nothing was written"却写库 |
| 5 | 自动 DROP 被彻底阻断 | 预置 `block_events`/`approval_events` 各 1 行 + 缺 `version=6` 标记 | 抛 `PartialMigrationDetected`；两表及数据完整保留；`rollback_v6()` 无凭据亦被拒 |
| 6 | 高版本数据库明确拒绝 | 插入 `version=7` | 抛 `VersionTooNew`；A/B 判据通过 |
| 7 | 健康检查不产生 DDL | 删掉 `schema_migrations` 表后 `GET /health` | 不重建表；`sqlite_master` 快照不变；返回明确降级态而非 500 |
| 8 | 所有未授权迁移请求被拒绝 | 直接调 `apply_pending()` / `initialize()` / `initialize_database()` / `rollback_v6()`，均无凭据 | 全部抛 `MigrationNotApproved`；零 DDL |

### 10.3 补充回归

| 用例 | 预期 |
| --- | --- |
| 缺中间版本记录（删 v3 行） | 拒绝并输出缺失清单，不尝试补齐 |
| 空目录 / 无库文件启动 | 拒绝；`mode=ro` 路径下不创建 `jme.db`（C 级） |
| `jme.db` + 914672 B WAL 的副本上做只读检查 | 读到的版本与副本一致；**不得**使用 `immutable=1` |
| 全局 pragma 监听改造后 | 新建只读 Engine 不执行 `PRAGMA journal_mode=WAL` |
| 全量 `pytest tests/ -q` | 与 003-B1 基线（305 passed）一致，无新增失败 |
| 生产库三件套改动前后哈希对比 | 与 Step 0 记录一致（若备份步骤触发 checkpoint，需单独说明差异来源） |

### 10.4 回归命令（批准后执行，非本次）

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m pytest tests/ -q
.venv\Scripts\python.exe -m pytest tests/test_startup_safety.py -q
```

---

## 11. 尚未确认事项

| # | 事项 | 状态 | 下一条可复现动作（需批准后、在副本上） |
| --- | --- | --- | --- |
| U-01 | 生产库实际 `schema_migrations` 内容与 `MAX(version)`（v5 仅 `[基线]`） | **未确认** | Step 0 备份副本上 `SELECT version,name,applied_at FROM schema_migrations ORDER BY version` |
| U-02 | 8 张 v6 表是否已部分/完整存在、是否已有数据 | **未确认** | 副本上 `SELECT name,type FROM sqlite_master WHERE name IN (...)` + 各表 `COUNT(*)` |
| U-03 | `jme.db-wal` 914672 B 中是否含未 checkpoint 的已提交记忆行 | **未确认**（仅 `[实测]` 文件大小） | 副本上 `PRAGMA integrity_check` + `PRAGMA wal_checkpoint(PASSIVE)`；**禁止在主库执行** |
| U-04 | 本机 pysqlite 在 SQLAlchemy 2.1.8 + Python 3.13.14 下 DDL 是否确实逐条 autocommit（第 6.1 节推论） | **未验证**（`[文档]` 基于 2.0 文档） | 临时库注入必然失败的 DDL，检查 `sqlite_master` 残留；记录 `sqlite3.sqlite_version` 与 `Connection.isolation_level` |
| U-05 | `mode=ro` + `PRAGMA query_only=ON` 打开现有 WAL 三件套时 `-shm` 字节是否变化（C 级边界） | **未验证** | 副本上前后 SHA-256 对比三文件 |
| U-06 | `backup_db.py` 的 `sqlite3.connect(db_path)` 关闭时是否触发 checkpoint 并删除 `-wal`/`-shm`（N-3） | **未验证**（`[文档 D-2]` 支持该可能性） | 副本上执行备份前后对比三文件哈希与存在性 |
| U-07 | 是否存在其他进程/计划任务持有 `jme.db` 或自动重启 JME | **未确认**（未枚举服务与计划任务） | 只读 `Get-ScheduledTask` / `Get-Service` / 句柄检查 |
| U-08 | Git 工作区当前改动清单 | **未确认**（未执行任何 Git 命令） | 只读 `git -C D:\JarvisAI status --short` |
| U-09 | `D:\JarvisAI\data` 与 `jme\data` 两份 `.jme_token` 内容关系 | **未确认**（不读取凭据） | 不读取，仅登记 |
| U-10 | 003-C 预埋 8 张表在生产库中是否已有业务数据（决定 N-4 的实际损失面） | **未确认** | 副本上各表 `COUNT(*)` |
| U-11 | SQLAlchemy 2.1.8 与 2.0 文档在 pysqlite 事务行为上是否有差异 | **未验证** | 查阅 2.1 变更日志 + U-04 实验 |
| U-12 | 用户与 ChatGPT 对第一阶段方案的审批结论 | **待批准** | 本报告提交后进入审批 |

---

## 12. 风险与后续建议

### 12.1 残余风险（第一阶段完成后仍存在）

| 风险 | 等级 | 说明 |
| --- | --- | --- |
| 生产库 WAL 三件套未被独立验证 | **P0** | v5 是 `[基线]`；`jme.db` + 914672 B `-wal` + `-shm` 必须作为整体经 Online Backup API 处理，任何一步都不得只复制主库 |
| 备份脚本以可写方式打开生产库（N-3） | **P0** | Step 0 前需明确接受或先修 `backup.py:78` 为只读源连接 |
| 自动 DROP 的破坏性在阻断生效前仍存在 | **P0** | 在 Step 1 完成前，**任何**启动/导出/`--dry-run`/`rollback_v6()` 都可能触发 |
| 事务性 DDL 未修（第 6 章） | **P1** | 第一阶段只阻断，不修事务；第二阶段正式迁移前必须按 `[文档 D-1]` 采用 `autocommit=False` 或 `isolation_level=None` + `BEGIN` |
| `restore_backup()` 删除 `-wal`/`-shm`（N-11） | **P1** | 恢复前必须停服并确认无进程持有 |
| App 侧 `migrate.ts` 独立自动迁移 | **P1** | 不在 JME 启动链，但同工程同类风险，需单独立项 |
| 依赖无上界 + 每次启动 `pip install`（P0-01 R-15） | **P2** | 可能改变 pysqlite 事务行为；第二阶段锁定版本 |
| `verify_backup()` 校验不完整（N-10） | **P2** | 备份输出不足以证明 v5 与结构完整性 |

### 12.2 后续建议

1. **在 Step 1 完成前继续冻结**：不执行 `start.ps1`、`python -m app`、`python -m app.init_db`、`export_memories.py`、`import_initial_memories.py`（含 `--dry-run`）、`rollback_v6()`、任何会构造 `create_app()` 的测试入口。
2. **备份先行且只用 Online Backup API**：命令与 8 条前置条件见 5.3；**禁止**复制 `jme.db` 主文件、**禁止** `immutable=1`、**禁止**手工删除/移动 `-wal`/`-shm`。
3. **审批分两步**：先批准"第一阶段阻断"（第 8 章 9 个文件），再单独批准"生产库迁移执行"；两者不合并。
4. **独立验收**：修复由实施方完成，第 10 章 A/B/C 与 8 项目标由独立 Agent 验收，不由实施方自验收。
5. **把"零写"表述改成 A/B/C 分级**：后续所有报告、提交说明、验收清单都按第 4 章三级口径描述，避免再次把"不执行 DDL"说成"不改动任何文件"。
6. **第二阶段最小增量**（另行审批）：只读源连接的备份、备份防呆（`db_path != dest_path`、目标已存在拒绝）、`verify_backup()` 补齐 `foreign_key_check` 与版本集合校验、事务性 DDL 配方、依赖版本锁定、显式迁移 CLI 与文件审计日志、影子副本预演（**不替换原库**）、App 侧收敛。
7. **Git 基线**：改动前用只读 `git status --short` 固化快照，避免 P0-02 建议的改动与既有 003-B/003-B1 工作区修改混淆。

---

## 13. 交付声明

- 本任务**只做二次审查**，未实施任何修复。
- 未修改任何业务代码、配置文件、数据库；未执行任何数据库迁移；未启动或重启服务；未执行会初始化数据库的脚本；未对任何数据库执行 SQL；未执行 Git 写操作；未删除、移动或覆盖任何文件。
- 唯一写入为本报告文件（新建；写入前已确认目标不存在）。
- 本机只读查询仅包括：文件/目录元数据、报告目标存在性、`python -c` 导入模块读取 Python / SQLite / SQLAlchemy 版本（未连接数据库）。
- 生产库 v5、Phase 0-A 结论、Git 工作区状态均为 `[基线]`，未独立验证。
- 第 6 章事务结论为 `[文档]` + `[源码P0-02]` 层面的分析，**未做本机迁移实验，全部标 `[未验证]`**，不得作为实测结论引用。
- 最终修改方案等待用户与 ChatGPT 审核批准。
