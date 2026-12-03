# P0-03A 实施后安全缺口整改与复验 · 整合验收总报告

> 本报告由 5 份既有归档文档整合而成，**可独立阅读**：不新增任何实测结果、不改写源文档数字与口径、不改变验收结论。源报告标「无法验证」的项在本报告中继续标「无法验证」。源文档索引见附录 A。

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A-REMEDIATION |
| 任务名称 | P0-03A 实施后安全缺口整改与复验 |
| 任务性质 | **正式代码整改，非只读审查** |
| 工作区 / 分支 / HEAD | `D:\JarvisAI` / `main` / `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 执行时间 | 2026-11-12 16:39 – 18:10 GMT+8 |
| 测试环境 | Windows / Python 3.13.14 / pytest 9.2.0 / `jme/.venv/Scripts/python.exe -B` |
| 测试库口径 | 全部为 pytest `tmp_path` 会话临时库；生产库仅做文件系统只读采样（`sha256sum` / `stat`），未连接、未执行 SQL/PRAGMA |
| 生产资源访问 | 无连接、无 SQL、无迁移、无备份/恢复；未读取 `.jme_token` 内容；未调用 127.0.0.1:8777 |
| 危险脚本 | 未执行 `scratch_check.py` / `scratch_probe.py` 的 `main()`；仅在隔离测试中按路径加载模块并用 boom 验证导入阶段零副作用 |
| Git 写操作 | 未执行任何 Git 写操作（无 add/commit/reset/clean/checkout） |
| **最终验收结论** | **整改部分完成，最终验收不通过**（唯一 P0 阻塞项 RK-01） |
| 整合边界 | 仅新建本报告一个文件；未修改或删除任何既有文件（含 5 份源报告、源码、台账、`.workbuddy` 目录） |

---

## 一页速览

### TL;DR

本轮对 P0-03A 批次 A+B 实施后独立评审确认的六项安全缺陷（R1–R6）做正式代码整改，补齐测试门禁，并在**真实调用路径**中验证安全防线行为。R2 迁移拒绝路径零数据库访问、R3 dry-run 零持久化副作用、R4 生产访问旁路的调用链/脚本/测试会话层、R5 完整可追溯性、R6 两位独立 Agent 复核均已完成；R1 的 `forced=False` 根因已消除，常规入口与 6 类人为削减（`EXIT=2`）全部被门禁发现。最终全量 `382 passed / 0 failed / 0 skipped / exit 0`，关键安全用例 0 跳过，生产库三件套首尾哈希与 P0-02A 基线逐字一致。但 `--noconftest` 会让 conftest 完全不加载、整套防线静默失效（`EXIT=0`、`GATE_LINES=0`、`382 tests collected`），该边界本轮未消除，构成任务书 R1 验收标准第 3 条「人为绕过或禁用关键安全测试时，门禁必须能够发现」未满足。按「不得为了完成任务而自行降低验收标准」，最终验收**不通过**。

### 最终验收结论

> **整改部分完成，最终验收不通过。**
>
> 唯一 P0 阻塞项：RK-01（`--noconftest` 门禁全绕过）。其余五项整改（R2 / R3 / R4 / R5 / R6）与 R1 常规路径均已达成，全量测试通过、关键安全用例 0 跳过。阻塞项消除需按 §8.3 的下一阶段方案单独审批实施，不与功能开发混批。

### 唯一 P0 阻塞项

| 项 | 内容 |
| --- | --- |
| ID / 名称 | RK-01 / `--noconftest` 使整套测试防线失效 |
| 等级 / 状态 | **P0** / **未修复** |
| 实测 | `EXIT=0`、`GATE_LINES=0`、`382 tests collected`；`PYTEST_ADDOPTS="--noconftest"` 同样 EXIT=0 |
| 根因 | `--noconftest` 使 pytest 根本不加载 `jme/tests/conftest.py`，门禁、档1 AST、A-2/A-3/A-4 全部定义在该文件内，代码层无法自防 |
| 为什么最终不通过 | 任务书 R1 验收标准第 3 条要求「人为绕过或禁用关键安全测试时，门禁必须能够发现」，该边界未被发现；上游报告 U-10 已登记但本轮未消除 |
| 处置 | 阻塞项，不在本轮实施；按 §8.3 四步方案单独审批 |

### 5 个核心数字

| # | 数字 | 含义与口径 |
| --- | --- | --- |
| 1 | `382 passed / 0 failed / 0 skipped / exit 0` | 最终全量验收结果；四次独立完整运行耗时 `118.22s / 86.17s / 93.50s / 56.77s`，**通过数、收集数、门禁统计、退出码四次完全一致** |
| 2 | 342 → 382 例 | 整改前基线 342 例；整改后 382 例（+40 例整改回归）。整改前 `pytest tests/ -k "not startup" --collect-only` → **EXIT=0，27 例被过滤无拦截** |
| 3 | `27 / 19 / 40` 与 `67` | 门禁下限 `collected=27/27 critical=19/19 remediation=40/40`；执行期对账 `collected=67 executed=67 passed=67 failed=0 skipped=0` |
| 4 | 6 类 EXIT=2 / 1 类 EXIT=0 | 6 类常规削减（`-k` / `--ignore` / `--deselect` / `-m` / 单文件 / `PYTEST_ADDOPTS -k`）全部 EXIT=2；唯 `--noconftest` 一类 EXIT=0（`--confcutdir` 对照 EXIT=2） |
| 5 | 24 条遗留风险 / 1 个 P0 | RK-01~RK-24 全部登记；RK-01 状态「未修复」，RK-24 文档残留状态「已修复」，其余按 §8.1 逐条列示 |

### 交付物清单

| 文件 | 内容 |
| --- | --- |
| `deliverables/reports/P0-03A-Remediation-Execution-Report.md` | 整改执行总报告（215 行） |
| `deliverables/reports/P0-03A-Remediation-Test-Evidence.md` | 测试命令、统计、关键证据（200 行） |
| `deliverables/reports/P0-03A-Remediation-Independent-Review.md` | 两位独立 Agent 审查结果（189 行） |
| `deliverables/reports/P0-03A-Remediation-Risk-Register.md` | 遗留风险、影响范围、下一阶段方案（129 行） |
| `JARVISAI_MASTER_STATUS.md` | 项目**唯一**主状态台账（86 行） |
| `deliverables/reports/P0-03A-Remediation-Consolidated-Report.md` | 本报告（整合验收总报告，本次新建） |

---

## §1 任务目标与范围

修复 P0-03A 批次 A+B 实施后独立评审确认的六项安全缺陷（R1–R6），补齐测试门禁，验证安全防线在**真实调用路径**中的行为，形成可独立复核的证据。先确认仓库状态再改；每项修改必须有对应测试。

| 范围项 | 明确口径 |
| --- | --- |
| 任务性质 | **正式代码整改，非只读审查**；上游依据为 `JarvisAI-Memory-2-P0-03A-Batch-A-B-Implementation-Report.md` 与 `JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md` |
| 改动范围 | **只改指定模块**：严格限定在 R1–R6 定位到的 `jme/tests/conftest.py`、`jme/app/database/migrations.py`、`jme/app/services/initial_import.py`、`jme/scratch_check.py`、`jme/scratch_probe.py`、新增 `jme/app/core/production_guard.py` 与 5 个新增测试文件（完整 14 行清单见 §4）。批次 C 排除项（`app/main.py`、`config.py`、`app/database/connection.py`、`app/database/backup.py`、各运维脚本、App 侧 TS、v5 副本验证）一律未动 |
| 测试范围 | **测试只用临时库**：所有测试仅使用 pytest `tmp_path` 会话临时数据库；生产库仅做文件系统只读 SHA / size / mtime 采样，未连接、未执行 SQL/PRAGMA、未迁移、未备份/恢复 |
| 运行纪律 | 不启动生产服务、不调用生产 API、不读取 `.jme_token` 内容、不调用 127.0.0.1:8777、不运行两个 scratch 探针的 `main()`、不执行任何 Git 写操作 |
| 并发纪律 | 唯一写入者是主 Agent；R6 独立审查 Agent 全程只读；审查期间源码冻结；改写前 7 个既有文件原样备份到 `.workbuddy/p0-03a-remediation-backup/` |
| 验收纪律 | 不得为了完成任务而自行降低验收标准；任何一项不满足必须报告「整改部分完成，最终验收不通过」并列出阻塞项 |

---

## §2 原始问题与整改前状态

### 2.1 六项原始问题（R1–R6，整改前实测）

| # | 问题 | 整改前实际状态 |
| --- | --- | --- |
| R1 | 收集门禁 `forced=False` | 实测 `pytest tests/ -k "not startup" --collect-only` → **EXIT=0，27 例安全用例被过滤且无任何拦截**。根因：`is_full_default` 把 `config.args`（绝对路径）与 ini `testpaths`（字符串 `tests`）做裸字符串比较，永远不命中 |
| R1 | A-4 / A-6 端到端覆盖缺口 | A-4 只测纯函数 `p0_is_db_path_allowed`，没有「构造指向生产路径的 `DatabaseManager` 应抛 `P0DbPathError`」；A-6 只把拼接源码串喂给 `p0_scan_source`，没有「真实违规文件 → 会话拦截」 |
| R2 | 迁移拒绝路径仍访问 DB | `migrations.py:731` `apply_pending()` 无条件先 `inspect_schema()`，后者 `:672` 裸 `sqlite3.connect(mode=ro)` 打开库文件 |
| R3 | dry-run 仍写库 | `initial_import.py:40-42` 的 `_ensure_source()` 在 `:65` 的 `dry_run` 判断之前无条件执行，`:27` 执行 `service.create(...)` INSERT。既有 B-6 用例按缺陷行为断言 `after == before + 1` |
| R4 | 生产访问旁路 | `scratch_check.py:2` 模块级硬编码生产库绝对路径 + 可写连接；`scratch_probe.py:3,5-6` 模块级读取生产 `.jme_token` 并调用生产 API。AST 扫描只防测试会话，普通 Python 进程可直接导入执行 |
| R5 | 并发覆盖 | 上游报告记录 15:25 / 15:45 / 16:10 三次第三方并发重写，写入者归属未查明 |
| R6 | 独立复核 | 上游 §13.2 的 8 项审查由主 Agent 兜底完成，独立性不足 |

### 2.2 整改前置检查（实际执行，9 条）

1. 根目录 `D:\JarvisAI`、分支 `main`、HEAD `bd3361b987d9865f853fc61dfc10a0819d757499`。
2. `git status --short`：44+ 个其他阶段 `M`、2 个已暂存 `D`（`JarvisAI.zip`、`jme/data/jme-server.err`）、大量 `??`。**全部保留**，未清理、未覆盖、未提交。
3. 未提交修改存在；最近提交 `bd3361b … e549b3a … bb6c72a … 2c221af`。
4. 静态阅读 `migrations.py`、`initial_import.py`、`conftest.py`（1150 行）、`schema_factory.py`、`test_startup_safety.py`、`pytest.ini`、`connection.py`、`config.py`、`source_service.py`、两个 scratch 脚本。
5. 重新定位路径行号（未依赖上游旧行号）；确认 P0-03A 批次 A+B 的实际代码状态：基线 `--collect-only` 为 **342 例**。
6. 并发排查：无活跃 pytest/uvicorn 写文件进程；近 30 分钟 `jme/**/*.py` 无改动；无 `.husky` / `.pre-commit-config.yaml` / watch / 生成器配置；`package.json` 只有前端 `jest --runInBand` 和 `lint`，无自动格式化。
7. 未发现未知来源的并发修改，故未触发暂停流程。
8. 改写前把 7 个既有文件原样备份到 `.workbuddy/p0-03a-remediation-backup/`，并记录修改前 SHA-256 基线；受管文件用「写临时文件 + `os.replace` 原子替换」。
9. **未执行** `git reset --hard` / `git clean -fd` / 任何 Git 写操作。

### 2.3 工作区基线

| 项 | 值 |
| --- | --- |
| 分支 / HEAD | `main` / `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 工作区状态 | 44+ 个既有 `M`、2 个已暂存 `D`、大量 `??` —— **全部保留** |
| 整改前收集基线 | 342 例（`pytest tests/ --collect-only -q -o addopts=`，EXIT=0） |
| 生产库基线 | v5，三件套 SHA / size / mtime 与 P0-02A 基线逐字一致 |
| Git 写操作 | 未执行任何 Git 写操作 |

