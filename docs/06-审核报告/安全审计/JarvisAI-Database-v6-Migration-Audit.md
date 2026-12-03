# JarvisAI · JME 数据库 v6 迁移状态专项审计报告

| 项目 | 值 |
| --- | --- |
| 报告文件 | `deliverables/reports/JarvisAI-Database-v6-Migration-Audit.md`（本次唯一交付物） |
| 审计时间 | 2026-11-12 20:10 GMT+8 起，报告定稿 20:29 GMT+8 |
| 工作区 | `D:/JarvisAI` |
| 审计性质 | **只读专项审计**：本次审计全程未执行迁移、未初始化数据库、未创建/修改/删除任何数据库文件、未启动服务、未调用业务接口、未修改任何项目代码或配置（例外：本报告为新建交付物，另按会话规则追加了工作区记忆日志）。**生产库在审计期间被外部写入，与本审计无关**，见 §0.0 |
| 审计对象 | JME（`jme/`）SQLite 数据库 Schema 版本与 v6 迁移状态 |
| 主 Agent | 统筹、范围界定、三路子 Agent 派发、独立交叉核验、结论整合 |
| **T0（审计执行期 20:10–20:20）结论** | **B**：代码 v6 / 实际库 v5 / v6 未执行 |
| **T1（报告定稿时 20:28–20:29）结论** | **A**：数据库已完整迁移至 v6（由**外部并发写入者**在 20:23:18 执行，非本次审计所为） |
| 最终结论（§16 单选） | **A**，附双时点说明与 P0 级流程事件登记 |
| 迁移执行 | **本次审计未执行、未授权任何迁移**；审计完成后停止 |

---

## 0.0 状态跃迁声明（必读 · 本报告最重要的变更）

**被审计对象在本次审计期间被外部进程改动了。这不是本次审计做的，也没有经过本审计授权。**

| 时点 | 主库状态 | 证据 |
| --- | --- | --- |
| **T0** = 2026-11-12 20:10–20:20（三路子 Agent 并行审计 + 主 Agent 交叉核验的执行期） | **v5**：`schema_migrations` = `[1,2,3,4,5]`、`jme.schema_version='5'`、v6 对象 **0/18**、v6 新列 **0/11**、`jme.db` 245760 B / `jme.db-wal` 914672 B | §2.3 / §6 / §7 全部实测，三份子 Agent 回执与主 Agent 独立实测零分歧 |
| 20:20:45 – 20:21:12 | 外部进程创建 `jme/backups/pre-v6-20261112-122112/`：三件套 SHA-256 `manifest.json` + 323584 B `jme-v5-consistent-snapshot.db` | 文件系统只读列目录 + `manifest.json` 原文 |
| 20:22:47 | 外部进程创建 `jme/scripts/upgrade_to_v6.py`（16105 B，411 行，独立可执行 v5→v6 迁移入口） | `stat` mtime；全文静态阅读 |
| **20:23:18** | **主库被写入**：`jme.db` 245760 → 434176 B、`jme.db-wal` 914672 → 0 B、`schema_migrations` 追加 `(6, 'memory_security_gate', '2026-11-12T12:23:18.692845+00:00')`、`jme.schema_version='6'` | 20:28:06 只读复核 + v6 记录自带 UTC 时间戳（= 北京时间 20:23:18） |
| **T1** = 2026-11-12 20:28–20:29（报告定稿复核） | **v6 完整**：对象 18/18、新列 11/11、`integrity_check=ok`、`foreign_key_check=[]`、业务行数与 T0 基线逐字一致、历史记忆内容摘要与 v5 快照逐字一致 | §0.6 完整只读复核 |

**因此本报告的读法**：§2–§9、§12–§15 中大量 v5 证据是 **T0 的真实历史快照**，全部保留、不删改、不重写为「曾经是 v5」的模糊表述；它们准确描述了审计执行期的状态，也是判定 20:23:18 变更幅度与数据完整性的**基线**。§0.6 给出 T1 的完整复核；§10 / §11 / §16 按 T1 实际状态给出最终结论。

**流程定性**：任务书明确规定「本次审计完成后停止，不得自行开始迁移」「最终迁移决策由项目负责人和 ChatGPT 审核后决定」。20:20–20:23 的变更**未经该审批、未经本次审计授权、执行者身份未查明**，属于审计期间的外部并发写入，已登记为 §9 R-17（P0 流程事件）。本次审计在发现变更后**只做了只读复核，未执行任何回滚、备份、清理或补迁移**。

> **A 是状态事实判定，不是验收结论**：它不表示迁移合规、不表示已通过验收、不表示建议交付，也不改变「本次审计全程只读」这一事实。

---

## 0. 结论速览 · 任务书核心问题表（双时点）

| 检查项目 | 检查结果 |
|---|---|
| 项目代码最新目标版本 | **v6**（T0 = T1，未变；`jme/app/database/migrations.py:337` `version=6`、`:659` `code_version = MIGRATIONS[-1].version`） |
| v4 迁移脚本 | **存在**（T0 = T1；`migrations.py:212-226`，`version=4, name="hybrid_vector_index"`，内嵌 Python） |
| v5 迁移脚本 | **存在**（T0 = T1；`migrations.py:228-335`，`version=5, name="memory_lifecycle"`，内嵌 Python） |
| v6 迁移脚本 | **存在**（T0 = T1；`migrations.py:337-492`，`version=6, name="memory_security_gate"`，内嵌 Python）。**T1 另新增独立可执行入口** `jme/scripts/upgrade_to_v6.py`（411 行，20:22:47 落盘） |
| 实际数据库文件路径 | **`D:/JarvisAI/jme/data/jme.db`**（T0 = T1；**文件级【已验证】**，运行时 `load_settings()` 绝对路径解析属【推断】，见 §6.1） |
| 实际数据库 Schema 版本 | **T0 = v5**（`schema_migrations` 1..5、`jme.schema_version='5'`）；**T1 = v6**（`schema_migrations` 1..6、`jme.schema_version='6'`，version=6 记录时间戳 `2026-11-12T12:23:18.692845+00:00`） |
| v6 是否已经执行 | **T0 = 否**（无 version=6、对象 0/18、列 0/11）；**T1 = 是**（version=6 记录 + 对象 18/18 + 列 11/11 + `integrity_check=ok`） |
| 数据库结构是否符合 v6 | **T0 = 否**（完整 v5，v6 部分为零，非「部分符合」）；**T1 = 是**（18/18 对象、11/11 新列、业务行数零丢失、内容摘要与 v5 快照一致、`foreign_key_check=[]`） |
| 是否存在自动迁移 | **JME 启动链路：否**（T0 = T1；`create_app()` 零连接、四入口 `MigrationBlocked`、无启动期版本门禁）。**但存在显式人工写入通道**：`upgrade_to_v6.py`（T1 新增，默认 dry-run，`--apply` 才写）。**App 侧独立 expo-sqlite 库：是**（`connection.ts:17` → `migrate.ts:61`，另一套库） |
| 是否可以安全迁移 | **T0 = 不可以 / 需要补充条件**（§11 原 11 条前置条件）；**T1 = 迁移已被外部进程执行，未经本审计授权与项目审批**，问题性质转为事后追溯、验收与回滚点核验（§11 重写） |

> 任务书三条判据在 **T0** 逐条成立：**代码定义了 v6 ≠ 数据库已到 v6**；**迁移脚本存在 ≠ 迁移脚本已执行**；**`0 migration(s) applied` 日志 ≠ 数据库已达最新版本**。T0 的判定没有被后来的变更「证伪」——它是 20:10–20:20 的真实状态。**T1 的 v6 判定不依赖上述任何一条被禁用的推理**，而是依赖 `schema_migrations` 中新增的 version=6 执行记录、`sqlite_master` 中 18/18 个 v6 对象、11/11 个新列，以及内容摘要比对（§0.6）。三维度证据见 §13。

---

## 0.6 T1 复核 · v6 迁移完整性与数据保留（全部只读）

复核命令见 §15 C6 / C7。复核时间 `2026-11-12 20:28:06` 与 `20:28:39` GMT+8，连接方式 `mode=ro` + `PRAGMA query_only=ON`。

### 0.6.1 T0 → T1 状态逐项对比

| 指标 | T0（v5 基线） | T1（20:28 实测） |
| --- | --- | --- |
| `jme.db` 字节数 | 245760 | **434176** |
| `jme.db` SHA-256 | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` | `8ee8f6873df90e3c230e3a9a72fd7154b414ae52bb549389d064370837fc2bb6` |
| `jme.db-wal` 字节数 | 914672 | **0**（已 checkpoint） |
| `jme.db-wal` SHA-256 | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（空文件） |
| `jme.db-shm` SHA-256 | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` | `fd4c9fda9cd3f9ae7c962b0ddf37232294d55580e1aa165aa06129b8549389eb` |
| 文件 mtime | `2026-11-11 11:28:45`（主库） / WAL `2026-11-11 19:14` | `2026-11-12 20:23:18` |
| `PRAGMA user_version` | 0 | **0**（未变，JME 始终不用该机制） |
| `PRAGMA schema_version`（cookie） | 58 | **87**（DDL cookie +29，与 v6 的 29 条 statements 数量吻合） |
| `PRAGMA integrity_check` | `ok` | **`ok`** |
| `PRAGMA foreign_key_check` | 未采集 | **空列表 `[]`** |
| `sqlite_master` 对象 / 表 / 索引 | 62 / 22 / 34 | **89 / 30 / 53**（+27 净增：8 表 + 10 索引 + 若干自动索引） |
| `schema_migrations` | 5 行 `[1,2,3,4,5]` | **6 行 `[1,2,3,4,5,6]`** |
| `jme.schema_version` | `'5'` | **`'6'`** |
| v6 对象 | **0 / 18** | **18 / 18**，missing=`[]` |
| v6 新列 | **0 / 11** | **11 / 11**，missing=`[]` |
| `memory_records` 列数 | 19 | **20**（+`source_candidate_id`） |
| `memory_candidates` 列数 | 17 | **27**（+10 个 v6 列） |

### 0.6.2 迁移执行记录（T1 原始回显）

```
=== SCHEMA_MIGRATIONS ===
   (1, 'initial_schema',           '2026-11-10T10:26:02.755562+00:00')
   (2, 'search_index_and_sources', '2026-11-10T10:57:04.661118+00:00')
   (3, 'memory_candidates',        '2026-11-10T11:22:42.614505+00:00')
   (4, 'hybrid_vector_index',      '2026-11-11T02:12:09.698913+00:00')
   (5, 'memory_lifecycle',         '2026-11-11T04:08:49.091838+00:00')
   (6, 'memory_security_gate',     '2026-11-12T12:23:18.692845+00:00')   ← 本次新增

=== SYSTEM_SETTINGS ===
   ('jme.fts5_enabled',   '1', '2026-11-11T04:08:49.092132+00:00')
   ('jme.schema_version', '6', '2026-11-12T12:23:18.692918+00:00')       ← 同步为 6
```

`version=6` 的 `name` 与 `migrations.py:338` 的 `name="memory_security_gate"` 逐字一致，时间戳比 `jme.schema_version` 更新早 0.000073 秒，符合「先写版本标记、再写设置」或同一事务内相邻两条写入的特征。

### 0.6.3 结构与数据完整性（T1 原始回显）

```
V6 OBJECTS      present=18/18 missing=[]
V6 NEW COLUMNS  memory_records       1/1  missing=[]
                memory_candidates   10/10 missing=[]
memory_records (20 cols) = [...原有 19 列..., 'source_candidate_id']
memory_candidates (27 cols) = [...原有 17 列..., 'scan_status','decision_version',
  'content_fingerprint','ruleset_version','required_grants_json','message_id','turn_id',
  'app_decision_reported','server_security_result','final_result']

ROW COUNTS (T0 基线 → T1)
  memory_records          35 → 35
  memory_candidates       12 → 12
  memory_audit_logs       41 → 41
  memory_sources           2 → 2
  vector_index_meta        4 → 4
  block_events / extraction_events / approval_events / grants / device_registry /
  pairing_codes / memory_rejections / secret_key_versions   各 0（v6 新表全空）
  memory_summaries / memory_corrections / memory_merges /
  memory_archive_records / memory_lifecycle_reviews          各 0（与 T0 一致）

FOREIGN KEY CHECK = []
candidate defaults = [('LEGACY_UNSCANNED', 1, '', '', 12)]
records.source_candidate_id non-null = 0
```

`scan_status='LEGACY_UNSCANNED'`、`decision_version=1`、`message_id=''`、`turn_id=''` 全部 12 条历史候选一致，与 `migrations.py:351-357` 的 DEFAULT 定义逐字吻合；历史 `memory_records.source_candidate_id` 全为 NULL，与 `:341-343` 注释「Historical rows keep NULL: their authorization info is NEVER backfilled」一致。**v6 是纯 append-only，未回写历史行。**

### 0.6.4 内容级数据完整性证明（不只是行数）

对 `SELECT id, content FROM memory_records ORDER BY id` 做与 `upgrade_to_v6.py:82-94` `_content_digest()` 相同算法的 SHA-256：

| 来源 | `MEMORY_CONTENT_SHA256` |
| --- | --- |
| T0 v5 一致性快照 `jme/backups/pre-v6-20261112-122112/jme-v5-consistent-snapshot.db` | `db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69` |
| T1 v6 主库 `jme/data/jme.db` | `db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69` |

**逐字相同**，证明 35 条历史记忆的 id 与 content 内容在迁移前后未被改写。

### 0.6.5 外部进程留下的回滚点（只读核验）

`jme/backups/pre-v6-20261112-122112/manifest.json` 原文记录的 v5 三件套哈希与本报告 T0 基线**逐字一致**：

```json
{
  "created_at_utc": "20261112-122112",
  "source": "D:\\JarvisAI\\jme\\data",
  "files": {
    "jme.db":     {"size": 245760, "sha256": "32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f"},
    "jme.db-wal": {"size": 914672, "sha256": "f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154"},
    "jme.db-shm": {"size": 32768,  "sha256": "b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283"},
    "jme-v5-consistent-snapshot.db": {"size": 323584, "sha256": "87c1def57709c3c5a5f100a9db09658cc7526a2b544547bdf020a7148c02ce38"}
  }
}
```

对 `jme-v5-consistent-snapshot.db` 只读核验：323584 B、`integrity_check=ok`、`versions=[1,2,3,4,5]`、`jme.schema_version='5'`、v6 对象 0/18、行数 35 / 12 / 41 / 2、内容摘要同上。**该快照是有效的 v5 回滚点**，且包含了 T0 时 914672 B 非空 WAL 的内容（快照 323584 B > 主库 245760 B）。这补上了 §9 R-04 / R-05 中「无一致性备份」的一项，但**不改变该操作未经审批的定性**。

### 0.6.6 新增可执行入口 `jme/scripts/upgrade_to_v6.py` 静态核验

411 行 / 16105 B / mtime `2026-11-12 20:22:47 +0800`，全仓仅自身 `:328` 的 ROLLBACK_PLAN 文本引用它，**无任何脚本、启动链路或 CI 自动调用**。

