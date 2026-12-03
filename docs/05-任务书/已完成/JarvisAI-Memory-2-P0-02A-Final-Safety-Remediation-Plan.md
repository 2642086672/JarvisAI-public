# JarvisAI Memory 2.0 · P0-02A 最终安全整改方案收口

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-02A（P0-03 第一阶段实施方案最终收口） |
| 上游输入 | `JarvisAI-Memory-2-P0-01-Startup-Migration-Safety-Audit.md`、`JarvisAI-Memory-2-P0-02-Safety-Remediation-Review.md` |
| 执行模式 | **严格只读审查**；唯一写入为本报告（新建，写入前已确认目标不存在） |
| 执行时间 | 2026-11-12 11:13 GMT+8 起 |
| 工作区 | `D:\JarvisAI` |
| 代码基线 | v6（`MIGRATIONS[-1].version == 6`） |
| 生产库基线 | v5（**任务书给定，未通过副本独立验证**） |
| 修复状态 | **未实施 P0-03、未实施任何代码修改** |

### 证据等级（本报告强制区分，不得混用）

| 标注 | 含义 |
| --- | --- |
| `[源码]` | 逐行读取到的源码事实，含精确行号（本轮或 P0-01/P0-02 已读） |
| `[实测]` | 本机只读命令的真实输出（文件元数据、SHA-256、包版本）。**读取文件 ≠ 连接数据库** |
| `[文档]` | 外部官方文档逐字结论，附 URL。**不是本机实测** |
| `[未验证]` | 架构推论，本机未做任何实验，不得当作实测结论 |
| `[基线]` | 任务书给定，未独立验证 |

### 本机只读实测基线（2026-11-12 11:13，`Get-Item` / `Get-FileHash`，未打开数据库连接）

| 文件 | 大小 B | 最后写入 | SHA-256 |
| --- | --- | --- | --- |
| `jme/data/jme.db` | 245760 | 2026-11-11 11:28:45 | `32D034C6D6F3E5CF182EFD83CA1B85D6514536F379E0AC4E2166E209E12A6D5F` |
| `jme/data/jme.db-shm` | 32768 | 2026-11-11 23:52:10 | `B547A9D97A6CA0AEC293B9E74D11D40DB73ACCD89E3FBECBCFD2747931B20283` |
| `jme/data/jme.db-wal` | 914672 | 2026-11-11 19:14:29 | `F9027B819C2DCCF6B12C5AF6FC1AEAA27CA3A04032B89375E7210AA2871ED154` |

`[实测]` 与 P0-01（10:24）、P0-02（10:48）记录的 size / mtime 完全一致。该哈希组作为**第一阶段零写入验收基线**。

其他 `[实测]`（P0-02）：Python **3.13.14** / SQLite **3.50.4** / SQLAlchemy **2.1.8**。

---

## 1. 任务目标

对 P0-03 第一阶段安全阻断方案做最终收口，解决 5 个问题：

1. 第一阶段能否完全不连接生产数据库
2. 若必须连接，如何避免改变主库 / WAL / SHM
3. 当前备份程序是否可以安全执行
4. 第一阶段如何完全用临时数据库完成开发和测试
5. 最终确认最小修改文件清单与实施顺序

**本任务只做方案审查，不实施 P0-03，不实施任何代码修改。** 最终方案等待用户与 ChatGPT 审核批准。

最高原则：**已有记忆数据是最高优先级资产。未经明确授权，不得自动迁移、自动回滚、自动删除或自动重建已有数据。**

---

## 2. 审查范围

### 2.1 本轮新增复核的源码

| 文件 | 复核点 |
| --- | --- |
| `jme/app/main.py` | `create_app()` 全流程逐项判定是否连接数据库 |
| `jme/app/database/connection.py` | `create_engine` 惰性、connect 事件触发时机、`session()` / `verify_connection()` |
| `jme/app/container.py` | 属性懒加载、`close()` 是否触发连接 |
| `jme/app/api/deps.py` | `get_container()` / `build_token_dependency()` 是否连接 |
| `jme/app/api/errors.py` | 仅 `from sqlalchemy.exc import SQLAlchemyError`（类型引用，不连库） |
| `jme/app/schemas/system.py` | `HealthResponse` 字段契约（`database_connected: bool`、`schema_version: int` 必填） |
| `jme/app/services/system_service.py`、`api/routes/health.py` | health 调用链 |
| `jme/app/database/models.py` | `MemoryRecord.source_candidate_id`（`:100`）、`MemoryCandidate.scan_status`（`:135`）、`decision_version`（`:136`）已映射 **v6 列** |
| `jme/app/config.py` | `load_settings()` / `_load_token()` / `_resolve_data_dir()` |
| `jme/app/database/migrations.py`、`backup.py`、`scripts/backup_db.py`、`restore_db.py` | 备份与迁移链（P0-02 已逐行复核，本轮引用） |
| `jme/tests/conftest.py`、`test_health.py`、`test_db.py` | 测试夹具与契约 |

### 2.2 外部文档（本轮新增 D-7，其余沿用 P0-02）

| # | 来源 | 结论 |
| --- | --- | --- |
| **D-7** | `https://www.sqlite.org/pragma.html#pragma_data_version` | `PRAGMA data_version` 逐字："The 'PRAGMA data_version' value is **unchanged for commits made on the same database connection**."；另逐字引用 `schema_version` 小节 |
| D-1 | `docs.sqlalchemy.org/en/20/dialects/sqlite.html` | pysqlite 事务性 DDL、`mode=ro` URI 写法 |
| D-2 | `www.sqlite.org/wal.html` | WAL 三件套、只读约束、checkpoint、WAL 属于持久状态 |
| D-3 | `www.sqlite.org/uri.html` | `immutable=1`、`mode=ro` |
| D-4 | `www.sqlite.org/pragma.html#pragma_query_only` | `query_only`、`journal_mode=WAL` 持久性 |
| D-5 | `www.sqlite.org/backup.html` | Online Backup API 一致性快照 |
| D-6 | `docs.python.org/3/library/sqlite3.html` | `Connection.backup()` 的 `pages=-1` 单步复制 |

### 2.3 明确未执行

