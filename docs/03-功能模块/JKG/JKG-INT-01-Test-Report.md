# JKG-INT-01 · 测试报告

> 范围：安装器专项测试、JKG 现有测试、JME 数据库与启动安全相关测试、全量后端测试、测试门禁。
> 数据安全：所有测试库均为会话临时根下的文件（经 `_fixtures/schema_factory` 生成）。硬链接只指向测试自建副本。**未连接、未读取、未修改 `jme/data/jme.db`。**
> 本报告按时间顺序记录全部运行，包括失败的运行。

## 1. 测试环境

| 项 | 值 |
|---|---|
| 操作系统 / Shell | Windows；PowerShell |
| Python | `jme\.venv\Scripts\python.exe`（3.13） |
| FastEmbed 缓存 | `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models` |
| 运行入口 | `jme\scripts\run_tests.py`（不带 `--noconftest`、`--confcutdir`、`-o addopts` 等覆盖参数） |

R8、R9（本轮）运行环境：macOS（Darwin 22.6.0，x86_64），Python 3.13.18，命令 `jme/.venv/bin/python -m pytest tests -p no:cacheprovider -q`，未设置 `FASTEMBED_CACHE_PATH`。§1 表格记录的是 R1–R7 的 Windows 环境。

## 2. 基线计数（本轮收集核实；1573 基线未在 d012230 上重跑核实）

| 文件 | 收集项数（R1–R7：`run_tests.py --collect-only`；R9：`pytest tests --collect-only`，按文件统计） |
|---|---|
| `tests/test_jkg_core.py` | 35（32 个函数，其中 1 个参数化） |
| `tests/test_upgrade_to_jkg.py` | 66（修改前 57 项，`def test_` 为 45 个；本轮新增 8 项后 65 项 / 53 个；主代理复核整改 +1 后 66 项 / 54 个） |

全量：修改前收集 1630（R8 实测），本轮新增 8 项后 1638（R9），主代理复核整改 +1 后 1639（R10）。1630 = 1573（既有基线口径，未在 d012230 上重跑）+ 57。

## 3. 执行记录（按时间顺序）

| # | 命令 | 退出码 | 结果 | 说明 |
|---|---|---|---|---|
| R1 | `run_tests.py tests\test_upgrade_to_jkg.py`（单文件） | 2 | 门禁拒绝 | 门禁要求安全专项 27 与整改专项 40 同时收集，单文件运行按设计被拒绝；不作为结论 |
| R2 | 全量，第 1 次（提交前） | 1 | 1601 通过 / 4 失败 | 失败见 §4.1；全部为安装器缺陷或测试错误 |
| R3 | 全量，修复后（提交 `86155cf`） | 0 | 1605 通过 / 0 失败 / 0 跳过 | 首个可提交结果 |
| R4 | 独立审核 Agent（只读）全量重跑 | 0 | 1605 通过 / 0 失败 / 0 跳过 | 审核结论为“不通过”，问题见 §5 |
| R5 | 全量，审核整改后第 1 次 | 1 | 1625 通过 / 1 失败 | 失败为测试自身问题：Windows 文件名不允许 `?`，见 §4.2 |
| R6 | 全量，审核整改后第 2 次 | 0 | 1626 通过 / 0 失败 / 0 跳过 | 首轮复测前的结果 |
| R7 | 全量，复测整改（备份目录守卫、提交后异常映射、两项测试缺口）后 | **0** | **1630 通过 / 0 失败 / 0 跳过** | 门禁 safety 27/27、remediation 40/40、filters=none |
| R8 | `pytest tests -p no:cacheprovider -q`，修改前基线（macOS） | **0** | **1630 通过 / 0 失败 / 0 跳过** | 门禁 `collected=1630 executed=1630 passed=1630 failed=0 skipped=0` |
| R9 | 同上，新增 8 项测试与 `_test_only_v6_empty_db` 工厂后 | **0** | **1638 通过 / 0 失败 / 0 跳过** | 门禁 safety 27/27、remediation 40/40、critical 19/19、filters=none |
| R10 | 同上，主代理复核整改（新增全新解释器导入用例，原启动用例改名）后 | **0** | **1639 通过 / 0 失败 / 0 跳过** | 当前结果，见 §3.1；门禁 safety 27/27、remediation 40/40、critical 19/19、filters=none |
| R11 | 同上，第三轮复核整改（静态门禁 `import:subprocess` 豁免从 (file, rule) 收窄到单一测试函数；该文件的 `import subprocess` 改为函数内局部导入）后 | **0** | **1639 通过 / 0 失败 / 0 跳过** | 当前结果；测试项数未变（只改豁免粒度与导入位置），门禁 `collected=1639 executed=1639 passed=1639 failed=0 skipped=0`；`[P0-03A AST] 未绑定 symbols 的豁免条目` 由 9 降至 8 |

