# JKG-INT-01 · JKG Schema 安装器使用、回滚与备份恢复说明

> 适用工具：`jme/scripts/upgrade_to_jkg.py`（版本 2，本轮新增）。
> 本说明不构成真实数据库安装授权。**本轮未对任何真实数据库执行安装。**

## 1. 工具定位

- 显式、人工调用的 JKG Schema 安装器。只创建 3 张 `jkg_*` 表、9 个显式索引，并写入版本键 `system_settings['jkg.schema_version']='1'`。
- 不接入 `MIGRATIONS`，不随应用启动，不在首次 API 请求时运行，不被 Container 或 `app/main.py` 引用（由测试强制）。
- DDL 只来自 `app.jkg.schema.JKG_SCHEMA_STATEMENTS`，且必须与钉死的 SHA-256 摘要（`EXPECTED_PLAN_SHA256`）一致。修改 `schema.py` 会使安装器拒绝运行，直到重新批准并重新钉死摘要。

## 2. 命令与路径规则

```text
python jme/scripts/upgrade_to_jkg.py --db <显式路径>                          # 默认 inspect，只读
python jme/scripts/upgrade_to_jkg.py --db <显式路径> --mode install            # 写入（需人工批准）
python jme/scripts/upgrade_to_jkg.py --db <显式路径> --mode install --backup-dir <目录>
```

- `--db` 必填，没有默认路径。
- 默认 `--mode inspect`：以 `mode=ro` 打开，不写入任何内容。
- **路径规则**（均在任何 SQLite 连接之前判定）：
  - UNC（`\\server\share`）、扩展路径（`\\?\...`）、设备路径和 `//` 形式**一律拒绝**（`JKG-INST-014`，无覆盖选项）。请使用普通本地路径。
  - 解析后位于仓库 `jme/data` 目录内，或与 `jme/data/jme.db` 为同一文件（包括硬链接）时，默认拒绝（`JKG-INST-001`）。只有同时给出 `--allow-real-database` 与非空 `--approval-ref <审批编号>` 才会继续。**本轮的测试与验证均未使用该覆盖选项。**
  - `--backup-dir` 同样拒绝 UNC/扩展路径，并拒绝解析后位于仓库 `jme/data` 目录内的路径（`JKG-INST-001`）。
  - 文件名中的 `%`、`#`、空格按原样读取。Windows 文件名不允许 `?`。
- 输出为 JSON，包含：`status`、`state_before`、`state_after`、`error_code`、`message`、`details`、`jme_before`、`jme_after`（仅哈希与计数）、`backup`（如有）。不包含 Token、密钥、记忆正文。

### 2.1 安装前检查与空库解释

安装器在任何写入之前按以下顺序做只读检查：文件存在（`JKG-INST-002`）→ SQLite 文件头（`JKG-INST-003`）→ `integrity_check`（`JKG-INST-004`）→ JME 表与列、`schema_migrations` 恰为 1..6（`JKG-INST-005`）。

**空库的解释（已由测试固定，属于有意的 fail-closed 解释）：**

| 情形 | 结果 | 测试 |
|---|---|---|
| 完整 JME v6 结构，`memory_records` 与 `memory_candidates` 均为 0 行（空业务库） | 安装成功（`INSTALLED`）：3 张表、9 个显式索引、3 个主键自动索引、版本键 `'1'`；两张 JME 表仍为 0 行 | `test_empty_v6_database_with_zero_business_rows_installs` |
| 有效 SQLite 文件，但不含任何 JME 表（头部正确、`integrity_check = ok`） | 拒绝（`JKG-INST-005`）；文件 SHA-256 不变；无任何 `jkg_*` 对象 | `test_valid_sqlite_without_jme_tables_is_refused_and_byte_identical` |

理由：`jkg_edge_sources` 对 `memory_records(id)` 有外键。没有 JME 表的 SQLite 文件无法承载 JKG 结构；安装器不会替用户创建 JME 表，因此拒绝。空业务库不在此列，因为 JME v6 结构完整，外键目标存在。

## 3. 退出码与状态

