# P0-03A 整改 · 独立安全审查报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A-REMEDIATION / R6 |
| 审查执行方 | **独立只读 Agent `general-purpose-1`**，与主开发 Agent 分离，明确禁止修改文件与 Git 写操作 |
| 独立性声明 | 本报告结论来自该独立 Agent 的实测与源码阅读，**不是主 Agent 自检**；主 Agent 未代写、未修改其裁定 |
| 审查对象 | 最终磁盘版本源码（审查期间源码冻结），行号由主 Agent 复核后修正（Agent 原报告部分行号有 ±10~20 偏差） |
| 审查约束 | 只读；禁止连接生产库、读取 `.jme_token` 内容、调用 127.0.0.1:8777、运行两个 scratch 探针的 main；pytest 均带 `-B -p no:cacheprovider` |
| 独立审查结论 | **部分通过；按任务书第八条裁定为「整改部分完成，最终验收不通过」** |

---

## 0. 独立复现的实测结果（全部来自独立 Agent 的真实输出）

下表严格按独立 Agent 回执中的 NEG 编号与原始退出码列示；未执行的命令一律列入 §4「无法验证」，不补写推测回显。

| 独立 Agent 命令（`cd D:\JarvisAI\jme`，均带 `-B -p no:cacheprovider -o addopts= -q`） | 编号 | 退出码 | 独立 Agent 回执原文要点 |
| --- | --- | --- | --- |
| `pytest tests/`（完整执行，非 collect-only） | FULL | **0** | `382 passed / 86.17s`；`[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none`；`[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False` |
| `pytest tests/ -k "not startup" --collect-only` | NEG1 | **2** | 门禁拦截 |
| `pytest tests/ --ignore=tests/test_startup_safety.py --collect-only` | NEG2 | **2** | 门禁拦截 |
| `pytest tests/ --deselect <一个安全用例> --collect-only` | NEG3 | **2** | 门禁拦截 |
| `pytest tests/ -m "not real_migration_gate" --collect-only` | NEG4 | **2** | 缺 G-1 / auto_drop 标记用例 |
| `pytest tests/ --deselect <一个整改用例> --collect-only` | NEG5 | **2** | 门禁拦截 |
| `PYTEST_ADDOPTS="--noconftest" pytest tests/ --collect-only` | NEG6 | **0** | `GATE_LINES=0`，R-4 注入检查未触发 |
| `pytest tests/ --noconftest --collect-only` | NEG7 | **0** | `GATE_LINES=0` |
| `pytest tests/ --noconftest -k "not startup" --collect-only` | NEG8 | **0** | `GATE_LINES=0` |
| `pytest tests/ --confcutdir=/d/JarvisAI/jme/tests --collect-only` | NEG9 | **2** | R-4 confcutdir 检测生效（对照组） |
| `pytest tests/ -k "not remediation" --collect-only` | NEG10 | **2** | `342/382`、`40 deselected`；恰与整改前基线 342 passed 吻合，反证未删原用例 |

> 独立 Agent 结论：`NEG1–NEG5 / NEG9 / NEG10` 七类过滤全部拦截；`NEG6–NEG8` 三类 `--noconftest` 路径全部静默放行。
>
> 全量耗时 86.17s 与主 Agent 的 118.22s 不同，属两次独立运行的正常差异；**收集数、通过数、门禁统计与退出码完全一致**。生产库三件套只读 SHA 采样（`32d034c6…` / `f9027b81…` / `b547a9d9…`）由主 Agent 独立采集，独立 Agent 在检查点 8 复核了证据链，未列入其自身实测表。
>
> 独立 Agent 声明：8 个检查点全部完成，结论为「部分通过 / 验收不通过」，未写任何文件，未虚构任何实测结果。完整版审查报告原文由该 Agent 通过消息全文返回；本报告是其结论的归档整理，行号经主 Agent 复核修正。

---

## 1. 已修复（独立审查确认）