日志位于项目外：`D:\audit_probe_tmp\jkg-int-01\full-run-1.log` ~ `full-run-4.log`。R8、R9 两次全量运行均在本机 macOS（Darwin 22.6.0，x86_64）、Python 3.13.18 上，用与 §1 本节相同的命令执行：`jme/.venv/bin/python -m pytest tests -p no:cacheprovider -q`（未设置 `FASTEMBED_CACHE_PATH`）。两次运行的结果以门禁汇总行为准（逐字摘录）：

```text
[P0-03A GATE(plugin)] RESULT collected=1630 executed=1630 passed=1630 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1638 executed=1638 passed=1638 failed=0 skipped=0 collect_only=False
```

第一条为 R8（修改前基线），第二条为 R9（新增 8 项测试后）。这两行门禁汇总是本轮可复核的证据，不依赖任何本机私有目录。

### 3.1 当前全量结果（R11）

R11 与 R10 的数值相同（本轮只收窄静态门禁的豁免粒度，未增删测试）：

| 指标 | 数值 |
|---|---|
| collected | 1639 |
| executed | 1639 |
| passed | 1639 |
| failed | 0 |
| skipped | 0 |
| 门禁 safety | 27/27 |
| 门禁 remediation | 40/40 |
| 门禁 critical | 19/19 |
| filters | none |
| 退出码 | 0 |

## 4. 失败与修复记录

### 4.1 R2：4 个失败（提交前）

| 测试 | 原因 | 类别 | 修复 |
|---|---|---|---|
| `test_production_path_is_refused_before_any_io` | 拒绝判定在 `try` 之外，`install()` 抛出异常而未返回报告 | 安装器缺陷 | 目标检查与计划构建移入受保护块 |
| `test_missing_explicit_index_with_version_key_is_refused` | 缺失单个索引被判为表级冲突（008），应为部分安装（006） | 安装器缺陷 | 结构比对改为逐列、外键、索引比较 |
| `test_installer_is_not_wired_into_runtime_or_migrations` | 路径写成 `jme/main.py`，实为 `jme/app/main.py` | 测试缺陷 | 修正路径 |
| `test_fresh_install_on_v6_database_builds_exact_structure` | 唯一索引查询未限定前缀，误计入 JME 自身索引 | 测试缺陷 | 改为 `name LIKE 'uq_jkg_%'` |

### 4.2 R5：1 个失败（审核整改后）

`test_percent_and_hash_in_file_names_are_read_exactly` 试图创建名为 `h#q?.db` 的文件。Windows 文件名不允许 `?`，`sqlite3.connect` 无法创建。属于测试缺陷，已改为 `h#x y.db`（含 `#` 与空格）。`%` 的转义场景（`w%41.db`）保留。`?` 的 URI 转义在 Windows 上无法作为真实文件名测试，本报告不作声称。

## 5. 独立审核（R4）结论与整改对照

审核 Agent 为独立子任务，只读，结论为**不通过**。问题与整改如下。整改后是否关闭，以审核 Agent 复测结论为准（见 §7）。