| 退出码 | status | 含义 | 数据库是否被改动 |
|---|---|---|---|
| 0 | `INSPECTED` | inspect 完成 | 否 |
| 0 | `INSTALLED` | 安装成功，并通过提交后只读复核 | 是（仅 3 表、9 索引、版本键） |
| 0 | `ALREADY_INSTALLED` | 已完整安装（包括锁前竞态下被其他进程安装的情况），无操作 | 否 |
| 2 | `REFUSED` | 前置检查、状态分类或路径规则拒绝 | 否 |
| 3 | `ROLLED_BACK` | DDL 或事务内校验失败，已回滚 | 否（回滚到安装前） |
| 4 | `UNKNOWN_STATE` | 事务在安装器内部提前结束，或 ROLLBACK 失败，或提交后复核失败（包括提交后复核中的内部异常）；**状态未被验证** | **可能是**，需按 §5.3 处理 |
| 5 | `ERROR` | 未预期的内部错误（已捕获并报告，不抛出） | 取决于失败发生的阶段；按 §5.3 核对 |

### 3.1 安装成功判定

`status = "INSTALLED"` 这一个字段不足以判定成功。以下条件**全部**成立才算安装成功；任一条不成立即按未成功处理（退出码 4 走 §5.3，退出码 2 走 §5.5）。

| # | 判定条件 | 从哪看 |
|---|---|---|
| 1 | 命令退出码为 `0`，且 `status == "INSTALLED"`，且 `error_code is null` | JSON 报告 + shell 退出码 |
| 2 | `statements_executed == 12` 且 `statements_planned == 12` | JSON 报告 |
| 3 | `state_before == "ABSENT"` 且 `state_after == "INSTALLED"` | JSON 报告 |
| 4 | `jme_before == jme_after` | JSON 报告（见下注） |
| 5 | 提交后只读复核通过（`_postcommit_verify`） | 代码路径；失败会变成退出码 4，不会留在 `INSTALLED` |
| 6 | 恰有 15 个 JKG 对象：3 张表 + 9 个显式索引 + 3 个主键自动索引 | 人工核对命令 2 |
| 7 | `system_settings['jkg.schema_version'] == '1'` | 人工核对命令 2 |
| 8 | `schema_migrations` 仍恰为 `1..6` | 人工核对命令 2 |

哪 15 个对象：三张表 `jkg_nodes`、`jkg_edges`、`jkg_edge_sources`；九个显式索引 `uq_jkg_nodes_type_key`、`idx_jkg_nodes_type`、`idx_jkg_nodes_source_memory`、`uq_jkg_edges_triple`、`idx_jkg_edges_subject`、`idx_jkg_edges_object`、`uq_jkg_edge_sources_edge_memory`、`idx_jkg_edge_sources_memory`、`idx_jkg_edge_sources_edge`；以及三张表的 `TEXT PRIMARY KEY` 自动生成的主键索引 `sqlite_autoindex_jkg_nodes_1`、`sqlite_autoindex_jkg_edges_1`、`sqlite_autoindex_jkg_edge_sources_1`。

**第 4 条为什么只算辅助判据。** 在 `INSTALLED` 分支里 `jme_after` 是由 `jme_before` 直接赋值的，所以成功报告的这份等式必然成立；它证明的是“安装器没有上报指纹变化”，不是“指纹确实没变”。真正的独立检查是第 5 条：`COMMIT` 之后安装器用**新的只读连接**重新打开文件、重新 `classify()`、重新计算 `fingerprint()`，任一不一致都抛 `UnknownState`（`JKG-INST-030`，退出码 4），报告不会停留在 `INSTALLED`。该指纹覆盖全部 JME 表的全部行、全部非 JKG 的 schema 对象（含触发器）以及外键违例数。

**人工核对命令**

两条都是只读的，安装完成后立即执行。

```text
# 1) 安装器自带的只读检查：预期 status = INSPECTED、state_before = INSTALLED、error_code = null、退出码 0
python jme/scripts/upgrade_to_jkg.py --db <安装后的库路径> --mode inspect
```