| 特性 | 位置 | 判定 |
| --- | --- | --- |
| 独立通道，不 patch `MigrationRunner` | `:4-12` docstring | 明确写「Why a separate entry point instead of re-enabling MigrationRunner.apply_pending()」，并说明重启 `apply_pending()` 会破坏 27 个启动安全测试与 P0 验收记录 |
| 默认 dry-run，`--apply` 才写 | `:343-345, :363-371` | `main()` 中不带 `--apply` 只输出 `DRY_RUN` |
| 路径显式，无隐式生产路径默认 | `:23, :342` `--db` required | 不会「猜」生产库 |
| 只读快照分支 | `:114-168, :358-359` `--verify-only` | `inspect()` 用 `mode=ro` |
| fail-closed 前置检查 | `:196-226` `precheck()` | 要求 `schema_migrations` 存在、`integrity=ok`、无 `partial_v6`、版本集合恰好 `[1,2,3,4,5]`、v6 对象为 0、必需基表齐全。**T0 主库满足全部条件，会返回 `READY`** |
| SQL 静态白名单 | `:171-193` `validate_v6_sql()` | 只允许 `ALTER TABLE ... ADD COLUMN`、`CREATE TABLE IF NOT EXISTS`、`CREATE [UNIQUE] INDEX IF NOT EXISTS`；显式排除 `RENAME` / `DROP COLUMN`。v6 的 29 条 statements 全部符合 |
| 单事务 + 幂等 | `:229-238, :260-291` | `BEGIN IMMEDIATE`，任一条失败整体 rollback 且不留 version=6；`duplicate column name` / `already exists` 视为幂等跳过 |
| 版本标记与设置写入 | `:269-286` | INSERT `version=6` + UPDATE/INSERT `jme.schema_version='6'` —— **这修正了 §4.3 中「生产代码不写该键」的表述** |
| 事后校验 | `:293-320` | 校验版本集合、v6 对象数、integrity、行数、内容摘要、`jme.schema_version` |
| 回滚计划 | `:323-335` `ROLLBACK_PLAN` | 文件级三件套恢复（非 DROP / 非重建表）+ `p1.v6_governance_enabled='0'` 逻辑停用 |

**【推断，非已验证事实】** 迁移由该脚本 `--apply` 执行的可能性极高：脚本 20:22:47 落盘、主库 20:23:18 变更（相隔 31 秒）、变更特征（version=6 时间戳、`jme.schema_version` 同步、WAL checkpoint 归零、18/18 对象、11/11 列、append-only 无历史行改写）与其 `apply()` 行为逐项吻合，且工作区无其它 v6 写入入口。但本次审计**未捕获进程命令行、未找到执行输出日志**（全仓 grep `STATUS=UPGRADED` / `DATA_COMPATIBLE=True` / `STATEMENTS executed` 无命中），故不把「执行者 = 该脚本」写成已验证事实。

---

## 1. 审计目标

按任务书第一节，确认以下六项：

1. 当前项目代码定义的最新数据库 Schema 版本。
2. 是否存在 v4、v5、v6 的迁移脚本。
3. 当前实际使用的数据库文件，其真实 Schema 版本。
4. v6 迁移是否已执行、是否执行完整。
5. 代码已支持 v6 而数据库停留旧版本时，明确指出差异。
6. 判断当前开发环境是否具备安全迁移至 v6 的条件。

任务书同时要求：本任务仅做只读检查，不执行任何数据库迁移；分别给出**代码版本**、**数据库实际版本**、**迁移执行记录**三个维度的证据；特别核对 `PRAGMA user_version` 与项目自定义版本记录是否一致，且不得假设二者同一套机制；最终在 A/B/C/D/E 中单选一种结论，不得编造证据。

---

## 2. 审计范围

### 2.1 纳入范围

| 类别 | 具体对象 |
| --- | --- |
| 迁移代码 | `jme/app/database/migrations.py`（772 行 / 35416 字节 / mtime 2026-11-12 17:15:11 +0800）、`jme/app/database/models.py`、`jme/app/database/connection.py`、`jme/app/database/backup.py` |
| 启动链路 | `jme/app/main.py`（144 行）、`jme/app/init_db.py`（24 行）、`jme/app/container.py`、`jme/app/config.py`（209 行）、`jme/scripts/start.ps1`、`jme/scripts/start_lan_test.ps1` |
| 业务读取点 | `jme/app/services/system_service.py`、`jme/app/services/migration_service.py`、`jme/app/core/production_guard.py` |
| 版本相关测试 | `jme/tests/conftest.py`、`jme/tests/_fixtures/schema_factory.py`、`jme/tests/test_migration.py`、`jme/tests/test_db.py`、`jme/tests/test_security_gate.py`、`jme/tests/test_startup_safety.py` |
| SQL 文件 | 全仓库 `*.sql` 仅 1 个：`docs/spec/schema/v1_init.sql` |
| 实际数据库 | `D:/JarvisAI/jme/data/jme.db`、同目录 `jme.db-wal` / `jme.db-shm`（**T0** 245760 / 914672 / 32768 B；**T1** 434176 / 0 / 32768 B） |
| 备份库（旁证） | `jme/backups/` 3 个 + `jme-backups/` 4 个，逐一定位只读查询 |
| **T1 新增对象（审计期间出现）** | `jme/scripts/upgrade_to_v6.py`（411 行，20:22:47）、`jme/backups/pre-v6-20261112-122112/manifest.json` + `jme-v5-consistent-snapshot.db`（323584 B，20:21:12）——均只做静态阅读与只读查询 |
| 历史审计（引用） | `deliverables/reports/P0-03A-Remediation-Consolidated-Report.md`、`JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md`、`JarvisAI-Memory-2-Phase-0A-Engineering-Baseline-Audit.md`、`JARVISAI_MASTER_STATUS.md` |

### 2.2 排除范围（任务书第五节禁止项）

未执行：数据库迁移、任何数据库写入、创建/删除/重建数据库、数据库初始化、备份/恢复/数据清理、启动生产服务、修改迁移脚本/模型/配置文件、修改生产数据库、为获取版本信息而调用可能产生写入副作用的业务接口、任何 pytest 用例。

特别说明：`/api/v1/health` 未调用。`jme/app/services/system_service.py:22-29` 的 `health()` 会先执行 `self.manager.verify_connection()`（打开 SQLAlchemy Engine 连接），而 `jme/app/database/connection.py:19-28` 的全局 `connect` 监听会执行 `PRAGMA journal_mode=WAL` 等带赋值 PRAGMA，**具有库头写入副作用**。因此本次版本证据全部来自 `sqlite3` 只读 URI 直连，不来自 health 接口。

### 2.3 只读保证与实测结果

所有数据库检查均使用 `sqlite3.connect("file:/D:/JarvisAI/jme/data/jme.db?mode=ro", uri=True)` + `PRAGMA query_only=ON`，只执行 `SELECT`、`PRAGMA user_version`、`PRAGMA schema_version`（无赋值）、`PRAGMA integrity_check`、`PRAGMA table_info`、`PRAGMA foreign_keys`（无赋值）、`PRAGMA journal_mode`（无赋值查询）、`PRAGMA page_size`。未执行任何带赋值 PRAGMA，未执行 `CREATE/INSERT/UPDATE/DELETE/DROP/ALTER/REPLACE/VACUUM/ATTACH`。

主库三件套检查前后 SHA-256 与字节数**全部逐字一致**：

