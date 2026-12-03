# JarvisAI 2.0 · P2 · JMR-00 基线固化与交接报告

| 项 | 值 |
|---|---|
| 任务 ID | `JMR-00`（P2 阶段第一个任务） |
| 任务性质 | **只读检查、核对、记录**；不进入业务开发 |
| 工作目录 | `D:\JarvisAI` |
| 执行时间 | 2026-11-13 09:38–09:56 GMT+8 |
| 唯一交付物 | 本文件 `deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md`（依项目约定：每个任务只交一份整合报告） |
| 上游基线 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md`（唯一整合报告，2103 行） |
| 权威规格 | `docs/JarvisAI-2.0-Authority-Spec.md`（V2.0，本轮零改动） |
| 模型口径 | WorkBuddy 当前会话模型（Tencent Hunyuan Hy）；未调用其它模型，不虚构 |
| 测试状态 | **本轮未运行任何测试**（含 pytest 全量回归 / `--collect-only` / jest / 迁移 / 服务启动）；`pytest --version`、`pip show`、`importlib.metadata` 均为只读环境与元数据查询，不构成测试执行 |
| 最终状态 | **JMR-00 完成，立即停止**；不启动 JMR-01，不宣布任何阶段验收通过，等待项目负责人及 ChatGPT 审查 |

> **证据分类口径（全文适用）**：【已核实】= 本轮真实命令 / 只读文件取得的证据；【历史记录】= 引自既有报告或主状态台账，本轮未复跑；【未验证】= 本轮禁止或未执行，须由 JMR-01 处理；【无法确认】= 当前证据不足以定论，须负责人裁定。

---

## 1. 任务目标

按《JMR-00 基线固化与交接任务书》第三、四节，准确记录当前项目的 Git 基线、Python 环境、测试门禁安装状态、JMR 核心文件状态、现有架构边界及未决风险，为下一阶段 **JMR-01 独立验收**提供可靠依据。

具体六项：JMR-00-A Git 基线、B 规划文档核验、C Python 环境核验、D 测试门禁配置核验、E JMR 文件核验、F 风险与审批事项核对。

**明确不属于本任务**：JMR-01 全量独立验收、pytest 全量回归、JMR HTTP 路由 / 调度 / 审核桥接开发、JKG / JPA / iOS JMR 页面实现、数据库迁移、生产治理开关启用。

---

## 2. 执行环境

| 项 | 值 | 证据分类 |
|---|---|---|
| 操作系统 | Windows（`win32`），Shell = Git Bash | 【已核实】 |
| 工作目录 | `D:\JarvisAI`（绝对路径） | 【已核实】 |
| Python | `D:\JarvisAI\jme\.venv\Scripts\python.exe` → **Python 3.13.14** | 【已核实】§5 |
| pytest | **9.2.0** | 【已核实】§5 |
| Git | 可用，`git rev-parse` / `status` / `log` 均 EXIT=0 | 【已核实】§3 |
| 网络 | 会话期间有网络中断恢复提示，不影响本轮已采集输出 | 【已核实】 |
| 权限 | 只读操作；未使用管理员提权、未连接数据库、未读取凭证 | 【已核实】 |

本轮实际使用的命令类别：`git`（4 条只读）、`stat` / `wc -l` / `ls` / `cat` / `grep`（只读）、`.venv python`（`--version`、`-m pytest --version`、`-m pip show`、`-c importlib.metadata` 只读查询）、专用 Read / Grep 工具。**未执行**任何写操作、安装、迁移或服务启动。

---

## 3. Git 基线（JMR-00-A）【已核实】

四条命令均在 `D:\JarvisAI` 执行，退出码全部为 `0`（原始输出见 §11.1）。

| 项 | 实测值 |
|---|---|
| 当前分支 | `main` |
| 完整 HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 最近一次提交 | `bd3361b feat(JME-5): memory reflection and lifecycle management` |
| 工作区是否存在未提交修改 | **是** |
| 是否存在未跟踪文件 | **是** |
| `git status --short` 总行数 | **234** |
| 状态分类统计 | `51` 行 ` M`（未暂存修改）、`181` 行 `??`（未跟踪）、`2` 行 `D `（已暂存删除） |
| 已暂存删除的两项 | `JarvisAI.zip`、`jme/data/jme-server.err`（见 §11.1 前 40 行样本） |

**与前序记录对照**：`JARVISAI_MASTER_STATUS.md:15` 记「44+ 个其他阶段既有 `M`、2 个已暂存 `D`、大量 `??`」；`:188` 记「工作区 223 项既有改动全部保留」。本轮实测为 234 行 / 51 `M` / 181 `??` / 2 `D `。**数量与上一批次记录不一致，属工作区持续演进（含本轮新增的 4 份规划文档、1 份整合报告及本任务报告），不是清理或覆盖的结果**。

> **处置**：按任务书第二节第 8 条与第三节 A 项，工作区修改**只记录，未清理、未重置、未 `git add`、未 commit、未 checkout、未 stash**。本轮无任何 Git 写操作。

前 40 行样本见 §11.1；完整 234 行清单本轮未逐行转录（避免冗余），可用 `cd D:\JarvisAI && git status --short` 逐字复现。

---

## 4. 规划文件核验结果（JMR-00-B）【已核实】

四个指定文件**全部存在**，`stat` EXIT=0，大小与最后修改时间为实测值（原始输出见 §11.2）。

| # | 文件 | 存在 | 大小 | 行数 | 最后修改时间（+0800） |
|---|---|---|---|---|---|
| 1 | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | ✅ | 61,920 B | 583 | 2026-11-13 09:12:08.465101000 |
| 2 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` | ✅ | 59,373 B | 466 | 2026-11-13 09:17:37.521085000 |
| 3 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Current-State-Review.md` | ✅ | 61,964 B | 563 | 2026-11-13 09:06:23.367843700 |
| 4 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md` | ✅ | 25,467 B | 319 | 2026-11-13 09:20:08.367658000 |

补充核验（非任务书指定，但属基线一部分）：