```text
# 2) sqlite3 只读查询：对象清单应为 15 行（3 行 table、12 行 index）；版本键应为 '1'；schema_migrations 应为 1..6
sqlite3 -readonly <安装后的库路径> "
SELECT type, name FROM sqlite_master
WHERE name GLOB 'jkg_*' OR name GLOB 'idx_jkg_*'
   OR name GLOB 'uq_jkg_*' OR name GLOB 'sqlite_autoindex_jkg_*'
ORDER BY type, name;
SELECT key, value FROM system_settings WHERE key = 'jkg.schema_version';
SELECT version FROM schema_migrations ORDER BY version;
"
```

`--mode inspect` 本身就是默认值，显式写出只是为避免歧义；它用 `mode=ro` 打开文件，不写入任何数据库内容。

**实测得到的操作前提（临时库验证，非生产库）：**

- 若目标库处于 WAL 模式且本机没有 `-wal` / `-shm` 旁路文件（例如刚从备份拷回、尚未被任何进程打开），SQLite CLI 会以 `Error: unable to open database file (14)` 失败。实测共重复 5 次，系统自带的 SQLite CLI 3.39.5 的 `-readonly` **与** `file:...?mode=ro` 两种写法均失败，而 Python `sqlite3` 3.53.1 的 `mode=ro` 成功。因此顺序是**先跑命令 1，再跑命令 2**；命令 1 成功后会留下旁路文件，随后命令 2 实测成功。
- 两条命令都要求库所在目录**可写**。只读打开 WAL 库时 SQLite 需要在目录里创建 `-wal` / `-shm`；目录不可写且旁路文件不存在时，连安装器的 `mode=ro` 打开都会失败（实测：裸 WAL 库 + 只读目录 → `status = REFUSED`、`error_code = JKG-INST-004`、`message = database cannot be read: OperationalError`、退出码 2）。注意这是**临时启动失败，不是状态问题**：同一个库在可写目录下、或旁路文件已存在时，安装器在只读目录中也能正常返回 `INSPECTED`（实测）。rollback journal 模式的库不受此限（实测）。
- **副作用归属：创建旁路文件的是安装器的 `mode=ro` 打开，不是 sqlite3 CLI 的 `-readonly`。** 实测：在裸 WAL 副本上，Python `mode=ro`（即安装器路径）成功并新建 `-wal` / `-shm`；而 CLI `-readonly` 在这种裸副本上是直接失败、不创建任何旁路文件。两者都只写旁路文件，主库文件字节不变（SHA-256 前后相同）。这只影响目录清单类断言，不影响数据库内容。
- 不要用 `immutable=1` 规避上述问题：它在 `-wal` 里有未 checkpoint 的数据时会直接看不到表（实测报 `no such table: t`），给出的是偏差结果而不是错误。

两条命令均在临时库上实测通过（完整 v6 结构 → `--mode install` 返回 `INSTALLED`，然后依次执行两条）：`--mode inspect` 返回 `status = INSPECTED`、`state_before = INSTALLED`、`error_code = null`、退出码 0；sqlite3 查询返回 15 行对象（`table` 3 行 + `index` 12 行）、`jkg.schema_version|1`、`schema_migrations` 为 1..6。注意该临时库是默认的 rollback journal 模式；真实库是 WAL 模式，请参照上一条关于旁路文件的说明，先跑命令 1。

## 4. 错误码