| 文件 | 字节数（前/后） | SHA-256（前/后一致） |
| --- | --- | --- |
| `jme.db` | 245760 / 245760 | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` |
| `jme.db-wal` | 914672 / 914672 | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` |
| `jme.db-shm` | 32768 / 32768 | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` |

`FILE UNCHANGED (before==after) = True`。原始回显见 §15 命令 C1。

主 Agent 与子 Agent B 各自独立执行了等价的哈希守卫，结论一致。B 采用 **PRE / POST / FINAL 三采样点**（`sqlite3` 只读连接前后各一次、进程结束前再一次），三采样点全部为 `True`；主库三件套的 SHA-256 与既有基线 `JarvisAI-Memory-2-P0-03-Implementation-Report.md:320-322` 逐字一致。

**必须披露的限制（不掩盖）**：子 Agent B 实测 `jme.db-shm` 的 mtime 为 `2026-11-12 20:17:33 +0800`，晚于既有报告基线记录的 `2026-11-11 23:52:10`，但其字节数与 SHA-256 与基线**逐字一致**。`migrations.py:650-655` 的 docstring 也明确承认「只读 URI 打开 WAL 库时仍可能触碰 -shm 文件，故不能保证 -shm 字节完全不变」。因此本次只能证明**内容零变更**（字节数 + SHA-256 全等），**不能证明文件元数据零变更**；这与既有报告 `P0-03A-Remediation-Consolidated-Report.md:126` 记录的 P-02 / RK-19 边界一致。本报告不把「文件级零副作用」扩大为「绝对零访问」，见 §12 #8。

另一处技术细节：项目 `migrations.py:611-621` 的 `_readonly_uri()` 生成 `file:/D:/JarvisAI/...?mode=ro`（盘符前带前导 `/`），子 Agent B 与本报告 §15 C1 使用 `file:/D:/...?mode=ro` 形式也连接成功；团队指定的 `file:D:/...?mode=ro` 形式同样可用，三者均为只读 URI，不影响结论。

**⚠ 时效限定**：本节全部哈希与「零变更」结论的适用范围是 **T0（20:10–20:20）**。20:23:18 外部进程写入后主库内容已变，T0 基线哈希失效；T1 的新哈希与完整复核见 §0.6.1、风险登记见 §9 R-18。本节证据保留原样，用于证明「本次审计的检查动作本身没有改动数据库」，**不用于断言 T1 之后数据库仍未被改动**。

---

## 3. Agent 分工及执行情况

| 角色 | 任务书分工 | 实际执行 | 状态 |
| --- | --- | --- | --- |
| 主 Agent | 范围界定、派发、交叉核对、汇总结论、不得执行迁移 | 已完成：侦察真实目录结构、派发三路只读子 Agent、独立复跑主库只读查询（§2.3 / §6.2-6.4）、独立复跑备份库版本对照（§6.5）、独立复跑 v4/v5/v6 结构命中率（§7.1）、独立核验启动链路与测试夹具、三维度证据整合、单选结论 | **完成** |
| 子 Agent A | 迁移代码审计：版本定义、`migrations.py`、全部迁移脚本、v4/v5/v6、顺序依赖、缺失/跳跃/重复 | 并行派发，只读约束（禁改文件、禁调用 `load_settings()`、禁执行迁移）。**已回报完整报告**：确认 v1..v6 内嵌定义、无缺号/重复、v6 29 条 statements、App 侧另一套 v1..v6 体系、`test_migration.py` 的 `schema_version==5` 是导出文档格式版本、`models.py` 未覆盖 v6 的 8 张新表 | **已回报并整合**（§4.4 / §5 / §7.3） |
| 子 Agent B | 实际数据库审计：路径配置、文件存在性、Schema 版本、表结构、迁移记录表、结构比对；严格只读 | 并行派发，规定 `mode=ro` + `query_only=ON` + 前后 SHA-256 校验。**已回报完整报告**（5 段只读脚本 + 全程真实回显）：路径证据分级、`PRAGMA user_version=0`、cookie=58、`integrity_check=ok`、`schema_migrations` 1..5、`jme.schema_version='5'`、v4/v5 结构完整、v6 对象 0/18 + 列 0/11、7 个备份库版本对照、PRE/POST/FINAL 三采样点哈希全等；与主 Agent 独立实测**逐字一致** | **已回报并整合**（§2.3 / §6 / §7） |
| 子 Agent C | 启动与迁移触发链路：`create_app()`、自动初始化/建表/修复/索引重建、绕过入口 | 并行派发，纯静态代码链路分析，禁启动进程。**已回报完整报告**：完整调用链、无启动期版本门禁、`GET /health` 未认证、运行时写入口、`restore_db.py --force`、README 与代码矛盾、测试夹具在 `create_app()` 之前就建表、历史备份精确行号 | **已回报并整合**（§8 / §9 / §5.4） |

**交叉核对方式**：主 Agent 对三路子 Agent 的每一个必答项都独立复跑了等价的只读命令或等价的源码读取，不依赖任何单一 Agent 的自报结论。本报告全部数字、哈希、行号、回显均来自主 Agent 实际执行的工具输出；三路子 Agent 的结论若与主 Agent 实测不一致，以主 Agent 可复现实测为准并在 §13 标注差异。

**并行规则遵守**：三路子 Agent 同时派发、互不依赖；主 Agent 全程未执行迁移、未修改任何项目文件或数据库。任务书推荐的模型名（GPT-6 / DeepSeek V4.1 Flash / GLM-5.3-Flash）在本运行环境不可指定，按环境可用模型执行，不影响审计口径与证据标准。

**主 Agent 收口阶段的独立发现（三路子 Agent 均未覆盖）**：在整合完三份回执后，主 Agent 对 `jme/**/*.py` 做了一次全仓符号检索，命中 `jme/scripts/upgrade_to_v6.py` —— 一个 20:22:47 才落盘的独立可执行 v5→v6 迁移入口；随后只读复核发现主库已于 20:23:18 被外部进程迁移到 v6（§0.0 / §0.6）。三份子 Agent 定稿中的「当前代码不存在可执行迁移路径」「生产库保持 v5」在 **T0 成立**，但因它们的检查窗口早于 20:22，未覆盖该并发变更。本报告按双时点如实登记，不沿用已被时点淘汰的绝对表述，也不删除 T0 的真实证据。

---

## 4. 当前代码定义的数据库版本

### 4.1 结论

**代码定义的最新目标版本 = v6**。

证据链：

| # | 证据 | 位置 |
| --- | --- | --- |
| 1 | 模块文档字符串逐字：`MIGRATIONS 以纯数据形式保存 v1..v6 的全部 SQL` | `jme/app/database/migrations.py:3` |
| 2 | `MIGRATIONS: Tuple[Migration, ...] = (` 元组，含 6 个 `Migration` 实例 | `migrations.py:50-493` |
| 3 | 版本号定义：`version=1` / `2` / `3` / `4` / `5` / `6` | `migrations.py:52, 139, 181, 212, 228, 337` |
| 4 | `code_version = MIGRATIONS[-1].version`，即运行时认定的代码版本取元组末元素 | `migrations.py:659` |
| 5 | `inspect_schema()` 状态判定 `elif max_version == code_version and 6 in applied_set: status = "COMPATIBLE"` | `migrations.py:716-717` |
| 6 | 历史备份副本 `.workbuddy/p0-03a-remediation-backup/migrations.py:3` 同样写 `v1..v6`，`:334` 有 `version=6`，`:656` 有 `code_version = MIGRATIONS[-1].version` | 备份副本（非当前代码依据，仅证明 v6 定义非本次新增） |

### 4.2 完整迁移链路（v1 → v6，无缺号、无重复、无跳跃）

| 版本 | name | 定义行号 | SQL 要点 |
| --- | --- | --- | --- |
| v1 | `initial_schema` | `migrations.py:52` | `system_settings`、`memory_sources`、`memory_records`、`memory_audit_logs` 及基础索引；含 FTS5 可选语句 |
| v2 | `search_index_and_sources` | `migrations.py:139` | FTS5 检索索引与中文分词表、source 索引 |
| v3 | `memory_candidates` | `migrations.py:181` | `memory_candidates` 表 + `idx_candidates_status` / `_conversation` / `_type`（`:206-208`） |
| v4 | `hybrid_vector_index` | `migrations.py:212` | `memory_records` 加 `vector_status`、`vector_updated_at`；`idx_memory_records_vector_status`；`vector_index_meta` 表（`:215-224`） |
| v5 | `memory_lifecycle` | `migrations.py:228` | 5 张生命周期表 + 9 个索引；`memory_records` 加 `forgotten_at`、`forget_reason`、`merged_into`（`:330-333`） |
| v6 | `memory_security_gate` | `migrations.py:337` | 8 张新表 + 10 个索引 + 11 个新列，详见 §5.3 |

全部迁移 SQL **以 Python 字符串元组形式内嵌**在 `migrations.py` 的 `Migration.statements` 中，仓库内不存在 v4/v5/v6 的独立 `.sql` 迁移文件。全仓库唯一 `.sql` 文件 `docs/spec/schema/v1_init.sql` 是 **JarvisAI V1.0（Expo / 移动端）数据库设计草案**，其表为 `app_settings` / `providers` 等，与 JME 的 `system_settings` / `memory_records` 完全不同；该文件 `:340` 有 `PRAGMA user_version = 1`，但主库实测 `user_version = 0`，证明它从未应用到 JME 库。**不得把该文件算作 JME 的迁移脚本。**

### 4.3 三套「版本号」必须分开（任务书第六节特别要求）

| 机制 | 实测/定义值 | 性质 | 证据 |
| --- | --- | --- | --- |
| `PRAGMA user_version` | **0** | SQLite 用户自定义整数；JME **完全未使用**该机制 | 主库只读查询；`docs/spec/schema/v1_init.sql:340` 属另一套系统 |
| `PRAGMA schema_version` | **58** | SQLite 内部 **schema cookie**（每次 DDL 递增的内部计数器），**不是应用版本号** | 主库只读查询；`jme/tests/test_startup_safety.py:155-156` 也把它当作结构快照指标使用 |
| `schema_migrations` 表 | max = **5** | 项目自定义版本**事实来源** | `migrations.py:4` 逐字：`schema_migrations 仍是版本事实来源`；`migrations.py:536-540` `_applied_versions()`；`migrations.py:630-645` `current_version()` |
| `system_settings.jme.schema_version` | **T0 = '5'；T1 = '6'** | 项目自定义版本镜像。`jme/app/` 生产代码**不写**该键（只读 `schema_migrations`，`migrations.py:630-645`），测试夹具 `schema_factory.py:439` 会写；**T1 新增的 `jme/scripts/upgrade_to_v6.py:274-285` 会在 `--apply` 时 UPDATE/INSERT 该键为 6**。T0 的 `'5'` 是旧版迁移器留下的历史遗留值，T1 实测已被同步为 `'6'` | T0 / T1 主库只读查询；`schema_factory.py:439`；`upgrade_to_v6.py:274-285`；§0.6.2 |
| `SUPPORTED_SCHEMA_VERSION = 5` | 5 | **导入/导出 JSON 文档格式版本**，与数据库 Schema 版本无关 | `jme/app/services/migration_service.py:44, 184, 240-242` |
| `test_migration.py` 的 `schema_version == 5` | 5 | 上一条的**文档格式断言**，不是数据库版本断言 | `jme/tests/test_migration.py:28, 41, 73, 113, 147` |
| FTS5 shadow 表 `*_config` 的 `('version', 4)` | 4 | **FTS5 索引内部格式版本**，与业务 Schema 版本无关；`memory_records_fts_config` 与 `memory_records_fts_zh_config` 各 1 行，值均为 `('version', '4')` | 主库只读查询（子 Agent B 实测） |
| `vector_index_meta` 表内容 | 非版本号 | 4 行运行状态：`active_embedding_dimension='512'`、`active_embedding_model='BAAI/bge-small-zh-v1.5'`、`last_rebuild_at='2026-11-11T10:28:13.703444+00:00'`、`rebuild_status='completed'` | 主库只读查询（子 Agent B 实测） |

**一致性判定**：项目自定义的两套记录（`schema_migrations` max=5、`jme.schema_version='5'`）**当前一致**；`PRAGMA user_version=0` 与它们**不是同一套机制**，不构成「不一致」；`PRAGMA schema_version=58` 是 DDL cookie，也不构成「不一致」。备份库对照进一步证明 cookie 不能当版本号：`jme/backups/jme-20261111-093321.db` 的 cookie=1 但版本集合是 1..3，`jme-backups/JME-4-pre-dev-20261111-093257/data/jme.db` 的 cookie=36 但版本集合同样是 1..3。

**T0 的一致性是历史巧合，不是机制保证**：T0 时 `schema_migrations` 由旧版迁移器写入，`jme.schema_version` 在 `jme/app/` 生产代码中无人写入（只有测试夹具 `schema_factory.py:439` 会写），二者无事务绑定、无代码级同步。若一次迁移只写 `schema_migrations`，该键会停留在 `'5'`。**T1 该风险已消除**：`upgrade_to_v6.py:274-285` 在同一事务里显式 UPDATE/INSERT `jme.schema_version='6'`，T1 实测两套记录均为 6、一致（§0.6.2）。该风险在 T0 登记为 §9 R-10，T1 状态见同一行。

### 4.4 两套独立的 v1..v6 迁移体系（子 Agent A / C 交叉发现）

仓库内存在**两套互不相关、恰好都编号为 v1..v6** 的迁移实现，必须分开判定，否则「项目代码最新目标版本」会被误读：

| 维度 | JME 服务端（本次审计对象） | App 侧 expo-sqlite（另一套库） |
| --- | --- | --- |
| 代码位置 | `jme/app/database/migrations.py` | `src/services/database/migrations.ts`（v1..v5）+ `migrations_v6.ts`（v6）+ `migrate.ts` |
| 版本常量 | `MIGRATIONS[-1].version = 6`（`:659`） | `CURRENT_SCHEMA_VERSION = 6`（`migrate.ts:9`）、`TARGET_SCHEMA_VERSION = 6`（`migrations.ts:195`） |
| 版本机制 | `schema_migrations` 表（事实来源），`PRAGMA user_version` **不使用** | **`PRAGMA user_version`** 读写（`migrate.ts:48-49` `getSchemaVersion()`、`migrate.ts:57-58` `setSchemaVersion()`），另有 `schema_migrations` 审计表 |
| 数据库文件 | `D:/JarvisAI/jme/data/jme.db` | `jarvisai.db`（expo-sqlite，移动端） |
| 自动迁移 | **否**，四入口硬阻断 | **是**：`connection.ts:17` 首次 `getDatabase()` 时执行 `runMigrations(db)`，逐版 `setSchemaVersion()`，逐版 INSERT `schema_migrations` |
| v6 内容 | 安全门禁 8 表 + 10 索引 + 11 列 | 记忆审计 / 隐私事件 / 预算令牌 / FTS 与 `memories_fts` 重建（`migrations_v6.ts:6,18,21,25,34,41,47,60,75,82`） |
| 相关测试 | `jme/tests/` | `tests/database/migrations.test.ts`、`tests/database/migrations-v6.test.ts`（`tests/database/migrations-v6.test.ts:9` 断言 `CURRENT_SCHEMA_VERSION` 为 6） |
| 初始 SQL 草案 | 无 | `docs/spec/schema/v1_init.sql`（`app_settings` / `providers` 等，`:340` `PRAGMA user_version = 1`） |

**本报告的「实际数据库」结论仅针对 `jme/data/jme.db`。** App 侧 `jarvisai.db` 是否已达 v6 未在本次只读检查范围内（未发现该文件存在于工作区），列为 §12 未完成事项。任务书特别要求核对的 `PRAGMA user_version` 与自定义版本是否一致，在 JME 侧的答案是：JME 根本不使用 `user_version`（恒为 0），版本事实来源是 `schema_migrations`；`user_version` 只属于 App 侧体系。

---

## 5. v4、v5、v6 迁移脚本检查结果

### 5.1 存在性结论

| 版本 | 是否存在 | 载体 | 独立 `.sql` 文件 |
| --- | --- | --- | --- |
| v4 | **存在** | `migrations.py:211-226` `Migration(version=4, name="hybrid_vector_index")` | 无 |
| v5 | **存在** | `migrations.py:227-335` `Migration(version=5, name="memory_lifecycle")` | 无 |
| v6 | **存在** | `migrations.py:336-492` `Migration(version=6, name="memory_security_gate")` | 无 |

迁移链路无缺号（1,2,3,4,5,6 各一次）、无重复版本号、无顺序错乱。`migrations.py:707` 的 `missing_middle = bool(set(range(1, max_version + 1)) - applied_set)` 用于运行时检测缺号。

### 5.2 v4 / v5 目标结构（用于 §7 比对）

- v4：`memory_records.vector_status`（`NOT NULL DEFAULT 'PENDING'`）、`memory_records.vector_updated_at`、`idx_memory_records_vector_status`、`vector_index_meta` 表（`migrations.py:215-224`）。
- v5：`memory_summaries`、`memory_corrections`、`memory_merges`、`memory_archive_records`、`memory_lifecycle_reviews` 5 张表（`:233, :259, :282, :300, :316`），对应 **10 个索引**（`:254-256` 3 个、`:277-279` 3 个、`:297` 1 个、`:312-313` 2 个、`:328` 1 个），`memory_records` 加 `forgotten_at`、`forget_reason`、`merged_into`（`:330-333`）。v5 共 **18 条 statements**（5 建表 + 10 建索引 + 3 ALTER）。

### 5.3 v6 目标结构（精确清单）

**新增列 11 个**：

| 表 | 列 | 定义行 |
| --- | --- | --- |
| `memory_records` | `source_candidate_id` | `:343` |
| `memory_candidates` | `scan_status` | `:351` |
| `memory_candidates` | `decision_version` | `:352` |
| `memory_candidates` | `content_fingerprint` | `:353` |
| `memory_candidates` | `ruleset_version` | `:354` |
| `memory_candidates` | `required_grants_json` | `:355` |
| `memory_candidates` | `message_id` | `:356` |
| `memory_candidates` | `turn_id` | `:357` |
| `memory_candidates` | `app_decision_reported` | `:358` |
| `memory_candidates` | `server_security_result` | `:359` |
| `memory_candidates` | `final_result` | `:360` |

**新增表 8 张**：`block_events`（`:365`）、`extraction_events`（`:381`）、`approval_events`（`:401`）、`grants`（`:432`）、`device_registry`（`:458`）、`pairing_codes`（`:471`）、`memory_rejections`（`:478`）、`secret_key_versions`（`:484`）。

**新增索引 10 个**：`uq_memory_records_candidate`（`:344`）、`idx_candidates_scan_status`（`:361`）、`uq_block_events_turn`（`:375`）、`idx_block_events_message`（`:377`）、`uq_extraction_events_turn`（`:394`）、`idx_extraction_events_conversation`（`:397`）、`uq_approval_success`（`:424`）、`idx_approval_unknown`（`:428`）、`idx_approval_idem`（`:429`）、`idx_grants_candidate`（`:457`）。

以上 18 个「v6 对象」与 `migrations.py:565-573` 的 `_V6_OBJECT_NAMES` 元组逐字一致，代码自身用它做 `partial_v6` 残留检测（`:576-587, :689-691, :705`）。

v6 共 **29 条 statements**（11 条 `ALTER TABLE ... ADD COLUMN` + 8 条 `CREATE TABLE` + 10 条 `CREATE INDEX`），逐条落在 `migrations.py:339-491`。v5 的 18 条不带 `IF NOT EXISTS`、也不带幂等标记，v6 全部新对象带 `IF NOT EXISTS`；v6 的 ADD COLUMN 幂等靠 `_column_already_present()`（`:548-560`，用 `PRAGMA table_info` 判重）实现，注释说明「SQLite has no ADD COLUMN IF NOT EXISTS」（`:549-554`）。

**回滚 SQL**：`MIGRATION_V6_ROLLBACK_SQL` 定义于 `migrations.py:499-519`，含 **10 条 `DROP INDEX`**（`:500-509`）、**8 条 `DROP TABLE`**（`:510-517`）、**1 条 `DELETE FROM schema_migrations WHERE version = 6`**（`:518`），共 19 条；注释逐字说明「Manual, human-executed rollback for v6」「drops only objects introduced by v6 and never touches historical rows」（`:495-498`）。**该回滚 SQL 是数据常量，不是可执行入口**——`rollback_v6()` 在 `:765-767` 无条件抛 `MigrationBlocked`。

**回滚能力的结构性缺口**：19 条回滚语句里**没有任何 `DROP COLUMN`**，也**没有删除 `jme.schema_version` 中 v6 标记**。也就是说人工执行 `MIGRATION_V6_ROLLBACK_SQL` 后，v6 添加的 11 个列仍会永久残留在 `memory_records` / `memory_candidates` 上；`migrations.py:497-498` 的注释也承认「SQLite builds without DROP COLUMN must rebuild the two altered tables instead」，但未在回滚 SQL 中提供重建语句。回滚后的库不是干净的 v5，需要额外人工处理。已列入 §9 R-14。

### 5.4 关键：定义了 v6 ≠ 能执行 v6

`migrations.py:1-15` 模块文档明确「第一阶段：只读检视 + 全量阻断」「本阶段不执行其中任何语句」。四个写入入口全部无条件阻断：

| 入口 | 位置 | 行为 |
| --- | --- | --- |
| `MigrationRunner.apply_pending()` | `:731-744` | 函数体仅 `raise MigrationBlocked("第一阶段禁用所有 schema 迁移写入（拒绝前零数据库访问）")`；注释要求函数体内零 I/O、不得出现 `inspect_schema()` / `sqlite3.connect()` / `manager.session()` / `Engine.connect()` / 任何 SQL |
| `MigrationRunner.initialize()` | `:761-763` | `raise MigrationBlocked("第一阶段禁用数据库初始化")` |
| `MigrationRunner.rollback_v6()` | `:765-767` | `raise MigrationBlocked("第一阶段禁用 v6 回滚")` |
| `initialize_database(manager)` | `:770-772` | `raise MigrationBlocked("第一阶段禁用数据库初始化入口")` |
| `app/init_db.py` `main()` | `jme/app/init_db.py:7-20` | 打印「JME 数据库初始化已被第一阶段安全策略禁用」并 `sys.exit(2)` |

保留的只读诊断入口：`inspect_schema()`（`:647-729`，用 `mode=ro` 只读 URI 打开库，`PRAGMA` 与 `sqlite_master` 纯读）、`plan_pending()`（`:746-759`，离线诊断，检测到 v6 部分残留抛 `PartialMigrationDetected`）、`current_version()`（`:630-645`，纯 `SELECT MAX(version)`）。`plan_pending()` 明确不在 `apply_pending()` 调用链上（`:14-15, :749`）。

**历史备份副本差异**（`D:/JarvisAI/.workbuddy/p0-03a-remediation-backup/migrations.py`，P0-03A 整改前备份）：该副本同为 v1..v6、同为全量阻断，但 `apply_pending()` 在副本 `:728-740`（`:734-735` 抛 `PartialMigrationDetected`、`:740` 抛 `MigrationBlocked`）仍保留「先 `inspect_schema()` → 检测 `partial_v6`」的诊断分支，且**无 `plan_pending()`**；当前版 `migrations.py:731-744` 已改为函数体单行无条件 `raise`、零 I/O，新增 `plan_pending()` 于 `:746-759`。副本的 `MIGRATIONS` 在 `:47`、回滚常量在 `:496`（当前版对应 `:50` / `:499`）。这正是 P0-03A 整改 R2「迁移拒绝路径零数据库访问」的落地（`P0-03A-Remediation-Consolidated-Report.md:126`）。

**旧行号陷阱**：`deliverables/reports/` 下多份历史报告引用的 `migrations.py:598` / `:679` / `:728` 对应的是上述**备份版**，不是当前 772 行文件。本报告全部行号均针对当前 `jme/app/database/migrations.py`（772 行 / 35416 字节 / mtime 2026-11-12 17:15:11 +0800）。副本不是当前代码依据，历史报告的行号不得直接复用为当前证据。

另：`migrations.py:522-529` `_supports_fts5()`、`:532-540` `_ensure_migrations_table()` / `_applied_versions()`、`:548-560` `_column_already_present()` 在当前生产代码中均为**整改前遗留的零调用死代码**（由子 Agent A / C 交叉核验），只有 `inspect_schema()` / `plan_pending()` / `current_version()` 处于可达的只读路径。

**因此「代码已经支持 v6」在 T0 应精确理解为：代码已定义 v6 目标结构与迁移 SQL、ORM 已映射 v6 新增列、只读检视能识别 v6 状态；但 `jme/app/database/migrations.py` 这一条链路不允许执行任何迁移写入。**

**T1 修正（§0.6.6 / §9 R-02）**：20:22:47 外部新增 `jme/scripts/upgrade_to_v6.py`，它是**独立于 `MigrationRunner` 的可执行写入通道**——把 `MIGRATIONS` 当数据读取、静态白名单校验后单事务执行，`--apply` 时真实写入 production 库。三路子 Agent 的「当前代码无可执行迁移路径」结论在 T0 成立、T1 不再成立；该入口未经审批、未纳入验收基线。本报告不把「四入口硬阻断」等同于「全仓无写入路径」。

---

## 6. 实际数据库版本及证据

> **时点声明**：本节（§6.1–§6.5）全部数据为 **T0（2026-11-12 20:10–20:20）的 v5 快照**，是判定 20:23:18 变更幅度与数据完整性的基线，**不是报告定稿时的状态**。T1（v6）的完整复核见 §0.6。本节所有数值、哈希、行数、版本集合均逐字保留，不因后续变更而改写。

### 6.1 实际数据库文件路径（已验证，非猜测）

| 证据 | 位置 / 回显 |
| --- | --- |
| 路径配置 | `jme/app/config.py:108-109` `database_path = self.data_dir / "jme.db"`；`:156` `JME_DATA_DIR` 默认 `"data"`；`:126-130` `_resolve_data_dir()` 用 `Path.cwd()` 解析相对路径；`:183` `database_url=f"sqlite+pysqlite:///{db_path.as_posix()}"` |
| 启动工作目录 | `jme/scripts/start.ps1:18` `Set-Location $ProjectRoot`（`$ProjectRoot` = `jme/`）；`:55` `& $VenvPython -m app`；脚本头部注释逐字：`This script no longer triggers database initialization or migrations. Schema/index creation is intentionally excluded (main.py starts with zero database connections).` |
| 历史启动日志 | `jme/data/jme-server.log:1` `2026-11-11T11:09:33 INFO [jme] Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)`；`jme/data/jme-lan-test.out.log:1` `2026-11-11T19:10:42 INFO [jme] Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)` |
| 文件系统 | `D:/JarvisAI/jme/data/jme.db` 存在（245760 B），同目录有 `.jme_token`、`jme.db-wal`（914672 B）、`jme.db-shm`（32768 B）；`D:/JarvisAI/data/` 只有 `.jme_token`，**无 .db 文件** |
| 测试夹具反向确认 | `jme/tests/_fixtures/schema_factory.py:38` `_PROD_DB = Path(__file__).resolve().parents[2] / "data" / "jme.db"`，即 `jme/data/jme.db` |

**路径结论与证据等级细分（任务书要求「路径不明确不得猜测」）**：

- **【已验证 · 文件级】**：`D:/JarvisAI/jme/data/jme.db` 就是既有报告反复点名的生产库。其 SHA-256 `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` 与 `JarvisAI-Memory-2-P0-03-Implementation-Report.md:320-322` 的生产库基线逐字一致；库内含 35 条记忆 / 12 条候选 / 41 条审计的真实业务数据 + 914672 B 非空 WAL；`jme/tests/_fixtures/schema_factory.py:38` 把它硬编码为 `_PROD_DB`；启动日志两处点名该路径。
- **【推断 · 运行时】**：单看 `config.py` 静态代码只能得出「运行时路径 = `cwd/data/jme.db`」这一相对规则，不能唯一确定绝对路径。本次审计进程实测 cwd = `d:\JarvisAI`、环境变量 `JME_DATA_DIR = None`；若以该 cwd 启动，`load_settings()` 会解析到 `D:/JarvisAI/data/jme.db`（该路径**无 .db 文件**）。真实服务由 `start.ps1:18` 先 `Set-Location` 到 `D:/JarvisAI/jme` 再 `-m app`，故解析到 `D:/JarvisAI/jme/data/jme.db`。**本次未发现任何活跃服务进程，无法通过进程命令行、打开句柄或环境变量 100% 验证运行时解析结果**，故该环节标为【推断】，不伪装成已验证事实。
- 结论不依赖该推断：无论取上述哪个解析结果，`D:/JarvisAI/data/jme.db` 都不存在，工作区内唯一具备生产库特征的文件就是 `D:/JarvisAI/jme/data/jme.db`。

**旁证：工作区 db 文件清单规模**（`find` 实测，排除 `node_modules`）：共 158 个 db-ish 文件，其中约 100 个是 `jme/.p1-tmp/test_*/data/jme.db`（pytest `tmp_path` 临时库，360448 / 409600 字节，mtime 2026-11-12 20:08–20:09）、3 个 `jme/backups/` 备份、4 个 `jme-backups/` 历史备份、1 个 `qdrant/collection/memories/storage.sqlite`（向量库，非业务库）、若干 `bad.db` / `empty.db` / `b.db` 测试夹具。本报告只对上述 1 个生产库下结论，其余均明确标注为备份 / 临时 / 旁证。

### 6.2 主库只读查询原始回显（命令 C1）

```
PRAGMA user_version      = 0
PRAGMA schema_version   = 58
PRAGMA integrity_check  = ok
PRAGMA page_size        = 4096
PRAGMA journal_mode     = wal
=== SQLITE_MASTER ===  object_count = 62  table_count = 22
```

`sqlite_master` 完整清单：22 张表（`memory_archive_records`、`memory_audit_logs`、`memory_candidates`、`memory_corrections`、`memory_lifecycle_reviews`、`memory_merges`、`memory_records`、`memory_records_fts` + 5 个 shadow 表、`memory_records_fts_zh` + 5 个 shadow 表、`memory_sources`、`memory_summaries`、`schema_migrations`、`system_settings`、`vector_index_meta`）、34 个索引（含 10 个 `sqlite_autoindex_*`）、6 个触发器（`memory_records_ad/ai/au`、`memory_records_zh_ad/ai/au`）。**无任何一个 v6 对象名**。

### 6.3 迁移执行记录（事实来源）

```
=== SCHEMA_MIGRATIONS ===
row_count = 5
   (1, 'initial_schema',           '2026-11-10T10:26:02.755562+00:00')
   (2, 'search_index_and_sources', '2026-11-10T10:57:04.661118+00:00')
   (3, 'memory_candidates',        '2026-11-10T11:22:42.614505+00:00')
   (4, 'hybrid_vector_index',      '2026-11-11T02:12:09.698913+00:00')
   (5, 'memory_lifecycle',         '2026-11-11T04:08:49.091838+00:00')