---

## §3 六项整改逐项结论

| 项 | 做了什么 | 涉及文件 | 对应测试 | 结论 |
| --- | --- | --- | --- | --- |
| R1 | 删除 `forced = is_full_default or ...` 启发式，改 `p0_gate_is_forced()` 无条件 `return True`；抽出纯函数 `p0_gate_decide()` + 不可变 `P0GateDecision`，判定 `collected >= 27`、19 个关键函数名齐全、`remediation >= 40`、skip/xfail 为零；`pytest_collection_modifyitems` 保持 `trylast=True` 并在失败时 `pytest.exit(..., returncode=2)`；新增 `pytest_runtest_logreport()` / `pytest_sessionfinish()` 执行期对账；`_p0_run_session_scan()` 支持注入扫描根以支撑 A-6 真实文件树扫描 | `jme/tests/conftest.py`、`jme/tests/test_p0_remediation_gate.py`（新增 12 例） | 门禁 12 例（含 A-4 真实构造 `DatabaseManager` 断言 `P0DbPathError` + 真实 `__init__`/`create_engine`/`mkdir` 零触发；A-6 真实违规 `.py` 触发 `pytest.exit(returncode=2)` + 干净文件对照组）；N1–N6 与 N1F–N5F 负向 | **常规入口已修复**；6 类削减全部 EXIT=2。`--noconftest` 是未消除的 P0 边界（RK-01），独立审查裁定 A-4/A-6 端到端为「部分达成」（检查点 4 有命中） |
| R2 | `apply_pending()` 函数体改为**直接抛 `MigrationBlocked`**，函数体内不含 `inspect_schema()` / `sqlite3.connect()` / `manager.session()` / `Engine.connect()` 或任何 SQL；拒绝判断在调用栈最外层完成；新增 `plan_pending()` 承接离线只读诊断与 `PartialMigrationDetected` 判定；`inspect_schema()` 保持不变；`initialize()` / `rollback_v6()` / `initialize_database()` 仍无条件阻断 | `jme/app/database/migrations.py`、`jme/tests/test_p0_remediation_r2.py`（新增 5 例） | 5 例：boom 触发 0、SQL 事件 `[]`、`ddl=dml=0`、五维状态与目录树前后全等、4 入口零访问、不吞诊断异常、`PARTIAL_V6` 诊断保留 | **已修复**：调用链层面零数据库访问成立；独立审查标「部分」（文件级证据依赖前后快照，未覆盖 atime / `mode=ro` 触碰 `-shm`），见 P-02 / RK-19 |
| R3 | `_ensure_source()` 拆为只读 `_find_source()` 与「仅正式导入才创建」的 `_ensure_source(..., dry_run=)`；dry-run 未命中返回不可变 `_PreviewSource(id=None, is_preview=True)`，INSERT 在 preview 路径不可达；完整保留遍历/哈希/去重/统计/校验循环，未通过跳过整个流程实现 dry-run；返回值新增 `source_is_preview`，`source_id` 在新建 source 的 dry-run 下为 `None`；B-6 用例升级为 `test_b6_dry_run_has_zero_source_writes` | `jme/app/services/initial_import.py`、`jme/tests/test_p0_remediation_r3.py`（新增 6 例）、`jme/tests/test_p0_defense_selfcheck.py` | 6 例：记录数/全表内容、SQL DDL/DML 事件、主库 + WAL + SHM、tmp 目录树、dry-run 与正式导入差异、异常路径零副作用；B-6 断言 `after == before` 且 `source_id is None` / `source_is_preview is True` | **已修复**：零持久化副作用成立；独立审查标「部分」（SQLAlchemy 首次连接触发 `PRAGMA journal_mode=WAL` 创建 `-wal/-shm`，测试以窗口外预热规避），见 P-03 / RK-19 |
| R4 | 新增集中运行时守卫 `jme/app/core/production_guard.py`（`ProductionAccessBlocked`、`debug_root()` 无显式沙箱即拒绝、`assert_debug_db_path()`、`open_debug_db_readonly()` 强制 `mode=ro`、`assert_debug_token()`、`assert_debug_api_url()`、`build_debug_request()`、`guarded_sqlite_connect()` / `install_connect_guard()`）；两个 scratch 脚本删除硬编码生产路径 / token 读取 / API 地址，改为显式 CLI 参数 + 守卫 + `if __name__ == "__main__"`，无参数时 `return 2` | `jme/app/core/production_guard.py`、`jme/scratch_check.py`、`jme/scratch_probe.py`、`jme/tests/test_p0_remediation_r4.py`（新增 17 例） | 17 例：静态分析（无硬编码路径 / 无模块级 DB 与网络调用 / 走集中守卫 / `__main__` 守卫 / 全项目辅助脚本搜索）、隔离加载 boom 计数 0、临时沙箱与临时库上的守卫行为 | **调用链 / 脚本 / 测试会话层有效控制**；进程级阻断边界已明确列出且未宣称达成（RK-02）。**未运行**这两个脚本、未读生产 token、未连生产 API |
| R5 | 文件责任分配：唯一写入者是主 Agent，R6 独立审查 Agent 只读（明确禁止改文件 / Git 写操作），源码审查期间冻结；修改前后 SHA-256 逐文件比对、7 文件原样备份、`git diff --stat/--numstat` 记录、近 10 分钟写入复查、活跃进程复查 | `.workbuddy/p0-03a-remediation-backup/`、§4 清单 | 无（属流程证据，非用例） | **可追溯性完整**：本轮无并发写入、未覆盖任何用户既有未提交修改；但工作树中**无自动并发检测/文件锁/写入归属机制**，只有运行纪律（P-05 / RK-17） |
| R6 | 启动与主开发分离的两位独立只读 Agent（`general-purpose-1`、`general-purpose-2`），各自重新阅读最终磁盘版本源码、独立运行全量测试复现数量、核对跳过/Mock/门禁破坏/标准下降，输出五分类结论 | `P0-03A-Remediation-Independent-Review.md` | 两人各自独立复现（见 §7.1 / §7.2） | **已完成**；两人裁定分别列出且不得合并（见 §7.3）；均未判「通过」 |

---

## §4 修改文件清单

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

**R4 全量静态盘点（实际命中点）**