| 错误码 | 含义 | 处理 |
|---|---|---|
| JKG-INST-001 | 目标解析后位于仓库 data 目录（或为其中 `jme.db` 的硬链接），默认拒绝 | 使用非生产的普通路径；真实库需独立授权 |
| JKG-INST-002 | 数据库文件不存在（工具不会创建文件） | 检查路径 |
| JKG-INST-003 | 不是 SQLite 文件（头部不符） | 检查路径 |
| JKG-INST-004 | 无法读取，或 `integrity_check` 非 ok（包括头部正确但内容损坏） | 先修复数据库，本工具不修复 |
| JKG-INST-005 | JME 表或列缺失，或 `schema_migrations` 不是 1..6 | 不在本工具范围内处理，需先确认 JME 版本 |
| JKG-INST-006 | JKG 对象部分存在（部分表、缺索引、有对象无版本键） | **不修补**；需人工判断来源 |
| JKG-INST-007 | 版本键与规范不符，或只有版本键没有对象 | 人工核查 |
| JKG-INST-008 | 同名外部对象，或表/索引的列、外键、CHECK 文本与规范不一致 | 人工核查外部对象 |
| JKG-INST-009 | 存在未授权的 `jkg_*`、`idx_jkg_*`、`uq_jkg_*` 对象 | 人工核查 |
| JKG-INST-010 | DDL 计划未通过白名单或钉死摘要（代码与规范不一致时出现） | 视为代码缺陷，停止并报告 |
| JKG-INST-011 | 指定真实库覆盖但缺少 `--approval-ref` | 补充审批编号 |
| JKG-INST-012 | 备份失败（目录被占用、指纹不一致、无法写入），未写库 | 处理备份目录后重试 |
| JKG-INST-013 | 数据库被其他写入者锁定 | 先停止 JME 写入进程再重试 |
| JKG-INST-014 | 路径形式为 UNC、扩展路径、设备路径或 `//` 形式 | 改用普通本地路径 |
| JKG-INST-020 | DDL 执行失败，已回滚 | 查看 `message` 中的异常类型，修复原因后重试 |
| JKG-INST-021 | 事务内结构或 JME 指纹校验失败，已回滚 | 视为代码或环境缺陷，停止并报告 |
| JKG-INST-022 | ROLLBACK 本身失败，状态未验证 | 按 §5.3 处理 |
| JKG-INST-030 | 事务在安装器内部提前结束（例如钩子中执行了 COMMIT），或提交后复核失败 | 按 §5.3 处理 |
| JKG-INST-090 | 未预期的内部错误 | 停止并报告 |

## 5. 回滚与恢复

### 5.1 事务内回滚（自动）

**事务性 DDL 的实证说明。** SQLite **支持事务性 DDL**：`CREATE TABLE` / `CREATE INDEX` 在显式事务内执行，`ROLLBACK` 会把它们一并撤销。所以下面这个单一 `BEGIN IMMEDIATE` 事务对 DDL 提供的是真正的原子性，而不是只把语句写在一起。证据有三条：

1. 代码：`_transaction_install()` 在 `BEGIN IMMEDIATE` 之后逐条执行 DDL，任何失败都走 `_rollback_or_unknown()` 里的 `ROLLBACK`，并在每条语句后断言 `conn.in_transaction`。
2. 测试：`test_ddl_failure_rolls_back_every_statement` 在第 5 条 DDL 抛错后断言 `report["status"] == "ROLLED_BACK"`、`report["error_code"] == inst.E_DDL_FAILED`（即 `JKG-INST-020`）、`report["exit_code"] == 3`，并断言 `_jkg_names(path) == set()`——回滚后 `jkg_` / `idx_jkg_` / `uq_jkg_` / `sqlite_autoindex_jkg_` 前缀的对象一个都不存在（共 15 个），且 `sqlite_master`、JME 指纹、目录清单三项与安装前相等。`test_memory_tables_are_byte_identical_after_rolled_back_install` 在同样的第 5 条失败场景下另外断言 `_jkg_names(path) == set()`，且 `_memory_integrity()` 相等——即 `memory_records` 与 `memory_candidates` 的行数与有序行 SHA-256 与安装前完全相同，种子行内容仍可读。
3. 临时库实测（非生产库）：在 `BEGIN IMMEDIATE` 内执行完整的 12 条 DDL 后，`sqlite_master` 中 `jkg` 相关对象为 15 个；执行 `ROLLBACK` 后降为 0 个，`sqlite_master` 只剩事务前就存在的那张表。即 CREATE TABLE / CREATE INDEX 确实被回滚。

**安装器不靠 `IF NOT EXISTS` 单独保证安全。** DDL 里的 `IF NOT EXISTS` 只让语句本身幂等；安全性由“事务 + 白名单 + 钉死摘要 + 提交前后各一次分类与指纹校验”共同提供。已存在同名对象时安装器不会悄悄跳过：`classify()` 在事务开始前就把它判为 `JKG-INST-006/008/009` 并拒绝（见 §5.5）。

安装在单一 `BEGIN IMMEDIATE` 事务中完成。DDL 失败、事务内结构校验失败或 JME 指纹变化都会回滚，不留下部分对象。测试 `test_ddl_failure_rolls_back_every_statement`、`test_structure_verification_failure_rolls_back`、`test_non_content_change_to_a_jme_row_rolls_back`、`test_trigger_added_to_a_jme_table_rolls_back` 验证了回滚前后的 `sqlite_master`、JME 指纹与目录清单一致。