| 操作 | 状态 |
| --- | --- |
| 修改业务代码 / 配置 / 数据库文件 | 未执行 |
| 数据库迁移或回滚 | 未执行 |
| 启动 / 重启 JME 服务 | 未执行 |
| `backup_db.py` / `restore_db.py`（含 `--dry-run`） | 未执行 |
| `python -m app` / `python -m app.init_db` | 未执行 |
| pytest / 任何会初始化数据库的脚本 | 未执行 |
| 对生产数据库执行任何 SQL / 打开数据库连接 | 未执行 |
| Git 写操作、删除 / 移动 / 覆盖已有文件 | 未执行 |

`Get-FileHash` 读取文件字节做哈希，**不打开 SQLite 连接、不执行 SQL、不修改文件**，属于允许的只读元数据操作。

---

## 3. 生产数据库隔离结论

### 3.1 `create_app()` 逐项连接判定（`[源码]`）

| 步骤 | 位置 | 是否连接数据库 | 说明 |
| --- | --- | --- | --- |
| `load_settings()` | `main.py:37` | **否** | 只读环境变量；但 `_load_token()`（`config.py:133-151`）在 token 缺失时会写 `.jme_token`；`_resolve_data_dir()` 用 `Path.cwd()` |
| `configure_logging()` | `main.py:38` | **否** | 仅日志配置 |
| `DatabaseManager(settings)` | `main.py:40` → `connection.py:34-42` | **否** | `data_dir.mkdir()` + `create_engine()`。`create_engine` 是**惰性**的，构造时不建立连接；`@event.listens_for(Engine,"connect")` 只在首次实际 connect 时触发 |
| `initialize_database(manager)` | `main.py:41` | **是** | 当前无条件调用，打开 session → DDL |
| `rebuild_search_index(manager)` | `main.py:49-53` | **是** | 打开 session → `UPDATE memory_records` + FTS rebuild；异常被吞 |
| `Container(...)` | `main.py:55-60` | **否** | 全部业务对象是 `@property` 懒加载；构造不触发 |
| `lifespan` yield 前 | `main.py:62-65` | **否** | 仅 `yield`；退出时 `container.close()`（`_vector_store is None` 直接返回）与 `manager.dispose()`（`engine.dispose()`，不连接） |
| `FastAPI(...)` / `app.state` 赋值 | `main.py:68-74` | **否** | 纯内存 |
| `register_exception_handlers(app)` | `main.py:86` | **否** | `api/errors.py:13` 仅 import 异常类型 |
| `build_token_dependency(settings)` | `main.py:87` | **否** | `deps.py:37-38` 返回 `TokenAuth` |
| `app.include_router(...)` × 8 | `main.py:89-139` | **否** | 路由注册；`get_container()`（`deps.py:13-17`）只在请求时从 `app.state` 取对象 |

### 3.2 明确结论

> **删除 `main.py:41` 与 `main.py:49-53` 两处调用后，`create_app()` 从进程启动到 lifespan yield 全程零数据库连接。** `[源码]`

这是本报告最关键的架构事实：`DatabaseManager` 的构造不连接，全局 pragma 监听不会被触发，因此 P0-02 列为第一批的 `connection.py` 改造在第一阶段**不是必需项**（见第 7 章）。

分项回答：

| 问题 | 答案 |
| --- | --- |
| `DatabaseManager` 构造与连接时机 | 构造只做 `mkdir` + 惰性 `create_engine`；首次 `session()` / `engine.connect()` 才连接 `[源码]` |
| `create_app()` 能否完全不连接数据库 | **能**，删两处调用即可 `[源码]` |
| 健康检查能否不连接数据库 | **当前不能**：`health.py:13-15` → `system_service.py:22-30` → `manager.verify_connection()`（`engine.connect()`）+ `MigrationRunner.current_version()`（session）。但**启动阶段不调用 health**，所以不影响启动零连接。要让它彻底不连库需改契约（`HealthResponse` 的 `database_connected` / `schema_version` 为必填，`schemas/system.py:9-13`），并同步改 `tests/test_health.py` —— 第一阶段不推荐 |
| 启动时能否不读取生产库版本 | **能，且推荐**。理由：① 读版本必然连接；② 第一阶段不启动生产服务；③ v5 是 `[基线]` 未验证，读它没有决策价值；④ 版本比对能力放到 P0-03 之后单独审批的显式 CLI |
| 能否在临时数据库完成所有测试 | **能**，方案见第 6 章 |

### 3.3 必须说明的边界与风险

**「启动零连接」≠「服务可用」。** `[源码]` `models.py:100/135/136` 已把 v6 列（`source_candidate_id`、`scan_status`、`decision_version`）映射进 ORM。v5 库上任何 ORM 查询都会报 `no such column`。因此删掉版本检查后若有人**误启动生产服务**：

- 进程会正常起来（启动零连接仍成立）；
- 首个数据请求会 500，且**该请求会连接生产库并触碰 WAL / SHM**。

这是第一阶段的**预期状态，不是缺陷**：第一阶段目标是阻断自动迁移 + 在临时库开发测试，生产服务在显式迁移获批前本就不应上线。但误启动必须被管控。

### 3.4 推荐方案

**S1（推荐）：启动零连接 + 实施期全隔离，零新机制**

| 层 | 措施 |
| --- | --- |
| 代码 | 只删调用：`main.py:41`、`main.py:49-53`、`init_db.py:18`；`migrations.py` 内消除 `current_version()` 的 DDL 副作用并给所有迁移入口加审批闸门 |
| 运行纪律 | 第一阶段**不启动生产服务、不调用任何 API、不执行 `backup_db.py` / `restore_db.py` / 迁移脚本 / 任何会连库的 pytest 配置**。生产服务不可用是预期状态 |
| 测试 | 全部在 `tmp_path` 临时库，`Settings` 手工构造，禁止 `load_settings()`；会话级三件套哈希守卫 |
| 版本 | 第一阶段不读取生产库版本；`jme/data/jme.db*` 三件套 SHA-256 作为零写入基线 |
| 保护依据 | **不依赖备份**（第一阶段无任何写操作，不需要回滚点），依赖「零连接 + 零写入 + 哈希守卫」 |

优点：零新增模块、零配置项、零认证机制、最小改动面。代价：防误启动依赖运行纪律。

**S2（备选，不推荐第一阶段）：代码级 fail-closed 闸门**

在连接数据库之前读一个由副本生成的 `schema_state.json`（版本集合 + 时间戳 + 副本哈希），缺失/过期/`verified=false` 即退出码 2。能挡住误启动，但引入状态文件、生成流程、新鲜度与哈希链管理，且状态文件的生成又依赖本轮判定为**不可执行**的备份程序（第 5 章）→ 形成依赖环。列入延后。