| 类别 | 位置 | 处置 |
| --- | --- | --- |
| 硬编码生产库绝对路径 | 原 `scratch_check.py:2` | **已删除** |
| 读取生产凭证 | 原 `scratch_probe.py:3` | **已删除**，改为显式 token 值 |
| 调用生产 API | 原 `scratch_probe.py:5-6` | **已删除**，改为显式 URL + 许可 |
| 绕过统一连接层的裸连接 | 新增 `production_guard.py:105`（只读 `mode=ro`，路径校验后）；`migrations.py:675`（离线诊断 `mode=ro`）；`backup.py:42,78,79,162,163`（备份/恢复链路，批次 C 排除）；`connection.py:37`（唯一 `create_engine`） | 前两者已登记 `P0_ALLOWLIST` 为 `known_risk` 不豁免；backup/connection 属批次 C 未改 |
| 走 `load_settings()` 的运维脚本 | `app/main.py:38,41,133`、`scripts/backup_db.py:33`、`restore_db.py:42`、`export_memories.py:39,49`、`import_initial_memories.py:41,45` | 正式运维/服务入口，不是临时探针；本轮未运行、未修改，列入风险登记册 |
| 端口 / 环境变量 | `config.py:70,156,178,181,183`、`lan_test.py:22`、`production_guard.py:34` | 配置默认值，非硬编码生产目标；本轮未读取 token 内容 |

---

## §5 关键代码修改说明

| 位置 | 修改 | 为什么 |
| --- | --- | --- |
| `conftest.py:p0_gate_is_forced()` | `return True` | 任何基于 args / env / 过滤选项的条件都会重建 `forced=False` 绕过类 |
| `conftest.py:p0_gate_decide()` | 纯函数 + 关键名单 | 让 hook 与单测调用**同一个**真实判定逻辑，避免只测字符串 |
| `conftest.py:pytest_sessionfinish()` | 执行期对账 | 收集数达标但用例被 skip / 未执行时也必须失败 |
| `migrations.py:apply_pending()` | 首行即阻断 | 数据库访问一次都不能发生在拒绝之前；诊断职责拆到 `plan_pending()` |
| `initial_import.py:_ensure_source(..., dry_run=)` | 写路径收窄 | `_ensure_source` 曾无条件 INSERT，是 dry-run 唯一持久化写入点 |
| `production_guard.py:debug_root()` | 无默认值 | 「没配置就用生产目录」是所有意外访问的根因 |
| `scratch_*.py` | 副作用全部移入 `main()` | 模块级执行会让 `import` 等价于连生产库/读 token/调 API |

---

## §6 测试与证据

所有命令的工作目录均为 `D:\JarvisAI\jme`，解释器均为 `.venv/Scripts/python.exe -B -m pytest`。

### 6.1 E0–E8 结果总表

| # | 验收项 | 命令 | 收集 | 执行 | 通过 | 失败 | 跳过 | 退出码 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E0 | 整改前基线 | `pytest tests/ --collect-only -q -o addopts=` | 342 | 0（collect-only） | — | — | — | 0 |
| E1 | 第 1 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 376 | 5 | 0 | 1 |
| E2 | 第 2 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 380 | 1 | 0 | 1 |
| E3 | 第 3 次全量 | `pytest tests/ -o addopts= -q` | 381 | 381 | 381 | 0 | 0 | 0 |
| E4 | 补充 skip-hook 用例后收集 | `pytest tests/ --collect-only -q -o addopts=` | 382 | 0（collect-only） | — | — | — | 0 |
| E5 | **最终全量（验收）** | `pytest tests/ -o addopts= -q` | **382** | **382** | **382** | **0** | **0** | **0** |
| E6 | 独立审查 Agent-1 复现 | `pytest tests/ -o addopts= -q -p no:cacheprovider` | 382 | 382 | 382 | 0 | 0 | 0 |
| E7 | 独立审查 Agent-2 复现 | `pytest tests/ -o addopts= -q -p no:cacheprovider` | 382 | 382 | 382 | 0 | 0 | 0 |
| E8 | 归档后文档债修订重跑 | `pytest tests/ -o addopts= -q`（B-6 纯注释修订后） | 382 | 382 | 382 | 0 | 0 | 0 |

### 6.2 T1–T4 专项表

| # | 验收项 | 命令 | 收集 | 执行 | 通过 | 失败 | 跳过 | 退出码 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | 安全专项 + 整改专项 | `pytest tests/ -k "startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |
| T2 | R2 迁移拒绝路径 | `pytest tests/ -k "test_p0_remediation_r2 or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |
| T3 | R3 dry-run 零写入 + B-6 | `pytest tests/ -k "test_p0_remediation_r3 or test_b6 or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 68（另 314 deselected） | 68（其中门禁专项 67） | 68 | 0 | 0 | 0 |
| T4 | R4 旁路 + A-4 路径隔离 | `pytest tests/ -k "test_p0_remediation_r4 or test_p0_remediation_gate or startup or p0_remediation" -o addopts= -q -p no:cacheprovider` | 67（另 315 deselected） | 67 | 67 | 0 | 0 | 0 |

> T1–T4 使用 `-k` 过滤时会打印 `filters=keyword`，但门禁**无条件强制**，过滤后仍需收齐 27 + 40 例，因此都通过；这些是专项聚焦命令，不是验收豁免。

### 6.3 最终全量门禁原始回显（E5）

```
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
......................                                                   [100%]
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
382 passed, 1 warning in 118.22s (0:01:58)
```

- `collected=27/27`：安全专项 `test_startup_safety.py` 的 27 个参数化/普通用例全部收集；下限 `_P0_SAFETY_CASE_COUNT = 27` 未降低。
- `critical=19/19`：`_P0_CRITICAL_SAFETY_TESTS` 的 19 个关键用例函数名全部出现。
- `remediation=40/40`：新增整改回归用例精确计数 40，下限 `_P0_REMEDIATION_CASE_COUNT = 40`。
- `GATE RESULT`：执行期对账 `executed == collected == passed == 67`，`skipped=0`、`failed=0`。
- 唯一 warning 为既有 `StarletteDeprecationWarning`（来自 `fastapi.testclient`），与本次整改无关。
- 四次独立完整运行的耗时分别为 **118.22s（主 Agent）/ 86.17s（独立 Agent-1）/ 93.50s（独立 Agent-2）/ 56.77s（归档后文档修订重跑）**；**通过数、收集数、门禁统计与退出码四次完全一致**。

### 6.4 三次失败迭代的处置（如实记录，未删除失败用例、未降低断言）

| 轮次 | 失败用例 | 根因 | 处置 |
| --- | --- | --- | --- |
| E1 | `test_b6_dry_run_still_writes_memory_source` | 原 B-6 是**按缺陷行为断言**的复现型用例（`after == before + 1`）。R3 修复后该断言描述的是已消除的缺陷 | 改名为 `test_b6_dry_run_has_zero_source_writes`，断言升级为 `after == before` 并新增 `source_id is None` / `source_is_preview is True` 校验；断言强度提高，**未删除用例、未降低标准** |
| E1 | 3 个 `test_p0_remediation_r3.py` 用例 | 测试数据中 5 条中文句子主题相近，`is_duplicate` 判为相似，`imported` 只有 1 | 换成 5 条主题互不相交的内容，实测两两相似度 0.000–0.052（阈值 0.82） |
| E2 | `test_r3_dry_run_exception_leaves_zero_side_effects` | `connection.py` 的全局 connect 监听 `PRAGMA journal_mode=WAL` 在**首次**建立 Engine 连接时创建 `-wal/-shm`；快照窗口内包含了这次既有初始化 | 在快照窗口**之外**先预热一次 SELECT，并新增 `_SqlCounter` 断言异常路径 `ddl == 0 and dml == 0`；这不是放宽断言，而是把与 dry-run 无关的既有连接初始化排除在观察窗口外，与既有 `test_export_script_*` 口径一致 |

### 6.5 R1 负向测试 N1–N6（真实命令行，全部 `--collect-only`）

| # | 人为削减手段 | 命令 | 门禁回显 | 退出码 |
| --- | --- | --- | --- | --- |
| N1 | `-k` 过滤安全用例 | `pytest tests/ -k "not startup" --collect-only -q -o addopts=` | `forced=True collected=0/27 critical=0/19 remediation=39/39 filters=keyword` | **2** |
| N2 | `--ignore` 安全文件 | `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only -q -o addopts=` | `forced=True collected=0/27 ... filters=ignore` | **2** |
| N3 | `--deselect` 减少 1 例 | `pytest tests/ --deselect "tests/test_startup_safety.py::test_g2_create_app_opens_no_connection" --collect-only -q -o addopts=` | `forced=True collected=26/27 critical=18/19 ... filters=deselect` | **2** |
| N4 | `-m` 过滤关键标记 | `pytest tests/ -m "not real_migration_gate" --collect-only -q -o addopts=` | `forced=True collected=17/27 critical=17/19 remediation=34/39 filters=markexpr` | **2** |
| N5 | 只跑单个整改文件 | `pytest tests/test_p0_remediation_r3.py --collect-only -q -o addopts=` | `forced=True collected=0/27 ... remediation=6/39 filters=none` | **2** |
| N6 | 环境变量注入 `-k` | `PYTEST_ADDOPTS="-k not_startup_probe" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... filters=keyword` | **2** |

> N1–N6 均为**真实 pytest 进程**的真实退出码，不是模拟返回值。整改前同样命令 N1 的退出码是 **0**（27 例被过滤无拦截）。表中门禁回显里的 `...` 为源报告原有省略记号，本报告照录、未补写推测数值。
>
> 口径说明：N1–N6 在 `_P0_REMEDIATION_CASE_COUNT = 39` 时执行；补充 skip-hook 用例后下限校准为 40。为消除版本差异，在**最终磁盘版本（下限 40）**上重跑关键负向，结果全部仍为 EXIT=2。

### 6.6 最终版本复测 N1F–N5F（下限 40）