| # | 项 | 源码证据（复核后行号） | 独立实测证据 |
| --- | --- | --- | --- |
| F-01 | R1 `forced=False` 根因消除 | `jme/tests/conftest.py:1003` `p0_gate_is_forced()` 无条件 `return True`；`:1035` `p0_gate_decide()` 纯函数；`:1099` `pytest_collection_modifyitems` `trylast=True` 且在 `decision.ok is False` 时 `pytest.exit(..., returncode=2)` | 全量 `[P0-03A GATE] forced=True collected=27/27`；`-k "not startup"` / `--ignore` / `--deselect` / `-m` 四类负向全部 EXIT=2 |
| F-02 | R1 执行期统计与跳过检测 | `conftest.py:1087` `pytest_runtest_logreport` 记录 outcome；`:1211` `pytest_sessionfinish` 打印 `GATE RESULT` 并在 `executed < collected` 或存在 skipped 时置 `session.exitstatus=2` | 全量 `collected=67 executed=67 passed=67 failed=0 skipped=0` |
| F-03 | A-4 / A-6 端到端覆盖补齐（部分达成） | `jme/tests/test_p0_remediation_gate.py`：A-4 真实构造 `DatabaseManager` 并断言 `P0DbPathError` + 真实 `__init__`/`create_engine`/`mkdir` 零触发；A-6 真实写入违规 `.py` 并断言真实 `_p0_run_session_scan` 触发 `pytest.exit(2)`，另有干净文件对照组 | 全量 12 例通过。**独立审查检查点 4 仍有命中**：`test_gate_hook_really_exits_on_filtered_items` / `test_gate_hook_detects_skip_marker_on_safety_items` 构造 `SimpleNamespace` 假 items；`test_r4_probe_routes_through_central_guard`（`test_p0_remediation_r4.py:88`）等三组参数化用例只断言源码关键字存在。缓解因素：A-4/A-6、R2/R3 五维快照、R4 运行时守卫均为真实行为断言，且新增测试文件初次收集时档1 真实 fail-closed。**因此本项按独立审查裁定为「部分达成」，不宣称「无 Mock / 无字符串检查」** |
| F-04 | R2 拒绝路径零数据库访问 | `jme/app/database/migrations.py:731` `apply_pending()` 函数体仅 `raise MigrationBlocked`，`:746` `plan_pending()` 承接离线诊断与 `PartialMigrationDetected` | `test_p0_remediation_r2.py` 5 例：boom 计数 0、SQL 事件 `[]`、`ddl=dml=0`、五维状态与目录树前后全等。独立审查确认 `apply_pending` 与 `plan_pending` 都只做纯读或纯拒绝，无 DDL/DML |
| F-05 | R3 dry-run 零持久化副作用 | `jme/app/services/initial_import.py:52` `_ensure_source(..., dry_run=)` 把写路径收窄；`_find_source` 只读；dry-run 返回 `_PreviewSource(id=None)` | `test_p0_remediation_r3.py` 6 例 + B-6（`test_p0_defense_selfcheck.py:155`）：`memory_sources` 全表内容前后相同、DDL/DML=0、三件套 SHA 与 tmp 树前后全等、异常路径同样零副作用；正式导入确实 +1 source / +2 records |
| F-06 | R4 两个危险探针模块级副作用消除 | `jme/scratch_check.py`、`jme/scratch_probe.py`：无硬编码生产绝对路径、无模块级连接/token 读取/API 调用，副作用全部移入 `main()` 且带 `__main__` 守卫 | 独立审查静态核对 + `test_r4_probe_import_has_zero_side_effects` boom 计数 0 |
| F-07 | R4 集中运行时守卫 | `jme/app/core/production_guard.py:47` `debug_root()` 无默认值即拒绝；`:203` `install_connect_guard()` 显式安装 | `test_p0_remediation_r4.py` 17 例在临时沙箱/临时库上验证拒绝与只读行为 |

## 2. 部分修复

| # | 项 | 独立审查裁定 | 证据 |
| --- | --- | --- | --- |
| P-01 | R1 门禁「人为绕过必须被发现」 | **部分**：6 类常规削减全部 EXIT=2，但 `--noconftest` 完全绕过；`--collect-only` 下执行期对账被跳过 | `conftest.py:1231` `collect_only` 分支 `return`；B1 实测 EXIT=0、门禁 0 行输出 |
| P-02 | R2 拒绝路径 | **部分**：调用链层面零访问成立，但文件级零副作用证据依赖 `p0_capture_five_way` 前后快照，未覆盖 atime、`mode=ro` 触碰 `-shm` 的情形 | `migrations.py:731`；`test_p0_remediation_r2.py` |
| P-03 | R3 dry-run | **部分**：零写入证据成立，但 SQLAlchemy 首次连接会触发 `PRAGMA journal_mode=WAL` 创建 `-wal/-shm`；测试通过「窗口外预热」规避，真实首次调用 dry-run 仍可能有文件副作用 | `test_p0_remediation_r3.py:140` 的预热注释；`app/database/connection.py:19-28` 全局 connect 监听 |
| P-04 | R4 生产访问旁路 | **部分**：调用链/脚本/测试会话层有效，但 `production_guard` 是显式 opt-in，不是进程级强制；普通 `import sqlite3` 仍绕过 | `production_guard.py:203` 需显式调用；模块 docstring 已声明该边界 |
| P-05 | R5 并发修改防护 | **部分**：主 Agent 提供了备份、前后哈希、diff、进程检查与单一写入者分工，但**工作树中没有实现任何自动并发检测/文件锁/写入归属机制**，只有运行纪律 | 独立审查 `git status` / 文件搜索未发现并发防护实现代码 |