| 文件 | 存在 | 大小 | 行数 | 最后修改时间 | 说明 |
|---|---|---|---|---|---|
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` | ✅ | 222,938 B | 2103 | 2026-11-13 09:26:25.098934400 | 用户 09:22 要求「合并成一个」后生成的**唯一整合报告**，收录上述 4 份全文 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | ✅ | 60,324 B | 626 | 2026-11-12 23:47:01.930865300 | **历史 v1.2 契约冻结版**，mtime 早于本轮全部规划文档，证明本轮未覆盖 |

**未修改任何原有报告**；本轮只新增本文件。

---

## 5. Python 环境核验结果（JMR-00-C）【已核实】

四条命令均在 `D:\JarvisAI\jme` 执行，逐字输出与退出码见 §11.3。

| 命令 | 关键结果 | EXIT |
|---|---|---|
| `.venv/Scripts/python.exe --version` | `Python 3.13.14` | 0 |
| `.venv/Scripts/python.exe -m pytest --version` | `pytest 9.2.0` | 0 |
| `.venv/Scripts/python.exe -m pip show pytest` | `Name: pytest` / `Version: 9.2.0` / `Location: D:\JarvisAI\jme\.venv\Lib\site-packages` / `Requires: colorama, iniconfig, packaging, pluggy, pygments` / `Required-by:`（空） | 0 |
| `.venv/Scripts/python.exe -m pip show jme-p0-gate` | **`Name: jme-p0-gate` / `Version: 1.0.0` / `Summary: Independent P0-03A test gate for JarvisAI JME (offline editable install)` / `Location: D:\JarvisAI\jme\.venv\Lib\site-packages`** | 0 |

**结论：`jme-p0-gate` 已安装**，版本 `1.0.0`，位于 `D:\JarvisAI\jme\.venv\Lib\site-packages`。这直接回应了上一批次登记的 **JMR-R-04「`p0_gate_dist` 安装态无静态证据」**：本轮取得了**动态实测证据**（见 §6.5）。

> **风险状态纪律**：按任务书第二节第 10 条「禁止关闭或弱化任何已登记风险」，本轮**不自行关闭 / 不自行更新 JMR-R-04 状态**；仅记录「已取得安装证据」，该风险是否可由「无证据」调整为「已验证」须由项目负责人裁定。

补充只读证据（均 EXIT=0，见 §11.5）：

| 证据 | 值 |
|---|---|
| pytest11 entry point | `[('jme_p0_gate', 'jme_p0_gate.plugin')]`（`importlib.metadata.entry_points(group='pytest11')` 查询结果） |
| editable 安装指向 | `jme/.venv/Lib/site-packages/jme_p0_gate_dev.pth` 内容 = `D:/JarvisAI/jme/p0_gate_dist` |
| dist-info | `jme_p0_gate-1.0.0.dist-info/` 存在，含 `METADATA`(161 B) 与 `entry_points.txt`(44 B) |
| `pip show -f jme-p0-gate` | 输出 `Files:` 后为 `Cannot locate RECORD or installed-files.txt`，EXIT 仍为 0 —— **editable / 无 RECORD 安装的正常表现**，不是安装失败 |

**未安装、卸载或升级任何 Python / npm 依赖**（任务书第二节第 7 条）。

---

## 6. 门禁安装及配置核验结果（JMR-00-D）【已核实，只读】

六个指定文件全部只读检查，**未运行测试、未修改任何门禁**。

### 6.1 `jme/pytest.ini`（全文 13 行）

| 项 | 值 | 位置 |
|---|---|---|
| `testpaths` | `tests` | `:2` |
| `python_files / classes / functions` | `test_*.py` / `Test*` / `test_*` | `:3-5` |
| `pythonpath` | `.` | `:6` |
| `addopts` | `-q` | `:11` |
| **`required_plugins`** | **`jme-p0-gate`** | **`:12`** |
| 头注 | `:7-10` 说明门禁为**已安装的 pytest11 分发包**（`jme-p0-gate -> jme_p0_gate.plugin`），entry-point 插件不受 `--noconftest` / `PYTEST_ADDOPTS` / `-o addopts=` 影响；缺包时 pytest 拒绝启动 | `:7-10` |

### 6.2 `jme/tests/conftest.py`（门禁常量与对账）

| 项 | 值 | 位置 |
|---|---|---|
| **27 项安全门禁常量** | `_P0_SAFETY_CASE_COUNT = 27` | `:80` |
| 19 个 critical 用例名 | `_P0_CRITICAL_SAFETY_TESTS = frozenset(` | `:85` |
| **40 项修复门禁常量** | `_P0_REMEDIATION_CASE_COUNT = 40` | `:116` |
| 无条件强制 | `def p0_gate_is_forced(config) -> bool` | `:1003` |
| 收集期对账 | `def pytest_collection_modifyitems(session, config, items)` | `:1099`；`:1128-1130` 传入 `required=_P0_SAFETY_CASE_COUNT` / `critical=...` / `remediation_required=_P0_REMEDIATION_CASE_COUNT`；`:1140-1141` 记录 `collected` / `remediation_collected`；`:1150-1153` 输出 `forced / collected / critical / remediation` |
| 执行期对账 | `def pytest_sessionfinish(session, exitstatus)` | `:1211`；`:1234` `expected = state["collected"] + state["remediation_collected"]`；`:1241` 输出 `collected=... executed=... passed=...` |

### 6.3 `jme/p0_gate_core.py`（全文 88 行，决策核心）

| 项 | 值 | 位置 |
|---|---|---|
| **27 / 40 同源常量** | `SAFETY_CASE_COUNT = 27` / `REMEDIATION_CASE_COUNT = 40` | `:24-25` |
| 标记 | `SAFETY_MARKER = "test_startup_safety.py"` / `REMEDIATION_MARKER = "test_p0_remediation_"` | `:27-28` |
| 纯函数 fail-closed | `p0_gate_decide(nodeids, collect_only, filters)`，无 I/O、无 pytest 依赖；`safety < 27` 或 `remediation < 40` 即判不通过 | `:58-87` |
| 强制位 | `forced=True`（注释：任何条件式强制都可被绕过） | `:79` |
| 输出格式 | `forced / safety / remediation / total / filters / collect_only / ok` | `:42-51` |
| 自述 | `:16-17`「数字下限与 conftest 相同，不放松、不删除、不重计任何测试」 | `:16-17` |

### 6.4 `jme/p0_gate_plugin.py`（独立插件三 hook）

| hook | 位置 | 行为 |
|---|---|---|
| `pytest_collection_modifyitems` | `:69` | `:74` 调 `p0_gate_decide`，`:80` 记录 `collected = decision.collected_total` |
| `pytest_runtest_logreport` | `:87` | `:90-91` 统计 setup skip；`:95` 累计 `executed`；`:100-101` 统计 skip |
| `pytest_sessionfinish` | `:104` | `:108-110` 取 `collected/executed/skipped`；`:112-114` 输出 RESULT 行；**`:118-121` 全量运行必须执行每个收集到的用例且无 skip，否则 `session.exitstatus = 2`** |

### 6.5 `jme/p0_gate_dist/pyproject.toml`（全文 16 行）

| 项 | 值 | 位置 |
|---|---|---|
| 包名 / 版本 | `jme-p0-gate` / `1.0.0` | `:6-7` |
| `requires-python` | `>=3.10` | `:9` |
| **pytest11 插件入口** | `[project.entry-points.pytest11]` → `jme_p0_gate = "jme_p0_gate.plugin"` | `:11-12` |
| 包 | `packages = ["jme_p0_gate"]` | `:14-15` |

**分发包安装态实际证据（本轮取得，回应 JMR-R-04）**：`pip show jme-p0-gate` EXIT=0 + `jme_p0_gate-1.0.0.dist-info/` 存在 + `jme_p0_gate_dev.pth` 指向 `D:/JarvisAI/jme/p0_gate_dist` + `importlib.metadata` 查到 pytest11 entry point `[('jme_p0_gate', 'jme_p0_gate.plugin')]`。**四重证据一致，安装态已核实**。未自行安装（任务书第三节 C 项）。

### 6.6 `jme/scripts/run_tests.py`（全文 86 行，统一入口）

| 项 | 值 | 位置 |
|---|---|---|
| `FORBIDDEN_EXACT` | `{"--noconftest", "--confcutdir"}` | `:27` |
| `FORBIDDEN_PREFIXES` | `("-o", "-oaddopts", "--override-ini")` | `:28` |
| 覆盖检测 | `_find_forbidden_override(argv)` 同时覆盖 `-o addopts=...`（两参）、`-oaddopts=...`（单参）、`--override-ini=...` | `:31-43` |
| 拒绝路径 | 命中覆盖返回 `2`；命中 `--noconftest` / `--confcutdir` / `--confcutdir=*` 返回 `2` | `:46-57` |
| 每次新 basetemp | `jarvisai-pytest-{pid}-{time}`，规避 pytest `rm_rf()` 触发宿主批量删除守卫 | `:59-68` |
| 不注入 `-p` | 注释明确「由已安装的 pytest11 entry point 加载，无需 `-p` 或 `PYTEST_PLUGINS`」 | `:69-71` |
| 命令组装 | `sys.executable -m pytest --basetemp=... <argv>`，`cwd` 为 `jme/`，返回真实 pytest 退出码 | `:72-81` |
| 纪律声明 | 「不删除测试、不放宽断言、不改任何测试计数」 | `:14` |

### 6.7 本轮新发现：注释与实现不一致（登记，不修改）

| # | 位置 | 注释表述 | 实际实现 | 判定 |
|---|---|---|---|---|
| N-01 | `p0_gate_core.py:13-14` | 「loads the HOOKS through an independently registered pytest plugin (`p0_gate_plugin.py` via `-p` in pytest.ini)」 | `pytest.ini` **无 `-p`**，靠 `required_plugins = jme-p0-gate` + pytest11 entry point | 注释过时；**非 P0**，不影响门禁生效（entry point 证据已核实）；登记待后续修订 |
| N-02 | `run_tests.py:10` | 「keeps the plugin explicitly loaded even when addopts is overridden」 | `:69-71` 明确不注入 `-p`，依赖 entry point | 注释与实现措辞不一致；**非 P0**；登记待后续修订 |

> 按任务书第二节第 3、4 条，本轮**未修改** `run_tests.py` / `p0_gate_core.py` / `pytest.ini` / `conftest.py` 任何一个字符。N-01 / N-02 仅登记，须经负责人批准后单独批次处理。

---

## 7. JMR 文件核验结果（JMR-00-E）【已核实】

### 7.1 目录

| 目录 | 类型 | 最后修改时间（+0800） |
|---|---|---|
| `jme/app/jmr` | directory | 2026-11-12 23:43:37.702337300 |
| `jme/tests` | directory | 2026-11-12 23:52:03.933425500 |

### 7.2 8 个核心文件（全部存在、非空）

| # | 文件 | 大小 | 行数 | 最后修改时间（+0800） |
|---|---|---|---|---|
| 1 | `jme/app/jmr/__init__.py` | 2,176 B | 89 | 2026-11-13 00:00:45.628330200 |
| 2 | `jme/app/jmr/config.py` | 4,543 B | 124 | 2026-11-12 23:40:34.476122300 |
| 3 | `jme/app/jmr/errors.py` | 644 B | 22 | 2026-11-12 23:40:40.605623700 |
| 4 | `jme/app/jmr/records.py` | 3,331 B | 94 | 2026-11-12 23:40:50.315362900 |
| 5 | `jme/app/jmr/detectors.py` | 14,009 B | 390 | 2026-11-13 00:00:05.605551000 |
| 6 | `jme/app/jmr/provenance.py` | 3,922 B | 109 | 2026-11-13 00:00:21.833175500 |
| 7 | `jme/app/jmr/store.py` | 8,226 B | 220 | 2026-11-12 23:41:59.481679200 |
| 8 | `jme/app/jmr/service.py` | 25,577 B | 670 | 2026-11-13 00:00:36.260654600 |

合计 **1,718 行**。

### 7.3 3 个测试文件（全部存在、非空）

| # | 文件 | 大小 | 行数 | 最后修改时间（+0800） |
|---|---|---|---|---|
| 1 | `jme/tests/test_jmr_detectors.py` | 17,179 B | 469 | 2026-11-12 23:52:44.949341300 |
| 2 | `jme/tests/test_jmr_service.py` | 18,617 B | 475 | 2026-11-12 23:52:49.660213900 |
| 3 | `jme/tests/test_jmr_security.py` | 23,750 B | 609 | 2026-11-12 23:52:58.057059800 |

合计 **1,553 行**；11 个文件共 **3,271 行**。

### 7.4 静态越权写扫描（只读 grep，补充证据）

| 扫描 | 结果 |
|---|---|
| `INSERT INTO / UPDATE / DELETE FROM (memory_records\|memory_candidates)` in `jme/app/jmr/` | **`NO_DIRECT_AUTHORITATIVE_WRITES`**（零命中） |
| `sqlite3.connect` in `jme/app/jmr/` | **`NO_RAW_SQLITE_CONNECT`**（零命中） |

> **明确不构成验收**：按任务书第三节 E 项「不能仅凭文件存在就认定功能已经通过验收」，以上仅为静态事实。JMR 是否通过独立验收，须由 JMR-01 在隔离库动态验证（§14）。

---

## 8. Router / Container 状态（JMR-00-E）【已核实】

| 检查对象 | 命令 / 工具 | 结果 |
|---|---|---|
| `jme/app/main.py` | Grep `jmr\|JMR\|jmr_router\|jmr_service`（不区分大小写） | **No matches found** |
| `jme/app/container.py` | 同上 | **No matches found** |
| `jme/app/api/routes/__init__.py` | `grep -n -i "jmr"` | **`NO_JMR_ROUTER_EXPORT`** |
| `jme/app/main.py` 全文（前序一手 Read） | `:14-24` 导入 9 个 router、`include_router` 调用 | 无 `jmr_router` 注册 |

**结论**：JMR 目前是**进程内 Python 库**，无 HTTP 路由、无 router 导出、无 Container 装配。与整合报告 Part III 的 F-3 / G-02 一致：JMR 只能经 `build_jmr_service(manager=...)` 或测试调用，客户端无法真实访问。

对应设计边界：`AP-01`（是否新增 `/api/v1/jmr/*`）仍为**待批准**，本轮零改动。

---

## 9. 风险与审批事项（JMR-00-F）【原样保留，一条未删、未弱化】

本轮以 `JarvisAI-2.0-P2-JMR-Consolidated-Report.md` 为核对基准，Grep 该报告中风险 / 审批编号共命中 **183 行**，确认以下条目**全部在位**。本轮**不修改任何风险状态、不批准任何架构事项**。

### 9.1 P0 / 验收口径

| 编号 | 状态（原样） | 出处 |
|---|---|---|
| **RK-01** | `--noconftest` 使 conftest 全套防线失效（`EXIT=0 / GATE_LINES=0 / 382 collected`）；F-14 #10 冻结「禁止宣称已修复」；P0-03A 口径「未修复，P0 阻塞，最终验收不通过」 | 整合报告 §0.4；`Authority-Spec.md:210,219`；`JARVISAI_MASTER_STATUS.md:70` |
| RK-13/14/15/21/23 | `PYTEST_ADDOPTS` 检测死代码 / `--collect-only` 不对账 / 关键用例同名空壳 / 门禁常量无外部锚点 / conftest 缺席无独立告警 | 整合报告 Part III §11.1 |
| P0-03A 24 条 | 共 24 条，P0 仅 RK-01，RK-24 为唯一「已修复」（纯注释） | 整合报告 Part III §11.1 |

> **并列事实（不擅自统一）**：`JARVISAI_MASTER_STATUS.md:136,191` 与第三轮独立复核记载运行时门禁已由 `p0_gate_dist` + `required_plugins` + wrapper 闭合（`GATE_LINES=2`、削减 `EXIT=2`）；本轮 §5/§6 又实测确认分发包已安装。**重裁权归项目负责人**，本轮不关闭、不重裁、不宣称已修复。

### 9.2 CONDITIONAL 限制 / 生产部署硬前置

| 编号 | 状态（原样） |
|---|---|
| **RK-P1-G** | 进程内任意 Python 代码隔离不足，单进程架构不可闭合；方案 A **已接受的 CONDITIONAL 限制**；禁止加载不可信第三方 Python；`assert_read_only()==True` **不得当隔离证据** |
| **独立只读查询进程** | **未实现，生产部署硬前置**（独立进程 + IPC 授权 + OS 只读句柄 + 异常处理 + 逃逸测试 + 独立复核 + 负责人验收）；不影响 P2 开发 |
| **RK-P1-H** | `assert_read_only()` 自证式断言，经 `/api/v1/p1/status` 等暴露 `read_only: True`；P1，待批准后改字段名 / 加 `boundary` / 修注释 |
| **RK-P1-I / J / K** | maintenance 窗口 DDL 放行 / `REINDEX` 判据失效 + `SQLITE_DROP_TRIGGER` 13≠16 / DDL 集合缺 VIEW·ANALYZE·VTABLE；均 P2，待批准单独批次 |
| **P2-4** | grant 消费 TOCTOU（两线程 verify 同一 ISSUED 均 True） |

### 9.3 主台账 §8.2 既有 10 条

进程内隔离不足 / 独立查询进程未完成 / grant TOCTOU / TaskRegistry 与治理链路不完整 / 审计可伪造及完整性 / 成本账本非原子 / PII 双授权与 `AUTH_PASSED`（保持 fail-closed）/ 密钥轮换与多进程一致性 / 规格中不准确的完整覆盖表述 / 数据库迁移 R-17·R-18。**全部原样保留**。

### 9.4 本轮前序新增 JMR-R-01 ~ JMR-R-07

| ID | 内容 | 本轮相关证据 |
|---|---|---|
| JMR-R-01 | 权威规格 §5 / U-03 标 JMR「未实现」与源码不同步 | 【历史记录】整合报告 Part III F-1；本轮 §7 复核 8+3 文件确实存在，状态不变 |
| JMR-R-02 | 缺 JMR 独立验收 Agent 结论 | 【历史记录】保持；JMR-01 待启动 |
| JMR-R-03 | 「唯一写入门面」表述与两条并行链路不一致 | 【历史记录】保持 |
| **JMR-R-04** | `p0_gate_dist` 安装态无静态证据 | **本轮取得动态实测证据**（§5、§6.5）：已安装 1.0.0。**按任务书不自行关闭 / 不自行更新状态**，是否调整须负责人裁定 |
| JMR-R-05 | 测试计数 403/451/456/67 无源码锚点 | 【历史记录】保持；本轮未跑测试，未产生新计数 |
| JMR-R-06 | 派生表追溯无 FK / 无过期 / 无并发显式处理 | 【历史记录】保持 |
| JMR-R-07 | `p1_tasks` 默认不安装、治理开关默认关闭 | 【历史记录】保持；本轮未连接数据库、未启用开关，未验证安装态 |

### 9.5 其它未完成编号（原样保留）

| 类别 | 编号 |
|---|---|
| 主台账未完成项 | U-01（治理默认关闭）、U-02（SENSITIVE_PII / AUTH_PASSED）、U-03（JKG 三表 / JPA 建议卡片与路由；**JMR 部分已实现**）、U-05（密钥轮换演练）、U-P1-03（生产启用需裁定） |
| 迁移待裁定 | **R-17 / R-18**（既成 v6 迁移三选一裁定：追认 / 回滚 / 保留），保持未裁定 |
| 安全小修 | RK-P1-C（密钥文件落盘）、RK-P1-D（写入放大性能未测）、RK-P1-E（单一服务主体）、RK-P1-F（R-17/R-18 未裁定） |
| iOS 工具链 | RK-P6-ENV（Windows 无 Xcode / 无 `ios/` 工程），本轮未做真机验证 |
| 规格冲突 | C-01 ~ C-12（只登记不改） |

### 9.6 AP-01 ~ AP-17（全部保持「待批准」，零裁定）

| 分组 | 编号 | 保守路径（未批准时） |
|---|---|---|
| 接口 / 集成 | **AP-01** 新增 `/api/v1/jmr/*`；AP-06 审核链是否改 `LifecycleService`；AP-14 `p1_tasks` 安装与治理开关默认部署策略 | 只交付 Python 模块；新增独立 `JMRReviewBridge`；测试 fixture 显式安装、生产不启用 |
| 调度 / 能力 | AP-02 定时·条件触发与优先级；AP-03 JKG 四谓词候选；AP-04 经验提炼是否扩 `RULES`；AP-09 在线 LLM；AP-17 `JMRConfig` 追加字段 | 只手动触发；只保留 `group_related()`；用 `summary_type="EXPERIENCE"`；保持全离线；追加字段带默认值不改 10 字段语义 |
| 数据 / 安全 | AP-05 派生表加单列 / FK；AP-07 P1 核心安全模块小修；AP-12 `memory_candidates` 落点冲突；AP-13 R-17/R-18 + 生产治理启用；AP-16 CI 固化 | 零 DDL；P1 核心模块零改动；以 F-14 #2 冻结条款优先；保持未裁定 / 开关关闭；不新增 CI |
| 口径 / 规格 | AP-08 日/月维度与非零上限；AP-10 规格状态标注；**AP-11 RK-01 重裁**；AP-15 测试计数口径 | 编排层保守实现、配置不写入；只登记不改；不关闭不重裁；以实跑输出为唯一口径 |

**本轮新增待裁定项（不编号、不擅自升级为风险）**：JMR-R-04 状态是否由「无证据」调整为「已验证」；N-01 / N-02 两处过时注释是否修订。

### 9.7 P0 判定

**本轮未发现新的可利用 P0**，故不触发任务书第二节第 12 条「立即停止并提交证据」。理由：本轮为纯只读核验，未执行任何会暴露运行时缺陷的动态操作；发现的两处 N-01/N-02 均为注释与实现措辞不一致，且门禁生效路径已由 §5/§6 四重证据核实，不构成可利用缺陷。

---

## 10. 未完成事项 / 未验证 / 无法确认

### 10.1 【未验证】本轮禁止或未执行

| 项 | 原因 | 归属 |
|---|---|---|
| pytest 全量回归 / `--collect-only` / 门禁计数实测 | 任务书第五节禁止提前执行 JMR-01 | JMR-01 |
| `456 passed`、`27/27`、`40/40`、`403/451` 数字复现 | 同上；本轮所有此类数字均标【历史记录】 | JMR-01 |
| JMR 核心库 14 条验收标准动态验证、`content_digest()` 前后比对 | 同上 | JMR-01 |
| 独立验收 Agent 裁定 | 同上 | JMR-01 |
| HTTP / 调度 / 审核桥接 / JKG / JPA / iOS 页面开发 | 任务书第五节明令禁止 | 后续阶段 |
| 数据库迁移、`install_p1_schema`、生产库连接 | 任务书第二节第 4、5 条 | 需批准 |
| 生产治理开关启用、凭证读取 | 任务书第二节第 6 条 | 需批准 |
| 依赖安装 / 卸载 / 升级 | 任务书第二节第 7 条 | — |

### 10.2 【无法确认】证据不足以定论

| 项 | 说明 |
|---|---|
| `jme/app/jmr/` 在治理激活态下的真实行为 | 本轮只做静态 grep（§7.4），未运行；须 JMR-01 隔离库动态验证 |
| `p1_tasks` / `p1_task_events` 在当前运行库中的安装状态 | 本轮**未连接任何数据库**，未执行 SQL；JMR-R-07 保持原状 |
| `pip show -f` 无 RECORD 是否影响 CI 部署重现 | 已取得 editable install 的 `.pth` / dist-info / entry point 证据，但跨环境可重现性未验证；AP-16 范围 |
| 生产库 v6 三件套哈希 / 35 条原始记忆摘要 | 生产环境，禁止连接；维持历史证据 |
| 独立只读查询进程 / IPC 授权 / OS 只读句柄 | 未实现（生产部署硬前置，P1 后续项） |
| iOS 真机表现 | Windows 无 Xcode / 无 `ios/` 工程，本轮未验证、未伪造 |
| N-01 / N-02 是否需修订 | 待负责人裁定 |

---

## 11. 命令原始输出及退出码

> 以下为本轮真实执行的输出。**§11.1 中 `git status --short` 部分为经 `cut` / `wc` / `head` 处理的摘要**（原始 234 行未逐行转录，可复现），其余均为原始输出逐字转录。`EXIT=` 为该条命令退出码。

### 11.1 Git 基线（`cd D:\JarvisAI`）

```
### CMD: git rev-parse HEAD
bd3361b987d9865f853fc61dfc10a0819d757499
EXIT=0
### CMD: git branch --show-current
main
EXIT=0
### CMD: git log -1 --oneline
bd3361b feat(JME-5): memory reflection and lifecycle management
EXIT=0
### CMD: git status --short (classified count)
     51  M
    181 ??
      2 D
PIPE_EXIT=0
### CMD: git status --short (total lines)
234
### CMD: git status --short (first 40 lines)
 M .gitignore
D  JarvisAI.zip
 M app/(tabs)/settings.tsx
 M app/models/index.tsx
 M jme/.gitignore
 M jme/app/api/routes/__init__.py
 M jme/app/api/routes/extraction.py
 M jme/app/config.py
 M jme/app/container.py
 M jme/app/core/sensitive.py
 M jme/app/database/connection.py
 M jme/app/database/migrations.py
 M jme/app/database/models.py
 M jme/app/database/search_index.py
 M jme/app/init_db.py
 M jme/app/main.py
 M jme/app/repositories/memory_repository.py
 M jme/app/schemas/extraction.py
 M jme/app/schemas/memory.py
 M jme/app/services/extraction/engine.py
 M jme/app/services/extraction/local.py
 M jme/app/services/initial_import.py
 M jme/app/services/memory_service.py
 M jme/app/services/migration_service.py
D  jme/data/jme-server.err
 M jme/pytest.ini
 M jme/scripts/export_memories.py
 M jme/scripts/import_initial_memories.py
 M jme/scripts/start.ps1
 M jme/scripts/start_lan_test.ps1
 M jme/scripts/stop.ps1
 M jme/scripts/stop_lan_test.ps1
 M jme/tests/conftest.py
 M jme/tests/test_extraction.py
 M jme/tests/test_extraction_api.py
 M scripts/check-secrets.mjs
 M src/components/chat/ChatHeader.tsx
 M src/components/chat/ChatList.tsx
 M src/components/chat/MessageBubble.tsx
 M src/components/chat/WelcomeState.tsx
### CMD: report target exists?
ls: cannot access 'deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md': No such file or directory
NOT_FOUND
```

> 注：`git status --short` 分类统计中的 `51  M` 表示前两字符为 ` M`（未暂存修改），`2 D ` 表示 `D `（已暂存删除）。完整 234 行可 `cd D:\JarvisAI && git status --short` 复现。报告目标文件在核验时不存在，随后由本任务创建。

### 11.2 规划文档 stat（`cd D:\JarvisAI`）

```
### 规划交付物 stat
docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md | 61920 bytes | 2026-11-13 09:12:08.465101000 +0800
docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md | 59373 bytes | 2026-11-13 09:17:37.521085000 +0800
deliverables/reports/JarvisAI-2.0-P2-JMR-Current-State-Review.md | 61964 bytes | 2026-11-13 09:06:23.367843700 +0800
deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md | 25467 bytes | 2026-11-13 09:20:08.367658000 +0800
EXIT=0
### 历史 v1.2 冻结基线 + 唯一整合报告 stat
deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md | 60324 bytes | 2026-11-12 23:47:01.930865300 +0800
deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md | 222938 bytes | 2026-11-13 09:26:25.098934400 +0800
EXIT=0
### 行数
   583 docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md
   466 docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md
   563 deliverables/reports/JarvisAI-2.0-P2-JMR-Current-State-Review.md
   319 deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md
  2103 deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md
  4034 total
```

### 11.3 Python 环境（`cd D:\JarvisAI\jme`）

```
### CMD: .venv/Scripts/python.exe --version
Python 3.13.14
EXIT=0
### CMD: .venv/Scripts/python.exe -m pytest --version
pytest 9.2.0
EXIT=0
### CMD: .venv/Scripts/python.exe -m pip show pytest
Name: pytest
Version: 9.2.0
Summary: pytest: simple powerful testing with Python
Home-page: https://docs.pytest.org/en/latest/
Author: Brianna Laugher, Bruno Oliveira, Floris Bruynooghe, Freya Bruhin, Holger Krekel, Others (See AUTHORS), Ronny Pfannschmidt
Author-email:
License-Expression: MIT
Location: D:\JarvisAI\jme\.venv\Lib\site-packages
Requires: colorama, iniconfig, packaging, pluggy, pygments
Required-by:
EXIT=0
### CMD: .venv/Scripts/python.exe -m pip show jme-p0-gate
Name: jme-p0-gate
Version: 1.0.0
Summary: Independent P0-03A test gate for JarvisAI JME (offline editable install)
Home-page:
Author:
Author-email:
License:
Location: D:\JarvisAI\jme\.venv\Lib\site-packages
Requires:
Required-by:
EXIT=0
```

### 11.4 JMR 文件 stat（`cd D:\JarvisAI`）

```
### jme/app/jmr/ 文件清单
jme/app/jmr/__init__.py | 2176 bytes | 2026-11-13 00:00:45.628330200 +0800
jme/app/jmr/config.py | 4543 bytes | 2026-11-12 23:40:34.476122300 +0800
jme/app/jmr/detectors.py | 14009 bytes | 2026-11-13 00:00:05.605551000 +0800
jme/app/jmr/errors.py | 644 bytes | 2026-11-12 23:40:40.605623700 +0800
jme/app/jmr/provenance.py | 3922 bytes | 2026-11-13 00:00:21.833175500 +0800
jme/app/jmr/records.py | 3331 bytes | 2026-11-12 23:40:50.315362900 +0800
jme/app/jmr/service.py | 25577 bytes | 2026-11-13 00:00:36.260654600 +0800
jme/app/jmr/store.py | 8226 bytes | 2026-11-12 23:41:59.481679200 +0800
EXIT=0
### JMR 测试文件清单
jme/tests/test_jmr_detectors.py | 17179 bytes | 2026-11-12 23:52:44.949341300 +0800
jme/tests/test_jmr_security.py | 23750 bytes | 2026-11-12 23:52:58.057059800 +0800
jme/tests/test_jmr_service.py | 18617 bytes | 2026-11-12 23:52:49.660213900 +0800
EXIT=0
### 行数
    89 jme/app/jmr/__init__.py
   124 jme/app/jmr/config.py
   390 jme/app/jmr/detectors.py
    22 jme/app/jmr/errors.py
   109 jme/app/jmr/provenance.py
    94 jme/app/jmr/records.py
   670 jme/app/jmr/service.py
   220 jme/app/jmr/store.py
   469 jme/tests/test_jmr_detectors.py
   609 jme/tests/test_jmr_security.py
   475 jme/tests/test_jmr_service.py
  3271 total
```

### 11.5 插件入口 / 装配 / 静态扫描（`cd D:\JarvisAI\jme` 与 `D:\JarvisAI`）

```
### CMD: pytest11 entry points (importlib.metadata, read-only)
[('jme_p0_gate', 'jme_p0_gate.plugin')]
EXIT=0
### CMD: pip show -f jme-p0-gate (files)
Name: jme-p0-gate
Version: 1.0.0
Summary: Independent P0-03A test gate for JarvisAI JME (offline editable install)
...
Files:
Cannot locate RECORD or installed-files.txt
EXIT=0
### CMD: grep jmr in routes/__init__.py
NO_JMR_ROUTER_EXPORT
### CMD: grep jmr in container.py
NO_JMR_CONTAINER_WIRING
### CMD: grep jmr in main.py
NO_JMR_IN_MAIN
### CMD: installed egg-link/dist-info
.venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info
.venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info
.venv/Lib/site-packages/jme_p0_gate_dev.pth
.venv/Lib/site-packages/jme_p0_gate_dev.pth

### 目录 stat
directory | jme/app/jmr | 2026-11-12 23:43:37.702337300 +0800
directory | jme/tests | 2026-11-12 23:52:03.933425500 +0800
EXIT=0
### .pth 内容（editable install 指向）
D:/JarvisAI/jme/p0_gate_dist
EXIT=0
### dist-info 顶层文件
-rw-r--r-- 1 Administrator 197121 161 Nov 12 21:56 METADATA
-rw-r--r-- 1 Administrator 197121  44 Nov 12 21:56 entry_points.txt
### CMD: 静态扫描 jmr 是否写权威表（只读 grep）
NO_DIRECT_AUTHORITATIVE_WRITES
### CMD: 静态扫描 jmr 是否直连 sqlite3
NO_RAW_SQLITE_CONNECT
```

> `pip show -f` 段落中的 `...` 为省略重复元信息（Name/Version/Summary/Home-page/Author/License/Location/Requires/Required-by 与 §11.3 逐字相同），非删减关键输出；`Files:` 与 `Cannot locate RECORD or installed-files.txt` 为原文。`dist-info` 段落省略了 `total 22` 与 `.` / `..` 两行目录项。`ls -d` 输出中重复两行是 glob 同时匹配 `*p0_gate*` 与 `*jme*` 的结果，原样保留。

### 11.6 只读门禁文件检索（Grep / Read，无退出码概念）

关键命中已在 §6 逐条列出：`pytest.ini:11,12`、`p0_gate_core.py:24,25,58-87`、`conftest.py:80,85,116,1003,1099,1211,1234`、`p0_gate_plugin.py:69,87,104,118-121`、`pyproject.toml:11-12`、`run_tests.py:27,28,31-43,46-57,59-81`。

### 11.7 可复现命令清单（本轮**已执行**的只读命令）

```bash
cd D:\JarvisAI
git rev-parse HEAD
git branch --show-current
git log -1 --oneline
git status --short
stat -c '%n | %s bytes | %y' docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md deliverables/reports/JarvisAI-2.0-P2-JMR-Current-State-Review.md deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md
stat -c '%n | %s bytes | %y' deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md
stat -c '%n | %s bytes | %y' jme/app/jmr/*.py jme/tests/test_jmr_*.py
stat -c '%F | %n | %y' jme/app/jmr jme/tests
wc -l docs/JarvisAI-2.0-P2-JMR-*.md deliverables/reports/JarvisAI-2.0-P2-JMR-*.md jme/app/jmr/*.py jme/tests/test_jmr_*.py
cat jme/.venv/Lib/site-packages/jme_p0_gate_dev.pth
ls -la jme/.venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info

cd D:\JarvisAI\jme
.venv/Scripts/python.exe --version
.venv/Scripts/python.exe -m pytest --version
.venv/Scripts/python.exe -m pip show pytest
.venv/Scripts/python.exe -m pip show jme-p0-gate
.venv/Scripts/python.exe -m pip show -f jme-p0-gate
.venv/Scripts/python.exe -c "import importlib.metadata as m; print([(e.name,e.value) for e in m.entry_points(group='pytest11') if 'jme' in e.name.lower() or 'p0' in e.name.lower()])"
grep -n -i "jmr" app/api/routes/__init__.py app/container.py app/main.py
grep -rn -E "INSERT INTO (memory_records|memory_candidates)|UPDATE (memory_records|memory_candidates)|DELETE FROM (memory_records|memory_candidates)" app/jmr/
grep -rn "sqlite3.connect" app/jmr/
```

---

## 12. 修改文件清单

| 类型 | 路径 | 说明 |
|---|---|---|
| **新增（本任务唯一交付物）** | `deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md` | 本文件，Markdown 报告 |
| **追加（系统工作记忆，非业务文件、非任务交付物）** | `.workbuddy/memory/2026-11-13.md` | 按系统约定追加当日工作日志，记录 JMR-00 执行结论 |
| 修改业务代码 | **无** | — |
| 修改测试 / 断言 / 门禁 / 配置 | **无** | `pytest.ini` / `conftest.py` / `p0_gate_core.py` / `p0_gate_plugin.py` / `pyproject.toml` / `run_tests.py` 全部只读 |
| 修改 Authority-Spec / P1 冻结基线 / 规划报告 | **无** | 4 份规划文档、整合报告、历史 v1.2 冻结版 mtime 均未变化 |
| 数据库 / 迁移 / 凭证 / 生产配置 | **无** | 零连接、零 SQL、零迁移 |
| 依赖安装 / 卸载 / 升级 | **无** | 只做 `pip show` 只读查询 |
| Git 工作区写操作 | **无** | 无 add / commit / checkout / reset / stash / clean |

---

## 13. 是否发生任何非预期变更

**否。**

逐条对照任务书第二节执行原则：

| # | 原则 | 状态 |
|---|---|---|
| 1 | 只允许读取、检查、核对和生成本任务报告 | ✅ 遵守（另追加系统工作记忆日志，已在 §12 披露） |
| 2 | 禁止修改业务代码 | ✅ 未改 |
| 3 | 禁止修改测试、断言、门禁及配置 | ✅ 未改（N-01/N-02 仅登记） |
| 4 | 禁止执行数据库迁移 | ✅ 未执行 |
| 5 | 禁止连接或操作生产数据库 | ✅ 未连接 |
| 6 | 禁止读取、导出或修改生产凭证 | ✅ 未触碰 |
| 7 | 禁止安装、卸载或升级依赖 | ✅ 仅 `pip show` 查询 |
| 8 | 禁止清理、重置、覆盖 Git 工作区 | ✅ 234 项改动原样保留 |
| 9 | 禁止擅自修改 Authority-Spec | ✅ 未改 |
| 10 | 禁止关闭或弱化已登记风险 | ✅ 全部原样保留；JMR-R-04 只补证据、不改状态 |
| 11 | 禁止自行宣布 JMR 核心验收通过 | ✅ 未宣布；§7.4 明确静态证据不构成验收 |
| 12 | 发现新可利用 P0 立即停止并提交证据 | ✅ 未发现新 P0（§9.7） |

任务书第五节禁止提前执行的 10 项（JMR-01 全量独立验收、pytest 全量回归、JMR HTTP / 调度 / 审核桥接开发、JKG、JPA、iOS 页面、迁移、生产治理开关启用）**全部未执行**。

**完成标准逐条对照（任务书第四节）**

| # | 完成标准 | 状态 | 位置 |
|---|---|---|---|
| 1 | Git 基线有明确记录 | ✅ | §3、§11.1 |
| 2 | 工作区状态有明确记录 | ✅ | §3（234 行 / 51 `M` / 181 `??` / 2 `D `） |
| 3 | 四份规划交付物得到核验 | ✅ | §4、§11.2 |
| 4 | Python 环境信息有实际命令输出 | ✅ | §5、§11.3 |
| 5 | `jme-p0-gate` 安装状态明确核实 | ✅ **已安装 1.0.0** | §5、§6.5、§11.3、§11.5 |
| 6 | 双层门禁配置只读核验 | ✅ | §6.1~§6.6 |
| 7 | JMR 8 核心 + 3 测试文件核验 | ✅ | §7.2、§7.3 |
| 8 | Router / Container 集成状态核验 | ✅ 三处零匹配 | §8 |
| 9 | 未决风险及 AP 审批事项完整保留 | ✅ Grep 183 行命中 | §9 |
| 10 | 生成完整 Markdown 报告 | ✅ | 本文件 |

报告 14 项必需内容（任务书第六节）全部覆盖：§1 目标、§2 环境、§3 Git、§4 规划文件、§5 Python、§6 门禁、§7 JMR 文件、§8 Router/Container、§9 风险审批、§10 未完成、§11 原始输出与退出码、§12 修改清单、§13 非预期变更、§14 交接建议。四类证据分类（已核实 / 历史 / 未验证 / 无法确认）全文标注。

---

## 14. JMR-01 交接建议

### 14.1 基线快照（交给 JMR-01 的确定值）

| 项 | 值 |
|---|---|
| Git HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499`（`main`，`bd3361b feat(JME-5)`） |
| 工作区 | 234 项既有改动，**全部保留**；JMR-01 开始前应重新 `git status --short` 核对，不得清理 |
| Python / pytest | 3.13.14 / 9.2.0 |
| 门禁分发包 | **`jme-p0-gate 1.0.0` 已安装**（editable → `jme/p0_gate_dist`），pytest11 entry point 已注册 → **JMR-01 无需再执行安装**，但仍须在报告中复核 `pip show` 与 `--trace-config` |
| 门禁配置 | `required_plugins = jme-p0-gate`；27 / 40 双常量；conftest 收集期 + 插件执行期双层对账；`run_tests.py` 拒绝 `--noconftest` / `--confcutdir` / `-o addopts=` |
| JMR 代码 | 8 文件 1,718 行 + 3 测试 1,553 行；无 router / 无 Container 装配 |
| 静态安全 | `jme/app/jmr/` 零直接写权威表、零 `sqlite3.connect`（静态，不等于验收） |

### 14.2 建议 JMR-01 的动作（须经项目负责人及 ChatGPT 审查批准后启动）

1. **唯一入口**：`cd D:\JarvisAI\jme && .venv/Scripts/python.exe scripts/run_tests.py`，**不叠加** `--noconftest` / `-o addopts=` / `-q`；记录 `passed/failed/skipped/EXIT`、conftest `27/27 + 40/40`、插件 `collected=executed`、`0 skipped`。
2. **隔离库动态验证**：复现历史设计 §12 十四条验收标准与 §21 第三轮实算（`{'MERGE':1,'CONFLICT':1,'STATUS_CHANGE':1,'SUMMARY':1}`、`DIGEST_UNCHANGED=True`、`RUN2 skipped=4`、`REBUILD pending=4`、`AUDIT_ROWS=11`、`TASK_STATUS=SUCCEEDED`）；`memory_records` 全列摘要用独立新连接 `ReadOnlyProjection.content_digest()`。
3. **teardown 纪律**：治理激活态须 `yield + try/finally: deactivate_governance()`（`deactivate` 不还原 `previous` 是已登记缺陷，异常会污染 `_ACTIVE` 并触发插件 skip 对账失败）。
4. **独立 Agent**：由与主开发 Agent 分离的**独立只读验收 Agent** 出具明确裁定（通过 / 不通过 / CONDITIONAL），不得由开发 Agent 自验。
5. **P0 立即停止**：发现新可利用 P0 立即停止并提交证据，等待裁定。
6. **不得顺带执行**：HTTP 路由 / 调度 / 审核桥接 / JKG / JPA / iOS / 迁移 / 生产开关——全部属后续任务。

### 14.3 需一并提交负责人裁定的交接项

| 项 | 说明 |
|---|---|
| JMR-R-04 状态 | 本轮已取得安装证据，是否由「无证据」调整为「已验证」 |
| N-01 / N-02 | `p0_gate_core.py:13-14` / `run_tests.py:10` 过时注释是否修订（涉门禁文件，须单独批次批准） |
| AP-01 / AP-10 / AP-11 | 优先三项裁定（HTTP 路由、规格状态标注同步、RK-01 口径重裁） |
| RK-01 | 冻结条款与运行时事实并列，重裁权归负责人 |

---

## 15. 停止声明

**JMR-00 已完成并立即停止。**

- 未启动 JMR-01、未运行 pytest 全量回归、未宣布 JMR-00 以外的任何阶段验收通过；
- 未自行修改风险状态、未自行批准任何 AP 事项；
- 等待**项目负责人及 ChatGPT** 对本报告与 JMR-01 启动条件进行审查。

---

*本报告为只读基线固化成果。所有【已核实】结论均附本轮真实命令输出或源码行号；所有【历史记录】均注明来源且未复跑；所有【未验证】/【无法确认】项未被当作结论使用。*