| 级别 | 问题 | 整改 | 对应测试 |
|---|---|---|---|
| P0-1 | 生产路径守卫仅做字符串比较，`\\?\`、UNC 等写法可绕过 | 不支持的路径形式直接拒绝（JKG-INST-014）；解析后按字符串、祖先目录身份、硬链接三重判定；写入腿前再次校验 | `test_unsupported_path_forms…`（3 例）、`test_traversal…`、`test_hard_link…` |
| P1-1 | URI 未转义 `%`，`w%41.db` 被读成 `wA.db` | 改用 `urllib.parse.quote` 转义路径 | `test_percent_and_hash_in_file_names…` |
| P1-2 | JME 指纹只覆盖 `memory_records` 的 id/content | 指纹覆盖全部 JME 表的全部行与列，并覆盖非 JKG 的 schema 对象（含触发器） | `test_fingerprint_covers_every_jme_table`、`test_non_content_change…`、`test_trigger_added…`、`test_schema_migrations_change…` |
| P2-1 | DDL 只校验名称与前缀 | 计划必须与 `app/jkg/schema.py` 的规范文本 SHA-256 钉死一致；新增 `AS SELECT`、表定义篡改等反例 | `test_pinned_digest…`、`test_tampered…`（2 例）、`test_allowlist…` 新增 `AS SELECT` 例 |
| P2-2 | 非结构化异常逃逸，无 JSON 输出 | 损坏内容报 JKG-INST-004；未预期异常报 JKG-INST-090（退出码 5） | `test_corrupt_body…`、`test_unexpected_internal_error…` |
| P2-3 | 验证钩子内自行 COMMIT 时报告与磁盘不一致 | 事务在安装器内部结束即报 `UNKNOWN_STATE`（退出码 4），不报告为回滚 | `test_hook_that_commits…` |
| P2-4 | 变异存活；缺退出码 4、`E_LOCKED`、CHECK/FK/`schema_migrations` 检出 | 新增锁占用、锁前竞态、CHECK 篡改、外键篡改、`schema_migrations` 篡改、非内容列篡改、触发器等测试 | 见 §6 |
| P2-5 | 文档过度声明 | 本报告与 Decision-Record、Runbook 按实际覆盖范围重写 | — |

### 5.1 变异存活项的对应关系（仅靠静态分析与本机实测推断，未经独立审计复测）

| 变异 | 删除的逻辑 | 预期被击杀的测试 |
|---|---|---|
| M3 | 事务内 JME 指纹校验 | `test_non_content_change…`、`test_trigger_added…`：提交后复核会把结果报为 `UNKNOWN_STATE`，与期望的 `ROLLED_BACK` 不符 |
| M4 | 锁后重新分类 | `test_state_changed_before_the_lock…`：事务内 INSERT 版本键时唯一性冲突，报告变为 `ROLLED_BACK` |
| M10 | 事务内显式 `ROLLBACK` | **等价变异**：连接关闭时 SQLite 会丢弃未提交事务，结果不变。安装器保留显式回滚以便阅读。此项不声称被击杀。 |

## 6. 安装器专项测试矩阵（66 项收集，54 个测试函数；R11）

测试文件：`jme/tests/test_upgrade_to_jkg.py`。

| 场景 | 代表测试 | 验证点 |
|---|---|---|
| 正常安装 | `test_fresh_install_on_v6_database_builds_exact_structure` | 3 表、9 显式索引、唯一与 CHECK 文本、外键数量、版本键、`schema_migrations` 1..6、JME 指纹不变、新增对象 15 个 |
| 重复执行 | `test_repeat_install_is_an_exact_noop` | `ALREADY_INSTALLED`，退出码 0，三件套哈希与目录清单不变 |
| 部分安装 | `test_partial_jkg_tables_are_refused_without_repair` | 拒绝（006），快照不变 |
| 缺索引 | `test_missing_explicit_index_with_version_key_is_refused` | 拒绝（006），明细含索引名 |
| 外部同名对象 | `test_external_index_with_jkg_name_is_a_conflict` | 拒绝（008） |
| CHECK / 外键篡改 | `test_check_constraint_mismatch…`、`test_foreign_key_mismatch…` | 拒绝（008） |
| 未知 jkg 对象 | `test_unexpected_jkg_named_object_is_refused` | 拒绝（009） |
| 版本键 | `test_version_key_without_objects…`、`test_version_mismatch…` | 拒绝（007） |
| JME 前置 | `test_jme_preconditions…`、`test_missing_middle…` | 拒绝（005） |
| DDL 失败 | `test_ddl_failure_rolls_back_every_statement` | 回滚（020，退出码 3），主表、指纹、目录清单回滚前后一致 |
| 校验失败 | `test_structure_verification_failure_rolls_back` | 回滚（021） |
| 提交后钩子 | `test_hook_that_commits…` | `UNKNOWN_STATE`（030，退出码 4） |
| 内部异常 | `test_unexpected_internal_error…` | `ERROR`（090，退出码 5），快照不变 |
| 锁 | `test_lock_held_by_another_writer…` | 拒绝（013），快照不变 |
| 锁前竞态 | `test_state_changed_before_the_lock…` | 锁内重新分类，报 `ALREADY_INSTALLED` |
| 目标路径 | `test_production_path…`、`test_unsupported_path_forms…`（3）、`test_traversal…`、`test_hard_link…`、`test_real_database_override…` | 拒绝且未调用 `sqlite3.connect`；硬链接拒绝且快照不变 |
| 文件名 | `test_percent_and_hash_in_file_names…` | `%`、`#`、空格被原样读取 |
| 损坏文件 | `test_corrupt_body…`、`test_non_sqlite…`、`test_missing_file…` | 拒绝（004/003/002），不创建文件 |
| 指纹范围 | `test_fingerprint_covers_every_jme_table`、`test_non_content…`、`test_trigger…`、`test_schema_migrations…` | 非内容列、触发器、迁移标记的改动均被检出并回滚 |
| DDL 计划 | `test_plan_is_exactly…`、`test_pinned_digest…`、`test_tampered…`（2）、`test_allowlist…`（10）、`test_plan_refuses…` | 白名单与钉死摘要 |
| 备份 | `test_backup_restore_drill…`、`test_backup_failure…` | 清单哈希一致；复制件指纹与安装前一致；失败不改库 |
| 只读默认 | `test_inspect_mode_is_the_default…` | 不写入 |
| 启动隔离 | `test_installer_is_not_wired…`；`test_lifespan_and_reimport_cache_hit_create_no_jkg_object`；`test_fresh_interpreter_import_creates_no_jkg_object`；`test_jkg_package_executes_no_schema_statement…` | `app/`、`main.py` 无引用；`MIGRATIONS` 最高为 6；lifespan 与 re-import 缓存命中后临时库无 `jkg_*` 对象；**全新解释器**（真实子进程）导入后目标目录内无 `jkg_*` 对象；`app/jkg/__init__.py` 不含 `execute(`；`JKG_SCHEMA_STATEMENTS` 仅在 `app/jkg/` 内被引用 |
| 命令行 | `test_cli_reports_refusal…` | JSON 输出，退出码 2 |
| API 不自动安装 | `test_serving_api_requests_never_creates_a_jkg_object` | 真实 `GET /health`、`GET` 与 `POST /api/v1/memories` 之后无 `jkg_*` 对象 |
| 空库（零业务行） | `test_empty_v6_database_with_zero_business_rows_installs` | 完整 v6 结构、两张 memory 表均为 0 行时安装成功；15 个 JKG 对象；版本键 `'1'`；两张 JME 表仍为 0 行 |
| 非 JME SQLite | `test_valid_sqlite_without_jme_tables_is_refused_and_byte_identical` | 拒绝（005），文件 SHA-256 不变，无 `jkg_*` 对象 |
| memory 表完整性 | `test_memory_tables_are_byte_identical_after_successful_install`；`…_after_refused_install`；`…_after_rolled_back_install` | 两张表的行数与有序行 SHA-256 前后一致；种子行内容可读（`seed-mem`、`seed-cand`） |

