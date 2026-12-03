# JarvisAI 2.0 · P2 · JMR-01 核心库独立验收报告

| 项 | 值 |
|---|---|
| 任务编号 | `JMR-01` |
| 任务名称 | JMR 核心库独立验收与全量回归 |
| 工作目录 | `D:\JarvisAI` |
| 执行时间 | 2026-11-13 10:37–10:52 GMT+8 |
| 执行性质 | **阶段 A（测试环境安全预检）已完成；阶段 B（动态验收）未启动** |
| 上游基线报告 | `deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md` |
| 唯一整合报告 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` |
| 权威规格 | `docs/JarvisAI-2.0-Authority-Spec.md` |
| 唯一交付物 | 本文件（依项目约定：每个任务只交一份整合报告） |
| 最终结论 | **BLOCKED**（双重阻断：① 阶段 A = `CONDITIONAL`，按 A4 不得进入阶段 B；② B3 十四条标准原文不在任务书指定文件中，显式 BLOCKED 条件命中） |
| 阶段 A 结论 | `CONDITIONAL`（A1 ✅ / A2 ✅ 静态证据充分 / A3 ✅；限制：门禁语义缺口、需 venv、需生产库哈希比对、需动态确认插件加载） |
| 阶段 B 执行状态 | **未启动、未运行任何测试**（全量回归 / JMR 专项 / 隔离库动态验证一律未执行） |
| 最终状态 | **立即停止**；不进入 JMR-02 / JMR-03，不宣布 P2 阶段验收通过，等待项目负责人与 ChatGPT 审查 |

---

## 0. 结论摘要（唯一口径）

### 0.1 BLOCKED 的原因（双重阻断）

**阻断一（阶段 A 非 PASS）**：任务书 §四 A4 规定「只能给出 PASS / BLOCKED / CONDITIONAL……**如果不是 PASS，立即停止，不得进入阶段 B。**」本轮 A4 结论为 `CONDITIONAL`（§4.3），故阶段 B 不得启动。

**阻断二（B3 显式 BLOCKED 条件命中）**：任务书 §四 B3 规定「必须从权威设计文件及唯一整合报告中提取原文……逐项列出十四项标准及其原始依据……**如果无法找到完整十四项标准，立即标记为 BLOCKED，不得自行编造。**」

本轮实测：

| 检查对象 | 是否包含完整十四条标准表原文 | 实际内容 |
|---|---|---|
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md`（任务书指定） | ❌ **不含** | 只有索引与引用：「§12 十四条验收标准、§13 测试分层…作为 JMR 核心库的验收基线」；`A-1` 表仅引用「历史设计 §12 标准 5/6/7/14」；全文 `grep '验收标准 → 测试用例映射'` **零命中**（见 §4.2 原始输出） |
| `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（任务书指定） | ❌ **不含** | 同样只有「§12 十四条验收标准…【继承】作为 JMR 核心库的验收基线」的**引用**；全文 `grep '^## 12'` 零命中；`grep '标准 [1-9]\|标准 1[0-4]'` 仅命中**零散引用**（标准 2、3、5、7、11、14） |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（**任务书未列、未收录**） | ✅ **含完整原文** | §12 `验收标准 → 测试用例映射（任务书 4.4 十四条，v1.1 强判据）`，14 行标准表（`:367-385`） |

**判定**：十四条标准表原文**只存在于未收录的历史 v1.2 契约冻结版**，两个任务书指定文件中**均无完整原文**。任务书设定的 BLOCKED 条件**精确命中**。

**这不是「找不到标准」，而是「标准原文不在任务书指定的验收依据文件内」**。按任务书字面纪律，本轮**不得**用历史文件的 §12 自行补齐后继续验收——因为那属于**自行改写 / 替换验收依据**，且会绕过「必须从指定文件提取原文」的强约束。故标记 BLOCKED，交由负责人裁定。

### 0.2 六项独立结论分离（不互相替代）

| 结论项 | 本轮结果 | 说明 |
|---|---|---|
| **独立验收** | **BLOCKED** | 未启动阶段 B，无验收结论 |
| 功能通过 | **未判定** | 未运行 JMR 专项测试 |
| 安全通过 | **未判定** | 未做动态安全验证；静态证据见 §7 |
| 数据完整性通过 | **未判定** | 未取隔离库前后摘要 |
| 测试门禁通过 | **未判定** | 未运行测试；配置层证据见 §6 |
| 全量回归通过 | **未判定** | 未运行；历史 `456 passed` 仅作参考 |

### 0.3 阶段 A 各项结论与总判定

任务书 A4 只允许三种结论；本轮在**环境隔离（A2）与门禁安装（A3）**层面证据充分，A4 结论为 `CONDITIONAL`；**验收依据完整性**层面被 B3 强约束阻断。**最终独立验收结论取最严：`BLOCKED`。**

| 预检项 | 结论 | 关键证据 |
|---|---|---|
| A1 基线复核 | ✅ 通过 | HEAD `bd3361b…`、`main`、234 项既有改动（51 ` M` / 182 `??` / 2 `D `）；JMR 8 文件 + 3 测试 + 4 个门禁文件状态已记录；**HEAD 基线不含当前隔离机制**（§3.2） |
| A2 数据库隔离 | ✅ 通过（静态证据充分） | `tmp_path` 临时库 + `qdrant_path_override=":memory:"` + schema_factory 运行时拒绝生产库 + 无外部服务调用；**但真实运行库 `jme/data/jme.db` 就在工作区**（§3.3） |
| A3 门禁加载 | ✅ 通过 | `jme-p0-gate 1.0.0` 已安装、pytest11 entry point 已注册、插件模块可从 `p0_gate_dist/jme_p0_gate/plugin.py` 导入且三 hook 齐备；**非 venv Python 无此包**（§6.3） |
| A4 预检结论 | **CONDITIONAL**（按 A4 语义） | 隔离与运行条件有明确、可控的限制（门禁语义缺口、需 venv、需生产库哈希前后比对），仍须负责人批准（§4.3） |
| B3 前置检查 | **命中 BLOCKED 条件** | 十四条标准原文不在任务书指定文件中（§5） |

> **两层结论并存说明**：A4 是阶段 A 的预检结论，按任务书 A4 语义取 `CONDITIONAL`（限制明确可控、须批准）；B3 是阶段 B 的验收依据检查，其显式 BLOCKED 条件精确命中。二者不矛盾——**阶段 A 非 PASS 即不得进入阶段 B**，而即使进入阶段 B 也会立即触发 BLOCKED。最终独立验收结论取更严的 `BLOCKED`（§18）。

---

## 1. 任务目标

按《JMR-01 独立验收任务书》：由**独立验收 Agent** 执行，不得由 JMR 核心代码开发 Agent 自行出具结论。完成阶段 A 测试环境安全预检（A1–A4），仅当 A 为 `PASS` 才进入阶段 B 独立动态验收（B1–B7），最终给出 `PASS / FAIL / CONDITIONAL / BLOCKED` 之一，并区分功能、安全、数据完整性、测试门禁、全量回归、独立验收六类结论。

**本轮实际执行范围**：阶段 A 全部 + 阶段 B 的「验收标准原文提取」前置动作。阶段 B 的测试执行未启动（原因见 §0.1）。

---

## 2. 执行 Agent 身份与独立性说明

| 项 | 说明 |
|---|---|
| 执行主体 | **独立验收 Agent**（本会话内与 JMR 核心库开发 Agent 分离的执行上下文） |
| 是否由开发 Agent 自验 | **否**。本轮未读取任何开发 Agent 的私有过程产物作为验收依据；所有结论基于真实命令输出与源码行号 |
| 独立性边界 | 本轮仅执行只读核验；未修改任何代码、测试、门禁、配置、规格；未安装依赖；未连接数据库；未启动服务 |
| 模型 | WorkBuddy 当前会话模型（Tencent Hunyuan Hy）；未调用其它模型，不虚构模型调用 |
| 独立预检子代理 | 曾派发 `jmr01-preflight`（Explore / reasoning）执行只读预检；主 Agent 另独立复核并交叉验证全部关键证据；子代理未生成任何报告文件，其结论未作为唯一依据 |

> **如实说明**：本会话实际可用模型为 Tencent Hunyuan Hy；任务书未指定模型，故不声称使用 GPT-6 High 或其它模型。

---

## 3. JMR-00 基线复核（A1）【已核实】

四条命令在 `D:\JarvisAI` 执行，EXIT 全 0（原始输出见 §14.1）。

| 项 | 实测值 |
|---|---|
| 分支 | `main` |
| HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 最近提交 | `bd3361b feat(JME-5): memory reflection and lifecycle management` |
| 工作区 | **234 行** = `51` 行 ` M`（未暂存修改）+ `182` 行 `??`（未跟踪）+ `2` 行 `D `（已暂存删除） |

> 与 JMR-00 报告的 `181 ??` 相比，本轮为 `182 ??`——差额 1 项，来源是本轮新增的 JMR-01 报告文件本身。**属正常新增，非清理或覆盖**。

**JMR 8 个核心文件状态**：`jme/app/jmr/` 整个目录为 `??`（未跟踪），目录内 8 个文件全部存在（JMR-00 已实测 1718 行）。

**3 个 JMR 测试文件状态**：

```
?? jme/tests/test_jmr_detectors.py
?? jme/tests/test_jmr_security.py
?? jme/tests/test_jmr_service.py
```

**门禁文件状态**：

```
 M jme/pytest.ini
 M jme/tests/conftest.py