JME 指纹覆盖全部 JME 表的全部行与列、非 JKG 的 schema 对象（含触发器），以及外键违例数。版本键行本身不计入（它是安装器的唯一写入）。

### 5.2 已提交后的回滚（人工）

**禁止使用 `DROP TABLE` 回滚。**

1. 停止 JME 服务及所有持有数据库的进程。
2. 用安装前备份的三件套（或在线备份单文件）整体替换数据库文件。整库替换会**丢失备份之后的所有 JME 写入**，执行前必须由负责人接受该数据损失窗口。
3. 只读验证：`python jme/scripts/upgrade_to_jkg.py --db <恢复后的路径>`，预期 `state_before = ABSENT`，且 `jme_before` 与安装前记录一致。
4. 重新启动 JME。

### 5.3 UNKNOWN_STATE（退出码 4）或 ERROR（退出码 5）后

1. **不要重复执行安装**，先停止所有写入者。
2. 用 `--mode inspect` 只读检查，记录 `state_before`、`error_code` 与 `details`。
3. 若 `state_before = INSTALLED`，且 `jme_before` 与安装前备份的指纹一致，则安装已完成，记录后结束。
4. 若状态不明确或 JME 指纹与备份不一致，按 §5.2 从安装前备份恢复，并把完整 JSON 报告交给负责人。

### 5.4 逻辑停用

**当前没有可用的逻辑停用开关。** `system_settings['jkg.enabled']` 全仓无读取方，设置为 0 不产生任何效果（D14）。逻辑停用机制属于**暂缓**项。

### 5.5 半安装状态处理

**判定：只有 `ABSENT` 和 `INSTALLED` 是可接受状态，其余一律拒绝。** `classify()` 只接受两个值：`ABSENT`（没有任何 JKG 对象，也没有版本键，可以安装）与 `INSTALLED`（15 个对象的定义与钉死规范逐项一致，且版本键为 `'1'`）。其余任何组合都抛 `Refused`，按代码路径落到四个错误码：

| 错误码 | 触发条件（`classify` / `_classify_problems` 的实际分支） | `message` |
|---|---|---|
| `JKG-INST-006` | 对象部分存在（有缺项、缺索引）；或 15 个对象完整但没有版本键 | `partial JKG structure` / `complete JKG objects exist without a version key` |
| `JKG-INST-007` | 只有版本键、没有任何 JKG 对象；或对象完整但版本值不是 `'1'` | `version key present but no JKG objects exist` / `JKG version <值> != '1'` |
| `JKG-INST-008` | `_diff()` 的 `conflict` 分支：对象的 type / tbl_name / 归一化 SQL 文本与钉死规范不一致；或表描述的列、外键不一致；或同名索引的 unique / origin / 列不一致（列、外键、CHECK 的差异都表现在这里） | `existing object conflicts with the pinned structure` |
| `JKG-INST-009` | 出现规范之外的 `jkg_` / `idx_jkg_` / `uq_jkg_` / `sqlite_autoindex_jkg_` 对象 | `unexpected jkg_* object present` |

判定优先级由 `_classify_problems()` 固定：先看有没有 `unexpected`（→009），再看有没有 `conflict`（→008），剩下的 `missing` 全部算部分安装（→006）。所以同时存在缺项和多余对象时，报的是 009。`details` 是字符串数组，每项形如 `missing:<对象名>`、`conflict:<对象名>`、`unexpected:<对象名>`，可直接与 15 个对象清单对照。注意 `details` 会同时列出缺项：实测一个「只有 1 个外部同名索引 `idx_jkg_nodes_type`」的库报 008，而 `details` 共 15 项 = 14 个 `missing:` + 1 个 `conflict:idx_jkg_nodes_type`。

**硬规则：安装器不修、不重建、不删、不清。**