=== SYSTEM_SETTINGS ===
   ('jme.fts5_enabled',   '1', '2026-11-11T04:08:49.092132+00:00')
   ('jme.schema_version', '5', '2026-11-11T04:08:49.092627+00:00')
```

`schema_migrations` 表 DDL（只读回显）：

```sql
CREATE TABLE schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
)
```

与 `migrations.py:32-38` 的 `SCHEMA_MIGRATIONS_TABLE` 定义一致（唯一差别是 `IF NOT EXISTS`）。

`system_settings.jme.schema_version='5'` 的 `updated_at` 为 `2026-11-11T04:08:49.092627+00:00`，与 v5 迁移记录的 `applied_at` 仅差 0.000789 秒，说明它曾由**当时尚未被阻断的旧版迁移器**写入。T0 时 `jme/app/` 生产代码已不再写该键（唯一写入点是测试夹具 `schema_factory.py:439`），因此它在 T0 是**历史遗留快照**，不是持续维护的版本源，版本判定以 `schema_migrations` 为准。**T1 该键已由 `upgrade_to_v6.py:274-285` 更新为 `'6'`（时间戳 `2026-11-12T12:23:18.692918+00:00`）**，见 §0.6.2。

**version=6 记录不存在**。最后一次迁移为 v5，时间 `2026-11-11T04:08:49.091838+00:00`（北京时间 2026-11-11 12:08:49）。`jme.db` 文件 mtime 为 `2026-11-11 11:28:45 +0800`，`jme.db-wal` mtime 为 `2026-11-11 19:14 +0800`；只读连接已包含 WAL 内容，上述即数据库当前最新一致状态。

### 6.4 主要表行数（纯 `SELECT COUNT(*)`）

| 表 | 行数 | 表 | 行数 |
| --- | --- | --- | --- |
| `memory_records` | 35 | `memory_records_fts` | 35 |
| `memory_candidates` | 12 | `memory_records_fts_zh` | 35 |
| `memory_audit_logs` | 41 | `memory_sources` | 2 |
| `vector_index_meta` | 4 | `schema_migrations` | 5 |
| `system_settings` | 2 | `memory_records_fts_config` / `_zh_config` | 各 1 |
| `memory_records_fts_data` / `_docsize` / `_idx` | 7 / 35 / 5 | `memory_records_fts_zh_data` / `_docsize` / `_idx` | 6 / 35 / 4 |
| `memory_summaries`、`memory_corrections`、`memory_merges`、`memory_archive_records`、`memory_lifecycle_reviews` | 各 0 | | |

`PRAGMA integrity_check = ok`。库内有真实业务数据（35 条记忆、12 条候选、41 条审计），不是空库或测试库。

### 6.5 备份库版本演进旁证（均为只读，明确标注「非当前库」）

| 备份库路径（前缀 `D:/JarvisAI/`） | 字节数 | `user_version` | cookie | `schema_migrations` 版本集合 | `jme.schema_version` |
| --- | --- | --- | --- | --- | --- |
| `jme/backups/jme-live-backup.db` | 118784 | 0 | 1 | `[1, 2]` | 2 |
| `jme/backups/jme-20261111-093321.db` | 204800 | 0 | 1 | `[1, 2, 3]` | 3 |
| `jme/backups/jme-20261111-101241.db` | 217088 | 0 | 1 | `[1, 2, 3, 4]` | 4 |
| `jme-backups/JME-5-pre-dev-20261111-112845/data/jme.db` | 245760 | 0 | 1 | `[1, 2, 3, 4]` | 4 |
| `jme-backups/JME-4-pre-dev-20261111-093257/data/jme.db` | 204800 | 0 | 36 | `[1, 2, 3]` | 3 |
| `jme-backups/JME-2-pre-JME-3-20261110-190835/project/data/jme.db` | 118784 | 0 | 32 | `[1, 2]` | 2 |
| `jme-backups/JME-1-pre-JME-2-20261110-184224/project/data/jme.db` | 90112 | 0 | 19 | `[1]` | 1 |

版本演进链 v1 → v2 → v3 → v4 →（当前主库 v5）清晰，**所有备份库与主库的 `user_version` 全为 0**，再次确认项目从未使用 `PRAGMA user_version` 管理版本。cookie 值在备份库中被重置为 1（备份重建产物），证明 cookie 不可作为版本依据。

子 Agent B 独立补充的结构演进旁证（全部只读）：

| 库 | `memory_records` 列数 | `memory_candidates` 列数 | 索引数 | v6 对象命中 | `schema_migrations` 表 |
| --- | --- | --- | --- | --- | --- |
| `JME-1-pre-JME-2-.../project/data/jme.db` | 13 | — | — | 0/18 | 存在，1 行 |
| `JME-2-pre-JME-3-.../project/data/jme.db` | 14 | 17 | — | 0/18 | 存在，2 行 |
| `jme/backups/jme-20261111-093321.db` | 14 | 17 | — | 0/18 | 存在，3 行 |
| `jme/backups/jme-20261111-101241.db` | 16 | 17 | — | 0/18 | 存在，4 行 |
| `JME-5-pre-dev-.../data/jme.db` | 19 | 17 | — | 0/18 | 存在，4 行 |
| **主库 `jme/data/jme.db`** | **19** | **17** | **34**（23 显式 + 11 autoindex） | **0/18** | **存在，5 行** |

结构随版本单调增长（13 → 14 → 16 → 19 列），与 `MIGRATIONS` 的 v4 加 2 列、v5 加 3 列、v6 加 1 列的定义吻合；**所有备份库 v6 对象均为 0/18**，说明 v6 迁移从未在任何一份留存库上执行过。主库 `PRAGMA index_list` 只读检查：**孤儿索引 0 个**（23 个显式索引全部挂在现存表上，11 个为 `sqlite_autoindex_*` 主键自动索引）。

---

## 7. 数据库结构与目标结构差异

> **时点声明**：本节（§7.1–§7.3）全部为 **T0（v5）快照**。T1 的对应结果（v6 对象 18/18、新列 11/11、对象 62→89）见 §0.6.1 / §0.6.3。本节保留用于说明「迁移前缺什么」以及「20:23:18 的变更补齐了什么」。

### 7.1 逐版本目标对象命中率（只读比对命令 C2）

| 版本 | 对象（表/索引） | 列 | 判定 |
| --- | --- | --- | --- |
| v4 | **2/2**（`idx_memory_records_vector_status`、`vector_index_meta`），missing=`[]` | **2/2**（`memory_records.vector_status`、`vector_updated_at`），missing=`[]` | 完整 |
| v5 | **15/15**（5 表 + 10 索引口径，见 §5.2），missing=`[]` | **3/3**（`forgotten_at`、`forget_reason`、`merged_into`），missing=`[]` | 完整 |
| v6 | **0/18**，18 个对象全部缺失 | **0/11**，11 个新列全部缺失 | **完全未应用** |

v6 缺失对象逐字清单（顺序同 `_V6_OBJECT_NAMES`）：

```
block_events, extraction_events, approval_events, grants,
device_registry, pairing_codes, memory_rejections, secret_key_versions,
uq_memory_records_candidate, idx_candidates_scan_status, uq_block_events_turn,
idx_block_events_message, uq_extraction_events_turn,
idx_extraction_events_conversation, uq_approval_success,
idx_approval_unknown, idx_approval_idem, idx_grants_candidate
```

v6 缺失列逐字清单：

```
memory_records.source_candidate_id
memory_candidates.scan_status
memory_candidates.decision_version
memory_candidates.content_fingerprint
memory_candidates.ruleset_version
memory_candidates.required_grants_json
memory_candidates.message_id
memory_candidates.turn_id
memory_candidates.app_decision_reported
memory_candidates.server_security_result
memory_candidates.final_result
```

实际列清单（只读回显）：

```
memory_records (19 cols) = ['id','memory_type','content','summary','importance','confidence',
  'status','source_id','created_at','updated_at','accessed_at','expires_at','metadata_json',
  'search_text','vector_status','vector_updated_at','forgotten_at','forget_reason','merged_into']

memory_candidates (17 cols) = ['id','conversation_id','source_id','memory_type','content',
  'summary','importance','confidence','status','duplicate_of','conflicts_with',
  'extraction_engine','extracted_at','decided_at','decided_by','reject_reason','metadata_json']
```

### 7.2 差异结论

- 数据库是**结构完整的 v5**，不是残缺或中途失败的库：`integrity_check=ok`、v4/v5 目标对象 100% 命中、版本记录连续 1..5、两套自定义版本记录一致。
- **不存在 `partial_v6`（v6 部分残留）**：v6 对象 0/18、v6 列 0/11，`migrations.py:705` 的 `partial_v6 = bool(v6_objects_present) and 6 not in applied_set` 判定为 `False`，`inspect_schema()` 会返回 `status="PENDING_MIGRATION"`（`max_version=5 < code_version=6`，无缺号、无残留、无版本过新）。
- 因此 T0 的「数据库结构是否符合 v6」= **否**，且不是「部分符合」：v6 变更量为零。**T1 该判定反转为「是」**（§0.6.3），但 T0 的 0/18、0/11 仍是计算迁移增量的基线。

### 7.3 代码侧结构与库侧结构的直接冲突

`jme/app/database/models.py:100` 已把 `source_candidate_id` 映射进 `MemoryRecord` ORM；`:135-146` 已把 `scan_status`、`decision_version`、`content_fingerprint`、`ruleset_version`、`required_grants_json`、`message_id`、`turn_id`、`app_decision_reported`、`server_security_result`、`final_result` 10 个 v6 列映射进 `MemoryCandidate`。**但 v6 新增的 8 张表在 `models.py` 中没有任何 ORM 类**——`models.py` 共 12 个类，只覆盖 v1..v5 的实体表；v6 的 `block_events` / `extraction_events` / `approval_events` / `grants` / `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions` 由 `jme/app/repositories/security_event_repository.py` 等以原始 SQL 访问。`jme/app/api/routes/extraction.py`、`jme/app/core/security_gate.py`、`jme/app/services/approval_service.py` 均引用这些 v6 表/列。

因此代码侧与库侧的冲突有两类：① **ORM 列映射**——库缺 11 个 v6 列，任何触及这些映射的查询会报 `no such column`；② **原始 SQL 表引用**——库缺 8 张 v6 表，相关接口会报 `no such table`。此结论与既有报告 `deliverables/reports/JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md:137` 的原文一致，本次审计【引用，未做动态复验】——因为复验需要启动服务或构造 ORM 会话，属于任务书禁止行为。

---

## 8. 自动迁移与启动触发链路

### 8.1 调用链（静态，全部带文件:行号）

```
scripts/start.ps1:55  & $VenvPython -m app
  → app/__main__.py
  → app/main.py:132-140  main() → load_settings() → uvicorn.run(create_app(settings), ...)
      → app/main.py:30-129  create_app()
          :38  settings = settings or load_settings()
          :40-41  manager = DatabaseManager(settings)   ← 构造 Engine（惰性，不连接）
          :43-48  Container(...)
          :50-54  lifespan: 仅 container.close() / manager.dispose()
          :74-129  注册异常处理与路由，返回 app
      ✗ 全程无 initialize_database() / MigrationRunner / create_all / 索引重建调用