?? jme/p0_gate_core.py
?? jme/p0_gate_dist/pyproject.toml
?? jme/p0_gate_plugin.py
?? jme/scripts/run_tests.py
```

**含义**：JMR 核心库、JMR 测试、以及整套 P0 门禁（含 pytest11 分发包与统一入口）**全部处于未提交状态**。这不影响验收（工作树即验收对象），但意味着**验收对象没有 Git 提交锚点**，仅由 HEAD `bd3361b` + 工作树内容共同定义。已在 §16 登记为限制条件。

**未清理工作区**：按任务书第二节第 9 条，234 项改动原样保留，无 `git add / commit / checkout / reset / stash / clean`。

### 3.1 预检子代理的交叉验证差异（如实登记）

独立预检子代理 `jmr01-preflight` 复核同一基线时得到 `235` 行（`51 M` / `182 ??` / `2 D`），主 Agent 实测为 `234` 行。

| 差异 | 说明 |
|---|---|
| 差额 1 项 | 子代理统计时本报告文件已存在（或按其执行时点统计），主 Agent 在报告写入前统计。**属时点差异，非工作区变化** |
| 一致性 | 分支、HEAD、三类状态计数、JMR/门禁文件状态**完全一致** |
| 处置 | 以主 Agent 实测 `234` 为报告口径；差异已登记，不作为风险 |

### 3.2 关键发现：HEAD 基线**不含**当前隔离机制【已核实，预检子代理证据】

| 检查 | 结果 | 位置 |
|---|---|---|
| `git show HEAD:jme/tests/conftest.py` | **仅 77 行**；原 `manager` fixture 调用真实 `initialize_database(mgr)`（现已被 P0 阻断，会抛 `MigrationBlocked`） | 预检子代理只读比对 |
| 当前 `jme/tests/conftest.py` | **1,374 行**，未提交大改（约 `+1302 / -5`） | `stat` / `wc -l` |
| `git show HEAD:jme/pytest.ini` | **无** `pythonpath`、**无** `required_plugins` | 预检子代理只读比对 |
| 当前 `jme/pytest.ini` | 12 行，含 `pythonpath = .`、`required_plugins = jme-p0-gate` | `jme/pytest.ini:1-12` |
| `git ls-files jme/app/jmr \| wc -l` | **`0`**（JMR 全部文件未跟踪） | 预检子代理 |

**含义（重要）**：**测试隔离能力与门禁能力完全依赖未提交的工作区改动，而非 HEAD 基线。** 这意味着：

1. 若工作区被清理 / 回滚到 HEAD，**隔离机制与门禁同时消失**，测试会直接打到真实 `initialize_database`；
2. 「JMR 验收对象」缺乏稳定的提交锚点，验收结论只对**当前工作树内容**有效；
3. 该事实**不改变** BLOCKED 判定，但**强化**了「先固化提交锚点再验收」的必要性（§16 U-7、§17.2 S-02）。

### 3.3 关键发现：真实运行库就在工作区内【已核实，预检子代理证据】

| 项 | 值 |
|---|---|
| 路径 | `D:\JarvisAI\jme\data\jme.db`（**非** `tests/tmp` 下） |
| 大小 | `458,752 B` |
| 伴随文件 | `jme.db-shm` 32,768 B、`jme.db-wal` 0 B、`.jme_token` 43 B |
| Git 状态 | 除 `D jme/data/jme-server.err` 外，`data/` 下其余文件**被 `.gitignore` 忽略**，不出现在 `git status` 中 |

**风险含义**：`git status` 看不到 `jme/data/` 不代表未触碰。测试隔离**完全依赖** conftest 的 A-4 路径白名单 + schema_factory 运行时拒绝 + `tmp_path` fixture 三项机制同时生效。**任何一项失效即可能触达真实运行库**。

**本轮未读取该库内容、未连接、未执行 SQL**（任务书第二节第 5、6 条）。§17.2 S-06 建议阶段 B 运行前后对该三件套做 SHA-256 前后比对。

---

## 4. 测试环境安全预检（阶段 A）

### 4.1 A2 数据库隔离检查【已核实，静态证据充分】

#### 4.1.1 fixture 链与数据库路径

| 项 | 证据 | 位置 |
|---|---|---|
| `settings` fixture | `data_dir = tmp_path / "data"`；`db_path = data_dir / "jme.db"`；`database_url=f"sqlite+pysqlite:///{db_path.as_posix()}"` | `jme/tests/conftest.py:1299-1315` |
| Qdrant 路径 | **`qdrant_path_override=":memory:"`**（强制内存向量库，不触达磁盘 Qdrant 数据目录） | `conftest.py:1314` |
| embedding provider | `embedding_provider="deterministic"`（确定性伪向量，不下载模型、不联网） | `conftest.py:1313` |
| `manager` fixture | `DatabaseManager(settings)` → `schema_factory._test_only_apply_all(mgr)` → `yield mgr` → `mgr.dispose()` | `conftest.py:1318-1323` |
| `app` / `client` fixture | `create_app(settings, manager=manager)`；`TestClient(app)` | `conftest.py:1350-1358` |
| 会话 tmp 根 | pytest 自身 `_tmp_path_factory`，所有 `tmp_path` 均在其内 | `conftest.py:883-886` |

#### 4.1.2 运行时拒绝生产库（fail-closed）

| 机制 | 证据 | 位置 |
|---|---|---|
| 生产库路径常量（由 `__file__` 相对拼接，不写死字面量） | `_PROD_DB = Path(__file__).resolve().parents[2] / "data" / "jme.db"` | `jme/tests/_fixtures/schema_factory.py:43` |
| 拒绝判据 | `if db_path == prod or db_path.parent == prod.parent: raise RuntimeError("test factory refuses to touch the production database")` | `schema_factory.py:83-86` |
| 会话临时根白名单 | 复用 `conftest.p0_assert_db_path_allowed`，目标库 URL 解析路径必须在会话 tmp 根内 | `schema_factory.py:88-95`、`conftest.py:130-138`（`_p0_assert_path_in_tmp_root`，越界即 `AssertionError`） |
| 模块导入无副作用 | 「no database connection is opened and no SQL is executed until a factory function is actually called」 | `schema_factory.py:15-19` |
| 不调用生产迁移入口 | 只用 `MIGRATIONS` 纯 SQL 文本，绝不调 `MigrationRunner.initialize / apply_pending / rollback_v6 / initialize_database` | `schema_factory.py:4-10` |

#### 4.1.3 外部服务 / 真实数据触达排查

| 检查项 | 结果 | 证据 |
|---|---|---|
| JMR 测试是否用 Qdrant 真实数据目录 | **否**，`:memory:` | `conftest.py:1314` |
| JMR 测试是否调用外部服务 | **否**。`test_jmr_detectors.py` 对 `qdrant_path\|QdrantClient\|httpx\|requests\.\|openai\|base_url\|provider` grep **零命中**；`test_jmr_service.py` 与 `test_jmr_security.py` 命中项均为 P1 治理组件 import（`install_p1_schema` / `build_governance` / `ReadOnlyProjection` 等），无网络客户端 | §14.4 原始输出 |
| JMR 是否使用在线 LLM | **否**，核心库只用离线 `services.reflection.local` | 整合报告 Part III §5.2；`jme/app/jmr/service.py:26` |
| 是否可能用 `jme/data` 真实运行库 | **否**。fixture 路径完全由 `tmp_path` 决定；schema_factory 运行时双重拒绝生产库 | `conftest.py:1300-1302`、`schema_factory.py:75-95` |
| teardown 是否恢复治理状态 | **是**。治理态 fixture 用 `build_governance(..., enforce=True)` 并在 `finally: deactivate_governance()` | `jme/tests/test_jmr_security.py:7-8, 189-199` |
| P1 表安装方式 | 显式 `install_p1_schema(manager)`（不 `build_governance`，默认未激活）；标准 14 基线在 `install_p1_schema` 之后取 | `test_jmr_service.py:8, 133-134, 451-455`、`test_jmr_security.py:176, 184, 565` |

> **明确边界（不夸大）**：以上均为**静态 + 配置层证据**。任务书 A2 要求「不能仅凭 `TESTING=True` 或环境变量名称判断隔离成立」——本轮**不是**凭环境变量名称判断，而是凭 **fixture 路径生成 + 运行时生产库拒绝 + 会话 tmp 根白名单 + `:memory:` 向量库** 四项机制。但**动态运行时行为仍须阶段 B 实证**，本轮不声称隔离已被动态证明。

#### 4.1.4 A2 结论

**通过（静态证据充分）**。测试库路径由 `tmp_path` 决定、Qdrant 强制内存、生产库被运行时拒绝、无外部服务调用。**动态运行时隔离证明留待阶段 B**（若启动）。

### 4.2 A3 门禁加载检查【已核实】

| 检查项 | 结果 | 证据 |
|---|---|---|
| `pip show jme-p0-gate` | **已安装** `1.0.0`，`Location: D:\JarvisAI\jme\.venv\Lib\site-packages`，Summary 注明 `offline editable install` | §14.2 原始输出，EXIT=0 |
| pytest11 entry point | `[('jme_p0_gate', 'jme_p0_gate.plugin')]` | `importlib.metadata.entry_points(group='pytest11')`，EXIT=0 |
| 插件模块实际加载路径 | **`D:\JarvisAI\jme\p0_gate_dist\jme_p0_gate\plugin.py`** | `import jme_p0_gate.plugin` 成功，EXIT=0 |
| 三 hook 是否齐备 | **`['pytest_collection_modifyitems', 'pytest_runtest_logreport', 'pytest_sessionfinish']`** | 同上 |
| `pytest.ini` 配置 | `addopts = -q`、`required_plugins = jme-p0-gate`、`testpaths = tests`、`pythonpath = .` | `jme/pytest.ini:1-12` |
| `--trace-config` 能否确认加载 | **未执行**。理由：A3 属阶段 A 只读预检，任务书明确「本阶段不得修改或重新安装插件」，且 `--trace-config` 会启动 pytest 配置阶段（可能触发 conftest / collection），与「阶段 A 不执行测试」的边界冲突。**改为以 entry point 注册 + 模块可导入 + 三 hook 可枚举 + `required_plugins` 配置四重证据确认加载路径** | §4.2.1 |
| 分发包安装态 | **有实际证据**（回应 JMR-R-04）：dist-info `jme_p0_gate-1.0.0.dist-info/` 含 `METADATA`(161 B) + `entry_points.txt`(44 B)；`.pth` 内容 `D:/JarvisAI/jme/p0_gate_dist` | §14.2、§14.5 |

#### 4.2.1 关于 `--trace-config` 的如实说明

| 项 | 说明 |
|---|---|
| 是否执行 | **未执行** |
| 原因 | 任务书 A 阶段要求只读预检；`--trace-config` 会进入 pytest 启动流程（加载 conftest、插件、配置），超出「不执行测试」的保守边界 |
| 替代证据 | entry point 已注册 + 插件模块可导入 + 三 hook 可枚举 + `required_plugins` 强制缺失即拒启 |
| 缺口 | 「pytest 实际启动时插件 hook 被调用」这一运行时事实**未验证**；属阶段 B 范围 |
| 判定 | A3 **通过**（配置与加载路径证据充分）；运行时 hook 调用留待阶段 B |

### 4.3 A4 预检结论

按任务书 A4 三选一：

| 候选 | 是否成立 | 理由 |
|---|---|---|
| `PASS` | **不成立** | B3 要求的十四条标准原文不在任务书指定的两个文件中（§0.1、§5） |
| `BLOCKED` | **成立** | 命中任务书 B3 的显式 BLOCKED 条件：「无法找到完整十四项标准，立即标记为 BLOCKED」 |
| `CONDITIONAL` | **部分成立**（预检子代理裁定） | 隔离与运行条件存在明确、可控的限制（门禁语义缺口、必须用 venv、需生产库哈希前后比对、需动态确认插件加载），仍需负责人批准 |

**A4 结论 = `CONDITIONAL`（按 A4 语义）**，与预检子代理裁定一致。理由：A4 问的是「测试环境隔离**及运行条件**」是否充分证明——本轮在隔离机制（A2）与门禁安装（A3）上证据充分，剩余问题均为**明确、可控、可批准**的限制，而非「存在未解决的隔离或安全问题」。

**但阶段 B 仍不得启动**：任务书 §四 A4 明确「**如果不是 PASS，立即停止，不得进入阶段 B**」。`CONDITIONAL` 非 `PASS`，故阶段 B 停止。且 B3 的 BLOCKED 条件独立命中（§5），构成第二重阻断。

**预检子代理给出的最低放行动态测试条件**（原样收录，供负责人裁定）：

1. 只用 `D:/JarvisAI/jme/.venv/Scripts/python.exe`，并先只读确认 `jme_p0_gate.plugin` 可导入；不得用系统 Python。
2. 明确接受或修复门禁计数语义：插件只按文件名计数，不检查 critical / JMR 收集；若要求「两个门禁在位且 JMR 必跑」，当前 `required_plugins` 不足，需先裁定是否允许仅文件名门禁。
3. 运行前保存生产三件套 SHA-256，运行后复比；若变化立即停止。
4. 先用隔离/受控入口或 `--collect-only`（仍属 pytest 启动，需明确授权）验证插件加载与 3 个 JMR 文件收集。
5. 不接受 `--noconftest` / `-o addopts=`；统一 wrapper 已拒绝，但直接调 pytest 无此保护。

---

## 5. 十四条验收标准原文提取（B3 前置动作）【关键阻断证据】

### 5.1 任务书要求

> 「必须从权威设计文件及唯一整合报告中提取原文：`docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md`、`deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md`。逐项列出十四项标准及其原始依据。逐项验证，不得自行改写验收标准，不得遗漏，不得用相似测试替代。……**如果无法找到完整十四项标准，立即标记为 BLOCKED，不得自行编造。**」

### 5.2 指定文件实测结果

#### （1）唯一整合报告

| 检查 | 命令 | 结果 |
|---|---|---|
| 是否含标准表标题 | `grep -n '验收标准 → 测试用例映射'` | **零命中**（`HEADER_INDEX []`） |
| 标准编号引用 | `grep '标准 [1-9]\|标准 1[0-4]'` | **2 处命中，均为引用**：`:666`「历史设计 §12 标准 5/6/7/14」；`:519`（Part I 内）同类引用 |
| 对十四条的表述 | `:177`、`:30`、`:563`、`:710` | 均为「§12 十四条验收标准…【继承】作为 JMR 核心库的验收基线」——**只有继承声明，无标准内容** |

#### （2）架构设计文档

| 检查 | 命令 | 结果 |
|---|---|---|
| 是否含 `## 12` 章节 | `grep '^## 12'` | **零命中** |
| 标准编号引用 | `grep '标准 [1-9]\|标准 1[0-4]'` | **4 处，均为零散引用**：`:21`、`:30`（继承声明）、`:519`（标准 5/6/7/14）、`:563`（继承声明） |