### 3.5 最终回答「第一阶段能否完全不连接生产数据库」

| 层面 | 结论 |
| --- | --- |
| **代码启动阶段** | **能**，`create_app()` 零连接 `[源码]` |
| **第一阶段实施与测试全过程** | **能，且必须做到 100%**：S1 下不启动生产服务、不执行备份/恢复/迁移脚本、不调用 API、不连库，全部工作发生在临时库 `[方案]` |
| **服务运行期语义** | **不能**：JME 本质是数据库服务，任何真实 API 请求必然连接。但第一阶段不进入运行期 |
| **健康检查** | 调用时会连接；第一阶段不调用。若要"连 health 都不连库"，属延后项 |

---

## 4. SQLite 只读边界最终结论

### 4.1 三级定义（沿用 P0-02，不变）

| 级别 | 定义 |
| --- | --- |
| **A. 不执行 DDL** | 无 `CREATE` / `ALTER` / `DROP` / `CREATE VIRTUAL TABLE` / `CREATE TRIGGER` / `VACUUM` / `PRAGMA journal_mode=<change>` |
| **B. 不改变数据库内容** | A + 无 `INSERT/UPDATE/DELETE`、无 `search_text` 回填、无 FTS rebuild、无 checkpoint 造成的页内容变化 |
| **C. 不创建或修改任何数据库文件** | B + 主库 / `-wal` / `-shm` / `-journal` 的字节、大小、mtime、目录项全部不变，且不被删除或替换 |

**C ⊃ B ⊃ A。** 第一阶段验收目标为 **A + B**；C 只在 S1 的「完全不打开生产库」下成立，且由三件套哈希守卫验证。

### 4.2 P0-02 第 4 章验收判据的修订（本轮核心更正）

| P0-02 原判据 | 修订 | 依据 |
| --- | --- | --- |
| 「`PRAGMA data_version` 不变」列为 B 级判据 | **删除其充分性**。`[文档 D-7]` 逐字："The 'PRAGMA data_version' value is **unchanged for commits made on the same database connection**." 同一连接自己写入后该值**不变**，因此它**不能证明当前连接没有写入**；只能作为"是否有**其他**连接提交过更改"的辅助指示，且逐字限定 "It is only meaningful to compare ... from the same database connection at two different points in time" | `[文档 D-7]` |
| 「主库文件 SHA-256 不变」列为 B 级判据 | **不充分，必须补 `-wal` 哈希**。WAL 模式下写入先落 `-wal`，主库文件可以完全不变而数据已改变 | `[文档 D-2]` §4 + 架构推论 `[未验证：本机未做写入实验]` |
| B 级缺少 SQL 语句级证据 | **新增**：SQLAlchemy `before_cursor_execute` 事件钩子，统计 DDL / DML / `PRAGMA journal_mode=` 语句数 = 0。这是唯一能直接证明"当前连接没发写语句"的手段 | 架构方案 |
| 未使用 `schema_version` | **新增辅助**：`[文档 D-7]` 逐字 "SQLite automatically increments the schema-version whenever the schema changes"、"It is always safe to read the schema_version"。读它不写文件，可作为 A 级「结构未变」的独立证据 | `[文档 D-7]` |

### 4.3 修订后的验收判据

| 级别 | 判据 |
| --- | --- |
| **A** | ① `SELECT name,type,sql FROM sqlite_master` 快照前后全等；② `PRAGMA schema_version` 不变；③ SQL 事件钩子中 DDL 语句计数 = 0 |
| **B** | A 全部 + ④ SQL 事件钩子中 DML / FTS rebuild / checkpoint 语句计数 = 0；⑤ **主库 SHA-256 前后全等**；⑥ **`-wal` SHA-256 前后全等**；⑦ `sqlite_master` 与关键表（`memory_records`、`memory_candidates`、`system_settings`、`schema_migrations`）逻辑内容校验和不变（在副本上计算）；⑧ `PRAGMA integrity_check = ok`（在副本上） |
| **C** | B 全部 + ⑨ **主库 / `-wal` / `-shm` 三者各自的 SHA-256、size、mtime 前后全等**；⑩ 目录清单不变、无新文件产生或被删除 |
| **辅助（非充分）** | `PRAGMA data_version`：仅用于发现「其他连接」的并发提交；**不得**单独作为零写证明 `[文档 D-7]` |

### 4.4 三件套分别验证（不得合并成一句话）

| 文件 | 作用 | 验证项 | 特别注意 |
| --- | --- | --- | --- |
| `jme.db` | 主库，含 header 中的 `schema_version`、持久化的 `journal_mode=WAL` 标记 | size + mtime + SHA-256 + `PRAGMA schema_version`（副本上）+ `integrity_check`（副本上） | 主库哈希不变**不能**推出 WAL 未变 |
| `jme.db-wal` | 已提交但尚未 checkpoint 的页；`[文档 D-2]` 逐字："The WAL file is part of the persistent state of the database" | size + mtime + SHA-256 + 副本上 `integrity_check` | 914672 B `[实测]`，大于主库；任何只复制主库的备份都会丢这部分 |
| `jme.db-shm` | wal-index 共享内存映射文件 | size + mtime + SHA-256 | 内容随并发连接/锁状态变化，**即使只读连接也可能被访问或更新**；是 C 级最难保证的一环。`[文档 D-2]` 逐字："The opening process must have write privileges for the `-shm` wal-index shared memory file" |
| 目录 | 三件套 + 可能的 `-journal`、临时文件 | 目录清单前后全等 | 检测"新建了别的库文件"或"删除了 WAL" |

### 4.5 只读连接关闭时是否影响 WAL / SHM

- `[文档 D-2]` §4 逐字："Usually, the WAL file is deleted automatically when the last connection to the database closes. However, if the last process ... exits without cleanly shutting down ... then the WAL file might be retained on disk."
- `[文档 D-2]` §4 逐字："The only safe way to remove a WAL file is to open the database file using one of the sqlite3_open() interfaces then immediately close the database using sqlite3_close()."
- **推论 `[未验证]`**：`mode=ro` 连接不能写主库，理论上无法完成 checkpoint，因此不会把 WAL 内容写回主库；但 `-shm` 的 wal-index 是否被读取/更新、最后一个只读连接关闭时是否清理 side files，官方文档未给出保证。本机**未做任何连接实验**，因此**不得**宣称"只读连接关闭一定不影响 WAL/SHM"。
- 结论：C 级只能靠「**完全不打开数据库**」+ 三件套哈希守卫来保证，不能靠"我用了 mode=ro"来保证。