```

`jme/app/main.py:34-37` 文档字符串逐字：`Build the FastAPI app and wire routers without opening any DB connection.` / `P0-03 第一阶段：启动阶段禁止数据库初始化、迁移与索引重建。`

### 8.2 是否存在自动迁移：**否**

| 检查项 | 结论 | 证据 |
| --- | --- | --- |
| `create_app()` 是否触发数据库初始化 | **否** | `main.py:30-129` 对 `initialize_database` / `MigrationRunner.initialize` / `apply_pending` / `create_all` / `rebuild_search_index` / `inspect_schema` / `.session(` 等关键词 Grep 零命中；`:34-37` 明确零连接 |
| 是否自动执行迁移 | **否** | `migrations.py:731-744, 761-767, 770-772` 四入口全阻断；`init_db.py:20` `sys.exit(2)` |
| **是否有启动期版本检查门禁** | **否** | `main.py` 全文无版本比对、无 `check_only()`、无 `MigrationRequired`、无阻断退出。历史 P0-01 / P0-02 / P0-02A 报告建议的「库版本 ≠ 代码版本就 exit 2」方案**未落地**（`JarvisAI-Memory-2-P0-01-Startup-Migration-Safety-Audit.md:289`、`JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md:361-362` 均为建议文档，非当前代码）。**第一道门禁在迁移写入口最外层，不在启动链路**：`apply_pending()` 无条件拒绝，但服务本身不会因库是 v5 而拒绝启动 |
| 是否自动建表 / 自动修复 | **否** | `init_db.py:7-20` 打印禁用并 `sys.exit(2)`；`_ensure_migrations_table()`（`migrations.py:532-533`）与 `_applied_versions()`（`:536-540`）在**全仓生产代码零调用点，属死代码**；`SCHEMA_MIGRATIONS_TABLE`（`:32-38`）只是字符串常量；`current_version()` 注释逐字「绝不调用 _ensure_migrations_table，绝不因查询建表」（`:631`）；`:497-498` 明确「no automatic table rebuild is performed」 |
| 是否启动时重建索引 | **否** | `jme/app/database/search_index.py:43-50` 的 `rebuild_search_index()` 会 `UPDATE memory_records` + `INSERT` FTS，但**当前生产代码全仓零调用点**；`main.py` 无相关调用；`start.ps1` 头部注释明确 `Schema/index creation is intentionally excluded`。`search_index.py:4-5` 的 docstring 仍宣称启动时重建，**已过时** |
| 是否有在库文件不存在时自动创建 | 否（启动路径） | `migrations.py:662-672` `inspect_schema()` 遇库不存在直接返回 `UNINITIALIZED`，不打开连接、不建文件；但 `DatabaseManager.__init__` 的 `connection.py:36` `settings.data_dir.mkdir(parents=True, exist_ok=True)` 会创建**目录**，`config.py:143-144, :181` 的 `_load_token()` 会写 `.jme_token` 文件（均为文件系统写，非数据库写） |

### 8.3 其他可能改库的入口（逐项列出，均未触发）

| 入口 | 位置 | 风险性质 |
| --- | --- | --- |
| 全局 `connect` PRAGMA | `connection.py:19-28` | `PRAGMA foreign_keys=ON` / `journal_mode=WAL` / `busy_timeout=5000`；`journal_mode=WAL` 会改库头并可能产生 `-wal`/`-shm`。任何 Engine 连接（含 `/health`、任何需 DB 的 API）都会触发 |
| `GET /api/v1/health` | `system_service.py:22-29`、`jme/app/api/routes/health.py:13-15`、`main.py:77` | `verify_connection()` 打开连接 → 触发上述 PRAGMA；随后 `MigrationRunner.current_version()` 纯读版本。`health_router` 在 `main.py:77` 注册时**未挂 `token_dependency`，是未认证端点**，外部可直接触发带写副作用的 PRAGMA。**本次审计未调用** |
| 运行时写入口（需 token） | `jme/app/api/routes/embedding.py:53, 78`（`POST /api/v1/memories/index/rebuild`）、`jme/app/api/routes/extraction.py:75`（`POST /api/v1/memories/import`） | 索引重建端点调用 `rebuild_search_index()`（`search_index.py:43-50`，会 `UPDATE memory_records` + FTS `INSERT`）；导入端点非 dry-run 时写业务表。二者均**不经过 `apply_pending()`、无版本校验授权**，是绕过迁移门禁的直接写库路径 |
| `backup.py` | `jme/app/database/backup.py:42, 78-79, 162-163` | 以默认可读写方式 `sqlite3.connect(str(path))` 打开生产库/备份库；既有报告 `P0-02A:239-243` 判定 B-1 / B-3 为 P0、备份程序不可执行 |
| `restore_db.py --force` | `jme/scripts/restore_db.py:41-46`（`shutil.copy2` 覆盖生产库）、`:48-53`（清理 `-wal` / `-shm`） | **直接覆盖 `jme.db` 并删除 WAL/SHM 的手动入口**，风险高于任何迁移；`restore.ps1:15-16` 是其 PowerShell 包装。本次未执行 |
| 其他脚本 | `jme/scripts/backup_db.py`、`export_memories.py`、`import_initial_memories.py` | 备份/导出/导入；`import_initial_memories.py:82-90, 100-105, 265-267` 非 dry-run 会 INSERT 业务数据。本次未执行 |
| `production_guard.py` 放行开关 | `jme/app/core/production_guard.py:174-212` | 存在 `guarded_sqlite_connect` 包装；既有报告 `P0-03A-Remediation-Consolidated-Report.md:373` 记录该包装存在 `JME_ALLOW_PRODUCTION_DB=1` 放行开关【引用，未复验】 |
| 测试夹具替身 | `jme/tests/conftest.py:1318-1323, 1326-1344`、`tests/_fixtures/schema_factory.py:1-20, :383-418, :439, :514-531` | `manager` fixture 在 `client` fixture **构造 `create_app()` 之前**就调用 `schema_factory._test_only_apply_all(mgr)` 在 `tmp_path` 临时库建好全版本表；autouse `_migration_runner_sandbox` 再把**被阻断的生产迁移入口**重定向到测试专用替身（`:1344` `monkeypatch.setattr(MigrationRunner, "apply_pending", ...)`）。夹具直接执行 `MIGRATIONS` 的 SQL 文本并写入全版本 `schema_migrations` 与 `jme.schema_version`。**测试中的 v6 是临时模拟库，不是生产库**；`real_migration_gate` marker（`conftest.py:948, :1341`）跳过替身、验证真实门禁 |
| App 侧自动迁移 | `src/services/database/connection.ts:17` → `migrate.ts:61-78` | 另一套库（expo-sqlite），首次打开即逐版自动迁移并写 `PRAGMA user_version`；`migrate.ts:72-78` 有 `VERSION_TOO_NEW` 门禁（超出目标版本抛错），`migrate.ts:83-103` 逐版写 `schema_migrations` 审计表。与 JME 服务端无关，见 §4.4 |
| **T1 新增可执行迁移入口（三路子 Agent 均漏检）** | `jme/scripts/upgrade_to_v6.py:4-12, 114-226, 241-291, 338-410` | **20:22:47 落盘**，411 行。默认 dry-run、`--verify-only` 纯只读、`--apply` 才写；`--db` 必填、无隐式生产路径；`precheck()` fail-closed（版本须恰为 `[1,2,3,4,5]`、integrity ok、无 partial_v6、v6 对象为 0）；`validate_v6_sql()` 静态白名单只放行 append-only；单事务 `BEGIN IMMEDIATE` + 幂等跳过 + 失败整体回滚；执行后做版本/对象/行数/内容摘要/`jme.schema_version` 事后校验。**全仓无任何自动调用点**，是显式人工通道。20:23:18 主库变更特征与其 `apply()` 逐项吻合，但「执行者 = 该脚本」仍为【推断】（§0.6.6） |

### 8.4 `0 migration(s) applied` 日志的证据效力：**不能作为已迁移证据**

实测三处日志（只读打印）：

```
jme/data/jme-server.log:1        2026-11-11T11:09:33 ... Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)
jme/data/jme-server.log:17       2026-11-11T11:12:11 ... Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)
jme/data/jme-lan-test.out.log:1  2026-11-11T19:10:42 ... Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)
```

判定依据：

1. 该日志的语义是「**本次启动新应用的迁移条数为 0**」，不是「数据库当前版本 = 代码最新版本」。当时代码目标版本与库版本同为 v5，因此 0 条是正常结果。
2. 当前源码已**不存在** `Database ready` / `migration(s) applied` 字符串：对 `jme/app/` 与 `jme/scripts/` 全量 grep，仅命中 `jme/app/__pycache__/main.cpython-313.pyc` 与 `init_db.cpython-313.pyc` 两个**旧编译字节码**。说明该日志来自 P0-03 整改前的历史代码，与当前启动链路无关。
3. 任务书明确禁止把它当作已迁移证据。**本报告全部版本结论来自 `schema_migrations` 表、`system_settings`、只读 `sqlite_master`，不来自任何启动日志。**
4. 【推断，非已验证事实】结合日志最后时间 `2026-11-11T19:10:42`、`jme-lan-test.out.log` mtime `2026-11-11 19:21:55 +0800`、以及 `migrations.py` mtime `2026-11-12 17:15:11 +0800`，**截至 T0** 服务在 v6 相关代码定稿后未再启动。此推断与 `JarvisAI-Memory-2-Phase-0A-Engineering-Baseline-Audit.md:204` 的既有结论一致，但本次未枚举进程、未核验服务状态，故标为推断。**T1 修正**：20:20–20:23 确有外部进程活跃并写入生产库（§0.0），但该活动不等于「启动了 uvicorn 服务」——启动日志目录在 T1 未新增文件，迁移特征更符合独立脚本执行。服务是否被启动仍属未验证项（§12 #17）。
5. **更根本的语义缺陷**：历史旧版的 `applied` 计数是「`MIGRATIONS` 中版本号未出现在 `_applied_versions()` 集合里的条数」这类**集合成员判断**，不含「代码目标版本 > 库版本」的上界检查。若某版本迁移被跳过或 `MIGRATIONS` 元组被缩短，`0 applied` 依然会打印。因此该日志连「当时代码目标版本是否等于库版本」都无法证明，更不可能证明「库已达 v6」。当前源码已删除该日志（见第 2 点），但历史日志文件仍在磁盘上，容易被误引用。

---

## 9. 安全风险及阻断项

| ID | 风险 / 阻断项 | 证据 | 等级 |
| --- | --- | --- | --- |
| R-01 | **T0 存在代码与库版本错位**（代码 v6 / 库 v5，ORM 已映射 v6 列），误启动服务访问相关 API 会 `no such column`；**T1 结构错位已消除**（18/18 对象、11/11 列），但「无启动门禁导致误启动」的成因未消除 | `migrations.py:337`、`models.py:100,135,139`、主库 `PRAGMA table_info`；`P0-02A:137`【引用】 | 高（T0）→ 已缓解（T1） |
| R-02 | **T0：`migrations.py` 四入口全阻断、无可审计迁移通道**；**T1：外部新增 `scripts/upgrade_to_v6.py` 形成旁路**——默认 dry-run、fail-closed precheck、单事务、显式 `--db`，设计上可审计，但**未经审批、未纳管、未纳入验收基线**，且 `--apply` 可直接写生产库。三路子 Agent 的定稿均漏检该入口（见 §14） | `migrations.py:731-744,761-767,770-772`、`init_db.py:7-20`；`upgrade_to_v6.py:4-12, 196-226, 241-291, 343-345` | 阻断（流程） |
| R-03 | T0：`jme.db-wal` 914672 B 未 checkpoint，只复制主库的备份会丢数据；T1：WAL 归零且 v5 快照（323584 B > 主库 245760 B）含原 WAL 内容、内容摘要前后一致 → **数据未丢**。但「服务是否已停、WAL 归属」仍无进程证据 | 文件系统实测；`P0-02A:208`【引用，数值与本次实测一致】；§0.6.1 / §0.6.4 | 高（T0）→ 已缓解（T1） |
| R-04 | `backup.py:78-79,162-163` 仍以可读写方式连生产库，**程序本身未整改**（既有报告判 B-1/B-3 为 P0）；但 T1 外部进程已用另一种方式产出 `pre-v6-20261112-122112/` 一致性备份并经只读核验为健康 v5，**回滚点成立** | `P0-02A:233,239-243,276-285`【引用】；§0.6.5 | 阻断 → 部分缓解 |
| R-05 | T0：v5 副本独立验证与一致性备份未做（`MASTER_STATUS §4 #6`、RK-09）；T1：已补，但**备份与迁移动作本身均未经审批** | `JARVISAI_MASTER_STATUS.md §4 #6`；`P0-03A-Remediation-Consolidated-Report.md:443`；§0.6.5 | 阻断 → 已缓解（流程仍缺） |
| R-06 | **RK-01 / `--noconftest` 门禁全绕过（P0 未修复）**，P0-03A 整改最终验收不通过 | `JARVISAI_MASTER_STATUS.md §4 #1`；`P0-03A-Remediation-Consolidated-Report.md:17,32,38-41,408` | 阻断 |
| R-07 | `/health` 等接口会触发 `PRAGMA journal_mode=WAL`，对库头有写副作用；「读版本」不等于「零副作用」 | `connection.py:19-28`、`system_service.py:22-29` | 中 |
| R-08 | 测试夹具直接把 `MIGRATIONS` SQL 执行到临时库并写入 v6 标记；`test_security_gate.py:479-507` 的 `assert 6 in versions` 验证的是**模拟库**，不能外推到生产库 | `conftest.py:1326-1344`、`schema_factory.py:1-20,383+`、`test_security_gate.py:479-507` | 中 |
| R-09 | T0：v6 回滚只能人工执行 `MIGRATION_V6_ROLLBACK_SQL`，`rollback_v6()` 被阻断，无自动化保障。T1：新增 `upgrade_to_v6.py:323-335` 的 `ROLLBACK_PLAN`（文件级三件套恢复 + `p1.v6_governance_enabled='0'`）与已验证的 v5 快照，回滚路径实质可用；但逻辑回滚 SQL 仍缺 `DROP COLUMN`（R-14） | `migrations.py:495-519,765-767`；`upgrade_to_v6.py:323-335`；§0.6.5 | 中 → 已缓解 |
| R-10 | T0：`jme.schema_version='5'` 是**历史遗留快照**——`jme/app/` 生产代码不写该键（唯一写入点是测试夹具 `schema_factory.py:439`），若迁移只写 `schema_migrations` 会停在 `'5'`。T1：`upgrade_to_v6.py:274-285` 显式 UPDATE/INSERT 该键，实测两套记录**均为 6、一致**，风险已消除；`PRAGMA user_version=0` 始终不是兜底校验 | 主库只读回显；`migrations.py:4, 630-645`；`schema_factory.py:439`；`upgrade_to_v6.py:274-285`；§0.6.2 | 中（T0）→ 已消除（T1） |
| R-11 | **文档与代码严重矛盾**：`jme/README.md:59`（「服务启动时先做 Schema 版本检查…仅在版本兼容时自动执行必要的初始化与升级」）、`:251-254`（「启动自动建表/迁移」）、`:326-327`（「启动时全量重建索引」）、`:412-419`（`main.py` 函数表列 `ensure_schema()` / `migrate_schema()` / `rebuild_search_index()`）描述的启动行为在当前代码里**全部不存在**。运维按 README 操作会误判「启动已自动迁移」 | `jme/README.md:59, 251-254, 326-327, 412-419` 对比 `main.py:30-129` | 高 |
| R-12 | **无启动期版本门禁 + 未认证健康端点**：服务不会因「库 v5 / 代码 v6」拒绝启动；`GET /api/v1/health` 无需 token（`main.py:77` 未挂依赖），可被外部直接触发 `PRAGMA journal_mode=WAL`。历史 P0-01 / P0-02A 的门禁方案停留在建议文档，未落地 | `main.py:30-129`、`jme/app/api/routes/health.py:13-15`；`P0-02A:361-362`【引用】 | 高 |
| R-13 | **存在绕过迁移授权的写库入口**：`POST /api/v1/memories/index/rebuild`（`embedding.py:53,78`）、非 dry-run 的 `POST /import`（`extraction.py:75`）直接写库且不校验版本；`restore_db.py:41-53` 的 `--force` 会 `shutil.copy2` 覆盖生产库并删除 `-wal`/`-shm` | `embedding.py:53,78`、`extraction.py:75`、`jme/scripts/restore_db.py:41-53`、`search_index.py:43-50` | 高 |
| R-14 | **v6 回滚 SQL 不完整**：19 条语句中无 `DROP COLUMN`、无 `jme.schema_version` 回滚，人工执行后 11 个 v6 列永久残留；代码注释（`:497-498`）也承认需重建两张表但未提供重建语句；`rollback_v6()` 本身被阻断 | `migrations.py:495-519, 765-767` | 中 |
| R-15 | **两套 v1..v6 体系并存易误判**：App 侧 expo-sqlite 用 `PRAGMA user_version` 且在首次打开数据库时自动迁移（`connection.ts:17` → `migrate.ts:61-78`），与 JME 服务端 `schema_migrations` 体系完全不同。若用 App 侧的 `user_version` 语义去解读 JME 库，会得出「版本 0 = 未初始化」的错误结论 | `src/services/database/migrate.ts:9, 48-58, 61-103`、`connection.ts:17`；§4.4 | 中 |
| R-16 | `search_index.py:4-5` docstring 仍宣称「启动时重建索引」，与其函数当前零调用点的事实不符；`_supports_fts5()` / `_ensure_migrations_table()` / `_applied_versions()` / `_column_already_present()` / `SCHEMA_MIGRATIONS_TABLE` 经**主 Agent 全仓 Grep 实测**（`jme/**/*.py`）只有 `migrations.py` 中的定义行、无任何调用点，属死代码，容易被误读为「有建表逻辑」 | `jme/app/database/search_index.py:4-5`；`migrations.py:32, 522, 532, 536, 548`；§15 C5 可扩展复现 | 低 |
| **R-17** | **审计期间发生未经授权的并发写入（P0 流程事件）**：外部进程在 20:20:45–20:23:18 依次完成一致性备份、落盘可执行迁移脚本、写入生产库 v5→v6。任务书明确「最终迁移决策由项目负责人和 ChatGPT 审核后决定」「本次审计完成后停止，不得自行开始迁移」；该变更**无审批记录、执行者身份未查明**。既有 `MASTER_STATUS §4 #5` 的「历史第三方并发写入者归属未查明」风险本轮再次实际发生。**迁移结果完整不等于流程合规** | §0.0 / §0.6 / §11.3；文件 mtime 实测；全仓 grep 未找到 `STATUS=UPGRADED` 等执行输出日志 | **P0** |
| **R-18** | **审计基线在审计期间失效**：§2.3 的 T0 三件套 SHA-256 与 PRE/POST/FINAL 三采样点全等只对 20:10–20:20 有效；20:23:18 后主库 245760→434176 B、WAL 914672→0 B、SHM 内容亦变。任何在 T1 之后沿用 T0 哈希做「零变更」断言的结论都是错的。本报告已把 T1 新哈希记录在 §0.6.1 | §0.6.1；20:28:06 只读复核 | 高 |

