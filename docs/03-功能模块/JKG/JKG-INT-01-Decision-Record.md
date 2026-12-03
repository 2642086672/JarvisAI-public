# JKG-INT-01 · JKG 架构决策记录与 Schema 规格

> 状态：本轮实施记录。依据：《JKG-INT-00 集成设计与分阶段计划》（`JKG-INT-00-Integration-Design.md`）与负责人授权决策 D1–D21。
> 基线：`main` @ `d012230621c8ff10d571972eb99e03ad937d28f3`（本地 `origin/main` 引用同值）。
> 本文件区分三类内容：**事实**（附 `文件:行号` 或命令输出）、**建议**（推荐，不是决定）、**决策**（负责人已授权，附状态）。

## 0. 状态标签说明

| 标签 | 含义 |
|---|---|
| 已批准 | 负责人已授权，本文件记录为正式决策 |
| 本轮实施 | 已在本轮代码/测试/文档中落地 |
| 后续阶段实施 | 已批准，但需在后续阶段（JKG-INT-02 及以后）实现 |
| 暂缓 | 已识别但本轮不做，需另行设计或授权 |
| 需要重新授权 | 实施前必须再次获得负责人书面确认 |

**重要**：以上"已批准"只表示设计决策被采纳，**不是生产部署授权，不是真实数据库安装授权，也不是 JKG 上线授权**。

## 1. 事实核对（本轮重新检查，不沿用旧文档）

| 项 | 核对结果 | 证据 |
|---|---|---|
| 当前分支 | `main` | `git branch --show-current` |
| HEAD | `d012230621c8ff10d571972eb99e03ad937d28f3` | `git rev-parse HEAD` |
| 本地 `origin/main` 引用 | 同上 | `git rev-parse origin/main`；远程实时校验见测试报告 |
| 已有 JKG 代码 | `jme/app/jkg/` 9 个模块，未接入 Container/API/main | `jme/app/jkg/schema.py:1-20`（惰性安装拒绝声明）；本轮 `app/` 检索无 `upgrade_to_jkg` 引用（测试 `test_installer_is_not_wired_into_runtime_or_migrations`） |
| JKG DDL | 3 表 + 9 显式索引 + 3 个 SQLite 自动主键索引 | `jme/app/jkg/schema.py:33-94` |
| 迁移线 | `MIGRATIONS` 最高版本 6，本轮未修改 | `jme/app/database/migrations.py`；测试 `max(m.version)==6` |
| 工作区 | 存在大量其他任务的未提交修改（见 §8） | `git status --porcelain` |

**与 JKG-INT-00 文档的差异**：JKG-INT-00 中“现状”章节基于 d012230 历史快照编写，本轮重新核对后未发现与其矛盾的关键事实；如有差异，以本轮代码为准。

## 2. 架构边界（决策）

| # | 决策 | 状态 |
|---|---|---|
| A1 | MIGRATIONS v6 保持冻结，不新增 v7 | 已批准；本轮实施（未修改 `migrations.py`） |
| A2 | JME 是唯一权威记忆库 | 已批准 |
| A3 | JKG 是派生知识层，不得成为第二套权威记忆 | 已批准 |
| A4 | JMR 负责治理，不直接写入权威记忆 | 已批准 |
| A5 | JME 核心不得直接 import JKG | 已批准；本轮实施（安装器位于 `scripts/`，`app/` 无引用，由测试强制） |
| A6 | D21 采用方案 A：组合根 Adapter 协调 JME 与 JKG，作为明确架构例外记录 | 已批准；后续阶段实施（本轮未建 Adapter） |
| A7 | actor 字符串不作为真实身份依据，继续 NOT_VERIFIED | 已批准；本轮安装器不接收也不写 actor |
| A8 | JPA 暂停，不得启动 | 暂缓 |

## 3. 决策 D1–D21