### 4.6 `mode=ro` / `query_only` / `immutable=1` 最终适用边界

| 机制 | 能保证 | 不能保证 | 本阶段结论 |
| --- | --- | --- | --- |
| `mode=ro`（SQLAlchemy URL 必须带 `uri=true` 于 query string，`[文档 D-1]`） | 不创建数据库文件；写语句被拒 | 不修改 `-shm`；关闭时不触发 WAL 清理；`[文档 D-2]` 要求 `-shm`/`-wal` 已存在可读或目录可写 | **第二阶段**做显式只读检查时使用；第一阶段 S1 下不需要 |
| `PRAGMA query_only=ON` | `[文档 D-4]` 逐字：阻止 `CREATE, DELETE, DROP, INSERT, UPDATE`（返回 `SQLITE_READONLY`）；文档**未列 `ALTER`** | 逐字："However, the database is **not truly read-only**. You can still run a checkpoint or a COMMIT" | 只能当第二道保险，**不得**作为 A/B/C 任一级的充分依据 |
| `immutable=1` | `[文档 D-3]` 逐字：跳过所有文件锁定与变更检测 | `[文档 D-3]` 逐字："If this query parameter asserts that a database file is immutable and that file changes anyhow, then SQLite might return incorrect query results and/or SQLITE_CORRUPT errors"；在 914672 B 未 checkpoint WAL 存在时会忽略/绕过 WAL 状态 | **禁止用于本生产库** `[实测]` + `[文档 D-3/D-2]` |

---

## 5. 备份程序安全性判断

### 5.1 明确回答

> **当前备份命令不可执行。** 在本次收口口径下，不批准、不建议、也不得为了"先做个备份"而执行 `python scripts/backup_db.py ...`。`[源码]` + `[文档]` + `[未验证]` 组合判断。

### 5.2 逐条理由

| # | 问题 | 位置 | 等级 |
| --- | --- | --- | --- |
| B-1 | `create_backup()` 用 `sqlite3.connect(str(db_path))` 以**默认可读写**方式打开生产库（无 `mode=ro`）。`[文档 D-2]` 说明最后一个连接正常关闭时可能 checkpoint 并删除 `-wal`/`-shm` → 备份动作本身可能改变三件套 | `backup.py:78,98-100` | **P0** |
| B-2 | `sqlite3.connect(str(dest_path))` 对**已存在的目标**静默打开并覆盖（`[文档 D-5]` 逐字："replacing any original contents of the target database"）；脚本无确认、无 `--force` | `backup.py:79,81`、`backup_db.py:36-42` | **P0** |
| B-3 | 无 `db_path == dest_path` 防呆；路径算错时可能备份到自身 | `backup.py:72-100` | **P0** |
| B-4 | `backup_db.py` 调用 `load_settings()`：`_resolve_data_dir()` 用 `Path.cwd()` 解析相对路径；`_load_token()` 在 token 缺失时写 `.jme_token`。CWD 错会指向 `D:\JarvisAI\data`（`[实测]` 该目录只有 `.jme_token`，无 `jme.db`） | `backup_db.py:33`、`config.py:126-151` | **P1** |
| B-5 | `verify_backup()` 校验不全：只查 5 张 v1 表、无 `foreign_key_check`、无版本集合连续性、无 v6 对象清单、无新鲜度、无备份哈希；且以可读写方式打开备份文件 | `backup.py:13-19,38-69` | **P1** |
| B-6 | `restore_backup()` 在 force 路径会 `_remove_stale_wal()` 删除 `-wal`/`-shm`；`except OSError: continue` 会静默跳过仍被占用的 side file | `backup.py:109-125,160` | **P1** |
| B-7 | 与任务原则冲突：`jme.db` / `-wal` / `-shm` 必须作为一个整体经 Online Backup API 一致性处理，而当前程序在进入 API 之前已经以可写方式打开了主库 | P0-02 N-3/N-11 | **P0** |

### 5.3 `Connection.backup()` 使用方式的准确评价

- `[源码]` `backup.py:81`：`source.backup(target)`，`pages` 用默认值。
- `[文档 D-6]` 逐字："If equal to or less than 0, the entire database is copied in a single step." → 单步复制，持源读锁时间短。
- `[文档 D-5]` 逐字："The effect of completing the backup call sequence is to make the destination a bit-wise identical copy of the source database as it was when the copying commenced. (The destination becomes a 'snapshot.')"；以及 "the backup database contains a consistent and up-to-date snapshot of the original"。
- `[文档 D-5]` 逐字："If another thread or process writes to the source database while this function is sleeping, then SQLite detects this and usually restarts the backup process ... If the backup process is restarted frequently enough it may never run to completion" → 必须停服。
- **API 本身是正确的**；不安全的不是 `backup()`，而是它**前后的连接方式、路径防呆与校验**。

### 5.4 源连接改成 `mode=ro` 的可行性

| 问题 | 结论 |
| --- | --- |
| 能否改成 `mode=ro` | **能**。`sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)`；Windows 绝对路径需写成 `file:/D:/...`，`?`/`#` 需 `%HH` 编码（`[文档 D-3]`） |
| 只读源能否正确包含 WAL 中已提交数据 | **架构上能**：`[文档 D-5]` 说明 backup API 复制的是数据库**逻辑内容快照**，不是主文件字节；`[文档 D-2]` §5 说明 3.22.0 起在 `-shm`/`-wal` 已存在且可读时可只读打开 WAL 库（本机 SQLite 3.50.4、三件套齐全，`[实测]`）。**但官方文档未逐字提到 `-wal` 文件名，本机未做副本实验 → `[未验证]`，不得标为实测** |
| 关闭只读源连接是否改变 WAL/SHM | **未验证**。只读连接不能写主库，理论上无法完成 checkpoint；`-shm` 是否被更新、side file 是否被清理，官方文档无保证（见 4.5） |
| 目标文件覆盖 / 源目标相同 | 必须加防呆（整改方向 B-2/B-3） |

### 5.5 安全整改方向（**仅方向，本任务不实施、不执行**）