---

## 10. 是否已迁移至 v6 的最终结论

**分两个时点回答，不合并成一句话。**

### 10.1 T0（审计执行期 20:10–20:20）：**否，未迁移，且 v6 变更量为零**

三条独立证据互相印证：

1. **代码版本**：`MIGRATIONS` 定义 v1..v6，`code_version = MIGRATIONS[-1].version = 6`。
2. **数据库版本**：`schema_migrations` 表 5 行 1..5（无 6），`system_settings.jme.schema_version='5'`，`PRAGMA integrity_check=ok`。
3. **结构事实**：v6 目标对象 0/18、v6 新列 0/11、无 `partial_v6` 残留；v4/v5 目标对象 100% 命中。

`migrations.py:647-729` 的 `inspect_schema()` 状态机在 T0 状态下必然返回 `status="PENDING_MIGRATION"`（`:719`），而非 `COMPATIBLE`（`:716-717`）。本次审计未调用 `inspect_schema()`，该判定为**基于源码状态机的静态推演**【推断，未动态执行】；但产出该状态所需的所有输入（`applied_versions=(1,2,3,4,5)`、`v6_objects_present=()`、`code_version=6`）均已由只读 SQL 实测。

### 10.2 T1（报告定稿时 20:28–20:29）：**是，已完整迁移至 v6**

四条独立证据互相印证（全部为 T1 只读实测，见 §0.6）：

1. **迁移执行记录**：`schema_migrations` 新增 `(6, 'memory_security_gate', '2026-11-12T12:23:18.692845+00:00')`；`jme.schema_version` 同步为 `'6'`（时间戳 `...692918+00:00`）。这是「迁移已执行」的直接记录，不是从代码定义或启动日志推断。
2. **结构事实**：v6 对象 **18/18**、v6 新列 **11/11**、`memory_records` 19→20 列、`memory_candidates` 17→27 列、新表 8 张全建、索引 34→53。
3. **数据完整性**：业务行数与 T0 基线逐字一致（35 / 12 / 41 / 2 / 4），`MEMORY_CONTENT_SHA256` 与 v5 一致性快照逐字相同（`db531bac...a69`），`integrity_check=ok`、`foreign_key_check=[]`，v6 默认值逐字符合定义，历史行未被回写。
4. **回滚点存在**：`pre-v6-20261112-122112/` 的 `manifest.json` + 323584 B v5 快照经只读核验为健康 v5（`versions=[1..5]`、v6 对象 0/18、`integrity_check=ok`、内容摘要一致）。

`inspect_schema()` 状态机在 T1 输入下（`applied_versions=(1,2,3,4,5,6)`、`v6_objects_present` 18 项、`max_version=6`、`code_version=6`）会返回 `status="COMPATIBLE"`（`:716-717`）。该判定同为**静态推演**【推断，未动态执行】，输入全部来自 T1 只读 SQL 实测。

### 10.3 结论的边界

- **迁移不是本次审计执行的**。本审计全程 `mode=ro` + `query_only=ON`，未执行任何 DDL/DML、未启动服务、未调用业务接口。
- **迁移未经本审计授权，也未经任务书规定的「项目负责人 + ChatGPT 审核」**。执行者身份未查明，见 §9 R-17。
- **T0 结论未被推翻**：它精确描述了审计执行期的状态，且是判定 20:23:18 变更幅度与数据完整性的基线；把 T0 的 v5 证据改写成「一直是 v6」才是伪造证据。
- **A 不等于验收通过**：结构完整 + 数据零丢失只回答「迁移是否执行完整」，不回答「是否获批、是否合规、是否可交付」。流程事件的处置见 §11。

---

## 11. 是否建议迁移及迁移前置条件

### 11.1 T0 判定：不具备条件；T1 该判定已被外部变更绕过

「当前开发环境是否具备安全迁移至 v6 的条件」在 **T0 = 不具备**。任务书明确：最终迁移决策由项目负责人和 ChatGPT 审核后决定；本次审计完成后停止，不得自行开始迁移。**本报告不含迁移命令、不含解除阻断的补丁、未执行、未授权任何迁移。**

**T1 事实**：20:20–20:23 外部进程在上述前置条件未获批的情况下，先做了一致性备份、再落盘可执行脚本、再完成了 v5→v6 迁移。因此本节的问题性质从「是否建议迁移」转为「既成迁移的事后追溯、验收与回滚点核验」。审计不替负责人做接受/回滚的决定，也不因结果看起来完整就追认流程。

### 11.2 11 条前置条件的 T0 → T1 复核

| # | 前置条件 | T0 状态 | T1 实际状态 | 依据 |
| --- | --- | --- | --- | --- |
| 1 | 项目负责人 + ChatGPT 正式审核批准 | 未进行 | **仍未进行，且迁移已在无审批下发生 → P0 流程缺口** | 任务书第八节 |
| 2 | 对「全部迁移入口硬阻断」做正式变更审批，提供可审计、默认拒绝的执行入口 | 未满足：四入口全阻断，无可审计通道 | 外部新增 `upgrade_to_v6.py`（默认 dry-run、fail-closed precheck、单事务、显式 `--db`），设计上满足「可审计、默认拒绝」，但**未经审批、未纳入验收基线、未进版本控制审查** | `migrations.py:731-744,761-767,770-772`；`upgrade_to_v6.py:4-12, 196-226, 343-345` |
| 3 | 备份/恢复程序整改并实际执行一次含主库 + WAL + SHM 的一致性备份 | 未满足 | **已由外部进程补上**：`pre-v6-20261112-122112/manifest.json` + 323584 B v5 快照，只读核验健康、与 T0 基线哈希逐字一致。但 `backup.py` 自身的可读写连接问题未整改 | §0.6.5；`P0-02A:239-243` |
| 4 | 处置非空 WAL（914672 B），确认服务停止与 WAL 归属 | 未满足 | WAL 已 checkpoint 归零；v5 快照 323584 B > 主库 245760 B，含原 WAL 内容；内容摘要前后一致 → **数据未丢**。但「服务是否已停、WAL 归属」仍无进程证据 | §0.6.1 / §0.6.4 |
| 5 | RK-01（`--noconftest` 全绕过）修复或固定验收命令白名单 | 未满足：P0 未修复 | **仍未修复** | `MASTER_STATUS §4 #1` |
| 6 | 明确 v6 部分失败的回滚路径 | 未满足：`rollback_v6()` 阻断、只有 19 条人工 SQL | **实质具备回滚点**：新增 `upgrade_to_v6.py:323-335` `ROLLBACK_PLAN`（文件级三件套恢复 + `p1.v6_governance_enabled='0'` 逻辑停用）+ 已验证的 v5 快照。但 `MIGRATION_V6_ROLLBACK_SQL` 仍不含 `DROP COLUMN` | §0.6.5 / §0.6.6 |
| 7 | 验收清单预先定义并通过（18/18 对象、11/11 列、版本连续、integrity、行数、内容摘要、`jme.schema_version`） | 未制定；且 `jme.schema_version` 口径未裁定 | **清单由本报告 §0.6 补定义并实测全通过**；`upgrade_to_v6.py:274-285` 确实写 `jme.schema_version='6'`，口径问题由该脚本解决。但脚本本身未经审批 | §0.6.2–0.6.4 |
| 8 | 迁移前后三件套 SHA-256 留档 | T0 基线已建立 | **T0 基线哈希已失效**（主库被改写）；T1 新哈希已记录，见 §0.6.1 | §2.3 / §0.6.1 |
| 9 | 修正 `jme/README.md` 与代码矛盾的启动描述 | 未满足 | **仍未修正** | §9 R-11 |
| 10 | 补启动期版本门禁 + 封堵 `GET /health`、索引重建/导入端点、`restore_db.py --force` | 未满足 | **仍未补**，且新增 `upgrade_to_v6.py --apply` 这一更强的写入口 | §9 R-12 / R-13 / R-17 |
| 11 | 补齐 v6 回滚 SQL 的 `DROP COLUMN` 缺口或提供表重建脚本 | 未满足 | 逻辑回滚 SQL 仍未补；T1 由文件级恢复方案替代，`DROP COLUMN` 不再是唯一路径 | §9 R-14 |

### 11.3 事后必须补齐（按优先级；本次审计一项都不执行）

1. **冻结现场**：停止对 `jme/data/jme.db` 的一切写入，保留 `pre-v6-20261112-122112/` 全目录、`upgrade_to_v6.py`、`manifest.json` 及 20:23:18 前后的所有日志，不做清理、不做补迁移、不做回滚。
2. **追溯执行者**：查明 20:20–20:23 的进程/终端会话/文件属主，确认是否确由 `upgrade_to_v6.py --apply` 执行（当前为【推断】），确认是否存在任何形式的审批记录。这与既有 `MASTER_STATUS §4 #5` 的「历史第三方并发写入者归属未查明」是同一类风险。
3. **追溯性审核**：由项目负责人 + ChatGPT 对既成迁移三选一裁定 —— **接受**（补全审批/文档/回归测试）、**回滚**（按 `ROLLBACK_PLAN` 用 v5 快照做文件级恢复）、**保留待验**（冻结但暂不交付）。
4. 若裁定接受：把 `upgrade_to_v6.py` 纳入版本控制与验收基线，补审批记录、修正 `jme/README.md`、补启动期版本门禁、修 RK-01、把 §0.6 的验收清单固化为可重复执行的检查脚本。
5. 若裁定回滚：用 `pre-v6-20261112-122112/` 的 v5 快照做文件级三件套恢复，再用 `upgrade_to_v6.py --db <path> --verify-only` 复核 `versions=[1,2,3,4,5]`、`v6_object_count=0`、`integrity=ok`、内容摘要 `db531bac...a69`。
6. 无论哪种裁定：更新 `JARVISAI_MASTER_STATUS.md` 并登记 P0 流程事件（本审计未改任何台账文件）。

### 11.4 状态台账更新（合并进本报告，未写入台账文件）

任务书第五节禁止修改任何项目文件，故 `JARVISAI_MASTER_STATUS.md` **未改动**。以下为建议合并的状态更新，供负责人审核后自行写入：

| 字段 | 台账现值 | 本次审计确认值 |
| --- | --- | --- |
| 生产数据库（T0） | `v5，三件套 SHA 与 P0-02A 基线逐字一致` | **v5，首次由只读 SQL 直接验证**（此前 `P0-02A:11` 标注「任务书给定，未通过副本独立验证」、`JarvisAI-2.0-OpenSource-Research.md:61` 标注 `[基线·推断]`），升级为 `[实测·已验证]`；哈希见 §2.3 |
| 生产数据库（T1） | 台账无此字段 | **v6**（20:23:18 外部写入）：`schema_migrations` 1..6、`jme.schema_version='6'`、18/18 对象、11/11 列、数据内容摘要不变、有 v5 回滚点 |
| 代码目标版本 | 未在台账单列 | **v6**（T0 = T1 未变；`migrations.py:337,659`） |
| v6 迁移状态 | 未在台账单列 | **T0 未执行 → T1 已完整执行**；执行者未查明、审批缺失（P0） |
| 第一阶段迁移策略 | `全部拒绝，零数据库访问` | `migrations.py` 四入口确认仍全部阻断；但 20:22 新增独立脚本 `scripts/upgrade_to_v6.py` 形成旁路，台账需单列 |
| 迁移可执行性 | 未单列 | **T0 不具备 → T1 具备**（显式人工入口），状态变更未经审批 |
| 新增阻塞项 | — | 追溯执行者、补审批或回滚裁定、RK-01 未修复、启动门禁缺失、README 过时、`upgrade_to_v6.py` 未纳管 |

---

## 12. 未完成事项与无法验证的内容