## 7. 其他要求的测试项

| 要求 | 覆盖 | 结果 |
|---|---|---|
| JKG 现有测试 | 全量中的 `tests/test_jkg_core.py`（35 项） | 通过（全量 0 失败） |
| JME 数据库相关测试 | 全量中的 `test_db.py`、`test_backup_restore.py`、`test_index_lifecycle.py` 等 | 通过 |
| 启动安全测试 | 全量中的 `test_startup_safety.py`，门禁 27/27 | 通过 |
| 全量后端测试 | R11 | 1639 通过，0 跳过，退出码 0 |
| 测试门禁 | 输出 `filters=none`、`skipped=0`、`ok=True` | 通过 |
| 静态门禁 | 档 1（`tests/**`）违规 0；档 2 记录安装器 `sqlite3.connect` 调用（与 `upgrade_to_v6.py` 相同，不阻断）。`import:subprocess` 豁免已绑定单一测试函数 `test_fresh_interpreter_import_creates_no_jkg_object`（见 Runbook §9）；未绑定 `symbols` 的豁免条目由 9 降至 8 | 通过 |

## 8. 未覆盖与限制

- 未对真实数据库执行安装或备份恢复演练。
- 退出码 4 的 `ROLLBACK` 失败分支（`JKG-INST-022`）只有代码路径，没有直接注入测试。
- 硬链接拒绝只在测试自建的假数据目录中验证；真实 `jme/data` 未参与。
- `?` 的 URI 转义无法在 Windows 文件名上测试。
- 多进程并发写入未测试；锁测试为单进程双连接。
- 单文件运行被门禁拒绝，所有验收以全量结果为准。
- 审核 Agent 的 M3/M4 变异复测结果尚未取得（见 §5.1）。
- 空库解释（零行 JME v6 安装、非 JME SQLite 拒绝）只在临时库上测试；未核实真实生产库的形态。
- memory 表完整性测试覆盖成功、拒绝、回滚三种结果；不覆盖多进程并发写入期间的 memory 表变化。
- 迁移运行器的禁止只有静态检查，没有运行时用例。
- 导入检查：`test_lifespan_and_reimport_cache_hit_create_no_jkg_object` 的 `import` 是 `sys.modules` 缓存命中，只证明缓存命中无副作用；全新解释器的保证由 `test_fresh_interpreter_import_creates_no_jkg_object` 用真实子进程承担（见 Runbook §9）。两用例均不能证明将来新增的模块级代码不会安装 JKG。
- 静态门禁的 `import:subprocess` 豁免已绑定到 `test_fresh_interpreter_import_creates_no_jkg_object` 单一函数，但门禁阈值仍只覆盖静态可见形态：`getattr` / `importlib` / 字符串拼接出的模块名仍在检测边界外（本门禁自述边界）。另，`P0_ALLOWLIST` 中仍有 8 条未绑定 `symbols` 的旧豁免（(file, rule) 粒度），属既有已知风险 RK-11，本轮未修复。