1. `backup.py:78` 源连接改 `mode=ro` URI；目标连接显式 `mode=rwc`。
2. `create_backup()` 入口加防呆：`db_path.resolve() == dest_path.resolve()` → 拒绝；`dest_path.exists()` → 拒绝（除非显式 `--force` 且记录覆盖对象）。
3. `backup_db.py` 改为显式 `--db` / `--output` 参数，不经 `load_settings()`；或至少强制 `JME_DATA_DIR` 为绝对路径并断言 `db_path.exists()`。
4. `verify_backup()` 补：`PRAGMA foreign_key_check`、`schema_migrations` 版本集合连续性、v6 对象清单、期望 schema 版本、备份新鲜度、备份文件 SHA-256；以 `mode=ro` 打开备份文件。
5. 备份前后记录三件套 SHA-256 并输出，作为"备份过程未改变生产库"的证据。
6. `restore_backup()` 的 side file 删除加"无进程持有"前置检查，失败不得静默 `continue`。
7. 脚本层面强制停服前置检查；整改后**先在临时库副本上完整验证**，再单独审批对生产库执行。

### 5.6 与第一阶段实施顺序的关系（重要）

P0-02 曾把"先做一致性备份"列为 Step 0。**本报告推翻该步骤**：当前备份程序不安全，不能执行。

替代保护逻辑：**第一阶段对生产库零连接、零写入，因此不需要回滚点**。保护不依赖备份，而依赖：

- S1 的运行纪律（不启动服务、不执行备份/恢复/迁移脚本、不调用 API）
- 三件套 SHA-256 基线（本报告页首 `[实测]`）
- 会话级哈希守卫（第 6 章）
- 独立验收（第 9 章）

"备份程序整改 + 实际执行一致性备份"作为**后续阶段的准入门槛**：在任何针对生产库的迁移审批之前完成，而不是第一阶段的前置动作。

---

## 6. 临时数据库测试方案

### 6.1 隔离三原则

| # | 原则 | 实现 |
| --- | --- | --- |
| I-1 | **绝不调用 `load_settings()`** | 测试用 `Settings(...)` 直接构造，`data_dir=tmp_path/"data"`，`database_url=f"sqlite+pysqlite:///{(tmp_path/'data'/'jme.db').as_posix()}"`，`api_token="test-token-..."`，`embedding_provider="deterministic"`，`qdrant_path_override=":memory:"`（沿用 `conftest.py:26-42` 的做法） |
| I-2 | **测试库路径只来自 `tmp_path`** | 静态扫描：`tests/` 中不得出现 `D:\JarvisAI\jme\data`、`JME_DATA_DIR`、`jme.db` 字面路径；CI 用 grep 断言 |
| I-3 | **会话级三件套哈希守卫** | `conftest.py` 增加 `pytest_sessionstart` 记录 `jme/data/jme.db*` 的 size+mtime+SHA-256，`pytest_sessionfinish` 断言全等。读取文件哈希**不打开数据库连接**，符合边界 |

**明确区分**：测试数据库 = `tmp_path` 下临时文件，生命周期随 pytest 会话；生产数据库 = `D:\JarvisAI\jme\data\jme.db` + `-wal` + `-shm`，第一阶段任何测试代码不得引用、打开、复制或哈希以外的方式访问。

### 6.2 测试库夹具矩阵

| 夹具 | 构造方式 | 用途 |
| --- | --- | --- |
| `empty_dir` | 空 `tmp_path`，不创建任何 db 文件 | 启动零连接、空库拒绝 |
| `v5_db` | 在临时库上执行 `MIGRATIONS[0..4]` 的 statements（**不含 v6**），`schema_migrations` 写入 1..5 | 服务启动不迁移、版本差异 |
| `v6_db` | 临时库上执行全部 `MIGRATIONS[0..5]` | 正常态回归 |
| `partial_v6_db` | `v5_db` + 部分 v6 对象（如 `block_events` 表 + 1 行数据、`memory_records.source_candidate_id` 列）+ `schema_migrations` **缺 version=6** | 自动 DROP 阻断（P0-02 N-4） |
| `full_v6_missing_marker_db` | 完整 v6 结构 + 8 张表各写入 1 行，但删掉 `schema_migrations` 中 version=6 行 | **专门验证 N-4：完整 v6 也不得被全 DROP** |
| `missing_middle_db` | 完整结构但删掉 version=3 记录 | 缺中间版本拒绝，不得自动补齐 |
| `version_too_new_db` | 插入 `version=7` | 高版本明确拒绝 |
| `no_migrations_table_db` | 有业务表但无 `schema_migrations` | `current_version()` 纯读不建表、health 不产生 DDL |

### 6.3 测试专用工厂（不得污染生产代码）

```
tests/_fixtures/schema_factory.py
  def _test_only_apply_all(manager): ...      # 仅测试可见，显式命名
  def _test_only_build_partial_v6(manager): ...
```

约束：

- 这些符号**只能出现在 `tests/` 目录**；生产代码 `jme/app/**` 与 `jme/scripts/**` 零引用（静态扫描断言）。
- 生产入口 `apply_pending()` / `initialize()` / `initialize_database()` / `rollback_v6()` 必须带审批参数，测试工厂通过参数化构造绕过**仅用于建夹具**，不得成为运行时旁路。
- `conftest.py:48` 现有 `initialize_database(mgr)` 必须改为调用测试工厂（N-6），否则全量测试会因审批闸门失败。

### 6.4 「测试代码无法绕过生产安全闸门」的四条硬验证

| # | 验证 | 判据 |
| --- | --- | --- |
| G-1 | 生产入口无凭据直调 | `apply_pending()` / `initialize()` / `initialize_database()` / `rollback_v6()` 全部抛 `MigrationNotApproved`，且 `sqlite_master` 快照不变 |
| G-2 | `create_app()` 全程零连接 | patch `DatabaseManager.session` 与 `Engine.connect` 使其抛 `AssertionError`，断言 `create_app(settings, manager=manager)` **成功返回**；断言 `@event.listens_for(Engine,"connect")` 的 pragma 回调未被调用 |
| G-3 | 静态隔离 | `tests/**` 中 `test_only` 符号、`JME_DATA_DIR`、生产路径字面量扫描结果符合 6.1 I-2；`jme/app/**` 与 `jme/scripts/**` 中 `test_only` 引用数 = 0 |
| G-4 | 会话级证据 | `pytest_sessionfinish` 断言三件套 SHA-256 与页首 `[实测]` 基线全等；不等即整轮测试失败 |

### 6.5 8 项第一阶段目标 → 用例映射