| # | 事项 | 状态与原因 |
| --- | --- | --- |
| 1 | 执行任何迁移、初始化、备份、恢复、数据清理 | **未执行**，任务书禁止 |
| 2 | 启动服务、调用任何生产 API（含 `/health`） | **未执行**，`/health` 会触发 `PRAGMA journal_mode=WAL` 写副作用 |
| 3 | 运行 pytest 或任何测试套件 | **未执行**。测试会创建临时库并可能触发写入；且 RK-01 门禁边界未修复，测试结果不足以证明生产库状态。既有 `382 passed` 数据来自 `MASTER_STATUS`，本次未复跑 |
| 4 | 在真实 SQLite 上动态执行 `MIGRATIONS` v1..v6 SQL 以验证语法与顺序可执行性 | **未执行**。按「仅做只读检查、不执行任何数据库迁移」的最严口径，未在 `:memory:` 临时库执行迁移 SQL。可复现命令见 §15 C4，需另行授权 |
| 5 | 动态调用 `MigrationRunner.inspect_schema()` 取得 `status` 字段 | **未执行**，需构造 `DatabaseManager`（`connection.py:36` 会 `mkdir`）。§10 的 `PENDING_MIGRATION` 为静态推演【推断】 |
| 6 | ORM 查询在 v5 库上是否确实报 `no such column` | **未复验**，需启动服务或构造 ORM 会话；结论为引用 `P0-02A:137`【引用】 |
| 7 | 服务在 v6 代码定稿后是否从未启动 | **【推断，仅 T0】**，基于日志时间戳与文件 mtime；未枚举进程、未核验监听端口。T1 已确认有外部进程活跃并写库，但是否为服务启动仍未验证（另见 #17） |
| 8 | 生产库「绝对零访问」的哲学级证明 | **无法验证**（既有报告 RK-19 / U-07）。本次可证明的是：PRE / POST / FINAL 三采样点主库 + WAL + SHM 的字节数与 SHA-256 逐字一致，且连接为 `mode=ro` + `query_only=ON`；**不能证明文件元数据零变更**——实测 `jme.db-shm` mtime 为 `2026-11-12 20:17:33 +0800`，晚于基线 `2026-11-11 23:52:10`，但内容哈希一致 |
| 9 | 是否存在其他进程正在写入主库 | **未检查**（未枚举进程） |
| 10 | 备份库的完整性 / 可恢复性 | **未验证**，仅做只读版本查询作为演进旁证 |
| 11 | `production_guard.py` 的 `JME_ALLOW_PRODUCTION_DB=1` 放行开关实际生效路径 | **未复验**，引用 `P0-03A-Remediation-Consolidated-Report.md:373` |
| 12 | 三路子 Agent 回执的差异比对 | **A / B / C 三份回执均已收到并完成比对，与主 Agent 独立实测零分歧**。A / C 补充的 App 侧第二套迁移体系、`jme.schema_version` 写入点、README 矛盾、运行时写入口、历史行号陷阱，B 补充的路径证据分级、shm mtime 限制、FTS5 内部版本、备份库列数演进，均已在对应章节整合（§14） |
| 13 | App 侧 expo-sqlite 库（`jarvisai.db`）的真实 Schema 版本 | **未检查**。工作区内未发现该文件；且其迁移体系用 `PRAGMA user_version`、与 JME 库无关，不在本次「JME 实际数据库」范围内（§4.4） |
| 14 | 运行时 `load_settings()` 实际解析到的绝对路径 | **【推断】**，无活跃服务进程可供核验进程命令行 / 打开句柄 / 环境变量。本次审计进程 cwd 为 `d:\JarvisAI`、`JME_DATA_DIR=None`，与真实服务启动 cwd 不同（§6.1） |
| 15 | 20:20–20:23 并发写入者的身份、终端会话、审批记录 | **未查明**。全仓 grep `STATUS=UPGRADED` / `DATA_COMPATIBLE=True` / `STATEMENTS executed` 无命中，未捕获执行输出日志。「执行者 = `upgrade_to_v6.py --apply`」仅为基于时间线（脚本 20:22:47 → 主库 20:23:18，相隔 31 秒）与变更特征吻合的【推断】。见 §9 R-17、§11.3 #2 |
| 16 | 执行 `upgrade_to_v6.py` 的 `--verify-only` / dry-run / `--apply` | **全部未执行**。本次审计严格只读，未运行该脚本任何分支（包括其只读分支），仅做源码静态阅读。可复现命令见 §15 C8（标注「未执行」） |
| 17 | 服务在迁移前是否已停止、WAL 归属 | **未验证**。WAL 从 914672 B 归零且 v5 快照含其内容、内容摘要一致，说明数据未丢；但无进程级证据证明迁移时无其它连接持有该库 |
| 18 | 对既成迁移的接受 / 回滚 / 保留待验裁定 | **未做，且不属于本审计职权**。任务书规定由项目负责人 + ChatGPT 审核后决定；§11.3 只列出处置选项与可复现命令 |
| 19 | 迁移后的回归测试、启动验证、API 冒烟 | **未执行**（会启动服务 / 触发写入，任务书禁止）。T1 结论只覆盖只读可达的结构与数据完整性，不覆盖运行时行为 |
| 20 | T1 之后主库是否再次被改动 | **定稿前已复核且稳定，之后无法保证**。最后一次只读复核 `2026-11-12 20:38:40`：`jme.db` 434176 B、SHA-256 `8ee8f6873df90e3c230e3a9a72fd7154b414ae52bb549389d064370837fc2bb6`、`versions=[1..6]`、`jme.schema_version=6`、`integrity_check=ok`，与 20:28 一致。此后若再有并发写入，§0.6.1 的哈希同样会失效 |

---

## 13. 三维度证据总表（代码 / 数据库 / 迁移执行记录）

| 维度 | 判据 | 实测值 | 来源 |
| --- | --- | --- | --- |
| **代码版本** | `MIGRATIONS` 末元素版本 | **6** | `migrations.py:337, 493, 659` |
| **代码版本** | `code_version = MIGRATIONS[-1].version` | 6 | `migrations.py:659` |
| **代码版本** | v4 / v5 / v6 定义是否存在 | 三者均存在 | `migrations.py:212, 228, 337` |
| **代码版本** | 迁移执行入口是否可调用 | **全部阻断** | `migrations.py:731-744,761-767,770-772` |
| **数据库实际版本** | `schema_migrations` 行集合 | `(1,2,3,4,5)` | 只读 SQL，§6.3 |
| **数据库实际版本** | `system_settings.jme.schema_version` | `'5'` | 只读 SQL，§6.3 |
| **数据库实际版本** | `PRAGMA user_version` | `0`（未使用） | 只读 SQL，§6.2 |
| **数据库实际版本** | `PRAGMA schema_version`（cookie） | `58`（非应用版本） | 只读 SQL，§6.2 |
| **数据库实际版本** | `PRAGMA integrity_check` | `ok` | 只读 SQL，§6.2 |
| **数据库结构** | v4 / v5 目标对象与列命中率 | 2/2、2/2；15/15、3/3 | 只读比对，§7.1 |
| **数据库结构** | v6 对象 / 新列命中率 | **0/18、0/11** | 只读比对，§7.1 |
| **迁移执行记录** | `schema_migrations` 行数 | 5 | 只读 SQL，§6.3 |
| **迁移执行记录** | 是否存在 version=6 记录 | **否** | 只读 SQL，§6.3 |
| **迁移执行记录** | 最后一次迁移时间 | `2026-11-11T04:08:49.091838+00:00`（v5） | 只读 SQL，§6.3 |
| **迁移执行记录** | `partial_v6` 残留 | **无**（`v6_objects_present=()`） | 只读比对 + `migrations.py:705` |
| **启动链路** | 自动迁移 / 自动建表 / 自动索引重建 | **均无** | `main.py:30-129`、`init_db.py:7-20`、`start.ps1` 头部注释 |
| **零副作用证明（仅 T0）** | 三件套 SHA-256 PRE / POST / FINAL | **三采样点全等**；但 `-shm` mtime 变化，只证明内容零变更。20:23:18 后该结论失效 | §2.3，命令 C1 + 子 Agent B 脚本；§9 R-18 |
| **结构健康度** | 显式索引归属 / 孤儿索引 | **0 个孤儿索引**（23 显式 + 11 autoindex 全部有效） | 子 Agent B `PRAGMA index_list` 只读检查 |

**T1 补充（20:28 复核，单选 A 的直接依据）**

| 维度 | T1 实测值 | 证据位置 |
| --- | --- | --- |
| 代码版本 | v6（未变） | `migrations.py:337, 659` |
| 数据库实际版本 | `schema_migrations=[1,2,3,4,5,6]`；`jme.schema_version='6'`；`user_version=0`；cookie 58→87 | §0.6.1 / §0.6.2 |
| 迁移执行记录 | `(6, 'memory_security_gate', '2026-11-12T12:23:18.692845+00:00')` | §0.6.2 |
| 结构完整性 | 对象 18/18、新列 11/11、表 22→30、索引 34→53、`integrity_check=ok`、`foreign_key_check=[]` | §0.6.3 |
| 数据完整性 | 行数 35/12/41/2/4 不变；`MEMORY_CONTENT_SHA256 = db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69`（v5 快照 = v6 主库，逐字相同） | §0.6.3 / §0.6.4 |
| 回滚点 | `pre-v6-20261112-122112/manifest.json` + 323584 B v5 快照，健康 v5 | §0.6.5 |
| 流程状态 | 迁移未经审批、执行者未查明、审计本身只读未授权 | §0.0 / §9 R-17 / §11.3 |

---

## 14. 交叉核对结论

- **子 Agent A（迁移代码）已回报**，与主 Agent 独立读取结果一致：v1..v6 内嵌定义（`migrations.py:50-493`）、无版本跳跃/重复、无 v4/v5/v6 独立 `.sql` 文件、v6 共 29 条 statements、`_V6_OBJECT_NAMES` 与 v6 SQL 清单一致、历史备份副本差异。**A 补充的主 Agent 未独立发现项**：① App 侧 `src/services/database/` 存在第二套 v1..v6 体系（已整合为 §4.4）；② `SUPPORTED_SCHEMA_VERSION = 5` 与 `test_migration.py` 的 5 是导出文档格式版本（已整合为 §4.3）；③ `models.py` 只映射 v6 的 11 个新列、未定义 8 张 v6 新表的 ORM 类（已整合为 §7.3）；④ `jme.schema_version` 当前生产代码不写（已整合为 §4.3 / §6.3 / §9 R-10）。A 的定稿结论「代码目标 v6、v4/v5/v6 齐全、无缺号重复、迁移入口全部阻断」与主 Agent 一致。
- **子 Agent C（启动链路）已回报**，与主 Agent 独立静态核验一致：`create_app()` 零连接、四入口硬阻断、`init_db.py` 退出码 2、启动日志为历史遗留、测试夹具在 `create_app()` 之前就在临时库建好全版本表。**C 补充项**：① 无启动期版本门禁、`GET /health` 未认证（§8.2 / §9 R-12）；② 运行时写入口与 `restore_db.py --force` 覆盖生产库（§8.3 / §9 R-13）；③ `jme/README.md` 与代码矛盾（§9 R-11）；④ `search_index.py` docstring 过时、`_ensure_migrations_table()` 为死代码（§8.2）；⑤ 历史报告中的旧行号对应备份版而非当前 772 行文件（§5.4）。C 的定稿结论「JME 启动链路无自动迁移、脆弱点是运行时写入口」与主 Agent 一致。
- **子 Agent B（实际数据库）已回报**，其 5 段只读脚本的回显与主 Agent 独立执行的 §15 C1/C2/C3 **逐字一致**：路径 `jme/data/jme.db`、`user_version=0`、cookie=58、`integrity_check=ok`、`page_size=4096`、`journal_mode=wal`、`schema_migrations` 1..5、`jme.schema_version='5'`、62 个对象 / 22 张表 / 34 个索引 / 6 个触发器、v4/v5 结构 100% 命中、v6 对象 0/18 + 新列 0/11、业务行数（记忆 35 / 候选 12 / 审计 41 / 来源 2）、7 个备份库版本对照。**B 补充的主 Agent 未独立发现项**：① 路径证据应分级为「文件级已验证 / 运行时解析属推断」（§6.1）；② `jme.db-shm` mtime 晚于基线但字节与 SHA-256 全等，内容零变更 ≠ 元数据零变更（§2.3）；③ FTS5 `_config` 的 `('version', 4)` 是索引内部格式版本、`vector_index_meta` 4 行运行状态（§4.3）；④ 备份库 `memory_records` 列数演进 13→14→16→19、所有备份库 v6 对象 0/18、主库孤儿索引 0 个（§6.5）；⑤ 主库 SHA-256 与 `JarvisAI-Memory-2-P0-03-Implementation-Report.md:320-322` 基线逐字一致，首次把「生产库 v5」从既有报告的 `[基线·推断]` 升级为 `[实测·已验证]`。B 的独立结论「当前库是完整、干净、健康的 v5，不存在 partial_v6」与主 Agent 一致，**零分歧**。
- **T0 一致性**：三路结论在「代码 v6 / 库 v5 / v6 未执行」上零分歧；分歧点仅在于「代码已经支持 v6」的表述强度——本报告按 §5.4 精确化为「已定义并识别 v6，`migrations.py` 链路不允许执行迁移写入」，不把「支持」扩大为「可迁移」。两套 v1..v6 体系的区分（§4.4）不改变 JME 侧的判定。
- **T1 时点修正（重要）**：三份子 Agent 定稿中「生产库保持 v5」「当前代码不存在可执行迁移路径」「迁移未发生」的绝对表述，其检查窗口均早于 20:22，**在 T1 不再成立**。主 Agent 在收口阶段的全仓符号检索中发现 `jme/scripts/upgrade_to_v6.py`（20:22:47 落盘），并只读复核确认主库已于 20:23:18 被外部进程迁移至 v6（§0.0 / §0.6）。这不是子 Agent 在 T0 的误判，而是**审计对象在审计期间被并发改写**；本报告按双时点登记，既不沿用失效的绝对表述，也不删除 T0 的真实证据。
- **漏检归因**：`upgrade_to_v6.py` 在子 Agent C 列举 `jme/scripts/` 清单时尚不存在（其清单止于 `test_lan_subnet_comparison.ps1`）；子 Agent A / B 的检索范围分别为迁移定义与数据库文件，均不覆盖「审计窗口之后新增的可执行脚本」。主 Agent 通过 `jme/**/*.py` 全仓符号 Grep 命中该文件，构成对三路分工的必要补充。
- **最终状态整合**：T0 = B（三路一致），T1 = A（主 Agent 独立复核，四组证据互相印证）；单选结论见 §16。外部并发写入的审批缺失与执行者未查明登记为 §9 R-17，不因「迁移结果完整」而销项。

---

## 15. 可复现命令清单

以下命令全部为**只读**，在 `D:/JarvisAI` 下用 `bash`（Git Bash）执行；`python` 为系统 Python 3.13.14 / SQLite 3.53.1。执行前无需任何准备，执行后不产生任何文件变更。

**C0 · 侦察文件与时间戳**

```bash
find /d/JarvisAI -path '*/node_modules' -prune -o -type f \
  \( -name '*.db' -o -name '*.sqlite*' -o -name '*.sql' \) -printf '%p\t%s bytes\n'
wc -l /d/JarvisAI/jme/app/database/migrations.py /d/JarvisAI/jme/app/main.py /d/JarvisAI/jme/app/init_db.py
stat -c '%y  %s  %n' /d/JarvisAI/jme/app/database/migrations.py /d/JarvisAI/jme/data/jme.db
```

**C1 · 主库只读元数据 + 前后哈希（本报告 §2.3 / §6 的来源）**

```bash
cd /d/JarvisAI && python - <<'PY'
import sqlite3, hashlib, os, json
DB = r"D:/JarvisAI/jme/data/jme.db"
FILES = [DB, DB + "-wal", DB + "-shm"]
def snap():
    o = {}
    for f in FILES:
        if os.path.exists(f):
            h = hashlib.sha256()
            with open(f, "rb") as fh:
                for b in iter(lambda: fh.read(1 << 20), b""):
                    h.update(b)
            o[os.path.basename(f)] = [os.path.getsize(f), h.hexdigest()]
        else:
            o[os.path.basename(f)] = "MISSING"
    return o
BEFORE = snap()
print("BEFORE", json.dumps(BEFORE, ensure_ascii=False))
conn = sqlite3.connect("file:/D:/JarvisAI/jme/data/jme.db?mode=ro", uri=True)
conn.execute("PRAGMA query_only=ON")
for p in ("user_version", "schema_version", "integrity_check", "page_size", "journal_mode", "foreign_keys"):
    print("PRAGMA %-16s = %s" % (p, conn.execute("PRAGMA " + p).fetchone()[0]))
rows = conn.execute("SELECT type, name, tbl_name FROM sqlite_master ORDER BY type, name").fetchall()
print("object_count =", len(rows), " table_count =", sum(1 for r in rows if r[0] == "table"))
for r in rows: print("  %-10s %-46s %s" % r)
print("schema_migrations =", conn.execute(
    "SELECT version, name, applied_at FROM schema_migrations ORDER BY version").fetchall())
print("system_settings =", conn.execute(
    "SELECT key, value, updated_at FROM system_settings ORDER BY key").fetchall())
for t in ("memory_records", "memory_candidates"):
    print(t, "=", [r[1] for r in conn.execute("PRAGMA table_info(%s)" % t)])
conn.close()
AFTER = snap()
print("AFTER", json.dumps(AFTER, ensure_ascii=False))
print("FILE_UNCHANGED =", BEFORE == AFTER)
PY
```