> 注：`:290`、`:332`、`:510`、`:511`、`:521`、`:524`、`:528`、`:578` 等行亦含「标准 7」「标准 11」「标准 2」「标准 14」等**零散引用**，但**不构成完整十四条**，且均指向「历史设计 §12」。

#### （3）根因：十四条原文在未收录的历史文件中

完整十四条标准表**仅存在于**：

```
deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md
§12 验收标准 → 测试用例映射（任务书 4.4 十四条，v1.1 强判据）
行号 :367-385（14 行标准 + 表头 + 强判据声明）
```

该文件：① 不在任务书 B3 指定的两个文件中；② **未被整合报告收录**（整合报告 §0.5 源文档索引明确列其为「外部源证据，未收录」）。

### 5.3 为何不用历史文件自行补齐

| 理由 | 说明 |
|---|---|
| 任务书强约束 | B3 限定「必须从权威设计文件及唯一整合报告中提取原文」，并禁止「自行改写验收标准」 |
| 自行补齐 = 改写依据 | 用未指定文件的 §12 补齐，等于把验收依据从「指定文件」替换为「自选文件」，绕过 B3 约束 |
| 触发条件精确命中 | 「无法找到完整十四项标准，立即标记为 BLOCKED」——条件成立即须 BLOCKED，无裁量空间 |
| 风险 | 若自行补齐并继续验收，验收结论的**依据来源不合规**，结论不可采信 |