- 不修补（no repair）：不补建缺失的索引，不把冲突对象改成规范定义。
- 不重建（no rebuild）：不 `DROP` 后重建任何对象。
- 不删除（no delete）：不删除任何 `jkg_*` 或其它对象；DDL 白名单在 `build_plan()` 里拒绝 `DROP` / `ALTER` 等语句。
- 不自动清理（no auto-clean）：不因为判定为半安装状态就清掉残留对象或版本键。
- **只报告**：`status = REFUSED`、退出码 2，附 `error_code`、`message`、`details`。

**为什么可以断言“不写”。** 半安装判定发生在 `install()` 的只读预检里：`_readonly_report()` 用 `mode=ro` 的 URI 打开文件，`classify()` 抛 `Refused` 后 `install()` 直接进入 `except InstallerError` 分支返回，`_transaction_install()`（唯一执行 `BEGIN IMMEDIATE` 的地方）根本不会被调用，也就是**在任何写事务被打开之前就返回**。`--backup-dir` 也不会写，因为备份发生在分类成功之后。

**测试证据。** `test_partial_jkg_tables_are_refused_without_repair`、`test_missing_explicit_index_with_version_key_is_refused`、`test_external_index_with_jkg_name_is_a_conflict`、`test_version_mismatch_on_complete_structure_is_refused` 都在拒绝前后取 `p0_capture_five_way()` 并断言相等——三件套 SHA-256、`sqlite_master`、逐表 `COUNT(*)`、目录清单、token 文件五项全部未变。`test_unexpected_jkg_named_object_is_refused` 只断言错误码与 `details`，没有做五路捕获；`test_check_constraint_mismatch_is_a_conflict` 与 `test_foreign_key_mismatch_is_a_conflict` 也只断言错误码。

编写本说明时另在临时库（非生产库）上对 006/007/008/009 四种状态各跑一次 `--mode install`（完整 v6 结构，用真实 `MIGRATIONS` 建库），四次实测均为：退出码 `2`、`status = REFUSED`、`statements_executed = 0`、主库文件 SHA-256 不变、`jkg` 对象数不变，且 JSON 里**没有** `state_before` 字段。四种状态的 `error_code` / `message` 分别为：006 → `partial JKG structure`；007 → `version key present but no JKG objects exist`；008 → `existing object conflicts with the pinned structure`；009 → `unexpected jkg_* object present`。008 的 `details` 为 14 个 `missing:` + 1 个 `conflict:`，009 为 15 个 `missing:` + 1 个 `unexpected:`；两者都含大量 `missing:` 项（其余对象尚未创建），但判定仍分别为 008 与 009，与上述优先级一致。

**操作流程。**

1. **停止所有写入者。** 面板、定时任务和任何持有该库的进程都要停；锁占用会直接变成 `JKG-INST-013`，掩盖真实问题。
2. **只读检查并原样保存整份 JSON。** `python jme/scripts/upgrade_to_jkg.py --db <路径> --mode inspect`。需要记录的字段：`status`、`error_code`、`message`、`details`、`statements_planned`。
3. **对照 15 个对象清单。** 用 §3.1 的 sqlite3 只读查询列出实际对象，逐项与 15 个对象比对。`details` 里的 `missing:` / `conflict:` / `unexpected:` 应与查询结果对得上；对不上说明还有别的差异。
4. **按来源决定下一步**（见下方决策表与“关于来源的判断”）。

> **注意：判定为半安装状态时，报告里没有 `state_before` 字段。** `state_before` 只在分类成功之后才写入；`classify()` 抛 `Refused` 意味着文件没有可用于报告的“状态”。此时的“状态”就体现在 `error_code`、`message` 与 `details` 里。

| 错误码 | 是否可自动重试 | 依据（代码路径） | 下一步 |
|---|---|---|---|
| `JKG-INST-006` | **否**。重跑既不修复、也不写入 | `classify()` 得到只含 `missing` 的 `problems`，或 15 个对象完整而无版本键，抛 `Refused`；`install()` 在 `_transaction_install()` 之前返回 | 停写入 → inspect 并记录 → 对照清单 → 判断来源；属来源不明时需另行设计并授权的修复方案 |
| `JKG-INST-007` | **否** | 同上的只读预检分支：只有版本键、对象为空，或对象完整而版本值不符 | 分两种来源处理：只有版本键说明有人在没有对象的库上写了该键；版本值不符说明对象来自别处。安装器对版本键只做 `INSERT`、从不改写已存在的行，重跑不可能把版本值改成 `'1'` |
| `JKG-INST-008` | **否** | `_classify_problems()` 的 `conflict` 分支 | 安装器的 DDL 是 `CREATE ... IF NOT EXISTS`，对已存在的同名对象不会改写其定义，重跑不可能让文本变一致。人工核查该对象的来源与用途 |
| `JKG-INST-009` | **否** | `_classify_problems()` 的 `unexpected` 分支（优先级最高） | 人工核查未预期的 `jkg_` 前缀对象；本工具不删除它 |