| # | 目标 | 夹具 | 预期 |
| --- | --- | --- | --- |
| 1 | 服务启动不自动迁移 | `v5_db` + `create_app()` | 无 DB 连接（G-2）；版本仍 5；A/B 判据通过 |
| 2 | 初始化入口不自动迁移 | `v5_db` + `init_db.main()` 等价调用 | 只读输出/明确拒绝；零 DDL |
| 3 | 导出不自动迁移 | `v5_db` + `export_memories.main()` | 导出成功；`sqlite_master` 与版本不变 |
| 4 | Dry-run 零写入 | `partial_v6_db` + `import_initial_memories.py --dry-run` | 库文件哈希、`sqlite_master`、行数、`.jme_token` 全不变；输出不再谎称 "nothing was written" 却写库 |
| 5 | 自动 DROP 彻底阻断 | `partial_v6_db`、`full_v6_missing_marker_db` | 抛 `PartialMigrationDetected`；8 张表及预置行完整保留；`rollback_v6()` 无凭据亦被拒 |
| 6 | 高版本数据库明确拒绝 | `version_too_new_db`、`missing_middle_db` | `VersionTooNew` / `MissingVersions`；零 DDL |
| 7 | 健康检查不产生 DDL | `no_migrations_table_db` + `GET /health` | 不创建 `schema_migrations`；`sqlite_master` 快照不变（注：该用例**连接的是临时库**，不违反生产隔离） |
| 8 | 所有未授权迁移请求被拒绝 | 四个生产入口直调 | G-1 全通过 |

补充：`dry-run` 用例必须同时断言**没有新文件产生**（`-wal`/`-shm`/`-journal`），因为 `load_settings()` 与惰性 Engine 在临时库上也可能创建文件。

---

## 7. 最终修改文件清单

### 7.1 第一批（3 个文件，阻断核心）

| # | 文件 | 具体修改目标 |
| --- | --- | --- |
| 1 | `jme/app/database/migrations.py` | ① `current_version()` 删除 `_ensure_migrations_table()`，改为先 `SELECT ... FROM sqlite_master` 判断 `schema_migrations` 是否存在，不存在返回 0（P0-02 C-5）；② 新增纯读 `inspect_schema()`：版本集合、`MAX(version)>6` 拒绝、缺中间版本拒绝、v6 对象清单、11 条 ALTER 列残留；③ `apply_pending()` 增加**必填审批参数**，无凭据抛 `MigrationNotApproved`；④ **删除 `:608-615` 自动 DROP 分支**，改 `raise PartialMigrationDetected`；⑤ `rollback_v6()` 同样加闸门（P0-02 N-5）；⑥ `initialize()` / `initialize_database()` 收敛为显式抛错或转发带审批的调用（N-6） |
| 2 | `jme/app/main.py` | ① 删除 `:41` `initialize_database(manager)`；② 删除 `:49-53` 整个 `rebuild_search_index()` try 块（不是加门控，是移除，否则 B 级不成立）；③ 保留 `DatabaseManager(settings)` 构造（惰性、不连接）；④ `create_app()` 全程零连接（G-2 验收） |
| 3 | `jme/app/init_db.py` | 删除 `:18` 无条件 `initialize_database()`；改为只读打印 `inspect_schema()` 结果或明确拒绝，任何迁移都需显式 CLI（该 CLI 属延后项） |

### 7.2 第二批（4 改 + 1 新增）

| # | 文件 | 具体修改目标 |
| --- | --- | --- |
| 4 | `jme/scripts/export_memories.py` | 删除 `:53-54` 的 `initialize_database()` 与 `rebuild_search_index()` |
| 5 | `jme/scripts/import_initial_memories.py` | 删除 `:43-46` 全部迁移与索引重建调用；`--dry-run` 分支不触碰数据库；修正 `:59` 输出 |
| 6 | `jme/scripts/start.ps1` | 删除 `:38-41` 显式 `python -m app.init_db`（Windows 双触发之一） |
| 7 | `jme/tests/conftest.py` | ① `:48` 夹具改用 6.3 的测试专用工厂；② 增加 `pytest_sessionstart` / `sessionfinish` 三件套哈希守卫（G-4） |
| 8 | `jme/tests/test_startup_safety.py`（**新增**） | 6.2 夹具矩阵、6.4 G-1~G-4、6.5 八项用例、第 9 章 A/B/C 判据 |

### 7.3 明确不应修改（附理由）

| 文件 | 不改的理由 |
| --- | --- |
| `jme/app/database/connection.py` | **P0-02 曾列第一批，本轮移出**：S1 启动零连接后 `create_engine` 不 connect，`@event.listens_for(Engine,"connect")` 的 pragma 在启动期根本不触发。改造只在未来引入独立只读连接时必需 → 延后 |
| `jme/app/services/system_service.py` | **P0-02 曾列第一批，本轮移出**：其 DDL 副作用完全来自 `migrations.py:592` 的 `_ensure_migrations_table()`，在文件 1 内消除即可，无需改 service |
| `jme/app/api/routes/health.py`、`schemas/system.py`、`tests/test_health.py` | 改 health 契约会破坏 `HealthResponse` 必填字段与现有测试；第一阶段不启动生产服务、不调用 health，零连接不受影响 → 延后 |
| `jme/app/config.py` | 默认禁止靠删除调用实现，不需要开关；加开关反而可被误开。测试用 `Settings` 直接构造，运行期 `JME_DATA_DIR` 用命令行显式设置 |
| `jme/app/database/backup.py`、`scripts/backup_db.py`、`scripts/restore_db.py` | 当前程序判定为不可执行（第 5 章）；整改属后续阶段准入门槛，不在第一阶段 |
| `jme/app/database/search_index.py` | 只是不再在启动期被调用，文件本身无需修改 |
| `jme/app/container.py`、`__main__.py`、`api/deps.py`、`api/errors.py`、`migration_service.py` | 均不在自动迁移链上；`get_container` 不连库 |
| `jme/scripts/start_lan_test.ps1` | 走 `-m app`，`main.py` 改完自动收敛 |
| `jme/requirements.txt` | 依赖版本锁定属后续；本阶段靠第 9 章版本验收发现偏差 |
| `src/services/database/migrate.ts` 及 `src/**` | App 侧是独立数据库、独立启动链，登记为后续任务 |

### 7.4 延后处理（不进第一阶段）