**故本轮不自行补齐，标记 BLOCKED，提交负责人裁定。**

### 5.4 供负责人裁定的三个选项

| 选项 | 内容 | 影响 |
|---|---|---|
| **A（建议）** | 书面裁定「历史 v1.2 §12 十四条标准表为 JMR-01 的权威验收依据」，并在整合报告中补录该表（或出具等效的批准文件），然后重启 JMR-01 阶段 B | 依据来源合规，验收可继续；需一次补充裁定动作 |
| B | 要求先修订整合报告 / 架构设计，把十四条标准表正式收录为验收依据，再重启 JMR-01 | 更严格，但需额外文档批次 |
| C | 重新定义验收标准来源（例如以 JMR-00 基线 + 测试文件内嵌注释为准） | 偏离任务书 B3 字面要求，须明确豁免 |

> 本轮**不推荐**在无书面裁定的情况下自行采用历史文件继续验收。

---

## 6. pytest 插件加载证据（阶段 A 部分）【已核实】

| 证据 | 值 | 来源 |
|---|---|---|
| 分发包 | `jme-p0-gate 1.0.0`（editable install） | `pip show`，EXIT=0 |
| 安装位置 | `D:\JarvisAI\jme\.venv\Lib\site-packages` | 同上 |
| pytest11 entry point | `[('jme_p0_gate', 'jme_p0_gate.plugin')]` | `importlib.metadata`，EXIT=0 |
| 插件模块路径 | `D:\JarvisAI\jme\p0_gate_dist\jme_p0_gate\plugin.py` | `import jme_p0_gate.plugin`，EXIT=0 |
| 三 hook | `pytest_collection_modifyitems` / `pytest_runtest_logreport` / `pytest_sessionfinish` | 同上 |
| `required_plugins` | `jme-p0-gate`（缺失即拒启） | `jme/pytest.ini:12` |
| 统一入口限制 | 拒绝 `--noconftest` / `--confcutdir` / `-o addopts=` / `--override-ini`，命中返回 `2` | `jme/scripts/run_tests.py:27-28, 31-43, 46-57` |
| 执行期对账 | `executed < collected or skipped` → `session.exitstatus = 2` | `jme/p0_gate_plugin.py:118-121` |
| 收集期下限 | 27 安全专项 + 40 整改专项，fail-closed 纯函数 | `jme/p0_gate_core.py:24-25, 58-87` |
| 完整 pytest11 列表（venv） | `[('anyio','anyio.pytest_plugin','anyio'), ('jme_p0_gate','jme_p0_gate.plugin','jme-p0-gate')]` | 预检子代理 `importlib.metadata`，EXIT=0 |
| `entry_points.txt` 原文 | `[pytest11]` / `jme_p0_gate = jme_p0_gate.plugin` | `jme/.venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info/entry_points.txt` |
| 插件包 `__file__` | `D:\JarvisAI\jme\p0_gate_dist\jme_p0_gate\__init__.py` | 预检子代理 |