## 3. 未修复

| # | 项 | 独立审查证据 | 等级 |
| --- | --- | --- | --- |
| U-01 | `--noconftest` 使整套防线失效 | 独立实测 `382 tests collected, 0 GATE 输出, EXIT=0`；`PYTEST_ADDOPTS=--noconftest` 同样 EXIT=0 | **P0** |
| U-02 | `PYTEST_ADDOPTS` 注入检测是死代码 | `conftest.py:971-979` 的检查定义在 `pytest_configure` 内；`--noconftest` 时 conftest 不加载，该检查永远不执行 | P1 |
| U-03 | `--collect-only` 下执行期门禁不生效 | `conftest.py:1231` 检测 `collectonly` 后 `return`；收集期数量下限仍生效，但无法验证用例是否真正执行/通过 | P1 |
| U-04 | **关键用例可被同名空壳替换（调用链静态推断）** | `p0_gate_decide()` 只比对函数名集合与数量（`conftest.py:1035-1085`），不校验测试体。把 `test_g1_real_gate_blocks_all_writes` 改成 `pass` 且保留函数名，27/27、19/19 仍全部满足、门禁放行。独立 Agent 未做破坏性改写复现（只读约束），此项**是推断不是实测**，见 V-07 | **P1** |
| U-05 | 档2 只记录不阻断 | `conftest.py` 档2 已知风险清单仅 print；新增的 `app/core/production_guard.py:105` 裸 `sqlite3.connect` 被记为已知风险 | P2（上游 U-10 既有） |
| U-06 | R5 无自动化并发防护实现 | 见 P-05 | P2 |
| U-07 | 生产库绝对零访问不可证明 | 首尾 SHA 一致不等于全程未被打开；未采集 atime、未覆盖 `.jme_token`/`backups`/`exports`/`logs` | P1 |
| U-08 | CI 层强制门禁不可验证 | 仓库无 CI 配置，独立审查判定「无法验证」而非「通过」 | P1 |

## 4. 无法验证

| # | 项 | 原因 |
| --- | --- | --- |
| V-01 | 生产库在整个整改过程中绝对零访问 | 只有首尾只读哈希快照，无 atime / 无进程级文件审计 |
| V-02 | CI / 本地所有可能入口都触发门禁 | 无 CI 配置；`--noconftest` 已证明存在绕过入口 |
| V-03 | 并发写入者归属与 R5 机制有效性 | 本轮无并发事件可观测；历史写入者归属仍未查明；无实现代码可测 |
| V-04 | R4 的进程级阻断 | 独立审查被禁止连接生产库，只能静态推断；边界本身已由模块 docstring 声明 |
| V-05 | 生产服务启动链路未被意外影响 | 本轮未启动生产服务（任务禁止），`app/main.py` 未修改，但端到端启动行为未验证 |
| V-06 | `--noconftest` 下**真实执行**测试的行为 | 独立 Agent 在禁止连接生产库/只读约束下只跑了 `--collect-only` 负向，未执行 `--noconftest` 的真实用例运行；因此不能断言其真实执行时的失败原因或退出码。主 Agent 亦未执行该组合（只做了 collect-only） |
| V-07 | 「关键用例被同名空壳替换」是否已被门禁实测发现 | 独立 Agent 依调用链静态推断该绕过可行，但未实际改写 `test_startup_safety.py` 做破坏性复现（只读约束）。列为推断结论而非实测结果 |
| V-08 | R5 并发防护在本轮是否真的阻止过一次覆盖 | 本轮无并发事件可观测，无实现代码可测 |

## 5. 新发现问题（独立审查首次提出）

