# P0-03A 整改执行总报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A-REMEDIATION |
| 任务名称 | P0-03A 实施后安全缺口整改与复验 |
| 任务性质 | 正式代码整改（非只读审查） |
| 上游依据 | `JarvisAI-Memory-2-P0-03A-Batch-A-B-Implementation-Report.md`、`JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md` |
| 工作区 | `D:\JarvisAI`，分支 `main`，HEAD `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 执行时间 | 2026-11-12 16:39 – 18:10 GMT+8 |
| 模型与分工 | 主 Agent（任务拆解/写入/整合/验收）、**两位相互独立的只读审查 Agent**（R6，与主开发分离）；平台无法指定任务书推荐的 GPT-6 High / DeepSeek V4.1 / GLM-5.3，实际使用默认模型（与上游报告 §3 相同的平台限制） |
| 最终全量测试 | **382 passed / 0 failed / 0 skipped / exit 0**（118.22s） |
| 生产库 | 三件套 SHA / size / mtime 与 P0-02A 基线逐字一致；本轮零连接、零 SQL、零迁移、零备份恢复 |
| 最终验收结论 | **整改部分完成，最终验收不通过**（阻塞项 RK-01，见 §11） |

---

## 1. 任务目标

修复 P0-03A 批次 A+B 实施后独立评审确认的六项安全缺陷，补齐测试门禁，验证安全防线在**真实调用路径**中的行为，形成可独立复核的证据。先确认仓库状态再改；每项修改必须有对应测试；所有测试仅使用临时数据库。

## 2. 原始问题（整改前实测）

| # | 问题 | 整改前实际状态 |
| --- | --- | --- |
| R1 | 收集门禁 `forced=False` | 实测 `pytest tests/ -k "not startup" --collect-only` → **EXIT=0，27 例安全用例被过滤且无任何拦截**。根因：`is_full_default` 把 `config.args`（绝对路径）与 ini `testpaths`（字符串 `tests`）做裸字符串比较，永远不命中 |
| R1 | A-4 / A-6 端到端覆盖缺口 | A-4 只测纯函数 `p0_is_db_path_allowed`，没有「构造指向生产路径的 `DatabaseManager` 应抛 `P0DbPathError`」；A-6 只把拼接源码串喂给 `p0_scan_source`，没有「真实违规文件 → 会话拦截」 |
| R2 | 迁移拒绝路径仍访问 DB | `migrations.py:731` `apply_pending()` 无条件先 `inspect_schema()`，后者 `:672` 裸 `sqlite3.connect(mode=ro)` 打开库文件 |
| R3 | dry-run 仍写库 | `initial_import.py:40-42` 的 `_ensure_source()` 在 `:65` 的 `dry_run` 判断之前无条件执行，`:27` 执行 `service.create(...)` INSERT。既有 B-6 用例按缺陷行为断言 `after == before + 1` |
| R4 | 生产访问旁路 | `scratch_check.py:2` 模块级硬编码生产库绝对路径 + 可写连接；`scratch_probe.py:3,5-6` 模块级读取生产 `.jme_token` 并调用生产 API。AST 扫描只防测试会话，普通 Python 进程可直接导入执行 |
| R5 | 并发覆盖 | 上游报告记录 15:25 / 15:45 / 16:10 三次第三方并发重写，写入者归属未查明 |
| R6 | 独立复核 | 上游 §13.2 的 8 项审查由主 Agent 兜底完成，独立性不足 |

## 3. 整改前置检查（实际执行）

1. 根目录 `D:\JarvisAI`、分支 `main`、HEAD `bd3361b987d9865f853fc61dfc10a0819d757499`。
2. `git status --short`：44+ 个其他阶段 `M`、2 个已暂存 `D`（`JarvisAI.zip`、`jme/data/jme-server.err`）、大量 `??`。**全部保留**，未清理、未覆盖、未提交。
3. 未提交修改存在；最近提交 `bd3361b … e549b3a … bb6c72a … 2c221af`。
4. 静态阅读 `migrations.py`、`initial_import.py`、`conftest.py`（1150 行）、`schema_factory.py`、`test_startup_safety.py`、`pytest.ini`、`connection.py`、`config.py`、`source_service.py`、两个 scratch 脚本。
5. 重新定位路径行号（未依赖上游旧行号）；确认 P0-03A 批次 A+B 的实际代码状态：基线 `--collect-only` 为 342 例。
6. 并发排查：无活跃 pytest/uvicorn 写文件进程；近 30 分钟 `jme/**/*.py` 无改动；无 `.husky` / `.pre-commit-config.yaml` / watch / 生成器配置；`package.json` 只有前端 `jest --runInBand` 和 `lint`，无自动格式化。
7. 未发现未知来源的并发修改，故未触发暂停流程。
8. 改写前把 7 个既有文件原样备份到 `.workbuddy/p0-03a-remediation-backup/`，并记录修改前 SHA-256 基线；受管文件用「写临时文件 + `os.replace` 原子替换」。
9. **未执行** `git reset --hard` / `git clean -fd` / 任何 Git 写操作。

## 4. 实际整改内容

### R1 · 安全测试收集门禁及覆盖缺口（`jme/tests/conftest.py`）

- 删除 `forced = is_full_default or ...` 启发式，改为 `p0_gate_is_forced()` **无条件 `return True`**：门禁不依赖 `config.args` 字符串比较、不依赖任何命令行参数或环境变量启用、不提供任何调试豁免开关。用另一套条件替换会重建同类绕过。
- 抽出纯函数 `p0_gate_decide()` + 不可变 `P0GateDecision`：判定 `collected >= 27`（下限 `_P0_SAFETY_CASE_COUNT`，未降低）、`_P0_CRITICAL_SAFETY_TESTS` 19 个关键函数名齐全（防「删关键用例 + 补空壳凑数」）、`remediation >= 40`（`_P0_REMEDIATION_CASE_COUNT`）、skip/xfail 标记为零。
- `pytest_collection_modifyitems` 保持 `trylast=True`（看到 -k 过滤后的 items），调用真实判定并在失败时 `pytest.exit(..., returncode=2)`；打印 `[P0-03A GATE] forced=… collected=… critical=… remediation=… filters=…`。
- `p0_gate_active_filters()` 记录 `keyword` / `markexpr` / `deselect` / `ignore` / `lf` / `ff` / `maxfail` 等过滤选项用于审计。
- 新增 `pytest_runtest_logreport()` 累计安全/整改用例真实 outcome；`pytest_sessionfinish()` 打印 `[P0-03A GATE RESULT] collected=… executed=… passed=… failed=… skipped=… collect_only=…`，并在 `executed < collected` 或存在 skipped 且 `exitstatus == 0` 时把 `session.exitstatus` 置 2。
- `_p0_run_session_scan(config, *, root=None)` 支持注入扫描根，使 A-6 端到端用例能对**真实临时文件树**执行真实会话扫描（生产调用仍用 `JME_ROOT`）。
- 新增 12 例门禁/A-4/A-6 测试 `tests/test_p0_remediation_gate.py`：A-4 真实构造 `DatabaseManager` 指向会话白名单外路径并断言 `P0DbPathError` + 真实 `__init__`/`create_engine`/`mkdir` 零触发；A-6 真实写入含硬规则违规的 `.py` 文件并断言真实 `_p0_run_session_scan` 触发 `pytest.exit(returncode=2)`，另设干净文件对照组。

### R2 · 迁移拒绝路径（`jme/app/database/migrations.py`）

- `apply_pending()` 函数体改为**直接抛 `MigrationBlocked`**，函数体内不含 `inspect_schema()`、`sqlite3.connect()`、`manager.session()`、`Engine.connect()` 或任何 SQL。拒绝判断在调用栈最外层完成，零连接、零 SQL、零 DDL/DML、零 `-wal/-shm` 副作用；不捕获任何异常伪装拒绝成功。
- 新增 `plan_pending()` 离线诊断入口，保留原只读检视 + `PartialMigrationDetected` 判定；`inspect_schema()` 保持不变。第一阶段不存在可执行迁移，「允许路径」仅指该诊断入口。
- `initialize()` / `rollback_v6()` / `initialize_database()` 仍无条件阻断。
- 新增 5 例 `test_p0_remediation_r2.py`，含 boom 计数、SQL 事件计数、五维快照、部分残留诊断保留。

### R3 · dry-run 零写入（`jme/app/services/initial_import.py`）

- `_ensure_source()` 拆分为只读 `_find_source()` 与「仅正式导入才创建」的 `_ensure_source(..., dry_run=)`；dry-run 未命中时返回不可变 `_PreviewSource(id=None, is_preview=True)`，**INSERT 在 preview 路径不可达**。
- 完整保留遍历/哈希/去重/统计/校验循环，**没有通过跳过整个导入流程实现 dry-run**；新增纯内存 `MemoryType` / 数值校验，使预览也能报出坏条目。
- 返回值新增 `source_is_preview`，`source_id` 在新建 source 的 dry-run 下为 `None`。
- 既有 B-6 复现型用例升级为 `test_b6_dry_run_has_zero_source_writes`，断言 `after == before` 且 `source_id is None` / `source_is_preview is True`（断言强度提高，用例未删除）。
- 新增 6 例 `test_p0_remediation_r3.py`：记录数/全表内容、SQL DDL/DML 事件、主库 + WAL + SHM、tmp 目录树、dry-run 与正式导入差异、异常路径零副作用。

### R4 · 生产访问旁路

- 新增集中运行时守卫 `jme/app/core/production_guard.py`：`ProductionAccessBlocked`、`debug_root()`（无显式沙箱即拒绝）、`assert_debug_db_path()`（拒绝越界与生产目录）、`open_debug_db_readonly()`（`mode=ro`）、`assert_debug_token()`（只接受显式 token 值，拒绝文件路径）、`assert_debug_api_url()`（拒绝生产端口/无显式许可）、`build_debug_request()`、`guarded_sqlite_connect()` / `install_connect_guard()` 集中连接拒绝。
- `scratch_check.py`：删除硬编码生产绝对路径与模块级连接，改为显式 `--db` / `--sandbox` CLI，全部经守卫校验并以只读 URI 打开；无参数时检查失败即 `return 2`。
- `scratch_probe.py`：删除生产 token 文件读取与硬编码生产 API，改为显式 `--url` / `--token` + 显式许可开关，网络调用只在 `main()` 中发生，导入阶段零副作用。
- **未运行**这两个脚本，未读取生产 token，未连接生产 API，未尝试验证生产库可写。
- 新增 17 例 `test_p0_remediation_r4.py`：静态分析（无硬编码路径 / 无模块级 DB 与网络调用 / 走集中守卫 / `__main__` 守卫 / 全项目辅助脚本搜索）、隔离加载零副作用、临时沙箱与临时库上的守卫行为。
- 全量静态盘点见 §5。

### R5 · 并发修改防护

- 文件责任分配：**唯一写入者是主 Agent**；R6 独立审查 Agent 只读（明确禁止改文件/git 写操作）；源码在审查期间冻结。
- 修改前后 SHA-256 逐文件比对、7 文件原样备份、`git diff --stat/--numstat` 记录、近 10 分钟写入复查、活跃进程复查。
- 未执行危险 Git 操作，未覆盖任何用户既有未提交修改。
- 变更清单见 §6。

### R6 · 独立复核

- 启动与主开发分离的独立只读 Agent，要求重新阅读实际修改后的源码、独立运行全量测试复现数量、核对跳过/Mock/门禁破坏/标准下降，输出五分类结论。结果见 `P0-03A-Remediation-Independent-Review.md`。

## 5. R4 全量静态盘点（实际命中点）

| 类别 | 位置 | 处置 |
| --- | --- | --- |
| 硬编码生产库绝对路径 | 原 `scratch_check.py:2` | **已删除** |
| 读取生产凭证 | 原 `scratch_probe.py:3` | **已删除**，改为显式 token 值 |
| 调用生产 API | 原 `scratch_probe.py:5-6` | **已删除**，改为显式 URL + 许可 |
| 绕过统一连接层的裸连接 | 新增 `production_guard.py:105`（只读 `mode=ro`，路径校验后）；`migrations.py:675`（离线诊断 `mode=ro`）；`backup.py:42,78,79,162,163`（备份/恢复链路，批次 C 排除）；`connection.py:37`（唯一 `create_engine`） | 前两者已登记 `P0_ALLOWLIST` 为 `known_risk` 不豁免；backup/connection 属批次 C 未改 |
| 走 `load_settings()` 的运维脚本 | `app/main.py:38,41,133`、`scripts/backup_db.py:33`、`restore_db.py:42`、`export_memories.py:39,49`、`import_initial_memories.py:41,45` | 正式运维/服务入口，不是临时探针；本轮未运行、未修改，列入风险登记册 |
| 端口 / 环境变量 | `config.py:70,156,178,181,183`、`lan_test.py:22`、`production_guard.py:34` | 配置默认值，非硬编码生产目标；本轮未读取 token 内容 |

## 6. 修改文件清单

| # | 文件 | 状态 | 修改前 SHA-256（前 8） | 修改后 SHA-256（前 8） | 责任者 |
| --- | --- | --- | --- | --- | --- |
| 1 | `jme/app/database/migrations.py` | M（tracked） | `9c41ae1e` | `d8d006a6` | 主 Agent |
| 2 | `jme/app/services/initial_import.py` | M（tracked） | `627056fe` | `320b3beb` | 主 Agent |
| 3 | `jme/tests/conftest.py` | M（tracked） | `24300b68` | `7d3bdfd8` | 主 Agent |
| 4 | `jme/tests/test_p0_defense_selfcheck.py` | M（untracked，上游新增） | `92fbec2c` | `05bb3e0e` | 主 Agent |
| 5 | `jme/scratch_check.py` | M（untracked） | `917ba851` | `877fe89e` | 主 Agent |
| 6 | `jme/scratch_probe.py` | M（untracked） | `2bae818c` | `3d151063` | 主 Agent |
| 7 | `jme/app/core/production_guard.py` | **新增** | — | `32830638` | 主 Agent |
| 8 | `jme/tests/test_p0_remediation_gate.py` | **新增** | — | `6b604c4a` | 主 Agent |
| 9 | `jme/tests/test_p0_remediation_r2.py` | **新增** | — | `a59ffeca` | 主 Agent |
| 10 | `jme/tests/test_p0_remediation_r3.py` | **新增** | — | `7e2b779a` | 主 Agent |
| 11 | `jme/tests/test_p0_remediation_r4.py` | **新增** | — | `9557ebfa` | 主 Agent |
| 12 | `jme/pytest.ini` | **未修改** | `2d9dcc6c` | `2d9dcc6c` | — |
| 13 | `jme/tests/test_startup_safety.py` | **未修改** | `48e726c0` | `48e726c0` | — |
| 14 | `jme/tests/_fixtures/schema_factory.py` | **未修改** | `4800ef21` | `4800ef21` | — |

> `git diff --numstat`（相对 HEAD，含其他阶段既有改动）：`migrations.py 413/56`、`initial_import.py 72/8`、`conftest.py 1302/5`。本轮改动与既有未提交改动在同一工作树中，审批请按上表哈希隔离。
>
> 归档后按独立审查 R-08 意见追加了纯注释修订（B-6 文档残留），`test_p0_defense_selfcheck.py` 哈希从 `50ea1af8` 变为 `05bb3e0e`；重跑全量 `382 passed / exit 0`（56.77s），门禁统计不变。其余 10 个文件哈希未变。

交付物（新建，均为本轮产物）：4 份 `deliverables/reports/P0-03A-Remediation-*.md` + `JARVISAI_MASTER_STATUS.md`。

## 7. 关键代码修改说明

| 位置 | 修改 | 为什么 |
| --- | --- | --- |
| `conftest.py:p0_gate_is_forced()` | `return True` | 任何基于 args / env / 过滤选项的条件都会重建 `forced=False` 绕过类 |
| `conftest.py:p0_gate_decide()` | 纯函数 + 关键名单 | 让 hook 与单测调用**同一个**真实判定逻辑，避免只测字符串 |
| `conftest.py:pytest_sessionfinish()` | 执行期对账 | 收集数达标但用例被 skip / 未执行时也必须失败 |
| `migrations.py:apply_pending()` | 首行即阻断 | 数据库访问一次都不能发生在拒绝之前；诊断职责拆到 `plan_pending()` |
| `initial_import.py:_ensure_source(..., dry_run=)` | 写路径收窄 | `_ensure_source` 曾无条件 INSERT，是 dry-run 唯一持久化写入点 |
| `production_guard.py:debug_root()` | 无默认值 | 「没配置就用生产目录」是所有意外访问的根因 |
| `scratch_*.py` | 副作用全部移入 `main()` | 模块级执行会让 `import` 等价于连生产库/读 token/调 API |

## 8. 测试与结果

完整命令、逐项统计与证据见 `P0-03A-Remediation-Test-Evidence.md`。摘要：

- 整改前基线 342 例；整改后 **382 例**（+40 例整改回归），最终全量 **382 passed / 0 failed / 0 skipped / exit 0**。
- 门禁回显：`forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none`；执行期 `collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False`。
- 6 类人为削减（`-k` / `--ignore` / `--deselect` / `-m` / 单文件 / `PYTEST_ADDOPTS -k`）全部 **EXIT=2**。
- R2：boom 触发 0、SQL 事件 `[]`、`ddl=dml=0`、五维状态与目录树前后全等。
- R3：`memory_sources`/`memory_records` 全表内容前后相同，DDL/DML=0，三件套 SHA 与 tmp 树前后全等，异常路径同样零副作用。
- R4：静态无硬编码生产目标、导入阶段 boom 计数 0、临时库只读连接不可写、集中连接守卫拒绝生产路径。
- 生产库三件套 SHA：`jme.db 32d034c6…` / `jme.db-wal f9027b81…` / `jme.db-shm b547a9d9…`，与上游基线逐字一致。

## 9. 独立审查结果（两位独立 Agent）

由**两位相互独立的只读 Agent**（`general-purpose-1`、`general-purpose-2`）分别执行，均与主开发 Agent 分离，未被要求修改任何文件、未执行任何 Git 写操作，各自独立复现全量测试与负向命令。完整五分类结论与两人裁定差异见 `P0-03A-Remediation-Independent-Review.md`。

| 项目 | 独立审查结果 |
| --- | --- |
| 全量复现 | 独立自跑 `382 passed / 86.17s / EXIT=0`，门禁两行统计与主 Agent 逐字一致（耗时差异属两次独立运行） |
| 负向复现 | NEG1–NEG5 / NEG9 / NEG10 共 7 类过滤全部 EXIT=2；NEG6–NEG8 三条 `--noconftest` 路径全部 EXIT=0 且 `GATE_LINES=0` |
| 裁定 | Agent-1：**部分通过 / 验收不通过**；Agent-2：**部分通过，不判「通过」也不判「不通过」（核心整改有效）**。两人都未判「通过」；「最终验收不通过」是主 Agent 依任务书第八条的 administrative 裁定 |
| 已修复 | F-01~F-07：R1 `forced=False` 根因、执行期统计、A-4/A-6 端到端（部分）、R2 拒绝零访问、R3 dry-run 零写入、R4 探针模块级副作用消除、R4 集中守卫 |
| 部分修复 | P-01~P-05：门禁对 `--noconftest` 与 collect-only 的边界、R2/R3 文件级证据边界、R4 进程级边界、R5 无自动机制 |
| 未修复 | U-01 `--noconftest` 全绕过（P0）、U-02 `PYTEST_ADDOPTS` 检测死代码、U-03 collect-only 不对账、U-04 关键用例同名空壳替换（静态推断）、U-05 档2 不阻断、U-06 R5 无机制、U-07/U-08 生产库零访问与 CI 证据边界 |
| 无法验证 | V-01~V-08：生产库绝对零访问、CI 入口、并发机制有效性、进程级阻断、生产服务启动链路、`--noconftest` 真实执行行为、同名空壳破坏性复现、R5 实战阻止 |
| 新发现 | R-01~R-09，其中 R-03（同名空壳替换）、R-02（注入检测死代码）、R-04（collect-only 不对账）、R-06（R4 静态断言占比偏高）、R-08（R5 无机制）为主 Agent 报告未充分展开的项 |
| 是否降低安全标准 | 独立审查逐项核对 B-6 断言改写、白名单 2 条新增、下限 39→40、三次失败迭代，裁定**不构成**删除失败用例/放宽白名单/降低下限 |

> 独立审查明确指出：检查点 4「只验证 Mock / 只检查源码字符串」**有命中**（stub 假 items 的 hook 测试、R4 三组源码关键字断言），缓解因素是 A-4/A-6、R2/R3 五维快照与 R4 运行时守卫均为真实行为断言。因此 F-03 按独立审查裁定为「部分达成」，不宣称「无字符串检查」。

## 10. 未完成事项与遗留风险

| 项 | 状态 |
| --- | --- |
| RK-01 `--noconftest` 使整套测试防线失效 | **未修复，P0 阻塞项**。实测 `pytest tests/ --noconftest --collect-only -q -o addopts=` → EXIT=0、门禁 0 行输出、382 collected。conftest 根本不加载，代码层无法自防；上游报告 U-10 已登记该边界。下一阶段方案：把门禁抽为独立 `pytest11` 插件（`-p` 不受 `--noconftest` 影响）+ 统一入口 wrapper 拒绝 `--noconftest` / `-o addopts=` / `--confcutdir` + CI 固化 + 输出行断言 |
| RK-02 进程级生产访问阻断 | 架构边界：`production_guard` 只覆盖调用它的路径，普通 `import sqlite3` 仍可绕过。下一阶段：OS 级 ACL / 只读挂载 / 低权账户 / 解释器启动层默认守卫 / 文件系统审计 |
| RK-03 生产库零访问证据天花板 | 首尾哈希一致不等于全程零访问，`mode=ro` 也可能触碰 `-shm`；不外推 |
| RK-04/05 批次 C 排除项 | 启动保护、`connection.py` 全局 pragma、`backup.py` 裸连接、App 侧 TS、v5 副本验证，全部未动 |
| RK-07/08 工作区混杂改动、历史并发写入者归属 | 全部保留；本轮无并发写入，追溯齐备 |
| RK-10/11/12 静态审计可绕过、旧白名单未绑定 symbols、档2 未 fail-closed | 登记于风险登记册，本轮未扩大 |
| CI | 仓库无 CI 配置；本地入口 `pytest tests/ -o addopts= -q` 已验证触发门禁 |

## 11. 是否达到验收标准

按任务书第八条逐项核对：

| 完成条件 | 结果 |
| --- | --- |
| 六项整改均有明确处理结论 | ✅ |
| R1 门禁能够正常触发，负向测试有效 | ✅ 常规入口 + 6 类负向 EXIT=2 |
| R2 迁移拒绝路径实现零数据库访问 | ✅ |
| R3 dry-run 实现零持久化副作用 | ✅ |
| R4 生产访问旁路得到有效控制，无法完全控制的部分明确列出 | ✅ 边界已列出 |
| R5 本次修改具有完整可追溯性 | ✅ |
| R6 独立审查完成 | ✅ 已完成（独立 Agent `general-purpose-1`），但结论为**部分通过 / 验收不通过**，非「通过」 |
| 全量测试通过 | ✅ 382 passed / exit 0 |
| 关键安全测试没有被跳过 | ✅ `skipped=0` |
| 没有新增未经解释的安全风险 | ✅ 2 条白名单变更均精确登记并实测档1 仍 fail-closed |
| 所有交付报告生成完毕 | ✅ 4 份报告 + 主状态台账 |

**但任务书 R1 验收标准第 3 条要求「人为绕过或禁用关键安全测试时，门禁必须能够发现」，`--noconftest` 属于人为绕过且实测未被发现（B1/B3 均为 EXIT=0）。** 该边界虽在上游报告 U-10 中已登记，但本轮未消除，构成验收项未满足。按任务书「如果任何一项不满足：必须报告『整改部分完成，最终验收不通过』，并列出阻塞项。不得为了完成任务而自行降低验收标准」：

> ### 最终验收结论：整改部分完成，最终验收不通过
>
> **阻塞项**：RK-01（`--noconftest` 门禁绕过，P0）。其余五项整改（R2/R3/R4/R5/R6）与 R1 常规路径均已达成，全量测试通过、关键安全用例 0 跳过。阻塞项消除需按 §10 的下一阶段方案单独审批实施，不与功能开发混批。

## 12. 建议的下一步任务

1. 单独审批并实施 RK-01 加固：门禁独立插件化 + 统一测试入口 wrapper + CI 入口固化（预计一个独立批次，不改生产代码）。
2. 单独审批 RK-02 的 OS 级隔离方案（生产库移出工作树 / ACL / 只读挂载 / 低权账户）。
3. 查明并停止历史第三方并发写入来源；在此之前不要对测试文件做多 Agent 并行写入。
4. 生产迁移审批前先完成批次 C 的 backup/restore 整改与 v5 副本独立验证。
5. 保持第一阶段运行纪律：不启动服务、不调用生产 API、不执行迁移/备份脚本。

**本任务到此停止**：不进入 P0-05 以外的新架构重构，不进入 JKG / JMR / JPA 功能开发，不自行执行数据库迁移。等待用户与 ChatGPT 对整改报告做最终验收。