### 6.1 关键发现：门禁只按**文件名**计数，不校验 critical 用例与 JMR 收集【已核实，静态可证】

| 事实 | 证据 | 位置 |
|---|---|---|
| `p0_gate_core.py` 只按两个文件名标记计数 | `SAFETY_MARKER = "test_startup_safety.py"`；`REMEDIATION_MARKER = "test_p0_remediation_"`；`safety = sum(1 for n in ids if SAFETY_MARKER in n)` | `p0_gate_core.py:27-28, 66-67` |
| **不验证** conftest 的 19 个 critical 用例名 | `_P0_CRITICAL_SAFETY_TESTS`（19 名）只在 `conftest.py` 的 `pytest_collection_modifyitems` 中使用，插件决策不读取 | `conftest.py:85-107, 1128-1129`；`p0_gate_core.py` 无对应字段 |
| **不验证** JMR 3 个测试文件被收集 | `p0_gate_decide` 入参仅 nodeids + `collect_only` + `filters`，无 JMR 文件名判据 | `p0_gate_core.py:58-87` |
| `required_plugins` 只保证分发包**存在** | 不证明 hook 已被加载调用 | `jme/pytest.ini:12` |

**含义**：任务书 B7 要求核实「conftest 27 项安全门禁、conftest 40 项修复门禁、pytest11 插件真实加载、collected 与 executed 统计口径」。当前配置下：

- 插件能保证 **27/40 文件计数下限**与 **executed == collected / 0 skipped**；
- **不能**保证 19 个 critical 用例名在收集结果中（该项只有 conftest 兜底，而 `--noconftest` 时 conftest 不加载）；
- **不能**保证 JMR 3 个测试文件被收集执行；
- **不能**证明 hook 真实被调用（需动态 `--trace-config` 或实际运行）。

这是「门禁语义缺口」，属**已登记风险**（整合报告 C-01 / RK-01 相关口径），本轮**如实保留**，不自行修补，不据此放宽验收。

### 6.2 安装副本与工作区真源的 SHA 差异【如实登记，不判定为缺陷】

| 项 | 值 |
|---|---|
| 安装的 `p0_gate_dist/jme_p0_gate/plugin.py` | SHA-256 `5c796202…`（预检子代理计算） |
| 工作区 `jme/p0_gate_plugin.py` | SHA-256 `76502d30…`（预检子代理计算） |
| 结构 | 分发包插件是**薄 re-export**（773 B），运行时实际导入工作区 root 的 `p0_gate_plugin.py` | `p0_gate_dist/jme_p0_gate/plugin.py` 内容 |
| 判定 | hash 差异**不必然是缺陷**（薄包装 vs 真源属正常设计），但「哪一份是运行时真源」**须动态确认**；登记为 §16 U-9 |

### 6.3 关键发现：非 venv Python **无**门禁包【已核实】

| 环境 | `pip show jme-p0-gate` | 退出码 |
|---|---|---|
| `D:\JarvisAI\jme\.venv\Scripts\python.exe` | 已安装 `1.0.0` | 0 |
| 当前 shell 默认 Python（非 venv） | `WARNING: Package(s) not found` | **1** |

**含义**：**必须且只能**使用 `D:\JarvisAI\jme\.venv\Scripts\python.exe` 执行验收，不得假定任意 `pytest` 都带门禁。否则 `required_plugins = jme-p0-gate` 会让 pytest **直接拒绝启动**（或若绕过该配置则门禁失效）。已写入 §17.2 的阶段 B 前置条件。

**未验证项**：pytest 实际启动时 hook 被调用、`collected == executed` 真实统计、失败退出码、JMR 3 文件是否被收集 —— 全部属阶段 B，本轮未执行。

---

## 7. JMR 静态安全证据（非验收结论）【已核实，静态】

| 检查 | 结果 | 说明 |
|---|---|---|
| `jme/app/jmr/` 直接写 `memory_records` / `memory_candidates` | **零命中**（`NO_DIRECT_AUTHORITATIVE_WRITES`） | grep `INSERT INTO / UPDATE / DELETE FROM (memory_records\|memory_candidates)` |
| `jme/app/jmr/` 直连 `sqlite3.connect` | **零命中**（`NO_RAW_SQLITE_CONNECT`） | 不绕开 DatabaseManager |
| JMR 只写三张派生表 | 已在 JMR-00 与整合报告核验 | `store.py:1-12` |
| Router / Container 装配 | **零匹配**（`main.py` / `container.py` / `routes/__init__.py`） | JMR 无 HTTP 入口 |

> **明确**：以上均为**静态证据**，**不构成安全验收通过**。任务书 §六要求「安全通过」与「功能通过」分离判定；本轮安全结论为**未判定**。

---

## 8. 全量回归结果【未执行】

**本轮未运行任何测试。** 任务书 §四 B1 要求的全量回归（`scripts/run_tests.py`）及其原始命令、stdout、stderr、退出码、passed/failed/skipped/collected/executed、插件加载情况**全部未采集**。

历史参考（**非本轮结果**）：`456 passed / 0 failed / 0 skipped / EXIT=0`、conftest `27/27 + 40/40`、插件 `456/456/456`——来源为 `JARVISAI_MASTER_STATUS.md:138,162,189` 与第三轮独立复核报告，**本轮未复跑**。

---

## 9. JMR 专项测试结果【未执行】

`test_jmr_detectors.py`（469 行）、`test_jmr_service.py`（475 行）、`test_jmr_security.py`（609 行）**均未执行**。文件存在性与行数已在 §3 记录；**测试行为未验证**，不统计测试数量充当验收。

---

## 10. 原始记忆完整性证据【未执行】

未取隔离库前后摘要，未做 `memory_records` / `memory_candidates` 的 `content_digest()` 比对，未验证派生建议写入路径。**数据完整性结论 = 未判定。**

---

## 11. 幂等及生命周期测试【未执行】