| # | 决策 | 状态 | 理由与说明 |
|---|---|---|---|
| D1 | 保留现有 Schema 扩展设计（canonical_name、metadata_json、updated_at、invalidated_at/invalidation_reason 等） | 已批准；本轮实施（DDL 与测试已核实） | 前提“源码、测试、DDL 完整核实”已满足：`schema.py` DDL 与 `test_jkg_core.py` 均引用同一组字段。与 Authority Spec 的差异见 §4.3。 |
| D2 | entity_type 保持 PERSON / PROJECT / EVENT 大写 | 已批准；本轮实施 | DDL CHECK 与代码已使用大写 |
| D3 | 采用显式安装脚本 | 已批准；本轮实施 | `jme/scripts/upgrade_to_jkg.py`，仅人工调用 |
| D4 | 缺 Schema 维持 503 语义；本轮不实现 API | 已批准；503 语义已存在于 `jkg/errors.py`，API 为后续阶段 | 本轮无 API |
| D5 | 节点保留来源有效性标注；边与邻居默认 valid_only；get_edge 默认值与列表统一 | 已批准；后续阶段实施 | 现状 `get_edge` 默认 false、列表默认 true（`query.py` 查询默认值）— 统一需 API 阶段改动 |
| D6 | 允许 total 为 null，必须表达 candidate_total、scanned、truncated | 已批准；后续阶段实施 | 本轮无列表 API |
| D7 | 对账采用状态快照、只读审计 Feed 与手动 reconcile；不把 JMR tick 当通用调度器 | 已批准；后续阶段实施 | 本轮无对账代码 |
| D8 | 记忆修改后必须处理旧事实失效与重抽取 | 已批准；后续阶段实施 | 本轮无抽取 |
| D9 | ARCHIVED 仍是合法来源；展示可过滤；不得误判为遗忘 | 已批准；后续阶段实施 | 与 `VALID_SOURCE_STATUSES` 一致（`normalization.py:44`） |
| D10 | 采用 C3：仅内存候选预览，不增加候选审批表 | 已批准；后续阶段实施 | 本轮 Schema 只有 3 表，无候选表 |
| D11 | 规则抽取优先，LLM 最后 | 已批准；后续阶段实施 | 本轮无抽取 |
| D12 | PII 默认不自动入图，须明确授权；凭证永不入图 | 已批准；后续阶段实施 | 隐私门组合见 D20 |
| D13 | 先按内网只读、Token 保护设计；不得声称 Token 证明操作者身份 | 已批准；后续阶段实施 | 共享 Token 语义见 `security.py` |
| D14 | 不把没有读取方的 `jkg.enabled` 当有效停用开关 | 已批准；本轮实施（安装器不写 `jkg.enabled`） | `jkg.enabled` 全仓无读取方（S1/S2 findings，`schema.py:30`）。替代停用机制：**暂缓**，需设计。 |
| D15 | 优先设计逻辑停用与文件恢复演练，不执行生产物理恢复 | 已批准；本轮实施（临时库备份-恢复演练）；逻辑停用机制**暂缓** | 见 `JKG-INT-01-Installer-Runbook.md` §5 |
| D16 | JKG 审计载体采用白名单设计；写入 JME `memory_audit_logs` 的接线单独审核 | 已批准（设计）；接线**需要重新授权**；本轮不写审计表 | 安装器只写 `system_settings` 版本键 |
| D17 | 归档节点标注状态，允许查询过滤 | 已批准；后续阶段实施 | — |
| D18 | 首期接受节点单来源，不新增 node_sources 表 | 已批准；后续阶段实施 | Schema 保持 3 表 |
| D19 | 首期消费顺序：A1 运维面板 → A2/A3 只读 UI → 规则抽取 → A5 聊天增强 → LLM | 已批准；后续阶段实施 | 对应 JKG-INT-00 §2.6 |
| D20 | 组合隐私门：evaluate + personal_sensitivity + assert_writable | 已批准；后续阶段实施 | 事实：`evaluate` 不含 personal_sensitivity 六类（JKG-INT-00 §6，S5 核实） |
| D21 | 组合根 Adapter（方案 A） | 已批准；后续阶段实施 | 见 A6 |

## 4. Schema 规格（本轮安装的对象）

### 4.1 表（来源：`jme/app/jkg/schema.py`，本轮未修改）