| # | 最终版本复测命令 | 门禁回显 | 退出码 |
| --- | --- | --- | --- |
| N1F | `pytest tests/ -k "not startup" --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 critical=0/19 remediation=40/40 filters=keyword` | **2** |
| N2F | `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... remediation=40/40 filters=ignore` | **2** |
| N3F | `pytest tests/ --deselect "tests/test_startup_safety.py::test_g2_create_app_opens_no_connection" --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=26/27 critical=18/19 remediation=40/40 filters=deselect` | **2** |
| N5F | `pytest tests/test_p0_remediation_r3.py --collect-only -q -o addopts= -p no:cacheprovider` | `forced=True collected=0/27 ... remediation=6/40 filters=none` | **2** |

### 6.7 边界实测 B1 / B3（不得宣称完全阻断）

| # | 命令 | 结果 | 判定 |
| --- | --- | --- | --- |
| B1 | `pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider` | EXIT=0，`P0-03A GATE` 输出 **0 行**，382 tests collected | **`--noconftest` 使 conftest 完全不加载**，门禁无法自防。这是代码层架构边界，已列入风险登记册 RK-01 |
| B3 | `PYTEST_ADDOPTS="--noconftest" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider` | EXIT=0，R-4 的 `PYTEST_ADDOPTS` 注入检查同样未触发（conftest 未加载） | 同一边界的另一种触发方式，已列入 RK-01 / RK-06 / RK-13 |

> B1/B3 是**只读收集**，未执行任何用例、未连接任何数据库。对照：`--confcutdir` 检测生效，EXIT=2（见 §7.1 NEG9）。下一阶段方案见 §8.3。

> **编号勘误（仅引用，不改实测）**：源 `P0-03A-Remediation-Test-Evidence.md:109-110,178` 把 `--noconftest` 边界标注为 `RK-02`；而 `P0-03A-Remediation-Risk-Register.md:15` 的权威定义中 `RK-01` 才是该边界（其「实测证据」正是 B1/B3 这两条命令），`RK-02` 是「普通 Python 进程可绕过 production_guard」的进程级阻断边界。本整合报告统一按风险登记册口径记为 `RK-01`（B3 另关联 `RK-06` / `RK-13`）；**仅纠正编号引用，不改变任何实测数字、退出码、结论与源文档**。5 份源文档保持原样，未作修改。

### 6.8 生产库三件套（纯文件系统只读采样，整改前/整改后逐字一致）