首次运行、重复运行、暂停、恢复、取消、失败恢复、审计补偿、成本阻断、并发与重复触发行为**全部未执行**。相关实现与 fixture 的静态证据见 §4.1.3（`install_p1_schema`、治理态 teardown）。

---

## 12. 安全测试结果【未执行】

直接修改权威记忆路径、绕过 JME 授权链路径、来源追溯可信度、未授权主体提交审核、异常输入影响原始记忆、提示注入、日志泄漏、治理状态恢复、审计字段伪造风险——**全部未做动态验证**。

**如实保留**（不因未接在线 LLM 而弱化）：

| 风险 | 状态 |
|---|---|
| 提示注入 | 首期 JMR 全离线确定性策略，无模型输入解析 → **当前不适用**；但任务书要求不得因此认定风险不存在，故登记为「首期不适用、后续接入 LLM 时必须验证」 |
| 审计字段伪造 | **底层 `AuditBus` 风险未解决**，不得声称 JMR 已解决 |
| 成本账本非原子 | **底层 `CostGovernor` 风险未解决**，JMR 只做 `enforce` 前置 / `record` 后置补偿 |
| 进程内任意 Python 隔离不足（RK-P1-G） | **CONDITIONAL 限制未闭合**，`assert_read_only()` 不得当隔离证据 |
| PII 双授权与 `AUTH_PASSED`（U-02） | **保持 fail-closed**，未完成前不得开放 |
| grant 消费 TOCTOU（P2-4） | 未解决；JMR 不自行签发/消费 grant |

---

## 13. 门禁执行结果【未执行】

未运行测试，故 conftest 27/40、插件真实加载、`collected`/`executed` 统计口径、`skipped` 统计、失败退出码、正式入口限制有效性**均未实测**。配置层证据见 §6。

**`collected` 与 `executed` 是否统计同一测试集合**：任务书要求核实，本轮**未验证**（须阶段 B 用 `--collect-only` 与全量执行对账）。

---

## 14. 命令原始输出及退出码

> 全部为本轮真实执行。**未执行测试**，故无测试 stdout/stderr/退出码。

### 14.1 A1 Git 基线（`cd D:\JarvisAI`）

```
### A1 git
bd3361b987d9865f853fc61dfc10a0819d757499
main
--- status 分类 ---
     51  M
    182 ??
      2 D
--- JMR 核心文件 git 状态 ---
?? jme/app/jmr/
--- JMR 测试 git 状态 ---
?? jme/tests/test_jmr_detectors.py
?? jme/tests/test_jmr_security.py
?? jme/tests/test_jmr_service.py
--- 门禁文件 git 状态 ---
 M jme/pytest.ini
 M jme/tests/conftest.py
?? jme/p0_gate_core.py
?? jme/p0_gate_dist/pyproject.toml
?? jme/p0_gate_plugin.py
?? jme/scripts/run_tests.py
EXIT=0
```

### 14.2 A3 插件加载（`cd D:\JarvisAI\jme`）

```
### A3 pip show jme-p0-gate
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
### A3 entry point
[('jme_p0_gate', 'jme_p0_gate.plugin')]
EXIT=0
### A3 plugin import + hooks
MODULE D:\JarvisAI\jme\p0_gate_dist\jme_p0_gate\plugin.py
HOOKS ['pytest_collection_modifyitems', 'pytest_runtest_logreport', 'pytest_sessionfinish']
EXIT=0
### A3 plugin source path
-rw-r--r-- 1 Administrator 197121 343 Nov 12 21:55 __init__.py
-rw-r--r-- 1 Administrator 197121 773 Nov 12 21:55 plugin.py
```

### 14.3 B3 十四条标准原文检索（阻断证据）

```
### 整合报告收录的 Part I 覆盖行号
144:## Part I · JarvisAI 2.0 · P2 JMR 架构设计（本轮审查增补版）
735:## Part II · JarvisAI 2.0 · P2 JMR 开发任务拆解
1209:## Part III · JarvisAI 2.0 · P2 JMR 现状审查报告
1780:## Part IV · JarvisAI 2.0 · P2 JMR 架构审查与规划执行报告
### 整合报告 Part I 尾部（144+583=727 附近）
| §19 独立设计审查 / §21 算法修正 | 【继承】作为核心库既有证据；**独立验收结论仍缺**（B.2 / G-01） |
...
*本文件为只读规划交付物。所有【需批准】项在获得项目负责人书面裁定前不得实施...*

### 规划报告 §0.2 对十四条的声明
| §12 十四条验收标准、§13 测试分层与 7 条 P0 门禁兼容规则、§20 v1.2 契约对齐点、§21 算法修正 | 【继承】作为 JMR 核心库的验收基线 |
### 规划报告 A-1 对四条标准的引用
| 5 · 验收层 | 治理激活 + 未激活两态下，`run()` 前后 `memory_records` 行数、`SELECT content` 逐字比对、独立新连接 `ReadOnlyProjection.content_digest()` 全列摘要必须不变 | 历史设计 §12 标准 5/6/7/14；**须由独立验收 Agent 复核，当前无结论** |
```

```
HEADER_INDEX []          # grep '验收标准 → 测试用例映射' in 整合报告 → 零命中
```

```
### 架构设计文档检索
Grep '^## 12' → 零命中
Grep '标准 [1-9]|标准 1[0-4]' → 4 处，均为引用（:21, :30, :519, :563）
```

```
### 完整十四条原文实际位置（任务书未指定的历史文件）
deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md
## 12. 验收标准 → 测试用例映射（任务书 4.4 十四条，v1.1 强判据）   ← :367
| # | 验收标准 | 文件 | 可证伪判据 |                              ← :369
| 1 | 重复记忆识别 | detectors / service | ... |                     ← :371
... 14 行标准 ...
| 14 | 不破坏数据库及迁移策略 | security | ... |                     ← :384
不得只用 Mock 证明核心能力：1–12 全部在 `manager` fixture 的隔离 SQLite 库上动态执行  ← :386
```

### 14.4 A2 外部服务 / 隔离检索

```
### test_jmr_detectors.py: qdrant_path|QdrantClient|path=|:memory:|httpx|requests.|openai|base_url|provider
No matches found

### test_jmr_service.py: 同模式
:8  * fixture 必须显式 install_p1_schema(manager)（build() 不建表，D-13）；
:133:    """显式安装 P1 表；不 build_governance（默认未激活）。"""
:134:    install_p1_schema(manager)
:451:# 标准 14 · 不破坏数据库及迁移策略（基线在 install_p1_schema 之后取）
:454:    install_p1_schema(manager)
:455:    # 基线在 install_p1_schema 之后取

### test_jmr_security.py: 同模式
:7:  * 治理态 fixture 用 build_governance(manager, settings, enforce=True)，
:8:    teardown 必须 yield + try/finally: deactivate_governance()（进程级 _ACTIVE 泄漏会污染后续用例）；
:189:    gov = build_governance(manager, settings, config=_gov_cfg(), enforce=True)
:199:        deactivate_governance()
:510:        "cost_governance_blocked" in e["detail"].get("failure_reason", "")
```