预期关键输出：`PRAGMA user_version = 0`、`PRAGMA schema_version = 58`、`PRAGMA integrity_check = ok`、`object_count = 62`、`table_count = 22`、`schema_migrations` 5 行且无 6、`jme.schema_version='5'`、`FILE_UNCHANGED = True`。

**C2 · v4/v5/v6 目标结构逐版本命中率（§7.1 来源）**

```bash
cd /d/JarvisAI && python - <<'PY'
import sqlite3
c = sqlite3.connect("file:/D:/JarvisAI/jme/data/jme.db?mode=ro", uri=True)
c.execute("PRAGMA query_only=ON")
names = {r[0] for r in c.execute("SELECT name FROM sqlite_master")}
cols = lambda t: {r[1].lower() for r in c.execute("PRAGMA table_info(%s)" % t)} if t in names else set()
V6 = ("block_events","extraction_events","approval_events","grants","device_registry",
      "pairing_codes","memory_rejections","secret_key_versions",
      "uq_memory_records_candidate","idx_candidates_scan_status","uq_block_events_turn",
      "idx_block_events_message","uq_extraction_events_turn",
      "idx_extraction_events_conversation","uq_approval_success",
      "idx_approval_unknown","idx_approval_idem","idx_grants_candidate")
V6_COLS = {"memory_records": ("source_candidate_id",),
           "memory_candidates": ("scan_status","decision_version","content_fingerprint",
             "ruleset_version","required_grants_json","message_id","turn_id",
             "app_decision_reported","server_security_result","final_result")}
print("v6 objects present =", [n for n in V6 if n in names], "count =", sum(n in names for n in V6), "/", len(V6))
for t, cs in V6_COLS.items():
    print(t, "v6 cols present =", [x for x in cs if x in cols(t)], "count =", sum(x in cols(t) for x in cs), "/", len(cs))
c.close()
PY
```

预期：`count = 0 / 18`；`memory_records count = 0 / 1`；`memory_candidates count = 0 / 10`。

**C3 · 备份库版本演进旁证（§6.5 来源，全部 `mode=ro`）**

```bash
cd /d/JarvisAI && python - <<'PY'
import sqlite3, os
paths = [
 r"D:/JarvisAI/jme/backups/jme-live-backup.db",
 r"D:/JarvisAI/jme/backups/jme-20261111-093321.db",
 r"D:/JarvisAI/jme/backups/jme-20261111-101241.db",
 r"D:/JarvisAI/jme-backups/JME-5-pre-dev-20261111-112845/data/jme.db",
 r"D:/JarvisAI/jme-backups/JME-4-pre-dev-20261111-093257/data/jme.db",
 r"D:/JarvisAI/jme-backups/JME-2-pre-JME-3-20261110-190835/project/data/jme.db",
 r"D:/JarvisAI/jme-backups/JME-1-pre-JME-2-20261110-184224/project/data/jme.db",
]
for p in paths:
    c = sqlite3.connect("file:" + p.replace("\\", "/") + "?mode=ro", uri=True)
    c.execute("PRAGMA query_only=ON")
    n = {r[0] for r in c.execute("SELECT name FROM sqlite_master")}
    v = c.execute("SELECT version FROM schema_migrations ORDER BY version").fetchall() if "schema_migrations" in n else "NO_TABLE"
    j = c.execute("SELECT value FROM system_settings WHERE key='jme.schema_version'").fetchone() if "system_settings" in n else None
    print(os.path.getsize(p), "user_version=%s" % c.execute("PRAGMA user_version").fetchone()[0],
          "cookie=%s" % c.execute("PRAGMA schema_version").fetchone()[0],
          "versions=%s" % v, "jme.schema_version=%s" % (j[0] if j else None))
    c.close()
PY
```

**C4 · 未在本次执行的动态验证（需另行授权，仅供复现用）**

在纯内存库上顺序执行 `MIGRATIONS` 的 SQL 以验证语法与顺序可执行性，不触碰任何磁盘数据库：

```bash
cd /d/JarvisAI/jme && python - <<'PY'
import sqlite3
from app.database.migrations import MIGRATIONS
c = sqlite3.connect(":memory:")
for m in MIGRATIONS:
    for s in m.statements:
        c.execute(s)
print([m.version for m in MIGRATIONS])
print(sorted(r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")))
c.close()
PY
```

**本次未执行 C4**，原因见 §12 #4。执行它只影响内存，不影响生产库。

**C5 · 静态链路核验**

```bash
grep -n "version=\|MIGRATIONS\|MigrationBlocked\|def initialize" /d/JarvisAI/jme/app/database/migrations.py
grep -rn "Database ready\|migration(s) applied" /d/JarvisAI/jme/app /d/JarvisAI/jme/scripts
grep -n "Set-Location\|-m app" /d/JarvisAI/jme/scripts/start.ps1
grep -rn "initialize_database\|create_all\|initialize(" /d/JarvisAI/jme/app --include='*.py'
```

预期：当前源码无 `Database ready` 字符串（仅 `__pycache__` 旧字节码命中）；`start.ps1:55` 为 `-m app`；`main.py` 无任何初始化调用。执行时需补 `grep -n "upgrade_to_v6" ` 才能覆盖 T1 新增入口；`grep -rn "_supports_fts5\|_ensure_migrations_table\|_applied_versions\|_column_already_present" /d/JarvisAI/jme --include='*.py'` 可复现 §5.4 的死代码判定（只命中 `migrations.py` 定义行）。

**C6 · T1 主库 v6 完整性复核（§0.6 来源，本次已执行）**

```bash
cd /d/JarvisAI && python - <<'PY'
import sqlite3, hashlib, os, time
DB = "D:/JarvisAI/jme/data/jme.db"
for suffix in ("", "-wal", "-shm"):
    p = DB + suffix
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(65536), b""): h.update(b)
    print("%-14s size=%-8d sha=%s mtime=%s" % (
        os.path.basename(p), os.path.getsize(p), h.hexdigest(),
        time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.stat(p).st_mtime))))
c = sqlite3.connect("file:D:/JarvisAI/jme/data/jme.db?mode=ro", uri=True)
c.execute("PRAGMA query_only=ON")
for p in ("user_version","schema_version","integrity_check","journal_mode"):
    print("PRAGMA %-16s = %s" % (p, c.execute("PRAGMA " + p).fetchone()[0]))
print("versions =", [r[0] for r in c.execute("SELECT version FROM schema_migrations ORDER BY version")])
print("jme.schema_version =", c.execute("SELECT value FROM system_settings WHERE key='jme.schema_version'").fetchone())
V6 = ("block_events","extraction_events","approval_events","grants","device_registry",
      "pairing_codes","memory_rejections","secret_key_versions",
      "uq_memory_records_candidate","idx_candidates_scan_status","uq_block_events_turn",
      "idx_block_events_message","uq_extraction_events_turn",
      "idx_extraction_events_conversation","uq_approval_success",
      "idx_approval_unknown","idx_approval_idem","idx_grants_candidate")
print("v6_objects =", c.execute(
    "SELECT COUNT(*) FROM sqlite_master WHERE name IN (%s)" % ",".join("?"*len(V6)), V6).fetchone()[0], "/ 18")
for t, cs in (("memory_records", ("source_candidate_id",)),
              ("memory_candidates", ("scan_status","decision_version","content_fingerprint",
                "ruleset_version","required_grants_json","message_id","turn_id",
                "app_decision_reported","server_security_result","final_result"))):
    have = {r[1].lower() for r in c.execute("PRAGMA table_info(%s)" % t)}
    print(t, "v6 cols =", sum(x in have for x in cs), "/", len(cs))
for t in ("memory_records","memory_candidates","memory_audit_logs","memory_sources","vector_index_meta",
          "block_events","extraction_events","approval_events","grants","device_registry",
          "pairing_codes","memory_rejections","secret_key_versions"):
    print("  %-30s %d" % (t, c.execute("SELECT COUNT(*) FROM %s" % t).fetchone()[0]))
print("foreign_key_check =", c.execute("PRAGMA foreign_key_check").fetchall())
h = hashlib.sha256()
for rid, content in c.execute("SELECT id, content FROM memory_records ORDER BY id"):
    h.update(str(rid).encode()); h.update(b"\x1f"); h.update((content or "").encode()); h.update(b"\x1e")
print("MEMORY_CONTENT_SHA256 =", h.hexdigest())
c.close()
PY
```

预期关键输出：`versions = [1, 2, 3, 4, 5, 6]`、`jme.schema_version = ('6',)`、`v6_objects = 18 / 18`、两张表新列 1/1 与 10/10、`memory_records=35`、`foreign_key_check = []`、`MEMORY_CONTENT_SHA256 = db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69`。

**C7 · v5 回滚点只读核验（§0.6.5 来源，本次已执行）**

```bash
cd /d/JarvisAI && cat jme/backups/pre-v6-20261112-122112/manifest.json && python - <<'PY'
import sqlite3, hashlib, os
p = "D:/JarvisAI/jme/backups/pre-v6-20261112-122112/jme-v5-consistent-snapshot.db"
c = sqlite3.connect("file:" + p.replace("\\","/") + "?mode=ro", uri=True)
c.execute("PRAGMA query_only=ON")
print("size =", os.path.getsize(p), " integrity =", c.execute("PRAGMA integrity_check").fetchone()[0])
print("versions =", [r[0] for r in c.execute("SELECT version FROM schema_migrations ORDER BY version")])
print("jme.schema_version =", c.execute("SELECT value FROM system_settings WHERE key='jme.schema_version'").fetchone())
for t in ("memory_records","memory_candidates","memory_audit_logs","memory_sources"):
    print("  %-24s %d" % (t, c.execute("SELECT COUNT(*) FROM %s" % t).fetchone()[0]))
h = hashlib.sha256()
for rid, content in c.execute("SELECT id, content FROM memory_records ORDER BY id"):
    h.update(str(rid).encode()); h.update(b"\x1f"); h.update((content or "").encode()); h.update(b"\x1e")
print("MEMORY_CONTENT_SHA256 =", h.hexdigest())
c.close()
PY
```

预期：`versions=[1,2,3,4,5]`、`jme.schema_version=('5',)`、行数 35/12/41/2、内容摘要与 C6 逐字相同。`manifest.json` 中三件套哈希应与 §2.3 的 T0 基线逐字一致。

**C8 · `upgrade_to_v6.py` 只读分支（本次未执行，仅列出供审批后复现）**

```bash
cd /d/JarvisAI/jme && python scripts/upgrade_to_v6.py \
  --db D:/JarvisAI/jme/data/jme.db --verify-only --json
cd /d/JarvisAI/jme && python scripts/upgrade_to_v6.py \
  --db D:/JarvisAI/jme/data/jme.db --rollback-plan
```

**本次审计未执行 C8 的任何分支**（含 `--verify-only`），原因见 §12 #16：该脚本在审计期间才出现、来源与审批状态未明，静态源码阅读已足以判定其入口性质；执行它需要项目负责人批准。`--apply`（真正写入）与 `--rollback-plan` 之外的 dry-run 均不在本次授权范围内。T1 结论不依赖执行该脚本。

---

## 16. 最终结论（单选，任务书第八节）

> ## **A：数据库已经完整迁移至 v6。**
>
> **这是报告定稿时（T1 = 2026-11-12 20:28–20:29 GMT+8）的状态事实判定，必须连同下面三条一起读：**
>
> 1. **时点**：审计执行期（T0 = 20:10–20:20）的答案是 **B**（代码 v6 / 库 v5 / v6 未执行），三路子 Agent 与主 Agent 的独立实测零分歧，全部证据保留在 §2–§9、§12–§15，**不改写、不删除**。T0 是判定 20:23:18 变更幅度与数据完整性的基线。20:23:18 外部写入把状态从 B 推到 A，本报告按任务书「不得编造证据」的要求如实记录两个时点，不把 B 伪装成从未成立，也不把 T0 的证据改写成「一直是 v6」。
> 2. **归因**：**本次审计全程只读，未执行、未授权任何迁移**。v5→v6 由**外部并发写入者**在 20:20–20:23 完成（备份 20:21:12 → 脚本 20:22:47 → 主库变更 20:23:18），**未经任务书规定的「项目负责人 + ChatGPT 审核」**，执行者身份未查明（§9 R-17，P0 流程事件）。审计发现变更后只做了只读复核，未回滚、未备份、未清理、未补迁移。
> 3. **证据**：A **不依赖**任务书明令禁止的三条推理（代码定义 v6、脚本存在、`0 migration(s) applied` 日志），而是依赖 T1 的 `schema_migrations` 新增 version=6 执行记录、`sqlite_master` 结构实测与内容级数据比对（§0.6）。

**T1 三维度证据（单选 A 的依据）**

| 维度 | T1 实测 | 位置 |
| --- | --- | --- |
| 代码版本 | v6（`MIGRATIONS[-1].version=6`），T0 = T1 未变 | `migrations.py:337, 659` |
| 数据库实际版本 | `schema_migrations=[1,2,3,4,5,6]`；`jme.schema_version='6'`；`user_version=0`（JME 不用此机制）；cookie 58→87 | §0.6.2 |
| 迁移执行记录 | `(6, 'memory_security_gate', '2026-11-12T12:23:18.692845+00:00')`，name 与代码定义逐字一致 | §0.6.2 |
| 结构完整性 | v6 对象 18/18、新列 11/11、8 张新表全建、索引 34→53、`integrity_check=ok`、`foreign_key_check=[]` | §0.6.3 |
| 数据完整性 | 行数 35/12/41/2/4 与 T0 逐字一致；`MEMORY_CONTENT_SHA256 = db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69` 与 v5 快照逐字相同；v6 默认值正确、历史行未回写 | §0.6.3 / §0.6.4 |
| 回滚点 | `pre-v6-20261112-122112/manifest.json` + 323584 B v5 快照，只读核验为健康 v5 | §0.6.5 |

**不选其余四项**：B 在 T0 成立、T1 已不成立；C（v4/v5 中间版本）在 T0 描述库侧为真、T1 不成立；D（代码与库均未达 v6）自始不成立；E（证据不足）不成立——version=6 记录、18/18 对象、11/11 列、内容摘要比对、回滚点五项互相印证，证据充分。

**A 的边界**：A 只回答「数据库是否已完整迁移到 v6」，**不等于验收通过、不等于迁移合规、不等于建议交付**。审批缺失（§11.2 #1）、RK-01 未修复（#5）、启动门禁缺失（#10）、`upgrade_to_v6.py` 未纳管（#2）、README 过时（#9）均未解决；既有 `MASTER_STATUS §4 #5` 记录的「第三方并发写入者归属未查明」风险在本次审计中再次实际发生。

> **本次审计到此停止：未执行迁移、未执行回滚、未执行备份/恢复、未清理任何文件、未修改任何项目文件或数据库（例外仅两个：本审计报告文件为新建交付物，以及按会话规则追加的 `.workbuddy/memory/2026-11-12.md` 工作日志；二者均不属于被审计的数据库或代码）。既成迁移的接受 / 回滚 / 保留待验，由项目负责人和 ChatGPT 审核后决定（§11.3）。**

---

*报告结束。本报告为本次任务唯一交付物，整合了 T0/T1 双时点执行说明、只读测试证据、三路子 Agent 分工与交叉核对、状态跃迁与迁移完整性复核、风险登记、事后处置清单、状态台账更新建议及最终单选结论。*