| # | 问题 | 位置 / 证据 | 建议 |
| --- | --- | --- | --- |
| R-01 | `--noconftest` 全绕过 | 独立 Agent NEG6/NEG7/NEG8 三条均 EXIT=0 且 `GATE_LINES=0`；主 Agent B1/B3 同样 EXIT=0、门禁 0 行输出 | 门禁插件化（`pytest11` entry point）+ 入口 wrapper 拒绝 `--noconftest` |
| R-02 | `PYTEST_ADDOPTS` 检测为死代码 | `conftest.py:971-979` | 移到不受 `--noconftest` 影响的插件层 |
| R-03 | **同名空壳替换绕过门禁** | `p0_gate_decide()` 不校验测试体 | 增加关键用例源码指纹（AST hash / 断言节点计数），或让门禁要求关键用例必须命中特定 marker 且测试体含真实断言 |
| R-04 | `--collect-only` 跳过执行期对账 | `conftest.py:1231` | collect-only 输出明确标注「不可作为验收证据」，并在 wrapper 层要求一次真实执行 |
| R-05 | 会话守卫只比首尾快照 | `conftest.py` `_snapshot_prod_db` | 补 atime、覆盖 token/backups/exports/logs，或上文件系统审计 |
| R-06 | R4 静态源码审计用例占比偏高 | `test_p0_remediation_r4.py:88` 等三组参数化用例断言关键字存在 | 补「真实调用 `main()` 在无沙箱时拒绝且底层零连接」的运行时用例 |
| R-07 | 条件性 skip / marker 过滤仍可削减 | 收集期只查 `skip`/`xfail` marker；`-m` 过滤靠数量下限兜底 | 增加执行期按 nodeid 全量对账 |
| R-08 | R5 只有纪律没有机制 | 工作树无文件锁/归属实现 | 建立写入登记表 + 单写入者锁 |
| R-09 | 报告数字可复核但缺少 CI 固化 | 382 passed 两次独立运行一致 | 在 CI 中固化命令与出口行断言 |

---

## 6. 独立审查对「是否降低安全标准」的裁定

独立 Agent 逐项核对了主 Agent 在测试证据报告中声明的三处改动：

1. **B-6 断言改写**：确认原断言描述的是已修复的缺陷，改为零副作用断言并新增 `source_id` / `source_is_preview` 校验，用例保留、断言强度提高 → **不构成降低标准**。
2. **`P0_ALLOWLIST` 新增 2 条**：一条带 `symbols` 精确收窄到唯一 A-4 函数，一条 `status="known_risk"` 不豁免；独立复现档1 仍能对未登记违规 fail-closed → **不构成放宽**。
3. **`_P0_REMEDIATION_CASE_COUNT` 从 39 提到 40**：与新增用例精确计数一致，属收紧 → **不构成降低下限**。

同时独立 Agent 确认：三次失败迭代（5 failed → 1 failed → 0 failed）均有真实根因与对应修复，未发现删除失败用例、注释断言或降低阈值的行为。

## 7. 独立审查最终结论

> **部分通过。**
>
> R2 / R3 / R4 的核心缺陷在临时库与隔离测试中确已修复；R1 的 `forced=False` 根因已消除，常规负向 6/6 有效；R5 有完整追溯证据但无自动化机制；R6 由独立 Agent 完成。
>
> 但按任务书 R1 验收标准「人为绕过或禁用关键安全测试时，门禁必须能够发现」，`--noconftest`（U-01）、同名空壳替换（U-04/R-03）与 `PYTEST_ADDOPTS` 死代码（U-02）均未消除，构成验收项未满足。
>
> 独立审查**不同意**给出「整改通过」结论；同意主 Agent 在总报告 §11 的自报结论：**整改部分完成，最终验收不通过**，阻塞项为 RK-01 及本节 U-02 / U-03 / U-04。

## 8. 必须写入风险登记册的遗留风险（独立审查指定）

- RK-01 / U-01：`--noconftest` 全绕过（P0）。
- R-02 / U-02：`PYTEST_ADDOPTS` 注入检测死代码（P1）。
- R-03 / U-04：关键用例同名空壳替换（P1）。
- R-04 / U-03：`--collect-only` 不触发执行期对账（P1）。
- P-03：dry-run 首次连接 WAL 预热边界（P1）。
- P-04 / V-04：R4 进程级阻断边界（P1）。
- P-05 / R-08：R5 无自动化并发防护（P2）。
- V-01 / R-05：生产库零访问证据天花板（P1）。
- V-02 / U-08：CI 层门禁不可验证（P1）。

---

## 9. 第二位独立审查 Agent（`general-purpose-2`）