### 14.5 静态安全扫描

```
### CMD: 静态扫描 jmr 是否写权威表（只读 grep）
NO_DIRECT_AUTHORITATIVE_WRITES
### CMD: 静态扫描 jmr 是否直连 sqlite3
NO_RAW_SQLITE_CONNECT
### CMD: grep jmr in routes/__init__.py
NO_JMR_ROUTER_EXPORT
### CMD: grep jmr in container.py
NO_JMR_CONTAINER_WIRING
### CMD: grep jmr in main.py
NO_JMR_IN_MAIN
### CMD: installed egg-link/dist-info
.venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info
.venv/Lib/site-packages/jme_p0_gate_dev.pth
### .pth 内容（editable install 指向）
D:/JarvisAI/jme/p0_gate_dist
EXIT=0
### dist-info 顶层文件
-rw-r--r-- 1 Administrator 197121 161 Nov 12 21:56 METADATA
-rw-r--r-- 1 Administrator 197121  44 Nov 12 21:56 entry_points.txt
```

### 14.6 可复现命令清单（本轮**已执行**的只读命令）

```bash
cd D:\JarvisAI
git rev-parse HEAD
git branch --show-current
git status --short
git status --short -- jme/app/jmr/ jme/tests/test_jmr_detectors.py jme/tests/test_jmr_service.py jme/tests/test_jmr_security.py
git status --short -- jme/pytest.ini jme/tests/conftest.py jme/scripts/run_tests.py jme/p0_gate_plugin.py jme/p0_gate_core.py jme/p0_gate_dist/pyproject.toml

cd D:\JarvisAI\jme
.venv/Scripts/python.exe -m pip show jme-p0-gate
.venv/Scripts/python.exe -c "import importlib.metadata as m; print([(e.name,e.value) for e in m.entry_points(group='pytest11') if 'jme' in e.name.lower() or 'p0' in e.name.lower()])"
.venv/Scripts/python.exe -c "import jme_p0_gate.plugin as p; print('MODULE', p.__file__); print('HOOKS', [h for h in ('pytest_collection_modifyitems','pytest_runtest_logreport','pytest_sessionfinish') if hasattr(p,h)])"
grep -n -i "jmr" app/api/routes/__init__.py app/container.py app/main.py
grep -rn -E "INSERT INTO (memory_records|memory_candidates)|UPDATE (memory_records|memory_candidates)|DELETE FROM (memory_records|memory_candidates)" app/jmr/
grep -rn "sqlite3.connect" app/jmr/
cat .venv/Lib/site-packages/jme_p0_gate_dev.pth
ls -la .venv/Lib/site-packages/jme_p0_gate-1.0.0.dist-info p0_gate_dist/jme_p0_gate/
```

> **未执行**（阶段 B 范围，本轮明确不做）：`scripts/run_tests.py`、`pytest --collect-only`、`pytest --trace-config`、任何隔离库动态验证、`npm test`。

---

## 15. 修改文件清单

| 类型 | 路径 | 说明 |
|---|---|---|
| **新增（本任务唯一交付物）** | `deliverables/reports/JarvisAI-2.0-P2-JMR-01-Independent-Acceptance-Report.md` | 本文件 |
| **追加（系统工作记忆，非任务交付物）** | `.workbuddy/memory/2026-11-13.md` | 按系统约定追加当日日志 |
| 修改业务代码 | **无** | — |
| 修改测试 / 断言 / 门禁 / 配置 | **无** | 未执行测试，未改 `pytest.ini` / `conftest.py` / `p0_gate_*` / `run_tests.py` |
| 修改 Authority-Spec / P1 冻结基线 | **无** | — |
| 数据库 / 迁移 / 凭证 / 生产配置 | **无** | 零连接、零 SQL、零迁移 |
| 依赖安装 / 卸载 / 升级 | **无** | 仅 `pip show` / `importlib.metadata` 只读查询 |
| Git 工作区写操作 | **无** | 234 项改动原样保留 |

> 工作区 `??` 计数由 JMR-00 的 181 增至 182，差额即本任务报告文件自身。

---

## 16. 未完成事项

| # | 事项 | 原因 | 归属 |
|---|---|---|---|
| U-1 | **阶段 B 全部内容**（B1 全量回归、B2 JMR 专项、B3 十四条对账、B4 原始记忆完整性、B5 幂等与生命周期、B6 安全验证、B7 门禁执行） | 阶段 A 结论为 `CONDITIONAL`（非 PASS），任务书禁止进入阶段 B | 待负责人裁定后重启 JMR-01 |
| U-2 | 十四条标准原文的**合规来源** | 不在任务书指定的两个文件中 | 需负责人书面裁定（§5.4） |
| U-3 | `collected` / `executed` 是否统计同一集合 | 未运行测试 | 阶段 B |
| U-4 | 隔离库运行时隔离的动态证明 | 阶段 A 仅静态证据 | 阶段 B |
| U-5 | `--trace-config` 实际加载确认 | 阶段 A 边界（不执行测试） | 阶段 B |
| U-6 | JMR-R-04 状态是否由「无证据」调整为「已验证」 | 按任务书不自行关闭/弱化风险 | 需负责人裁定 |
| U-7 | JMR 验收对象无 Git 提交锚点；**HEAD 基线不含隔离机制**（`HEAD:conftest.py` 仅 77 行、调真实 `initialize_database`） | 工作区现状 | 需负责人裁定是否先固化提交 |
| U-8 | N-01 / N-02 过时注释修订 | 涉门禁文件 | 需单独批准（JMR-00 已登记） |
| U-9 | 门禁语义缺口：插件只按文件名计数，**不校验 19 个 critical 用例名、不校验 JMR 3 文件被收集** | 静态可证（§6.1） | 需负责人裁定接受或修复 |
| U-10 | 安装副本 vs 工作区真源 SHA 差异的运行时确认 | `p0_gate_dist/jme_p0_gate/plugin.py`（`5c796202…`）vs `jme/p0_gate_plugin.py`（`76502d30…`） | 阶段 B 动态确认 |
| U-11 | 生产三件套（`jme/data/jme.db` + `-shm` + `-wal`）运行前后哈希比对 | 本轮未连接、未读内容 | 阶段 B（须负责人批准是否允许哈希比对） |
| U-12 | 非 venv Python 无门禁包的风险告知 | 实测 `pip show` EXIT=1 | 已写入 §17.2 前置条件 |

---

## 17. 风险及建议

### 17.1 既有风险（一条未删、未弱化）