| 文件 | size | SHA-256 |
| --- | --- | --- |
| `jme/data/jme.db` | 245760 | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` |
| `jme/data/jme.db-wal` | 914672 | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` |
| `jme/data/jme.db-shm` | 32768 | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` |

mtime 分别为 `2026-11-11 11:28:45` / `19:14:29` / `23:52:10`，与 P0-02A 基线一致。**三件套首尾哈希一致只证明检测结束时状态未变，不证明全程零访问或文件系统零副作用；不得外推**。`mode=ro` 也可能触碰 `-shm`（RK-03 / RK-20）。

### 6.9 R2 / R3 / R4 分项证据（均在临时库）

| 项 | 证据 |
| --- | --- |
| R2 迁移拒绝路径 | `test_r2_apply_pending_rejects_before_any_database_access`：把 `MigrationRunner.inspect_schema`、`sqlite3.connect`、`Engine.connect`、`DatabaseManager.session`、`create_engine` 全部换成 boom；`apply_pending()` 抛 `MigrationBlocked`；**boom 触发数为 0**，SQL 事件列表 `[]`，`ddl == 0 and dml == 0`；`p0_capture_five_way` 与临时目录树前后全等。`test_r2_all_four_entry_points_have_zero_access` 覆盖 4 个入口；`test_r2_rejection_does_not_swallow_diagnostic_exceptions` 验证异常未被吞掉；`plan_pending()` 保留原只读检视与 `PartialMigrationDetected`，在 tmp 库上验证 `PARTIAL_V6` 场景 |
| R3 dry-run 零写入 | `memory_sources` / `memory_records` 全表内容前后逐行相同；`p0_capture_five_way`、主库 + `-wal` + `-shm` SHA、临时目录树前后全等；`_SqlCounter` 双挂实例级 + 类级 `Engine` 的 `before_cursor_execute`：`ddl == 0 and dml == 0`；预览能力保留（`total` / `imported` / `skipped_identical` / `skipped_similar` / `by_type` / `dry_run` 全部正确）；异常路径同样零副作用；行为差异：正式导入使 `memory_sources` +1、`memory_records` +2，dry-run 均为 +0 |
| R4 静态与隔离证据 | 全量搜索 `jme/**/*.py`（排除 `.venv` / 缓存）列出全部 `sqlite3.connect` / `create_engine` / `urlopen` / `JME_API_TOKEN` / 8777 命中点（见 §4 盘点表）；改造后两个 scratch 脚本无硬编码生产绝对路径、无 `.jme_token` 读取、无生产 API URL、模块级无 DB/网络调用、均有 `if __name__ == "__main__"` 守卫；`test_r4_probe_import_has_zero_side_effects` 按路径加载两模块时把 `sqlite3.connect` 换成 boom，计数 **0**；`production_guard` 在临时沙箱/临时库上验证：缺沙箱拒绝、沙箱覆盖生产目录拒绝、越界路径拒绝、生产目录内 db 拒绝、只读连接不可写、集中连接守卫拒绝生产路径且底层连接零调用、token 路径样式拒绝、生产端口 API 拒绝 |

**测试真实性与覆盖率核对**：新增 40 例整改用例分布为 `test_p0_remediation_gate.py` 12 例（含 A-4 / A-6 端到端各 1–2 例）、`test_p0_remediation_r2.py` 5 例、`test_p0_remediation_r3.py` 6 例、`test_p0_remediation_r4.py` 17 例（含 3 组 × 2 参数化的静态检查）。新增用例均断言**实际行为**（真实抛异常、真实 boom 计数、真实 SQL 事件、真实文件/目录快照、真实 hook 的 `pytest.exit` 调用、真实 AST 扫描真实临时文件）。唯一放宽的是 `P0_ALLOWLIST` 增加 2 条：一条针对 `tests/test_p0_remediation_gate.py` 的 `call:db_manager`（带 `symbols` 精确收窄到唯一的 A-4 端到端函数）、一条针对 `app/core/production_guard.py` 的 `call:sqlite3.connect` 记为 `known_risk`（**不豁免**）；实测新增测试文件初次收集时档1 正确报出 `tests/test_p0_remediation_gate.py:192 [call:db_manager]` 并 exit 2，登记后复测「档1 命中 30 / 豁免后违规 0」。

R3 测试数据相似度实测（避免把去重生效误判成导入失败）：

```
0/1 0.031  0/2 0.014  0/3 0.000  0/4 0.000
1/2 0.017  1/3 0.000  1/4 0.000
2/3 0.017  2/4 0.000  3/4 0.052     阈值 0.82
```

### 6.10 测试入口一致性

| 入口 | 状态 |
| --- | --- |
| `jme/pytest.ini`：`testpaths = tests`、`python_files = test_*.py`、`addopts = -q` | 未修改（SHA `2d9dcc6c…` 前后一致） |
| 本地常用入口 `pytest tests/ -o addopts= -q` | 整改后触发门禁并 382 passed / exit 0 |
| 无参数 `pytest` | 走 ini `testpaths`，整改后触发门禁 |
| 绝对路径 `pytest D:/JarvisAI/jme/tests` | 整改后触发门禁（不再依赖路径字符串比较） |
| CI | 仓库**无** `.github/workflows` / 其它 CI 配置；根 `package.json` 的 `test` 是前端 `jest --runInBand`，与 JME pytest 无关 |
| `-k` / `--ignore` / `--deselect` / `-m` / `PYTEST_ADDOPTS` 注入 | 均被门禁捕获（N1–N6） |
| `--noconftest` | **边界**，见 §6.7 / RK-01 |

### 6.11 门禁自身可被故意破坏的 6 项验证

按任务 R6 要求，除 N1–N6 外另做以下破坏性核对（均在 `--collect-only` 或单元层，不改动仓库文件）：

1. 把 `_P0_SAFETY_CASE_COUNT` 逻辑改为「部分收集即放行」 → 单元测试 `test_gate_decision_fails_when_safety_count_is_reduced` 会失败。
2. 删除一个关键用例并用空壳用例补齐 27 例 → `test_gate_decision_detects_critical_case_renamed_with_count_kept` 会失败。
3. 给关键用例挂 `pytest.mark.skip` → `test_gate_hook_detects_skip_marker_on_safety_items` 会失败。
4. 加环境变量调试开关 → `test_gate_is_forced_without_any_special_argument` 会失败（同时 `p0_gate_is_forced` 实现里已无条件 `return True`）。
5. 直接调用 `pytest_collection_modifyitems` 只喂 0 个安全用例 → `test_gate_hook_really_exits_on_filtered_items` 断言真实 `pytest.exit(returncode=2)` 被调用。
6. 执行期把安全用例跳过 → `pytest_runtest_logreport` 记录 `skipped`，`pytest_sessionfinish` 对账 `executed < collected` 或 `skipped > 0` 时把 `session.exitstatus` 置 2。

---

## §7 独立审查（两位相互独立的只读 Agent）

两位 Agent（`general-purpose-1`、`general-purpose-2`）均与主开发 Agent 分离，全程只读、未写项目文件、未连生产库、未读 `.jme_token` 内容、未调用 127.0.0.1:8777、未运行两个探针的 `main()`、未执行任何 Git 写操作；所有 pytest 均带 `-B -p no:cacheprovider`。审查对象为最终磁盘版本源码（审查期间源码冻结）。

### 7.1 Agent-1（`general-purpose-1`）独立复现

| 独立 Agent 命令（`cd D:\JarvisAI\jme`，均带 `-B -p no:cacheprovider -o addopts= -q`） | 编号 | 退出码 | 独立 Agent 回执原文要点 |
| --- | --- | --- | --- |
| `pytest tests/`（完整执行，非 collect-only） | FULL | **0** | `382 passed / 86.17s`；`[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none`；`[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False` |
| `pytest tests/ -k "not startup" --collect-only` | NEG1 | **2** | 门禁拦截 |
| `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only` | NEG2 | **2** | 门禁拦截 |
| `pytest tests/ --deselect` 指定 1 个安全用例 `--collect-only` | NEG3 | **2** | 门禁拦截 |
| `pytest tests/ -m "not real_migration_gate" --collect-only` | NEG4 | **2** | 缺 G-1 / auto_drop 标记用例 |
| `pytest tests/ --deselect` 指定 1 个整改用例 `--collect-only` | NEG5 | **2** | 门禁拦截 |
| `PYTEST_ADDOPTS="--noconftest" pytest tests/ --collect-only` | NEG6 | **0** | `GATE_LINES=0`，R-4 注入检查未触发 |
| `pytest tests/ --noconftest --collect-only` | NEG7 | **0** | `GATE_LINES=0` |
| `pytest tests/ --noconftest -k "not startup" --collect-only` | NEG8 | **0** | `GATE_LINES=0` |
| `pytest tests/ --confcutdir=/d/JarvisAI/jme/tests --collect-only` | NEG9 | **2** | R-4 confcutdir 检测生效（对照组） |
| `pytest tests/ -k "not remediation" --collect-only` | NEG10 | **2** | `342/382`、`40 deselected`；恰与整改前基线 342 passed 吻合，反证未删原用例 |

> Agent-1 结论：`NEG1–NEG5 / NEG9 / NEG10` 七类过滤全部拦截；`NEG6–NEG8` 三类 `--noconftest` 路径全部静默放行。8 个检查点全部完成，未写任何文件、未虚构任何实测结果。全量耗时 86.17s 与主 Agent 的 118.22s 不同，属两次独立运行的正常差异；**收集数、通过数、门禁统计与退出码完全一致**。生产库三件套 SHA 采样由主 Agent 独立采集，Agent-1 在检查点 8 复核了证据链，未列入其自身实测表。

### 7.2 Agent-2（`general-purpose-2`）独立复现（第三份独立实测）

| 命令 | 退出码 | 关键回显 |
| --- | --- | --- |
| `pytest tests/ -o addopts= -q -p no:cacheprovider`（完整执行） | **0** | `382 passed, 1 warning in 93.50s`；`[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none`；`[GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False`；AST 扫描 115 个 `.py`、档1 命中 30（豁免后违规 0）、档2 已知风险 21 |
| `pytest tests/ -k "not startup" --collect-only ...` | **2** | `collected=0/27 critical=0/19 remediation=40/40 filters=keyword`；`355/382 tests collected (27 deselected)`；`GATE FAIL 安全专项用例不足 / 关键安全用例缺失(19个)` |
| `pytest tests/ --noconftest --collect-only ...` | **0** | `[P0-03A GATE` 相关输出行数 **= 0**；`382 tests collected`；`PytestUnknownMarkWarning: Unknown pytest.mark.real_migration_gate`（marker 注册未加载） |
| `sha256sum jme/data/jme.db*` | 0 | `32d034c6…` / `f9027b81…` / `b547a9d9…`，与基线及第一位 Agent 逐字一致 |

> 三次独立全量运行耗时分别为 118.22s（主 Agent）、86.17s（Agent-1）、93.50s（Agent-2）；**通过数、收集数、门禁统计、退出码三者完全一致**。

### 7.3 两人裁定（分别列出，不得合并）

| Agent | 独立审查裁定 |
| --- | --- |
| `general-purpose-1` | **部分通过 / 验收不通过**；明确「不同意给出『整改通过』结论」，同意主 Agent 自报的「整改部分完成，最终验收不通过」，阻塞项为 RK-01 及 U-02 / U-03 / U-04 |
| `general-purpose-2` | **部分通过**；明确「不判『通过』，也不判『不通过』（核心整改有效）」；认定 `--noconftest` 完全绕过与 R4 无强制进程级边界是两项实质未闭合边界，特别裁定为「未修复的绕过」 |

**「最终验收不通过」是主 Agent 依任务书第八条的 administrative 裁定，不是两位独立 Agent 的一致裁定**：任务书规定「如果任何一项不满足：必须报告『整改部分完成，最终验收不通过』，并列出阻塞项。不得为了完成任务而自行降低验收标准」。R1 验收标准第 3 条「人为绕过或禁用关键安全测试时，门禁必须能够发现」因 RK-01 未满足，故主 Agent 判 **整改部分完成，最终验收不通过**。两位独立 Agent 都确认核心整改真实有效、均未判「通过」，但两人的裁定表述不同，本报告不合并成同一句话、不写成「一致」。

### 7.4 五分类摘要（两位 Agent 结论合并归档，非裁定合并）

| 分类 | 编号与要点 |
| --- | --- |
| 已修复 | F-01 R1 `forced=False` 根因消除（`conftest.py:1003` 无条件 `return True`）；F-02 执行期统计与跳过检测；F-03 A-4 / A-6 端到端覆盖补齐（**部分达成**）；F-04 R2 拒绝路径零数据库访问（`migrations.py:731` 仅 `raise MigrationBlocked`）；F-05 R3 dry-run 零持久化副作用；F-06 R4 两个危险探针模块级副作用消除；F-07 R4 集中运行时守卫。Agent-2 另确认 R1 四类判定、`trylast` 收集期复核、A-4 端到端真实构造 `DatabaseManager`、A-6 真实违规文件触发 fail-closed、检查点 2/3/8（`skipped=0`、数字自洽、fixture 全 `tmp_path`、档1 违规 0、无凭证读取） |
| 部分修复 | P-01 R1 门禁「人为绕过必须被发现」：6 类常规削减 EXIT=2，但 `--noconftest` 完全绕过且 `--collect-only` 下执行期对账被跳过；P-02 R2 文件级零副作用证据依赖前后快照，未覆盖 atime / `mode=ro` 触碰 `-shm`；P-03 R3 首次连接 WAL `PRAGMA` 边界；P-04 R4 调用链/脚本/测试会话层有效但 `production_guard` 是显式 opt-in、非进程级强制；P-05 R5 只有备份/哈希/diff/进程检查与单一写入者纪律，工作树中无任何自动并发检测/文件锁/写入归属机制。Agent-2 另标：档2 未 fail-closed、`P0_ALLOWLIST` 存量 8 条未绑定 `symbols`、动态调用/拼接构造在检测边界外、类级 `Engine "connect"` 事件路径检查未实现 |
| 未修复 | U-01 `--noconftest` 使整套防线失效（**P0**）；U-02 `PYTEST_ADDOPTS` 注入检测是死代码（`conftest.py:971-979` 位于 `pytest_configure`）；U-03 `--collect-only` 下执行期门禁不生效（`conftest.py:1231`）；U-04 关键用例可被同名空壳替换（**调用链静态推断，未做破坏性复现**，P1）；U-05 档2 只记录不阻断；U-06 R5 无自动化并发防护实现；U-07 生产库绝对零访问不可证明；U-08 CI 层强制门禁不可验证。Agent-2 另标 `--noconftest` 时强制门禁 / AST / 环境隔离 / A-4 白名单 / 生产库快照 / 执行期对账 / 迁移替身**全部缺席**，且 `guarded_sqlite_connect` 存在 `JME_ALLOW_PRODUCTION_DB=1` 放行开关 |
| 无法验证 | V-01 生产库在整个整改过程中绝对零访问（只有首尾只读哈希快照，无 atime / 无进程级文件审计）；V-02 CI / 本地所有可能入口都触发门禁；V-03 并发写入者归属与 R5 机制有效性；V-04 R4 的进程级阻断；V-05 生产服务启动链路未被意外影响（本轮未启动生产服务）；V-06 `--noconftest` 下**真实执行**测试的行为（只跑 collect-only，主 Agent 亦未执行该组合）；V-07 「关键用例被同名空壳替换」是否已被门禁实测发现；V-08 R5 并发防护在本轮是否真的阻止过一次覆盖。Agent-2 另标：`--noconftest` 下真实执行是否连生产库、「同时下调常量 + 缩名单 + 删用例」的组合破坏、`install_connect_guard` 在生产启动进程是否被调用、历史会话是否曾读取凭证或连生产库 |
| 新发现问题 | R-01 `--noconftest` 全绕过；R-02 `PYTEST_ADDOPTS` 检测为死代码；R-03 同名空壳替换绕过门禁；R-04 `--collect-only` 跳过执行期对账；R-05 会话守卫只比首尾快照；R-06 R4 静态源码审计用例占比偏高；R-07 条件性 skip / marker 过滤仍可削减；R-08 R5 只有纪律没有机制（文档残留另见 §7.7）；R-09 报告数字可复核但缺少 CI 固化。Agent-2 另首提：门禁常量与自检断言同源、无外部锚点；R4 静态测试自身落在 AST 边界外且只验证源码字符串；文档残留不一致；`sessionfinish` 对 conftest 缺席无独立告警 |

### 7.5 检查点 4「有命中」的如实说明

独立审查明确指出：检查点 4「只验证 Mock / 只检查源码字符串」**有命中** —— `test_gate_hook_really_exits_on_filtered_items` / `test_gate_hook_detects_skip_marker_on_safety_items` 构造 `SimpleNamespace` 假 items（stub 假 items 的 hook 测试），`test_r4_probe_routes_through_central_guard`（`test_p0_remediation_r4.py:88`）等三组参数化用例只断言源码关键字存在（R4 三组源码关键字断言）。缓解因素是 A-4/A-6、R2/R3 五维快照与 R4 运行时守卫均为真实行为断言，且新增测试文件初次收集时档1 真实 fail-closed。**因此 F-03 按独立审查裁定为「部分达成」，不宣称「无字符串检查」、不宣称「无 Mock」**。

### 7.6 「是否降低安全标准」的裁定

独立 Agent 逐项核对主 Agent 声明的三处改动，裁定**不构成**删除失败用例 / 放宽白名单 / 降低下限：

1. **B-6 断言改写**：原断言描述的是已修复的缺陷，改为零副作用断言并新增 `source_id` / `source_is_preview` 校验，用例保留、断言强度提高 → 不构成降低标准（Agent-2 检查点 6 同判「方向随修复反转、强度增加、有六例五维判据独立佐证」）。
2. **`P0_ALLOWLIST` 新增 2 条**：一条带 `symbols` 精确收窄到唯一 A-4 函数，一条 `status="known_risk"` 不豁免；独立复现档1 仍能对未登记违规 fail-closed → 不构成放宽。
3. **`_P0_REMEDIATION_CASE_COUNT` 从 39 提到 40**：与新增用例精确计数一致，属收紧 → 不构成降低下限。

同时确认三次失败迭代（5 failed → 1 failed → 0 failed）均有真实根因与对应修复，未发现删除失败用例、注释断言或降低阈值的行为。

### 7.7 R-08 文档残留「已修复」的处置

Agent-2 指出 `jme/tests/test_p0_defense_selfcheck.py:13-14`、`:153` 仍写「B-6…仍写入 memory_sources，只验证不修复」，与整改后的 zero-write 断言（`:155-197`）及 R3 修复语义不符；不影响行为，属文档债。主 Agent 已按该意见修正三处注释（文件头标题、B-6 条目说明、B-6 分节标题），改为「dry-run 零写入验收」并注明原始用例是按缺陷行为写的复现型用例、R3 后升级为验收断言。

- 该修改**只改注释，不改任何可执行代码与断言**；用临时文件 + `os.replace` 原子写入。
- 修改后文件 SHA-256：`50ea1af8…` → `05bb3e0e9109a37f3f8aefbd74c630e7083bf4693c36fbae3c3b25dfccb7bfe3`。
- 重跑全量验证：`pytest tests/ -o addopts= -q` → **382 passed / 0 failed / exit 0**（56.77s），门禁两行统计不变：`forced=True collected=27/27 critical=19/19 remediation=40/40` / `collected=67 executed=67 passed=67 failed=0 skipped=0`。
- 因此 **RK-24 文档残留从「遗留风险」调整为「已修复」并复核**，其余 R-01~R-07 保持未闭合。

---

## §8 遗留风险总表

### 8.1 RK-01 ~ RK-24 全量列示（ID / 风险 / 等级 / 状态）

| ID | 风险 | 等级 | 状态 |
| --- | --- | --- | --- |
| RK-01 | `--noconftest` 使 conftest 完全不加载，收集门禁、档1 AST fail-closed、A-2 环境隔离、A-3 配置守卫、A-4 路径白名单**整体失效** | **P0** | 实测存在（B1/B3 均为 EXIT=0、门禁 0 行输出），**未修复**，见 §8.3 |
| RK-02 | 普通 Python 进程可直接 `import sqlite3` 连生产库，`production_guard` 只覆盖**主动调用它的代码路径** | **P1** | 架构边界，已明确指出，见 §8.4 |
| RK-03 | 生产库三件套首尾 SHA 一致**不等于**全程零访问；纯 `mode=ro` 打开也可能触碰 `-shm` | P1 | 既有边界，本轮未扩大 |
| RK-04 | 生产服务启动链路 `app/main.py` / `config.py` 仍会 `load_settings()` + `DatabaseManager()` 指向生产目录 | P1 | 属批次 C 排除项，本轮未改 |
| RK-05 | `app/database/backup.py` 有 5 处可写裸连接（`sqlite3.connect`），`scripts/backup_db.py` / `restore_db.py` 走 `load_settings()` | P1 | 属批次 C 排除项，本轮未改 |
| RK-06 | `--noconftest` 与 `PYTEST_ADDOPTS` 组合时，R-4 的 `PYTEST_ADDOPTS` 注入检查同样不触发 | P1 | 实测存在（B3），是 RK-01 的派生 |
| RK-07 | 工作区混有 44+ 个其他阶段既有 `M`、2 个已暂存 `D`、大量 `??` | P2 | 全部保留，未清理、未覆盖、未提交 |
| RK-08 | 历史并发写入者归属仍未查明（本轮已排除本团队全部成员） | P2 | 本轮无并发写入；已建立哈希/备份/diff 追溯 |
| RK-09 | 生产库 v5 未经副本独立验证，无一致性备份 | P1 | 本轮零连接零写入，无变更即无回滚点需求 |
| RK-10 | `test_p0_remediation_r4.py` 的静态源码审计用例本身可被「改源码但保留关键字」绕过 | P2 | 另有 `production_guard` 运行时行为用例独立兜底；AST 边界在 `P0_RULES` 中已登记 |
| RK-11 | `P0_ALLOWLIST` 的 8 条旧豁免（未绑定 `symbols`）仍是 `(file, rule)` 粒度 | P2 | 本轮未扩大；新增 1 条豁免已绑定 `symbols`，新增 1 条为 `known_risk` 不豁免 |
| RK-12 | 类级 `Engine "connect"` 事件路径检查、档2 改 fail-closed 仍未实现 | P2 | 上游 U-10 既有未达项，本轮未改；**档2 只记录、不阻断** |
| RK-13 | `PYTEST_ADDOPTS` / `PYTEST_PLUGINS` 注入 `--noconftest` 的检测是**死代码**（`conftest.py:971-979` 位于 `pytest_configure`，conftest 不加载时永不执行） | P1 | 独立审查 U-02 新发现，EXIT=0 实测（NEG6）；随 RK-01 一并修 |
| RK-14 | `--collect-only` 下执行期对账被跳过（`conftest.py:1231`），只做收集期数量判定，无法验证用例是否真正执行/通过 | P1 | 独立审查 U-03 / R-04；wrapper 需强制一次真实执行 |
| RK-15 | **关键用例可被同名空壳替换**：`p0_gate_decide()` 只比对函数名集合与数量，不校验测试体 | P1 | 独立审查 U-04 / R-03（调用链静态推断，未做破坏性复现）；建议加关键用例源码指纹/断言节点计数 |
| RK-16 | R4 静态源码关键字断言占比偏高（`test_p0_remediation_r4.py:88` 等三组参数化） | P2 | 独立审查 R-06 / 检查点 4 命中；补「真实调用 `main()` 在无沙箱时拒绝且底层零连接」运行时用例 |
| RK-17 | **R5 无自动化并发防护实现**：只有备份/哈希/diff/进程检查与单一写入者纪律，工作树中无文件锁或写入归属机制 | P2 | 独立审查 P-05 / U-06 / R-08；建议写入登记表 + 单写入者锁 |
| RK-18 | 条件性 `pytest.skip` / marker 过滤仍可能削减关键用例；收集期只查 `skip`/`xfail` marker | P2 | 独立审查 R-07；建议执行期按 nodeid 全量对账 |
| RK-19 | dry-run 首次连接会触发 `PRAGMA journal_mode=WAL` 创建 `-wal/-shm`；测试通过窗口外预热规避 | P1 | 独立审查 P-03；`connection.py:19-28` 全局 connect 监听属批次 C 排除项 |
| RK-20 | 会话守卫只比首尾快照，未采集 atime，未覆盖 `.jme_token` / `backups` / `exports` / `logs` | P1 | 独立审查 V-01 / R-05，上游 RK-02 既有 |
| RK-21 | **门禁常量与自检断言同源、无外部锚点**（`conftest.py:80,85-107,116` 定义 27/19/40，`test_p0_remediation_gate.py:41-47,116-122` 直接引用同一常量） | P1 | 独立 Agent-2 新发现 R-06；若同步下调常量 + 缩名单 + 删用例，门禁与自检会一起通过。建议加源码哈希/签名/文件清单锚点 |
| RK-22 | R4 静态测试自身利用 AST 检测边界：`test_p0_remediation_r4.py:28-32` 分片拼接敏感串、`:118-135` 用 `importlib.util` 动态加载探针 | P2 | 独立 Agent-2 新发现 R-02；建议补「tmp 沙箱内真实执行探针 CLI 并断言拒绝退出码」用例 |
| RK-23 | `sessionfinish` 对 conftest 缺席无独立告警（`conftest.py:1227-1229` 状态空直接 return、`:1244-1245` collect-only 跳过对账） | P1 | 独立 Agent-2 新发现 R-04；检测链全在 conftest 内，无跨进程兜底 |
| RK-24 | 文档残留「只验证不修复」与 R3 修复语义不符 | P3 | **已修复**：独立 Agent-2 新发现 R-08，主 Agent 已改 `test_p0_defense_selfcheck.py` 三处注释（纯注释），重跑全量 382 passed / exit 0，哈希 `50ea1af8` → `05bb3e0e`（见 §7.7） |

### 8.2 P0 与 P1 逐条一句说明

| ID | 等级 | 一句说明 |
| --- | --- | --- |
| RK-01 | **P0** | 唯一 P0 阻塞项，`--noconftest` 使整套防线静默失效（EXIT=0 / GATE_LINES=0 / 382 collected），状态「未修复」，直接导致最终验收不通过。 |
| RK-02 | P1 | 进程级生产访问阻断不成立；`production_guard` 是显式 opt-in，只覆盖主动调用它的路径，普通 `import sqlite3` 仍可绕过（详见 §8.4）。 |
| RK-03 | P1 | 首尾 SHA 一致只证明检测结束时状态未变，`mode=ro` 也可能触碰 `-shm`，不外推为「全程零访问」。 |
| RK-04 | P1 | `app/main.py` / `config.py` 的正常启动路径仍指向生产目录，属批次 C 排除项，本轮未启动服务也未修改。 |
| RK-05 | P1 | 备份/恢复链路 5 处可写裸连接与运维脚本 `load_settings()` 属批次 C 排除项，本轮未改，`P0_ALLOWLIST` 已登记为 `known_risk`。 |
| RK-06 | P1 | `PYTEST_ADDOPTS="--noconftest"` 时 R-4 注入检查同样不触发（B3 实测 EXIT=0），是 RK-01 的派生边界。 |
| RK-09 | P1 | 生产库 v5 无副本独立验证与一致性备份；本轮零连接零写入，故无变更即无回滚点需求，但未来迁移前必须补齐。 |
| RK-13 | P1 | `PYTEST_ADDOPTS` 注入检测定义在 `pytest_configure` 内，conftest 不加载时永不执行，属死代码（NEG6 EXIT=0 实测）。 |
| RK-14 | P1 | `--collect-only` 只做收集期数量判定、跳过执行期对账，不能单独作为验收证据，需 wrapper 强制一次真实执行。 |
| RK-15 | P1 | 门禁只比对函数名集合与数量、不校验测试体，同名空壳替换可绕过（静态推断，未做破坏性复现，见 V-07）。 |
| RK-19 | P1 | SQLAlchemy 首次连接触发 `PRAGMA journal_mode=WAL` 创建 `-wal/-shm`，测试以窗口外预热规避，真实首次 dry-run 仍可能有文件副作用。 |
| RK-20 | P1 | 会话守卫只比首尾快照、未采集 atime、未覆盖 `.jme_token` / `backups` / `exports` / `logs`，构成生产库证据天花板。 |
| RK-21 | P1 | 门禁常量与自检断言引用同一常量、无外部哈希/签名锚点，同步下调常量 + 缩名单 + 删用例可让门禁与自检一起通过（当前值未被降低）。 |
| RK-23 | P1 | 检测链全部位于 conftest 内，conftest 缺席时 `sessionfinish` 无独立告警、collect-only 跳过对账，无跨进程兜底。 |

### 8.3 RK-01 单列（P0 阻塞项）

**实测命令**

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -B -m pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider
→ EXIT=0 ; grep -c "P0-03A GATE" = 0 ; "382 tests collected in 2.58s"

PYTEST_ADDOPTS="--noconftest" .venv\Scripts\python.exe -B -m pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider
→ EXIT=0 ; R-4 的注入检查未触发
```

**为什么本轮没有修**：`--noconftest` 会让 pytest **根本不加载** `jme/tests/conftest.py`。门禁、AST 档1、A-2/A-3/A-4 全部定义在该文件内，代码层无法自防。上游 P0-03A 报告 §14 U-10 已把「`--noconftest` 无法自防」列为已知未达项；本轮 R1 的授权范围与缺陷定位是 `forced=False`，未包含把防线抽成不依赖 conftest 的独立插件。

**影响边界**

- 常规全量命令、`-k` / `--ignore` / `--deselect` / `-m` / `PYTEST_ADDOPTS -k` / skip 标记 6 类削减手段**全部**被门禁发现（N1–N6，EXIT=2）；`--confcutdir` 对照组 EXIT=2。
- 只有显式传入 `--noconftest` 才会整体跳过防线。

**下一阶段方案（P0-05 之前独立审批，不在本轮实施）**

1. 把 `P0GateDecision` / `p0_gate_decide` / 收集期 hook / 执行期对账抽成独立模块 `jme/tests/p0_gate_plugin.py`，在 `pytest.ini` 用 `addopts = -q -p p0_gate_plugin` 强制加载（`--noconftest` 不影响 `-p` 插件）。注意：常用命令带 `-o addopts=` 会覆盖 ini addopts，因此还需第 2 条。
2. 提供统一测试入口 wrapper（`jme/scripts/run_tests.ps1`），固定参数集合并对 `--noconftest` / `-o addopts=` / `--confcutdir` 显式报错；CI 与本地只通过该 wrapper 运行，禁止裸调 pytest。
3. 更彻底：注册 `pytest11` setuptools entry point 使插件由环境自动加载（涉及依赖安装，需单独审批）；或在 CI 层用只读文件系统 + 低权账户运行测试。
4. 在 wrapper 输出中断言 `[P0-03A GATE] forced=True` 与 `[P0-03A GATE RESULT] ... skipped=0` 两行必须存在，否则判失败。

### 8.4 RK-02 单列（P1 进程级生产访问阻断边界）

**本轮实际做到的（4 层）**

| 层 | 措施 | 能挡住什么 |
| --- | --- | --- |
| 调用链层（新增） | `app/core/production_guard.py`：`debug_root()` 无显式沙箱即拒绝、`assert_debug_db_path()` 拒绝越界/生产目录、`open_debug_db_readonly()` 强制 `mode=ro`、`assert_debug_token()` 拒绝文件路径、`assert_debug_api_url()` 拒绝生产端口/无显式许可、`guarded_sqlite_connect()` 集中连接守卫 | 所有**经过该守卫**的调试/探针入口 |
| 脚本层（改造） | `scratch_check.py` / `scratch_probe.py` 去掉硬编码生产绝对路径、生产 token 文件读取、生产 API 地址；改成显式 CLI 参数 + 集中守卫 + `if __name__ == "__main__"` 守卫 | 这两个已知危险脚本的「意外自动访问」 |
| 测试会话层（既有） | conftest 的 A-3 `load_settings` 守卫、A-4 `DatabaseManager.__init__` 路径白名单、档1 AST `import:scratch_module` 硬规则、会话级生产库三件套守卫 | pytest 会话内的意外访问 |
| 静态层（新增测试） | `test_r4_full_project_search_finds_no_hardcoded_production_db_in_scratch_scripts` 等 | 源码中残留硬编码生产路径 |

**明确不能宣称的部分**：**无法提供可靠的进程级阻断**。任何 Python 进程都可以在不经过集中守卫的情况下直接导入 `sqlite3` 并对生产库绝对路径调用 `sqlite3.connect(...)` 从而绕过 `production_guard` —— 因为该守卫是**显式安装**（`install_connect_guard()`）而非 import 即全局生效，且普通 `import sqlite3` 不经过包装。AST 档2 只记录已知风险、**不阻断**会话，也不是进程级防线。因此本轮结论是「普通测试和调试入口无法**意外**访问生产库/凭证/API」，**不是**「已完全阻断生产访问」；也不把「调用链级拒绝」写成「进程级完全阻断」。

**下一阶段方案**

1. OS 级：把生产数据目录移出工作树，用独立低权账户运行开发/测试进程，对该目录设 ACL 拒绝；生产库只读挂载或加密。
2. 进程级：在解释器启动层（`sitecustomize.py` 或 `pytest11` entry point）默认安装连接守卫，改为「默认拒绝 + 显式 `JME_ALLOW_PRODUCTION_DB=1` 白名单」，并对 `sqlite3.connect` / `urllib.request.urlopen` 做审计钩子。
3. 网络层：生产 API 只监听独立接口并启用认证/审计，禁止本机默认端口被调试脚本命中。
4. 审计层：对生产库文件与 `.jme_token` 开启文件系统审计（Windows SACL / ETW），把「只读打开」也记录为事件，弥补首尾哈希一致性的证据天花板。

---

## §9 验收逐项核对

### 9.1 任务书第八条 11 条完成条件

| # | 完成条件 | 结果 | 依据 |
| --- | --- | --- | --- |
| 1 | 六项整改均有明确处理结论 | ✅ | §3 R1–R6 逐项结论 |
| 2 | R1 门禁能够正常触发，负向测试有效 | ✅ | 常规入口 + 6 类负向 EXIT=2（N1–N6 / N1F–N5F）；本条仅覆盖常规入口 |
| 3 | R2 迁移拒绝路径实现零数据库访问 | ✅ | boom 0、SQL 事件 `[]`、`ddl=dml=0` |
| 4 | R3 dry-run 实现零持久化副作用 | ✅ | 全表内容前后相同、DDL/DML=0、三件套 SHA 与 tmp 树前后全等 |
| 5 | R4 生产访问旁路得到有效控制，无法完全控制的部分明确列出 | ✅ | 边界已列出（RK-02 / §8.4） |
| 6 | R5 本次修改具有完整可追溯性 | ✅ | 7 文件备份、前后 SHA-256、`git diff --numstat`、单一写入者 |
| 7 | R6 独立审查完成 | ✅ | 已完成（两位独立 Agent），但结论为**部分通过 / 验收不通过**与**部分通过（不判通过也不判不通过）**，非「通过」 |
| 8 | 全量测试通过 | ✅ | `382 passed / 0 failed / 0 skipped / exit 0` |
| 9 | 关键安全测试没有被跳过 | ✅ | `skipped=0` |
| 10 | 没有新增未经解释的安全风险 | ✅ | 2 条白名单变更均精确登记并实测档1 仍 fail-closed |
| 11 | 所有交付报告生成完毕 | ✅ | 4 份报告 + 主状态台账齐备 |

### 9.2 决定最终验收结论的补充核对

| 核对项 | 结果 | 说明 |
| --- | --- | --- |
| 任务书 **R1 验收标准第 3 条**「人为绕过或禁用关键安全测试时，门禁必须能够发现」 | ❌ **未满足** | `--noconftest` 属于人为绕过且实测未被发现（B1 / B3 均为 EXIT=0、门禁 0 行输出、382 tests collected）。该边界虽在上游报告 U-10 中已登记，但本轮未消除，构成验收项未满足 |

按任务书「如果任何一项不满足：必须报告『整改部分完成，最终验收不通过』，并列出阻塞项。不得为了完成任务而自行降低验收标准」，上表 9.2 的 ❌ 直接决定最终结论；9.1 的 11 条 ✅ 不改变该结论。

### 9.3 最终结论框

> ### 最终验收结论：整改部分完成，最终验收不通过
>
> **阻塞项**：RK-01（`--noconftest` 门禁绕过，P0，状态「未修复」）。
>
> 其余五项整改（R2 / R3 / R4 / R5 / R6）与 R1 常规路径均已达成，全量测试通过、关键安全用例 0 跳过、生产库三件套首尾哈希与基线逐字一致、未执行任何 Git 写操作。
>
> 阻塞项消除需按 §8.3 的下一阶段方案单独审批实施，不与功能开发混批。RK-24 文档残留已修复并复核；RK-01 保持未修复。

---

## §10 未完成事项与建议的下一步

| # | 事项 | 状态 / 建议 |
| --- | --- | --- |
| 1 | RK-01 `--noconftest` 门禁绕过（P0） | **未修复**。单独审批并实施加固：门禁独立插件化（`pytest11` / `-p`）+ 统一测试入口 wrapper（拒绝 `--noconftest` / `-o addopts=` / `--confcutdir`）+ CI 入口固化 + 输出行断言；预计一个独立批次，不改生产代码，不与功能开发混批 |
| 2 | RK-02 进程级生产访问阻断 | 架构边界，单独审批 OS 级方案：生产库移出工作树 / ACL 拒绝 / 只读挂载 / 低权账户 / 解释器启动层默认守卫 / 文件系统审计 |
| 3 | 查明并停止历史第三方并发写入来源 | 未查明（本轮已排除本团队全部成员）；在此之前不要对测试文件做多 Agent 并行写入；RK-13 / RK-14 / RK-15 / RK-17 等独立审查新发现项均需单独批次修复 |
| 4 | 批次 C 排除项与生产迁移前置 | 未实施、未授权：启动保护、`connection.py` 全局 pragma、`backup.py` 裸连接整改、App 侧 TS、v5 副本独立验证与一致性备份。任何生产迁移审批前必须先完成备份/恢复整改与 v5 副本验证 |
| 5 | 运行纪律与任务边界 | 保持第一阶段纪律：不启动服务、不调用生产 API、不执行迁移/备份脚本、不读取 `.jme_token` 内容。**本任务到此停止**：不进入 P0-05 以外的新架构重构，不进入 JKG / JMR / JPA 功能开发，不自行执行数据库迁移；等待用户与 ChatGPT 对整改报告做最终验收 |

---

## 附录 A · 源文档索引

| # | 文件 | 行数 | 内容 |
| --- | --- | --- | --- |
| 1 | `D:\JarvisAI\deliverables\reports\P0-03A-Remediation-Execution-Report.md` | 215 | 整改执行总报告：任务目标、原始问题 R1–R6、9 条前置检查、六项整改内容、R4 静态盘点、14 行修改文件清单、7 行关键代码说明、测试摘要、独立审查摘要、遗留风险、11 条验收核对、最终结论、5 条下一步 |
| 2 | `D:\JarvisAI\deliverables\reports\P0-03A-Remediation-Test-Evidence.md` | 200 | 测试证据报告：E0–E8 + T1–T4 命令结果总表、门禁原始回显、三次失败迭代、N1–N6 与 N1F–N5F 负向、B1/B3 边界、生产库三件套完整 SHA、R2/R3/R4 分项证据、入口一致性、门禁自身可被故意破坏的 6 项验证 |
| 3 | `D:\JarvisAI\deliverables\reports\P0-03A-Remediation-Independent-Review.md` | 189 | 独立安全审查报告：Agent-1 FULL/NEG1–NEG10 独立复现、已修复 F-01~F-07 / 部分修复 P-01~P-05 / 未修复 U-01~U-08 / 无法验证 V-01~V-08 / 新发现 R-01~R-09、是否降低安全标准裁定、Agent-2 完整结论与五分类、两人分别裁定、R-08 文档债处置 |
| 4 | `D:\JarvisAI\deliverables\reports\P0-03A-Remediation-Risk-Register.md` | 129 | 遗留风险登记册：RK-01~RK-24 全量总表、RK-01 实测/影响边界/4 步方案、RK-02 四层措施/不能宣称/4 步方案、RK-04/RK-05 排除项、本轮新增风险、验收影响 |
| 5 | `D:\JarvisAI\JARVISAI_MASTER_STATUS.md` | 86 | 项目**唯一**主状态台账：总体状态、六项结论、交付物索引、未决事项与阻塞项、下一步 5 条 |

上游报告（未改动）：`JarvisAI-Memory-2-P0-03A-Batch-A-B-Implementation-Report.md`、`JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md`、`JarvisAI-Memory-2-P0-03-Implementation-Report.md`。

## 附录 B · 可复现命令清单

> 以下均为源报告已实测并记录的命令，供复核；本报告未重新运行任何命令。所有命令工作目录为 `D:\JarvisAI\jme`。

**全量 / 门禁**

```
pytest tests/ -o addopts= -q
pytest tests/ -o addopts= -q -p no:cacheprovider
pytest tests/ --collect-only -q -o addopts=
```

**负向（常规削减，全部 EXIT=2）**

```
pytest tests/ -k "not startup" --collect-only -q -o addopts= -p no:cacheprovider
pytest tests/ --ignore=tests/test_startup_safety.py --collect-only -q -o addopts= -p no:cacheprovider
pytest tests/ --deselect "tests/test_startup_safety.py::test_g2_create_app_opens_no_connection" --collect-only -q -o addopts= -p no:cacheprovider
pytest tests/ -m "not real_migration_gate" --collect-only -q -o addopts=
pytest tests/test_p0_remediation_r3.py --collect-only -q -o addopts= -p no:cacheprovider
PYTEST_ADDOPTS="-k not_startup_probe" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider
```

**边界（`--noconftest` 与对照）**

```
pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider
PYTEST_ADDOPTS="--noconftest" pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider
pytest tests/ --confcutdir=/d/JarvisAI/jme/tests --collect-only
```

**生产库哈希采样（只读文件系统采样）**

```
sha256sum jme/data/jme.db jme/data/jme.db-wal jme/data/jme.db-shm
```

对应结果：`32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f`（245760）、`f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154`（914672）、`b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283`（32768）。

## 附录 C · 术语 / 口径说明

| 术语 | 口径 |
| --- | --- |
| 临时库 | pytest `tmp_path` 会话临时数据库。本轮所有整改测试只连临时库；生产库仅做文件系统只读 `sha256sum` / `stat` 采样，未连接、未执行 SQL/PRAGMA。R2 / R3 的「零访问」「零写入」结论只在临时库上成立，不外推到生产库 |
| collect-only | `--collect-only` 只收集不执行用例。收集期数量下限仍生效，但执行期对账在 `conftest.py:1231` 检测到 collectonly 后被跳过（RK-14 / U-03），因此 collect-only 输出**不可单独作为验收证据**，wrapper 需强制一次真实执行 |
| 档1 / 档2 | conftest 中 `P0_RULES` 的 AST 双档扫描。**档1** = 硬规则，命中即 `pytest.exit(returncode=2)`（fail-closed）；本轮新增文件初次收集时档1 正确报出 finding 并 exit 2，登记后复测「档1 命中 30 / 豁免后违规 0」。**档2** = 已知风险清单，只 print 记录、**不阻断**会话（RK-12 / U-05），本轮未改为 fail-closed，不宣称「已阻断」 |
| 首尾哈希一致 | 生产库三件套整改前/整改后 SHA 逐字一致，只证明检测结束时状态未变；不证明全程零访问、不证明文件系统零副作用（无 atime、无进程级审计，`mode=ro` 也可能触碰 `-shm`）。见 RK-03 / RK-20 / V-01 |
| 调用链级拒绝 vs 进程级阻断 | `production_guard` 是显式 opt-in，只覆盖主动调用它的代码路径，属**调用链级拒绝**；普通 `import sqlite3` 可绕过，故**不构成进程级完全阻断**（RK-02 / V-04）。本轮结论为「普通测试和调试入口无法意外访问生产资源」 |
| administrative 裁定 | 「最终验收不通过」是主 Agent 依任务书第八条「如果任何一项不满足：必须报告『整改部分完成，最终验收不通过』，并列出阻塞项。不得为了完成任务而自行降低验收标准」作出的管理性裁定；**不是两位独立 Agent 的一致裁定**。Agent-1 裁定「部分通过 / 验收不通过」，Agent-2 裁定「部分通过，不判『通过』也不判『不通过』（核心整改有效）」，两人裁定分别列示、不合并 |
| 无法验证 | 独立审查中被禁止或缺乏观测条件的项（V-01~V-08 及 Agent-2 补充项）一律保持「无法验证」，不改写为「通过」或「未通过」，不补写推测的命令回显 |