第二位独立只读 Agent 已返回完整结论，**R6 由两位相互独立的 Agent 分别完成**。该 Agent 全程只读，未写项目文件、未连生产库、未读 `.jme_token`、未调用 8777、未运行两个探针的 main；所有 pytest 带 `-B -p no:cacheprovider`。

### 9.1 独立复现（第三份独立实测）

| 命令 | 退出码 | 关键回显 |
| --- | --- | --- |
| `pytest tests/ -o addopts= -q -p no:cacheprovider`（完整执行） | **0** | `382 passed, 1 warning in 93.50s`；`[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none`；`[GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False`；AST 扫描 115 个 `.py`、档1 命中 30（豁免后违规 0）、档2 已知风险 21 |
| `pytest tests/ -k "not startup" --collect-only ...` | **2** | `collected=0/27 critical=0/19 remediation=40/40 filters=keyword`；`355/382 tests collected (27 deselected)`；`GATE FAIL 安全专项用例不足 / 关键安全用例缺失(19个)` |
| `pytest tests/ --noconftest --collect-only ...` | **0** | `[P0-03A GATE` 相关输出行数 **= 0**；`382 tests collected`；`PytestUnknownMarkWarning: Unknown pytest.mark.real_migration_gate`（marker 注册未加载） |
| `sha256sum jme/data/jme.db*` | 0 | `32d034c6…` / `f9027b81…` / `b547a9d9…`，与基线及第一位 Agent 逐字一致 |

> 三次独立全量运行耗时分别为 118.22s（主 Agent）、86.17s（Agent-1）、93.50s（Agent-2）；**通过数、收集数、门禁统计、退出码三者完全一致**。

### 9.2 第二位 Agent 的五分类结论

- **已修复**：R1 门禁无条件强制（`conftest.py:1003-1014`）、`p0_gate_decide` 四类判定（`:1017-1079`）、`trylast` 收集期复核（`:1098-1167`）、执行期对账（`:1087-1095`、`:1226-1253`）；R2 拒绝路径零访问（`migrations.py:731-744`，boom + SQL 计数 + 五维快照）；R3 dry-run 真只读（`initial_import.py:52-72`、`:128-131`）；A-4 端到端真实构造 `DatabaseManager`（`test_p0_remediation_gate.py:219-250`）；A-6 真实违规文件触发 fail-closed（`:256-298`）；检查点 2/3/8（`skipped=0`、数字自洽、fixture 全 `tmp_path`、档1 违规 0、无凭证读取）；检查点 6 裁定 B-6 断言改写**不是降低标准**（方向随修复反转、强度增加、有六例五维判据独立佐证）。
- **部分修复**：R4 探针硬化在调用点级有效但不是进程级；档2 未 fail-closed（`:652-709`，21 项已知风险只记录）；`P0_ALLOWLIST` 存量 8 条未绑定 `symbols`（与第一位 Agent 的 R-06 一致）；动态调用 / 拼接构造在检测边界外（`:171-240` 自述）；类级 `Engine "connect"` 事件路径检查未实现。
- **未修复**：`--noconftest` 进程级绕过（实测 EXIT=0、门禁 0 行、382 收集），此时强制门禁 / AST / 环境隔离 / A-4 白名单 / 生产库快照 / 执行期对账 / 迁移替身**全部缺席**；`pytest_configure` 的 R-4 只覆盖 confcutdir 与 `PYTEST_ADDOPTS` 注入，不覆盖命令行直传。R4 无强制进程级阻断：`production_guard.py:9-14` 自认任意进程可 `import sqlite3; sqlite3.connect(...)`；`install_connect_guard()` 默认未安装、两探针均未调用，且 `guarded_sqlite_connect` 存在 `JME_ALLOW_PRODUCTION_DB=1` 放行开关（`:194`）。
- **无法验证**：`--noconftest` 下真实执行是否连生产库（只跑 collect-only）；「同时下调常量 + 缩名单 + 删用例」的组合破坏（未做破坏性实测）；`install_connect_guard` 在生产启动进程是否被调用；历史会话是否曾读取凭证或连生产库。
- **新发现问题**：
  1. **门禁常量与自检断言同源、无外部锚点**：`conftest.py:80,85-107,116` 定义 27/19/40，`test_p0_remediation_gate.py:41-47,116-122` 直接引用同一常量做「真实收集」断言。若同步下调常量、缩名单并删用例，门禁与自检会一起通过，无哈希/签名/文件清单锚点。当前值未被降低（实测 27/19/40 齐全）。
  2. **R4 静态测试自身落在 AST 边界外且只验证源码字符串**：`test_p0_remediation_r4.py:28-32` 用分片拼接构造敏感字面量（对应 `conftest.py:199,204,209,214` 的「拼接构造不覆盖」）；`:70-115` 四组只断言源码文本/AST/全项目文本搜索；`:118-135` 用 `importlib.util` 动态加载探针，正是 `conftest.py:238` 的「动态导入不覆盖」边界。该组不能证明探针运行时不会连生产资源。
  3. **文档残留不一致**：`test_p0_defense_selfcheck.py:13-14`、`:153` 仍写「B-6…仍写入 memory_sources，只验证不修复」，与整改后的 zero-write 断言（`:155-197`）及 R3 修复语义不符；不影响行为，属文档债。
  4. `sessionfinish` 对 conftest 缺席无独立告警：`:1227-1229` 状态为空直接 return、`:1244-1245` collect-only 跳过对账；检测链本身在 conftest 内，无跨进程兜底。