| 类别 | 内容 | 本轮处置 |
|---|---|---|
| P0 / 验收口径 | RK-01（`--noconftest` 全绕过）在 F-14 #10 与 P0-03A 口径中仍为「未修复，最终验收不通过」 | 原样保留；本轮未重裁 |
| CONDITIONAL 限制 | RK-P1-G 进程内任意 Python 隔离不足；独立只读查询进程为生产部署硬前置，未实现 | 原样保留；`assert_read_only()` 未当证据 |
| 主台账 §8.2 十条 | 隔离 / 独立进程 / grant TOCTOU / TaskRegistry 断链 / 审计可伪造 / 成本非原子 / PII 双授权 / 密钥轮换 / 规格表述 / R-17·R-18 | 原样保留 |
| 第三轮新增 | RK-P1-H（P1）/ RK-P1-I·J·K（P2） | 原样保留；未改 P1 核心模块 |
| JMR-R-01~07 | 规格不同步 / 缺独立验收 / 唯一门面表述 / 分发包安装态 / 计数无锚点 / 追溯无 FK / P1 表默认不安装 | 原样保留；JMR-R-04 补证据但不改状态 |
| 规格冲突 | C-01~C-12 | 原样保留，只登记 |

### 17.2 本轮新增建议（不擅自升级为风险、不擅自改状态）

| # | 建议 | 说明 |
|---|---|---|
| S-01 | **补录十四条标准表到验收依据文件** | 整合报告 §0.5 已声明历史 v1.2「外部源证据，未收录」，导致任务书 B3 的「从指定文件提取原文」无法执行。建议由负责人裁定后，把 §12 十四条表正式收录进整合报告或架构设计文档，再重启 JMR-01 |
| S-02 | **先固化 Git 提交锚点，再验收** | JMR 8 文件 + 3 测试 + 整套门禁（含 `conftest.py` 1374 行未提交大改、`pytest.ini` 的 `required_plugins`）**全部未提交**；`git show HEAD:jme/tests/conftest.py` 仅 77 行且调真实 `initialize_database`。**隔离与门禁能力完全依赖未提交工作区**，一旦回滚即同时消失。建议先形成提交锚点，避免「验收的是哪一版」产生歧义 |
| S-03 | **JMR-R-04 状态复核** | 本轮已取得四重安装证据；是否将状态由「无证据」调整为「已验证」须负责人裁定（本轮未自行调整） |
| S-04 | **N-01 / N-02 注释修订** | `p0_gate_core.py:13-14`、`run_tests.py:10` 仍写「via `-p`」，与 `required_plugins` + entry point 实现不一致；建议单独批次修订 |
| S-05 | **门禁语义缺口裁定** | 插件只按文件名计数，不校验 19 个 critical 用例名与 JMR 3 文件收集（§6.1）。若要求「两个门禁在位且 JMR 必跑」，当前 `required_plugins` 不足；须裁定「接受仅文件名门禁」或「先修补再验收」 |
| S-06 | **阶段 B 运行前后对生产三件套做哈希比对** | `jme/data/jme.db`（458,752 B）+ `-shm`（32,768 B）+ `-wal`（0 B）就在工作区，且被 `.gitignore` 忽略（`git status` 看不到）。建议运行前存 SHA-256，运行后复比；**若变化立即停止**。本轮未读该库内容、未连接 |
| S-07 | **强制使用 venv Python** | 非 venv Python `pip show jme-p0-gate` EXIT=1（§6.3）。阶段 B 必须且只能用 `D:\JarvisAI\jme\.venv\Scripts\python.exe`，否则 `required_plugins` 会导致 pytest 拒绝启动 |
| S-08 | **阶段 B 重启前置条件清单** | 建议负责人批准时一并明确：① 十四条依据来源；② 是否允许 `--trace-config` / `--collect-only`；③ 门禁语义缺口接受或修复；④ JMR-R-04 状态；⑤ Git 锚点策略；⑥ 生产库哈希比对授权；⑦ venv 约束 |

### 17.3 不建议的做法

- 不建议在无书面裁定的情况下，用历史 v1.2 §12 自行补齐后继续验收——那会绕过任务书 B3 的强约束，验收依据来源不合规。
- 不建议把本轮静态证据（§4、§7）表述为「安全验收通过」或「数据完整性通过」。
- 不建议在阶段 A 结论非 PASS 时强行进入阶段 B。

---

## 18. 最终独立验收结论

### 18.1 结论

**`BLOCKED`**

### 18.2 依据

**双重阻断**：

| # | 任务书条款 | 本轮实测 |
|---|---|---|
| 1 | §四 A4：「只能给出 PASS / BLOCKED / CONDITIONAL……**如果不是 PASS，立即停止，不得进入阶段 B。**」 | A4 = `CONDITIONAL`（§4.3），非 PASS → 阶段 B 不得启动 |
| 2 | §四 B3：「**如果无法找到完整十四项标准，立即标记为 BLOCKED，不得自行编造。**」 | 任务书指定的两个文件**均不含**完整十四条标准表原文；原文仅在未收录的历史 v1.2 `:367-385` → BLOCKED 条件精确命中 |

**最终结论取最严：`BLOCKED`。**

### 18.3 六项结论分离

| 结论项 | 结果 |
|---|---|
| 功能通过 | **未判定**（阶段 B 未执行） |
| 安全通过 | **未判定**（阶段 B 未执行；静态证据不构成安全通过） |
| 数据完整性通过 | **未判定**（未取前后摘要） |
| 测试门禁通过 | **未判定**（未运行测试；配置层证据见 §6） |
| 全量回归通过 | **未判定**（未运行） |
| **独立验收** | **BLOCKED** |

### 18.4 阶段 A 结果（不改变 BLOCKED 总判定）

A1 基线复核 ✅、A2 数据库隔离 ✅（静态证据充分）、A3 门禁加载 ✅（entry point + 模块可导入 + 三 hook 齐备）。**这三项通过不构成「阶段 A = PASS」**——A4 的 PASS 要求「测试环境隔离**及运行条件**充分证明」，而运行条件中至少四项未满足：门禁语义缺口（§6.1）、必须用 venv（§6.3）、需生产库哈希前后比对（§3.3）、需动态确认插件实际加载（§6）。故 A4 = `CONDITIONAL`，阶段 B 停止。

### 18.5 解除 BLOCKED 的最小路径

1. 负责人书面裁定十四条标准表的合规来源（建议 §5.4 选项 A）；
2. 把该表正式收录进整合报告或架构设计文档（或出具等效批准文件）；
3. 明确 §17.2 的 S-01~S-08（含 Git 锚点、门禁语义缺口、生产库哈希比对授权、venv 约束）；
4. 重启 JMR-01 阶段 B。

---

## 19. 停止声明

**JMR-01 本轮工作已完成并立即停止。**

- 阶段 A 已完成，结论 `CONDITIONAL`；**最终独立验收结论 `BLOCKED`**（§18）；
- **阶段 B 未启动，未运行任何测试**；
- 未进入 JMR-02 / JMR-03 或任何并行开发任务；
- **未宣布 JarvisAI 2.0 P2 阶段验收通过**；
- 等待**项目负责人与 ChatGPT** 共同审查本报告的 BLOCKED 判定与解除路径。

---

*本报告为独立验收成果。所有【已核实】结论均附本轮真实命令输出或源码行号；所有【未执行】项明确标注，未被当作结论使用；历史数字均标注来源且未复跑。*