| 表 | 主键 | 外键 | 唯一约束 | CHECK |
|---|---|---|---|---|
| `jkg_nodes` | `node_id` TEXT | `source_memory_id` → `memory_records(id)` ON DELETE CASCADE | `(entity_type, normalized_key)` | `entity_type IN ('PERSON','PROJECT','EVENT')` |
| `jkg_edges` | `edge_id` TEXT | `subject_id`、`object_id` → `jkg_nodes(node_id)` ON DELETE CASCADE | `(subject_id, predicate, object_id)` | `predicate IN ('WORKS_ON','ATTENDS','BELONGS_TO','KNOWS')`；`confidence` 0..1；`subject_id <> object_id` |
| `jkg_edge_sources` | `source_id` TEXT | `edge_id` → `jkg_edges`、`memory_id` → `memory_records(id)`，均 ON DELETE CASCADE | `(edge_id, memory_id)` | — |

### 4.2 显式索引（9 个）

`uq_jkg_nodes_type_key`、`idx_jkg_nodes_type`、`idx_jkg_nodes_source_memory`、`uq_jkg_edges_triple`、`idx_jkg_edges_subject`、`idx_jkg_edges_object`、`uq_jkg_edge_sources_edge_memory`、`idx_jkg_edge_sources_memory`、`idx_jkg_edge_sources_edge`。

另有 3 个 SQLite 自动主键索引（`sqlite_autoindex_jkg_*`），由 TEXT PRIMARY KEY 生成，安装器将其视为合法对象。

### 4.3 与 Authority Spec 的差异（需记录，D1 已批准）

| 差异 | 规格 | 实现 |
|---|---|---|
| 节点 | name、normalized_key | 额外 canonical_name、status、generation、metadata_json、updated_at |
| 边 | 规格字段 | 额外 status、generation、metadata_json、updated_at |
| 来源 | 规格字段 | 额外 invalidated_at、invalidation_reason |

### 4.4 版本键

`system_settings['jkg.schema_version'] = '1'`（常量 `JKG_SCHEMA_VERSION_KEY` / `JKG_SCHEMA_VERSION`）。与 JME 自身 `jme.schema_version` 相互独立，不改变 `schema_migrations`。

## 5. 安装器安全约束（本轮实施）