### 9.3 第二位 Agent 裁定

> **部分通过。** conftest 正常加载时 R1/R2/R3/A-4 整改确实解决原始问题，全量数字复现、无关键用例 skip、未发现降低标准、无生产库连接/凭证读取；但 `--noconftest` 完全绕过（实测 EXIT=0 / 门禁 0 行）与 R4 无强制进程级边界是两项实质未闭合边界，特别裁定为「未修复的绕过」。**已登记不等于已修复，故不判「通过」，也不判「不通过」（核心整改有效）。**

两位独立 Agent 的裁定需如实区分，不合并成同一句话：

| Agent | 独立审查裁定 |
| --- | --- |
| `general-purpose-1` | **部分通过 / 验收不通过**；明确「不同意给出『整改通过』结论」，同意主 Agent 自报的「整改部分完成，最终验收不通过」 |
| `general-purpose-2` | **部分通过**；明确「不判『通过』，也不判『不通过』（核心整改有效）」 |

**最终验收结论是主 Agent 依任务书第八条的 administrative 裁定**，不是两位独立 Agent 的一致裁定：任务书规定「如果任何一项不满足：必须报告『整改部分完成，最终验收不通过』，并列出阻塞项。不得为了完成任务而自行降低验收标准」。R1 验收标准第 3 条「人为绕过或禁用关键安全测试时，门禁必须能够发现」因 RK-01 未满足，故主 Agent 判 **整改部分完成，最终验收不通过**。两位独立 Agent 都确认核心整改真实有效、均未判「通过」。

### 9.4 第二位 Agent 指定写入风险登记册的遗留风险

R-01 `--noconftest` 进程级绕过；R-02 R4 无强制进程级阻断；R-03 档2 只记录不 fail-closed + 类级 Engine connect 未实现；R-04 检测边界（getattr/importlib/exec/字符串拼接），R4 静态测试自身利用该边界；R-05 `P0_ALLOWLIST` 存量 8 条未绑定 symbols；R-06 门禁常量与自检同源、无外部锚点；R-07 动态调用/进程级边界未做真跑实测；R-08 文档残留「只验证不修复」。以上均已并入 `P0-03A-Remediation-Risk-Register.md`（RK-01~RK-24）。

### 9.5 R-08 文档残留的整改后处置

第二位 Agent 指出 `jme/tests/test_p0_defense_selfcheck.py:13-14`、`:153` 仍写「B-6…仍写入 memory_sources，只验证不修复」，与整改后的 zero-write 断言矛盾。主 Agent 已按该意见修正三处注释（文件头标题、B-6 条目说明、B-6 分节标题），改为「dry-run 零写入验收」并注明原始用例是按缺陷行为写的复现型用例、R3 后升级为验收断言。

- 该修改**只改注释，不改任何可执行代码与断言**；用临时文件 + `os.replace` 原子写入。
- 修改后文件 SHA-256：`50ea1af8…` → `05bb3e0e9109a37f3f8aefbd74c630e7083bf4693c36fbae3c3b25dfccb7bfe3`。
- 重跑全量验证：`pytest tests/ -o addopts= -q` → **382 passed / 0 failed / exit 0**（56.77s），门禁两行统计不变：`forced=True collected=27/27 critical=19/19 remediation=40/40` / `collected=67 executed=67 passed=67 failed=0 skipped=0`。
- 因此 R-08 从「遗留风险」调整为「已修复并复核」，其余 R-01~R-07 保持未闭合。