1. 备份程序整改（5.5）与整改后的一致性备份执行
2. 显式迁移 CLI / PLAN / APPLY / 审批凭据 / 文件审计日志
3. 事务性 DDL 配方（`[文档 D-1]` 的 `autocommit=False` 或 `isolation_level=None` + `BEGIN` 事件）
4. 独立只读连接（`mode=ro`）、`connection.py` 全局 pragma 监听改实例级
5. `/health/live` 与 ready 端点拆分
6. 影子副本迁移预演（**不替换原库**，P0-02 C-3）
7. 依赖版本锁定、App 侧迁移收敛、JSON 导出补齐 v6 八张表

### 7.5 清单收敛对比

| 报告 | 建议修改文件数 |
| --- | --- |
| P0-01 第 10 节 | 16（含 4 个新增模块、`requirements.txt`、TS 侧） |
| P0-02 第 8 章 | 8 改 + 1 新测试 + 1 夹具连带 |
| **P0-02A（本报告）** | **7 改（3 + 4）+ 1 新测试**，夹具已计入第二批 |

收敛依据：启动零连接让 `connection.py` 与 `system_service.py` 退出第一批；S1 不引入状态文件、开关、认证与审计机制。

---

## 8. 第一阶段实施顺序

| Step | 内容 | 前置 / 门禁 |
| --- | --- | --- |
| **0** | **只读基线固化**：记录页首三件套 SHA-256（已完成 `[实测]`）；只读 `git -C D:\JarvisAI status --short` 固化工作区快照（避免与既有 003-B/003-B1 改动混淆）。**不执行备份**（第 5 章判定） | 无任何写操作 |
| **1** | 第一批 3 个文件：`migrations.py` → `main.py` → `init_db.py`。顺序理由：其余入口最终都调到 `migrations.py`，先改地基 | 改完立即用临时库验证 G-1、G-2 |
| **2** | 第二批 4 个已有文件：三个脚本 + `conftest.py` | 验收 dry-run / 导出零写、夹具可用 |
| **3** | 新增 `tests/test_startup_safety.py`（6.2–6.5） | 全部夹具只在 `tmp_path` |
| **4** | 临时库全量回归：`pytest tests/ -q`（**明确设置隔离**：`JME_DATA_DIR` 不得指向生产目录；`conftest.py` 会话守卫生效） | 与 003-B1 基线 305 passed 一致，无新增失败 |
| **5** | 独立验收：A/B/C 判据（第 9 章）+ G-1~G-4 + 三件套 SHA-256 与 Step 0 基线全等对比 | 由**独立 Agent** 执行，不由实施方自验收 |
| **6** | 提交第一阶段 diff + 本报告给用户与 ChatGPT 审批 | **未经批准不得进入生产库迁移阶段** |

**Step 0 不备份的逻辑**：第一阶段对生产库零连接、零写入，没有变更就没有回滚点需求；把"备份程序整改 + 一致性备份"放到任何生产库迁移审批之前作为独立门禁，而不是塞进第一阶段。

---

## 9. 测试验收标准

> **本次未执行任何测试。** 以下为批准后、全部在临时库上执行的判据。

### 9.1 A / B / C 判据（采用 4.3 修订版）

| 级别 | 通过条件 |
| --- | --- |
| A | `sqlite_master` 快照全等 + `PRAGMA schema_version` 不变 + SQL 钩子 DDL 计数 = 0 |
| B | A 全部 + DML/rebuild/checkpoint 语句计数 = 0 + **主库 SHA-256 不变** + **`-wal` SHA-256 不变** + 关键表内容校验和不变 + 副本 `integrity_check=ok` |
| C | B 全部 + 主库 / `-wal` / `-shm` 各自 SHA-256、size、mtime 全等 + 目录清单不变 |

**第一阶段承诺 A + B；C 由「完全不打开生产库」+ 会话级哈希守卫（G-4）验证。** `PRAGMA data_version` 不得单独作为零写证明（`[文档 D-7]`）。

### 9.2 八项 + 四条硬验证

按 6.5 的 8 项与 6.4 的 G-1~G-4 逐项通过；其中：

- G-2 是「启动零连接」的直接证据（patch 掉 `session` / `connect` 后 `create_app()` 仍成功）
- G-4 是「第一阶段全程未触碰生产库」的最终证据
- `full_v6_missing_marker_db` 用例是 N-4（完整 v6 也不得全 DROP）的专用回归