| 约束 | 实现位置 | 验证 |
|---|---|---|
| 仅显式执行，不接入启动、请求、Container、main | `scripts/upgrade_to_jkg.py`；`app/` 无引用 | 测试 `test_installer_is_not_wired_into_runtime_or_migrations` |
| 默认只读（`--mode inspect`），写入需 `--mode install` | `main()` | `test_inspect_mode_is_the_default_and_writes_nothing` |
| UNC、扩展（`\\?\`）、设备路径一律拒绝；解析后位于 `jme/data` 内（字符串、祖先目录身份或硬链接）默认拒绝；覆盖需 `--allow-real-database` 且非空 `--approval-ref` | `check_target()` | `test_production_path_is_refused_before_any_io`、`test_real_database_override_requires_non_empty_approval` |
| DDL 只来自 `app.jkg.schema.JKG_SCHEMA_STATEMENTS`，并与钉死的 SHA-256 摘要一致；每条必须是 `CREATE ... IF NOT EXISTS`，对象名在 3 表 + 9 索引白名单内；禁止 `;`、注释、DDL/DML 关键字 | `build_plan()` | `test_allowlist_refuses_foreign_or_unsafe_statements`（9 个反例）、`test_plan_refuses_any_missing_canonical_statement` |
| 前置：文件存在、SQLite 头、`integrity_check=ok`、JME 表与列存在、`schema_migrations` 恰为 1..6 | `_check_jme()`、`_check_header()` | 测试 `test_missing_file…`、`test_non_sqlite…`、`test_jme_preconditions…`、`test_missing_middle…` |
| 状态分类：ABSENT（可安装）/ INSTALLED（无操作）/ 其他（拒绝） | `classify()` | 测试 partial / missing index / external conflict / unexpected / version 各场景 |
| 不在未知状态下补建：部分安装、外部同名对象、版本不符一律拒绝 | `classify()`、`_diff()` | 同上；拒绝路径字节级快照不变 |
| 结构比对基于规范 DDL 在内存库上生成的期望快照（列、外键、索引、对象 SQL 文本） | `expected_snapshot()` | `test_fresh_install_on_v6_database_builds_exact_structure` |
| 单一 `BEGIN IMMEDIATE` 事务：锁后重新分类；执行 DDL；写版本键；事务内全量校验；通过后 COMMIT；失败 ROLLBACK | `_transaction_install()` | `test_ddl_failure_rolls_back_every_statement`、`test_structure_verification_failure_rolls_back` |
| JME 指纹不变：全部 JME 表的全部行与列、非 JKG schema 对象（含触发器）、外键违例数（版本键行除外） | `fingerprint()`、事务内与提交后双重校验 | `test_fresh_install…`（指纹相等） |
| 提交后只读新连接复核 | `_postcommit_verify()` | 同上；提交后复核失败报告为 `UNKNOWN_STATE`（退出码 4）。钩子内提前 COMMIT 由 `test_hook_that_commits_is_reported_as_unknown_state_not_rollback` 覆盖 |
| 可选备份：SQLite backup API + SHA-256 清单 + 指纹校验，不覆盖已有文件 | `_write_backup()` | `test_backup_restore_drill_round_trips_to_pre_install_state`、`test_backup_failure_leaves_database_untouched` |
| 不读取或输出 Token/密钥；不读环境变量；输出只含路径、状态、哈希与计数 | 全文件 | 代码审查（独立审核结论见 JKG-INT-01-Test-Report.md §5） |
| 退出码：0 成功/无操作，2 拒绝（未写入），3 已回滚，4 状态未知（按 Runbook §5.3 处理），5 未预期内部错误 | `main()` | `test_cli_reports_refusal_as_json_with_exit_code_two` 等 |

## 6. 本轮不做清单

- 不对真实数据库（`jme/data/jme.db`）执行任何安装、DDL 或写入。
- 不修改 `MIGRATIONS`，不新增 v7，不改 `schema.py` 的规格（安装器只读取它）。
- 不接入 API、Container、`main.py`、启动流程、iOS。
- 不做规则抽取、LLM 抽取、聊天增强、自动回填。
- 不修改 JME 权威记忆写入逻辑；不写 `memory_records`、`memory_candidates`、`memory_audit_logs`。
- 不增加审批表、候选表、node_sources 表。
- 不把 JMR tick 改造为通用调度器。
- 不实施 JPA。
- 不部署，不启动生产任务。

## 7. 下一阶段依赖条件（JKG-INT-02：只读 API + A1 运维面板）

进入 JKG-INT-02 前必须全部满足，且每项需负责人书面确认：

1. 负责人批准一次**真实数据库**安装（独立授权，含执行窗口、备份责任人、回滚责任人、验收人）；在此之前 JKG-INT-02 只能在临时库上开发。
2. D21 方案 A 的组合根 Adapter 例外已书面记录，并确定 Adapter 文件清单。
3. 本轮独立审核 Agent 的 P0/P1 问题全部关闭，或由负责人书面接受。
4. 测试门禁按 `filters=none`、`skipped=0`、`FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models` 复跑通过。
5. 决定 `get_edge` 默认值与列表统一（D5）的实施方式。
6. 确认 `JkgSchemaNotReadyError` 的 503 语义在 API 层的 envelope（沿用 `JmeError` 子类规则，项目规则 #46）。

## 8. 工作区说明（本轮交付范围）

本轮只提交本任务文件。工作区中以下修改/未跟踪文件**不属于本轮**，本轮不暂存、不提交、不改动：

- 多个 `docs/…` 与根目录 `*.md` 的既有修改（`DEVELOPMENT-HANDOFF.md`、`README.md`、`docs/00…`、`docs/02…`、`docs/03…` 各模块文档等）；
- `docs/10-Agent交接/` 改名为 `docs/09-历史归档/…`（既有 staged 改名）；
- `deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`、`JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`、`JMR-JKG-AUDIT-FIX-01-VERIFICATION-REPORT.md`；
- `.opencode/`、`docs/04-开发记录/JARVIS-HANDOFF-CLEANUP-01/`。

归属无法确认的文件按项目规则 #19 保持不动。