**关于来源的判断：**

- 若半安装状态来自一次**报告 `ROLLED_BACK` 的失败安装**，回滚已把文件还原到安装前（§5.1），此时文件应当是 `ABSENT`，直接重跑是安全的。
- 若来自一次**`UNKNOWN_STATE` 或 `JKG-INST-022`** 的报告，状态从未被验证过，按 §5.2 从安装前备份整库恢复，不要在未知状态上继续。
- 其余情况（没有对应的失败安装记录，或对象明显是历史遗留、手工创建、第三方写入）属于来源不明，**必须另行设计并授权的修复方案**；本工具不提供。

任何情况下都**不得用 `DROP TABLE` 回滚**（§5.2）。

## 6. 备份与恢复演练（临时库）

`--backup-dir` 的行为：

1. 只在将要安装（状态 ABSENT）时备份；已安装或拒绝时不备份。
2. 使用 SQLite backup API 生成副本，文件名为 `jme-pre-jkg-<UTC 时间戳>.db`；已存在同名文件时拒绝覆盖。
3. 计算副本 SHA-256 并写入 `*.manifest.json`；打开副本核对 JME 指纹与源库一致。任一步失败时删除副本与清单，报告 `JKG-INST-012`。

**备份早于写锁获取。** 备份与安装之间若有其他写入者，备份可能落后于安装时的实际状态。因此安装前必须先停止所有 JME 写入进程（见 §7）。

演练步骤（已由测试 `test_backup_restore_drill_round_trips_to_pre_install_state` 自动化，在临时目录执行）：

1. 在临时 v6 库上执行 `--mode install --backup-dir <目录>`，预期 `INSTALLED`。
2. 核对 manifest 的 `sha256` 与副本文件哈希一致。
3. 副本中不含任何 `jkg_*` 对象（即安装前状态）。
4. 将副本复制为新文件，指纹与安装前一致。
5. 在新文件上再次安装，预期 `INSTALLED`，且对象集合与原库一致。

本演练**未在真实数据库上执行**。真实库的备份恢复演练需要独立授权。

## 7. 真实数据库安装前提（未满足，不得执行）

以下全部由负责人书面确认后才可执行：

1. 独立的真实库安装授权，含执行窗口、备份责任人、回滚责任人和验收人。
2. 停止所有 JME 写入进程；确认无活跃写入者。
3. 离线备份三件套，或在线备份单文件；完成恢复演练并记录哈希。
4. 只读预检：`--mode inspect`，确认 `state_before=ABSENT`、JME 指纹符合预期。
5. 执行 `--mode install --backup-dir <独立目录>` 并核对退出码 0 与 `INSTALLED`。
6. 安装后只读复核与 JME 功能冒烟测试（不接入 JKG 功能）。

**本说明不授权上述任何步骤。**

## 8. 已知限制

- 路径规则只允许普通本地路径。UNC 和扩展路径需要的是有意的拒绝，而不是支持。
- 路径守卫只保护仓库默认 data 目录。其他位置的生产库需由操作人员负责不指向它们。
- 结构比对要求对象 SQL 文本与规范一致（空白已归一化）。人工改动过的对象会被判为冲突而拒绝，这是 fail-closed 行为。
- DDL 计划被钉死在 `EXPECTED_PLAN_SHA256`。修改 `app/jkg/schema.py` 会使安装器拒绝运行，直到重新批准并更新摘要。
- JME 指纹读取全部 JME 行，大库上耗时与行数成正比。`PRAGMA integrity_check` 同样如此。
- `_before_lock_hook`、`_execute_hook`、`_verify_hook` 为测试专用参数，未暴露在命令行。
- `ROLLBACK` 失败分支（JKG-INST-022）目前只有代码路径，没有直接注入测试。
- 本工具不修复任何已存在的半安装状态（只有报告，没有修复动作）。处理流程见 §5.5；真正的修复方案需另行设计并授权。