### 9.3 回归命令（批准后执行，非本次）

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m pytest tests/ -q
.venv\Scripts\python.exe -m pytest tests/test_startup_safety.py -q
```

执行前必须确认：`conftest.py` 的会话守卫已启用、所有 `Settings` 指向 `tmp_path`、`JME_DATA_DIR` 未指向 `D:\JarvisAI\jme\data`。

### 9.4 证据留存

- 三件套 SHA-256 前后对比表
- `sqlite_master` 快照 diff（应为空）
- SQL 事件钩子语句计数（DDL/DML = 0）
- 静态扫描结果（`test_only` 仅 `tests/`；生产路径字面量 = 0）
- 全量 pytest 输出

---

## 10. 未确认事项

| # | 事项 | 状态 | 下一条可复现动作（需批准后在副本上） |
| --- | --- | --- | --- |
| U-01 | 生产库实际 `schema_migrations` 内容与 `MAX(version)`（v5 仅 `[基线]`） | 未确认 | 整改后的副本上 `SELECT version,name,applied_at FROM schema_migrations ORDER BY version` |
| U-02 | 8 张 v6 表是否已部分/完整存在、是否已有数据 | 未确认 | 副本上 `sqlite_master` + 各表 `COUNT(*)` |
| U-03 | 914672 B WAL 中已提交但未 checkpoint 的内容 | 未确认（`[实测]` 仅大小与哈希） | 副本上 `integrity_check` + `wal_checkpoint(PASSIVE)`；禁止在主库执行 |
| U-04 | `mode=ro` 源连接能否完整包含 WAL 已提交数据 | **未验证**（`[文档 D-5/D-2]` 支持，官方未逐字提 `-wal` 文件名） | 临时库造 WAL 未 checkpoint 状态，用只读源做 backup，比对副本逻辑内容 |
| U-05 | 关闭只读源连接是否改变 `-shm` / 删除 WAL | **未验证** | 临时库前后对比三件套 SHA-256 与存在性 |
| U-06 | `PRAGMA query_only=ON` 是否阻止 `ALTER`（`[文档 D-4]` 未列出） | **未验证** | 临时库只读连接上试 `ALTER TABLE` |
| U-07 | 本机 pysqlite 在 SQLAlchemy 2.1.8 + Python 3.13.14 下 DDL 是否逐条 autocommit | **未验证**（P0-02 第 6 章文档推论） | 临时库注入失败 DDL 后查 `sqlite_master` 残留 |
| U-08 | 误启动生产服务后首个 ORM 请求的具体失败形态（`models.py:100/135/136` 已映射 v6 列） | **未验证**（`[源码]` 已确认映射存在，未跑请求） | 临时 v5 库上跑一次 CRUD 请求 |
| U-09 | 是否存在计划任务 / 守护进程自动重启 JME 或持有 `jme.db` | 未确认 | 只读 `Get-ScheduledTask` / `Get-Service` / 句柄检查 |
| U-10 | Git 工作区具体改动清单 | 未确认（未执行任何 Git 命令） | 只读 `git -C D:\JarvisAI status --short` |
| U-11 | 003-C 预埋 8 张表在生产库是否已有业务数据（决定 N-4 实际损失面） | 未确认 | 副本上各表 `COUNT(*)` |
| U-12 | 用户与 ChatGPT 对 P0-02A 方案及 P0-03 实施的审批结论 | **待批准** | 本报告提交后进入审批 |

---

## 11. 风险清单

| ID | 风险 | 等级 | 缓解 |
| --- | --- | --- | --- |
| RK-01 | 生产库 v5 未独立验证，三件套未做一致性备份 | **P0** | 第一阶段零连接零写入（无变更即无需回滚点）；三件套 SHA-256 基线 + G-4 会话守卫；备份整改与执行作为迁移前置门禁 |
| RK-02 | 自动 DROP 在 Step 1 完成前仍可被任何启动/导出/dry-run/rollback 触发 | **P0** | Step 1 完成前继续冻结全部入口；`full_v6_missing_marker_db` 回归 |
| RK-03 | 误启动生产服务：进程起来但首个请求 500，且该请求连接生产库 | **P1** | S1 运行纪律（不启动）；如需代码级防护，走 S2（延后）；U-08 后续验证 |
| RK-04 | 当前备份程序不可执行，导致第一阶段没有生产库一致性备份 | **P1** | 见 RK-01；明确不为了"完成任务"而执行不安全备份 |
| RK-05 | `conftest.py:48` 夹具若不同步改，加审批闸门后全量测试直接失败 | **P1** | 列为第二批必改；Step 2 与 Step 1 之间用临时库验证 |
| RK-06 | 事务性 DDL 未修，未来正式迁移仍可能半迁移 | **P1** | 延后；任何生产库迁移审批前必须完成（P0-02 第 6 章） |
| RK-07 | `models.py` 已映射 v6 列，v5 库与代码结构不兼容 | **P1** | 第一阶段不启动生产服务；迁移获批后再上线 |
| RK-08 | `tests/` 可能意外引用生产路径或 `load_settings()` | **P1** | I-2 静态扫描 + G-3 + G-4 会话守卫 |
| RK-09 | 依赖无上界 + `start.ps1:34-35` 每次启动 pip install | **P2** | 延后锁定版本 |
| RK-10 | App 侧 `migrate.ts` 独立自动迁移链 | **P2** | 后续单独立项 |

---

## 12. 是否建议进入 P0-03 实施阶段

### 12.1 结论

> **有条件建议进入 P0-03「第一阶段安全阻断」的代码实施**，条件为用户与 ChatGPT 批准本报告，且 P0-03 严格限定在第 7 章的 **7 改 + 1 新测试** 清单与第 8 章顺序内。
>
> **不建议同时进入**：生产库任何迁移、任何备份/恢复执行、显式迁移 CLI、事务性 DDL 改造、影子副本替换、App 侧改动。

### 12.2 进入 P0-03 的门禁（六条，缺一不可）

1. 用户与 ChatGPT 已批准 P0-02A 报告及第 7 章文件清单。
2. 已确认第一阶段对生产库 **零连接、零写入**（S1 运行纪律 + 三件套 SHA-256 基线）。
3. 已确认**不执行** `backup_db.py` / `restore_db.py` / `python -m app` / `python -m app.init_db` / 任何生产库 SQL。
4. 已确认所有开发与测试在 `tmp_path` 临时库完成，`conftest.py` 会话守卫可启用。
5. 已用只读 `git status --short` 固化工作区基线，避免与 003-B/003-B1 既有改动混淆。
6. 已指定**独立 Agent** 承担第 9 章验收，实施方不自验收。

### 12.3 理由

- 启动零连接是 `[源码]` 可证的事实，不需要新模块、新配置、新认证即可实现。
- 第一阶段的保护不依赖备份，而依赖"不连接、不写入、可验证"，恰好绕开了当前备份程序不安全的阻塞点。
- 最小清单已收敛到 7 改 + 1 新测试，改动面可控，且不触碰 `backup.py` / `config.py` / `connection.py` 等高风险文件。
- 生产库 v5 保持未验证、未迁移、未连接、未改动状态，符合「已有记忆数据是最高优先级资产」原则。

### 12.4 明确边界

- 本任务**只做最终方案收口**，未提前实施 P0-03。
- 任何针对生产库的连接、迁移、备份、恢复、回滚、删除、重建，均需另行单独审批。
- 完成后等待用户与 ChatGPT 审核批准。

---

## 13. 交付声明

- 本任务只做方案审查，**未实施任何代码修改**，未提前实施 P0-03。
- 未修改业务代码 / 配置 / 数据库文件；未执行迁移或回滚；未启动或重启 JME 服务；未执行 `backup_db.py` / `restore_db.py`；未执行 `python -m app` / `python -m app.init_db`；未执行 pytest 或任何会初始化数据库的脚本；未对生产数据库执行任何 SQL 或打开数据库连接；未执行 Git 写操作；未删除、移动、覆盖任何已有文件。
- 本机只读操作仅包括：源码文件读取、外部官方文档检索、`Test-Path`、文件元数据与 `Get-FileHash`（读取文件字节，不打开 SQLite 连接）。
- 唯一写入为本报告文件（新建；写入前已确认目标不存在）。
- 页首三件套 SHA-256 为 `[实测]` 基线；v5 与 Git 工作区状态为 `[基线]`，未独立验证。
- 第 4、5 章中关于 WAL/SHM、只读源连接、事务行为的推论全部标 `[未验证]`，**未把文档结论伪装成本机实测**。
- 最终方案等待用户与 ChatGPT 审核批准。