## 9. 禁止自动安装

安装器只能由人工在命令行显式调用。以下任何路径都**不得**运行安装器或执行 JKG 的 DDL：

| 路径 | 禁止内容 | 强制方式 |
|---|---|---|
| 应用启动与 FastAPI lifespan | 启动和关闭流程不创建 `jkg_*` 对象 | 运行时：`test_lifespan_and_reimport_cache_hit_create_no_jkg_object`；静态：`test_installer_is_not_wired_into_runtime_or_migrations` |
| `Container` 构造 | 组合根不调用安装器，不执行 DDL | 运行时：同上一条（经 `create_app` 构造 Container）；静态：`test_installer_is_not_wired_into_runtime_or_migrations` 检查 `app/container.py` |
| 模块导入 | 导入 `app.main`、`app.container`、`app.jkg` 不执行 DDL | 运行时：`test_fresh_interpreter_import_creates_no_jkg_object`（真实子进程，全新解释器）；静态：`test_jkg_package_executes_no_schema_statement_and_only_it_references_the_ddl` |
| 迁移运行器 | `MIGRATIONS` 最高版本保持 6；`app/` 下任何文件不引用安装器 | 静态：`test_installer_is_not_wired_into_runtime_or_migrations`（无运行时用例） |
| 任何 API 请求 | 请求路径不惰性建表 | 运行时：`test_serving_api_requests_never_creates_a_jkg_object`（真实 `GET /health`、`GET/POST /api/v1/memories`） |

唯一入口是人工 CLI，且必须显式给出 `--mode install`（见 §2）。

**测试边界（如实说明）：**

- 运行时测试证明的是：在测试环境中，经过启动生命周期、模块导入和所列 API 请求之后，临时库中不存在任何 `jkg_`、`idx_jkg_`、`uq_jkg_`、`sqlite_autoindex_jkg_` 对象。它不能证明将来新增的路由或代码路径不会安装。
- `test_lifespan_and_reimport_cache_hit_create_no_jkg_object` 中的 `import app.container` / `import app.main` 是 `sys.modules` 缓存命中（测试文件在模块导入期已导入两者），只证明缓存命中无副作用。全新解释器的保证由 `test_fresh_interpreter_import_creates_no_jkg_object` 承担：该用例以 `sys.executable -c` 启动真实子进程，剥除全部 `JME_*` 环境变量、将数据目录指向 `tmp_path`，再断言目标目录内任何 SQLite 文件都不含 JKG 对象。两用例均不能证明将来新增的模块级代码不会安装 JKG。
- **静态门禁对子进程的豁免已收窄到单个函数。** 上一轮为了让上述用例能用 `subprocess`，在 `jme/tests/conftest.py` 的 `P0_ALLOWLIST` 里登记了一条 `(tests/test_upgrade_to_jkg.py, import:subprocess)` 豁免。该条当初不带 `symbols`，因此是 (file, rule) 粒度——**该文件里任意位置**新增的 `import subprocess` / `subprocess.*` / `os.system` 都会被自动放行。现已改为绑定单一具名函数：

  ```python
  "symbols": ("test_fresh_interpreter_import_creates_no_jkg_object",),
  ```

  为支持这一点，静态扫描器现为 `Import` / `ImportFrom` / `Call` / `Attribute` 节点都记录所在函数，`import:subprocess` 的两处发射（import 语句与 `subprocess.*` 调用点）都携带 `enclosing`。实测后果：同文件里**其他函数**里的 `import subprocess` 与**模块级**的 `import subprocess` 均不再豁免（`_p0_is_exempt` 返回 `False`）；该用例本身的两条 finding 仍豁免。该文件因此改为在测试函数体内局部 `import subprocess`，不再有模块级 subprocess 导入。不带 `symbols` 的既有豁免条目行为未变（仍为 (file, rule) 粒度）。
- 迁移运行器只有静态检查，没有运行时用例。
