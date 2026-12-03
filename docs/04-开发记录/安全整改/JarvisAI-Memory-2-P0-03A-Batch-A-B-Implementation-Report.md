# JarvisAI Memory 2.0 · P0-03A 批次 A+B 安全防线实施报告

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A 批次 A+B（测试防线 + 安全专项测试） |
| 上游依据 | `JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md`、`P0-03-Implementation-Report.md` |
| 授权范围 | 用户已授权批次 A+B 开发实施；**批次 C 明确不实施** |
| 执行方式 | 团队 `software-jarvisai-p0gap`：主 Agent 统筹 + 子 Agent A / B / C / D |
| 执行时间 | 2026-11-12 14:20 – 16:18 GMT+8 |
| 工作区 | `D:\JarvisAI` |
| 最终全量测试 | **`342 passed / 0 failed / exit 0`**（当前磁盘版本，16:15:33–16:17:37，118.93s） |
| 生产库 | 三件套 SHA-256 / size / mtime 与基线逐字一致；本团队全程零连接、零 SQL（不等于生产库绝对零访问，验证边界见 §12） |
| 最终状态 | **实施完成，等待用户与 ChatGPT 独立验收** |

---

## 0. 标注体系与证据口径

| 标注 | 含义 |
| --- | --- |
| `[源码]` | 逐行读到的源码事实，附 `文件:行号` |
| `[实测]` | 主 Agent 本机真实命令输出（Git 只读、文件元数据、SHA-256、pytest 回显） |
| `[测试结果]` | pytest 实际执行结果；转述他人执行时标 `[测试结果·转述]` |
| `[静态审查]` | 只读源码/静态分析结论，**不是运行结果** |
| `[未验证]` | 推论或需执行才能确认 |
| `[风险]` | 残留风险 / 覆盖缺口 / 需裁决事项 |

**关键口径**：`[源码]` 只证明「测试代码里写了这条断言」，不证明「断言通过」；凡「通过」结论必须同时附 `[测试结果]` 回显与执行方。上游报告中的 318 / 342 passed 一律带来源后缀，不冒充本轮新实测。**「三件套首尾哈希一致」只证明检测结束时状态未变，不证明全程零访问或文件系统零副作用。**

---

## 1. 任务背景与目标

依据 P0-03A 独立评审报告，正式实施批次 A（长期测试安全防线）与批次 B（安全专项测试）。目标不是增加测试数量，而是建立一套可持续执行、能主动发现安全违规的测试体系：避免未来新增测试、导入模块或运行脚本时意外连接生产数据库、修改生产数据或产生文件系统副作用。

最高原则：数据安全优先于开发进度，安全证据优先于测试数量，用户授权优先于 Agent 自主决策。

## 2. 实施范围和授权边界

**允许**：读源码/测试/审计报告；改测试基础设施；新增测试辅助函数与临时库工厂；增加 AST 扫描与安全检测；增加 SQL 事件计数；增加临时库完整性检查；在严格隔离环境执行 pytest；创建本报告。

**绝对禁止**（全程遵守）：连接/打开/复制/备份/恢复生产库；对 `jme/data/jme.db*` 执行 SQL/PRAGMA/数据库检查；迁移/回滚/初始化/重建；启动服务或调生产 API；读生产 `.jme_token` 内容或生产记忆内容；改生产配置或系统/用户环境变量；删除覆盖重建数据库文件；清理其他阶段改动；Git 写操作。

**文件范围**：`jme/tests/conftest.py`、`jme/tests/test_startup_safety.py`、`jme/tests/_fixtures/schema_factory.py`；按任务书第六节允许新增 `jme/tests/` 下测试文件并说明原因（见 §7）。批次 C 全部排除项（启动保护、`connection.py` 全局 pragma、`current_version()`、backup/restore、`initial_import.py` 业务修复、v5 副本验证、App 侧 TS）一律未动。

## 3. 多 Agent 分工及完成情况

| 角色 | 成员 | 职责 | 完成状态 |
| --- | --- | --- | --- |
| 主 Agent | 齐活林（team-lead） | 读报告、盘点 Git、拆批次、分配权限、审核结果、阶段 5 验收、生成报告 | 完成 |
| 子 Agent A | `software-qa-engineer` | 批次 A，唯一改 `conftest.py` | 完成（967 行交付，后被第三方并发重写，见 §6） |
| 子 Agent B | `agent-b-safetytests` | 批次 B，改两个测试文件 + 新增自检文件 | 完成 |
| 子 Agent C | `software-architect` → 主 Agent 兜底 | 只读独立安全审查（8 检查点） | **worker 无法恢复，8 项审查由主 Agent 完成，见 §13.2（独立性限制已标注）** |
| 子 Agent D | `agent-d-reportqa` | 只读复核测试设计与报告 | 完成，意见见 §13 |

`[风险]` 子 Agent C 的 worker 无法自动恢复（transcript 自 14:04:44 无写入、两次唤醒消息无输出）；按任务书第三节规则 5，其 8 项审查由主 Agent 兜底完成并写入 §13.2，**独立性弱于原计划的独立 Agent 审查**，建议最终验收时另派独立方复核。

**实际模型** `[实测]`：任务书第十一节推荐的 GPT-6 High / DeepSeek V4.1 Flash / GLM-5.3-Flash 在本平台 Agent 调度中不可指定（团队工具要求默认模型）；实际使用默认模型，角色为 `software-architect` / `software-qa-engineer` / `general-purpose`。

**协作异常** `[风险]`：15:25–15:45 与 16:10:06，三个既有测试文件被**本团队之外的第三方任务并发重写**，导致子 Agent B 首版 16 例被覆盖。主 Agent 按任务书第九节触发硬停止、只做只读调查与报告，用户授权继续后改为「新增独立文件、不修改已有文件」的隔离写入面方案。详见 §6、§14。

## 4. 实施前 Git 工作区状态

`[实测]` 阶段 1 `git -C D:\JarvisAI status --short`：44 个其他阶段 `M`、2 个已暂存 `D`（`JarvisAI.zip`、`jme/data/jme-server.err`）、大量 `??`（`.workbuddy/`、`src/features/**`、`deliverables/reports/**` 等）。P0-03 的 9 文件改动混在其中。

三个目标文件当时状态：`conftest.py` 为 `M`（P0-03 版本，diff 106/5、179 行、mtime 12:06）；`test_startup_safety.py` 与 `_fixtures/schema_factory.py` 为 `??`（P0-03 新增）。`[实测]` `JME_DATA_DIR` / `JME_API_TOKEN` 均 UNSET。生产库三件套 size 245760 / 32768 / 914672，mtime 分别为 11-11 11:28:45 / 23:52:10 / 19:14:29，与 P0-02A 基线一致。未覆盖任何既有工作、未执行 Git 写操作。

## 5. 批次 A 具体实施内容

`[源码]` 最终 `conftest.py` 1150 行（diff 1078/5），含：

- **A-1 全 `jme/**/*.py` AST 扫描**：`p0_scan_tree(JME_ROOT)` 单次扫 110 个 `.py`（`utf-8-sig` 读，scratch 两文件带 BOM 可解析）。`P0_RULES` 12 条（`call:sqlite3.connect` / `create_engine` / `db_manager` / `load_settings` / `literal:prod_db_path` / `jme_data_dir` / `jme_token` / `prod_api_url` / `module_level_db_call` / `dangerous_file` / `import:subprocess` / `import:scratch_module`），每条写明 `boundary`（`getattr` / `importlib` / 字符串拼接 / 动态导入属检测边界，未宣称完全覆盖）。`ast.parse` 失败抛 `P0AstScanError`，无静默跳过。
- **两档设计（主 Agent 裁定）**：档 1 —— `tests/**` 违规经 `P0_ALLOWLIST` 豁免后仍有残留即 `pytest.exit(returncode=2)`，打印 `文件:行号 [规则名]`；`P0_HARD_RULES={"import:scratch_module"}` 永不可豁免。档 2 —— `jme/` 根 / `app/**` / `scripts/**` 的 findings 记入已知风险清单并聚合输出，**不因文件存在而让会话失败**（否则两个既存危险脚本会让每次测试挂掉）；真正 fail-closed 落在「`tests/**` import `scratch_check`/`scratch_probe`」上。
- **白名单** `P0_ALLOWLIST` 12 条 = 具体文件 + 具体规则 + `status` + 允许原因，无目录级宽泛排除；R-1 追加 `symbols` 精确收窄（如 `tests/test_startup_safety.py` 的 `call:sqlite3.connect` 仅放行 `_ro_conn`）。`P0_SCAN_EXCLUDE_DIRS` 仅剪枝 `.venv`/`site-packages`/缓存树，是遍历边界非检测豁免。
- **A-2 环境隔离**：sessionstart 快照所有 `JME_*` → 清空 → 数据目录变量指向 pytest `getbasetemp()`、`JME_API_TOKEN=TEST_TOKEN`；autouse 每用例复核；`pytest_sessionfinish` 的 `finally` + `config.add_cleanup` + sessionstart 的 `except BaseException` 三重恢复（针对 pytest 9.2.0 `wrap_session` 只在 `initstate>=2` 调 sessionfinish 的特性）。
- **A-3** session 级把 `app.config.load_settings` patch 为抛 `RuntimeError("P0-03A: 测试默认禁止 load_settings")`，遍历 `sys.modules` 修已固化绑定，`@pytest.mark.allow_load_settings` opt-in；未改 `config.py`。
- **A-4** session 级 patch `DatabaseManager.__init__`，从 `database_url` 剥前缀/查询串、`Path.resolve()` 规范化、`is_relative_to(session_tmp_root)` 判定，白名单外抛 `P0DbPathError`，在真实 `mkdir` 之前；`database_url` 为空时回退 `data_dir` 仍走同一白名单；纯路径比较，未对生产路径 `exists()` 探测。
- **R-2/R-4** `pytest_collection_modifyitems`（`>= _P0_SAFETY_CASE_COUNT`=27 下限判定，防 `-k`/`--ignore` 过滤安全用例）、收集期 `confcutdir`/`PYTEST_ADDOPTS`/`PYTEST_PLUGINS` 检查。
- 原 P0-03 三件套 SHA-256 会话守卫与 6 个 fixture 保留。

`[实测]` 阶段 2 门禁（主 Agent 独立复核）：`pytest tests/ -o addopts= -q` → `318 passed, 1 warning in 128.11s / exit 0`；AST 扫描 109 个 `.py`、档 1 命中 19 / 豁免后违规 0、档 2 已知风险 33。`[源码]` 作用域声明写在 docstring / 规则表 / 会话输出三处：**AST 黑名单只是测试阶段防线，不能阻止普通 Python 进程导入危险脚本**。

## 6. 批次 B 具体实施内容与并发覆盖事件

`[源码]` 最终 `test_startup_safety.py` 957 行 / 19 个 `def test_`（参数化后 27 例）、`_fixtures/schema_factory.py` 725 行 / 6 个 `p0_*` helper；新增 `test_p0_defense_selfcheck.py` 195 行 / 10 例。

**已由现有 27 例覆盖** `[源码]`：
- `test_g1_real_gate_blocks_all_writes`（`:357`）：先断言 4 个真实方法引用已装回，再 `_assert_all_entries_blocked`（4 入口抛阻断 + `_SqlCounter` `ddl==0 and dml==0`），再 `after == before` 五维状态全等，最后 `p0_make_ro_snapshot_copy` 前后只读副本 `PRAGMA integrity_check=="ok"` + 两份副本 SHA-256 字节全等。
- `_SqlCounter`（`:199`）双挂实例级 + 类级 `Engine` 的 `before_cursor_execute`，按 11 个写首词分 DDL/DML，未识别首词记入 `statements` 且「绝不默认当成安全读」；docstring 逐字保留六条「不能证明」。
- P1-01~05 共 14 例：`init_db` 运行时拒绝 2（`SystemExit(2)` + capsys 逐字 + `_snapshot_tree` 前后全等 + 5 个 boom 零触发）、`import --dry-run` 五维前后全等 2、`export` 不迁移 2、`health` 特征刻画 4、`G-5` sys.modules 探针 4。
- G-2 零连接、G-3 静态隔离、G-4 会话守卫保留。

**新增自检文件 10 例**（`test_p0_defense_selfcheck.py`）：A-6 九例（`clean=[]`、tmp 路径允许并返回规范化 Path、生产路径拒绝 `P0DbPathError`、源码串命中 `call:sqlite3.connect`+`literal:prod_db_path`、`import scratch_check` 命中硬规则、语法错误 `P0AstScanError`、`p0_scan_tree` 坏文件 fail-closed、env 快照精确还原、默认配置不回退 + A-3 guard 抛错）+ B-6 一例。`[源码]` 全部敏感字面量分片拼接，且新文件不在 `P0_ALLOWLIST`；`[测试结果]` 会话 AST 扫描显示档 1 命中 29 / 豁免后违规 0。

**并发覆盖事件** `[实测]`：
| 时点 | 事件 |
| --- | --- |
| 15:25–15:39 | 第三方重写三文件，引入 R-1~R-4 与 27 例版本；子 Agent B 首版 16 例被覆盖 |
| 15:40:55 | 检测到活跃 `python.exe -m pytest`（PID 3872/21228，父进程为 codebuddy shell payload）；15:41 已退出 |
| 15:42–15:50 | 主 Agent 按第九节硬停止，只做只读调查；`agent-b-safetytests` 确认暂停且否认启动该 pytest 进程 |
| 15:45 | 第三方再次改写 `schema_factory.py` / `test_startup_safety.py` |
| 15:59 | 用户授权继续；改为新增独立文件方案，B 落盘 `test_p0_defense_selfcheck.py` |
| 16:10:06 | `conftest.py` 再次被并发改写（sha `43a715aa…` → `24300b68…`，1150 行，diff 895→1078） |
| 16:15–16:17 | 主 Agent 对**当前磁盘最终版本**重跑全量，342 passed / exit 0 |

`[风险]` 并发写入者归属未查明；已排除本团队全部成员。当前无活跃写入/测试进程 `[实测 16:17:37]`。

## 7. 修改文件清单

| # | 文件 | 状态 | 行数 | SHA-256 前缀 |
| --- | --- | --- | --- | --- |
| 1 | `jme/tests/conftest.py` | `M` | 1150 | `24300b68…` |
| 2 | `jme/tests/_fixtures/schema_factory.py` | `??`（P0-03 新增，本轮扩展） | 725 | `4800ef21…` |
| 3 | `jme/tests/test_startup_safety.py` | `??`（P0-03 新增，本轮扩展） | 957 | `48e726c0…` |
| 4 | `jme/tests/test_p0_defense_selfcheck.py` | `??`（**本轮新增**） | 195 | `92fbec2c…` |

`[实测]` `git status --short` 仅上述 4 项为本任务相关；工作区其余 `M`/`??` 均为其他阶段既有改动，未清理、未覆盖、未提交。

**新增文件理由**（任务书第六节要求）：15:25–15:45 三个既有文件被第三方并发重写，恢复写入会再次冲突；且现有 27 例已覆盖 B-1~B-5 / P1-01~05，只需补 A-6 与 B-6 两类缺口，隔离写入面是最低风险方案。理由已写入该文件 docstring。

## 8. 每个文件的具体修改说明

- **`conftest.py`**：见 §5。7 个公共接口签名无改名：`p0_scan_source(source,*,filename,scope)`、`p0_scan_tree(root,*,scope)`、`p0_is_db_path_allowed(database_url,*,tmp_root)`、`p0_assert_db_path_allowed(...)`、`p0_snapshot_jme_env()`、`p0_restore_jme_env(snapshot)`、`P0AstScanError` / `P0DbPathError` / `P0_ALLOWLIST`。除 restore 外均为纯函数。
- **`schema_factory.py`**：新增 `p0_bind_tmp_config`（把工厂临时根绑定到 pytest session tmp）、`p0_safe_ro_connect`（只读 URI）、`p0_capture_five_way`（三件套 SHA / `sqlite_master` / 逐表 COUNT / 目录清单 / token 文件）、`p0_make_ro_snapshot_copy`（`mode=ro` 源 + `Connection.backup()`，源/目标双断言在 tmp root 内）、`p0_load_script_module`；`_assert_temp_db()` 保留并叠加 A-4 判据；两处 `MIGRATION_V6_ROLLBACK_SQL` 遍历执行前逐条校验临时库边界。
- **`test_startup_safety.py`**：见 §6 的 27 例清单；`_ro_conn` 薄封装下沉到工厂以配合 R-1 `symbols` 收窄；`_NoDisposeManager` 避免 WAL checkpoint 造成假阴性。
- **`test_p0_defense_selfcheck.py`**：见 §6 的 10 例；全部为纯字符串 / Path / 环境字典 / 临时库断言。

## 9. 新增测试用例及覆盖目标

| 批次 | 新增用例 | 覆盖目标 |
| --- | --- | --- |
| B（27 例版） | 14 例 P1-01~05 | init_db 运行时拒绝、脚本 dry-run 零写、export 不迁移、health 连接/建表/pragma 刻画、sys.modules 延迟导入防绕过 |
| B（新增文件） | 10 例 A-6 九 + B-6 一 | 防线自身七类正反场景 + 服务层 dry-run 缺陷复现 |

`[静态审查]` 子 Agent D 裁定：A-6 七类全覆盖、均有实质断言，无「仅查存在性」缺陷；B-6 按真实值断言恰当（下详）。

## 10. 专项测试命令和实际结果

`[实测]` 主 Agent 阶段 5 按任务书顺序执行（均 `cd D:\JarvisAI\jme`，`python.exe -B`，`-o addopts= -q`）：

| # | 命令 | 结果 |
| --- | --- | --- |
| 5-1 | `pytest tests/test_p0_defense_selfcheck.py -k a6` | `9 passed, 1 deselected / exit 0`（1.12s） |
| 5-2 | `pytest tests/test_p0_defense_selfcheck.py -k b6` | `1 passed, 9 deselected / exit 0`（2.31s） |
| 5-3 | `pytest tests/test_startup_safety.py` | `27 passed / exit 0`（2.40s） |
| 5-4 | `pytest tests/test_db.py tests/test_backup_restore.py tests/test_security_gate.py tests/test_security_fix_b1.py` | `92 passed / exit 0`（12.71s） |
| 5-5 | `pytest tests/` | `342 passed, 1 warning in 104.14s / exit 0` |

前置确认 `[实测]`：`JME_DATA_DIR=<unset>`、`JME_API_TOKEN=<unset>`、无 uvicorn/pytest/`-m app` 进程、三件套 size/mtime 与基线一致。唯一 warning 为既有 `StarletteDeprecationWarning`。

`[测试结果·转述]` 子 Agent B 自测：新文件 `10 passed / exit 0`（0.81s）、全量 `342 passed / exit 0`（92.99s）；`[测试结果·转述]` 阶段 2 批次 A 门禁 `318 passed / exit 0`（主 Agent 已独立复核，见 §5，故此条同时是主 Agent `[实测]`）。

## 11. 全量 pytest 命令和实际结果

**当前磁盘最终版本的验收回显** `[实测]`（因 `conftest.py` 于 16:10:06 被并发改写，阶段 5-5 结果可能不对应最终版本，故重跑）：

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -B -m pytest tests/ -o addopts= -q
→ 342 passed, 1 warning in 118.93s (0:01:58) / EXIT=0
执行时间 16:15:33 → 16:17:37
```

`[实测]` 执行后四文件哈希未变（`24300b68…` / `4800ef21…` / `48e726c0…` / `92fbec2c…`）；生产库三件套 size/mtime 未变。`[实测]` `sha256sum`：`jme.db 32d034c6…`、`jme.db-wal f9027b81…`、`jme.db-shm b547a9d9…`，与 P0-02A 基线逐字一致。

`[静态审查]` 计数自洽：342 = 318（阶段 2 基线）+ 14（批次 B 补测）+ 10（新增自检文件）；`test_startup_safety.py` 19 个 `def test_`，G-1 参数化 8 + auto_drop 2 + 其余 17 = 27，与 `_P0_SAFETY_CASE_COUNT=27` 一致。数字自洽只佐证转述可信，**不替代回显**。

## 12. 生产数据库零访问的证据与验证边界

**采取的隔离措施** `[源码]`：① `settings`/`manager` fixture 全部指向 pytest session `tmp_path`；② A-4 `DatabaseManager.__init__` 路径白名单在 `mkdir` 前拦截越界；③ A-3 `load_settings` 默认拒绝；④ 档 1 AST fail-closed + `import:scratch_module` 硬规则；⑤ `_assert_temp_db` / `p0_make_ro_snapshot_copy` 双路径断言；⑥ 会话守卫只做文件系统只读采样。

**证据** `[实测]`：三件套 SHA-256 / size / mtime 在实施前、阶段 2 后、阶段 5 五项后、最终重跑后四次采样全部一致；`JME_*` 全程 UNSET；无服务/API 调用；未执行任何生产库 SQL/PRAGMA/迁移/备份/恢复；未读取 `.jme_token` 内容或生产记忆内容。

**验证边界** `[风险]`（不得扩大）：
- 会话守卫只比 sessionstart / sessionfinish 首尾快照，**不能证明全程未被打开**；纯 SELECT、`mode=ro` 打开（可能触碰 `-shm`）、写后复原、文件创建再删除均不可检出；未采集 atime；不覆盖 `.jme_token`、`backups/**`、`exports/**`、`logs/**`。
- AST 黑名单只是**测试阶段**防线，不能阻止普通 Python 进程导入 `jme/scratch_check.py`（`:2` 可写直连生产库）或 `scratch_probe.py`（`:3/:5` 读 token + 调生产 API）；动态 `getattr`/`importlib`/字符串拼接属检测边界。
- 临时库 A/B 级结论（`integrity_check=ok`、DDL/DML=0）**不得外推到生产库**；生产库证据天花板是 C 级首尾一致性 + 源码调用链 + 运行纪律。
- 因此本报告**不声称生产库绝对零访问**，只陈述上述隔离措施与可复核证据。

## 13. 独立安全审查意见

### 13.1 子 Agent D（测试与报告复核，已完成）

`[静态审查]` D 明确声明本轮零 `[实测]`、零本轮 `[测试结果]`，全部结论来自只读 Read/Grep；318/342/10 passed 一律按 `[测试结果·转述]` 处理。D 当时将阶段 5 输出标为 `[未验证·待并入]`；经本次复核，主 Agent 已用 §10（阶段 5 五项）与 §11（当前磁盘最终版本重跑 `342 passed / 118.93s / 16:15:33→16:17:37`）的 `[实测]` 回显并入，该标注更新为「已并入」。

D 的六点裁定：
1. **测试是否真正验证预期行为 —— 通过（附 2 处边界）**：`test_g1` 先断言真实方法引用装回、再 4 入口抛阻断、再五维状态全等、再两份副本 `integrity_check` + 字节全等；`_SqlCounter` 双挂 + 去重 + 分类 + 六条不能证明。`[风险]` `migrations.py:731` 的 `inspect_schema()` 走裸 `sqlite3.connect(mode=ro)` 不经 Engine，计数器抓不到其 SELECT（纯读，已登记边界）。
2. **是否只查返回值不查副作用 —— 通过**：逐例核对文件树/库哈希/表结构/记录数前后对比。`[源码]` `test_health_*` 4 例明确不断言三件套 SHA 全等，**属设计取舍非遗漏**（`connection.py:25` 的 `PRAGMA journal_mode=WAL` 会让新库切 WAL、库字节变化）；`[风险]` 报告不得把 health 4 例写成「零副作用通过」，它们是行为特征刻画。
3. **是否依赖生产配置 —— 通过（附边界）**：四文件内无裸 `load_settings()`、无默认 `Settings()`、无完整 `JME_DATA_DIR`/`.jme_token` 字面量；A-3 guard 与 A-4 判据均有直接测试。`[风险]` 动态调用不覆盖；**A-4 端到端反向用例缺口**（无「构造指向生产路径的 `DatabaseManager` 应抛 `P0DbPathError`」的用例，只测纯函数），列 `[未验证]`。
4. **是否使用临时数据库 —— 通过**：所有 manager/settings/tmp_path/copy 均在 pytest session tmp root 内；生产库三件套仅被 `_snapshot_prod_db` 做纯文件系统只读采样。
5. **测试结果是否有实际执行证据 —— 需明确区分**：`[风险]` 最大风险是把「源码里有 assert」写成「跑过且通过」、把上游转述写成「本轮实测」。D 当时给出的正确范式：`[源码] test_startup_safety.py:319 写了 counter.ddl==0 and counter.dml==0；[测试结果·转述] 342 passed 含该用例（本 Agent 未复现）`。主 Agent 补：现已有 §11 `[实测]` 342 passed 回显，可按同口径把 `[测试结果·转述]` 升级为 `[测试结果]`；本报告 §0/§10/§11 已按此口径处理。
6. **报告标注是否准确 —— 通过（D 二次复核完成）**：报告生成后 D 只读复核 §0/§10/§11/§13.1/§14/§15/§16/§18，六条全部通过；未发现把静态分析写成实测、把上游转述冒充本轮实测、把 ❌ 项打成 ✅ 或宣称生产库绝对零访问；提出 6 条措辞修订与 1 条补充，主 Agent 已全部采纳。D 声明其复核为 `[静态审查]`，阶段 5 / 重跑 / 哈希事实对 D 仍是 `[实测·转述]`。

D 的三个具体裁定：
- **B-6 `imported == 1`**：`[源码]` `initial_import.py:40-42` 无条件 `_ensure_source()` → `:27` `service.create(...)` INSERT；`:64 imported += 1` 在 `:65 if dry_run:` **之前**。真实行为是 `memory_sources` 0→1 且 `imported==1`。按真实值断言是 characterization test 的正确写法，若写 `==0` 反而会掩盖缺陷；**不构成测试弱化**。`[风险]` 须标明这是「按缺陷行为断言的复现型用例」，不得解读为 dry-run 零写或正确导入。
- **A-6 七类正反场景**：全覆盖、均有实质断言。`[未验证]` ③/④ 是把拼接源码串喂给 `p0_scan_source`，无「新增真实违规文件即被会话拦截」的端到端反向用例；①/② 只测纯函数，不等于 A-4 运行时 guard 端到端拦截。
- **验收打勾**：A/B/C 各判据（除下条）均 ✅，依据是 `[源码]` 断言存在 + `[测试结果·转述]`；**「迁移拒绝路径不触发 Schema 检查」❌ 打不上勾** —— `migrations.py:731` 无条件 `inspect_schema()`、`:672` 裸只读连接；`_assert_all_entries_blocked`（`:317-318`）接受两种异常如实反映现状，没有伪装成「不触发检查」。

D 对报告的红线建议已全部采纳：禁止「本轮实测 342 passed」式表述而不附来源；禁止把 `[文档结论]` 当作批次 B 后现状；上游「P1-06 部分达成 / P1-07 未达成」已被批次 B 的 `_SqlCounter`（`:199`）与 G-1 副本 `integrity_check`（`:386-390`）推翻，但依据须写 `[源码]` + `[测试结果]`，不得写成新实测；三件套 SHA 只标「首尾一致」，不得写成 L3 文件系统零副作用。

### 13.2 独立安全审查（8 检查点）

**执行方说明** `[风险]`：原定子 Agent C（`software-architect`）transcript 自 14:04:44 后无写入，两次唤醒消息均未产生输出，判定 **worker 无法自动恢复**。按任务书第三节规则 5「如果 Agent 团队模式不可用，主 Agent 应按上述分工依次调用或协调不同 Agent 完成工作」，以下 8 项由**主 Agent** 独立执行，证据为只读源码与只读命令输出；**独立性弱于原计划的独立 Agent 审查**，建议用户与 ChatGPT 最终验收时另派独立方复核本节。

| # | 检查点 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 生产数据库访问路径 | **有旁路** `[风险]` | `[源码]` `jme/scratch_check.py:2` 可写直连 `D://JarvisAI//jme//data//jme.db`；`scratch_probe.py:3` 读 `.jme_token`、`:6` `urllib.request.urlopen` 调生产 API；二者位于 `jme/` 根且 `conftest.py:57-60` 把 JME_ROOT 插入 sys.path。档 2 已知风险清单与 `tests/**` import 禁令已生效，但普通 Python 进程不受 AST 约束 |
| 2 | AST 是否覆盖 `jme/` 根 | **通过** | `[源码]` `p0_scan_tree(JME_ROOT)`（`conftest.py:608`）、`_p0_iter_py_files`（`:519`）、`P0_SCAN_EXCLUDE_DIRS`（`:114-128`）仅含 `.venv`/`venv`/`site-packages`/`node_modules`/`.git`/`.pytest_cache`/`__pycache__`/`.mypy_cache`/`.ruff_cache`/`.tox`/`build`/`dist`，全为第三方与缓存树；`[实测]` 阶段 2/5 回显档 2 实际捕获 scratch 两文件 |
| 3 | 模块导入触发数据库连接 | **测试会话内通过**，会话外 `[风险]` | `[源码]` `module_level_db_call` 命中 `scratch_check.py` 8 处；`P0_HARD_RULES={"import:scratch_module"}`（`:206`）不可豁免；`tests/**` 出现该 import 即 `pytest.exit`（`:636`/`:895`）。普通 Python 进程不受限 |
| 4 | 环境变量泄漏 | **通过** | `[源码]` sessionstart 快照/清空/重定向（`:1000-1006`）、`config.add_cleanup`（`:987`）、`except BaseException → _p0_cleanup_session`（`:1010-1012`）、sessionfinish `try/finally`；`[实测]` `JME_*` 执行前后均 UNSET；`[测试结果]` `test_a6_08` 精确还原、`test_a6_09` guard 抛错 |
| 5 | 数据库路径白名单绕过 | **通过（附边界）** | `[源码]` `_p0_parse_db_path`（`:694` `Path.resolve()`）、`_p0_assert_impl`（`:711-720` `is_relative_to(root)`）、`_p0_guard_dbm_init`（`:747-763` 在真实 `__init__` 前，空 URL 回退 `data_dir` 仍走白名单）；`[测试结果]` `test_a6_02/03` 正反断言。`[风险]` `:memory:` URL 放行（不创建文件），且无 A-4 端到端反向用例（U-04） |
| 6 | sqlite3 / SQLAlchemy 绕过 | **已知路径受控**，动态调用 `[风险]` | `[源码]` 测试侧裸连接 7 处（`test_backup_restore.py:49`、`schema_factory.py:172/183/291/295/298/345`），均由 `P0_ALLOWLIST` 的 `symbols` 精确收窄（`:242-266`/`:314`/`:321`）+ `_assert_temp_db()` / `_p0_assert_path_in_tmp_root()` 护栏；全仓 `create_engine` 仅 `app/database/connection.py:37`。规则 `boundary` 明确记录 `getattr`/`importlib`/字符串拼接/动态导入不覆盖 |
| 7 | 测试自身文件系统副作用 | **通过（测试代码层）** `[风险]` | `[源码]` `-B` 抑制 `.pyc`；所有临时库/副本在 tmp root；`_export_fixtures` 预热连接池只作用于 tmp 库；会话守卫只做 `exists/stat/open(rb)` 只读采样。`.pytest_cache` 与 tmp 目录本身仍是文件系统写入，只是不在生产目录 |
| 8 | AST 误报/漏报/易绕过 | **通过（附边界）** | `[源码]` `utf-8-sig` 读、`P0AstScanError` 对解析/读取/遍历失败一律抛（`:425`/`:527`/`:533`/`:551`/`:558`），无 `except: pass`；R-1 `symbols` 收窄避免误报；`[实测]` 110 个 `.py` 全解析成功、档 1 命中 29 / 豁免后违规 0。`[风险]` `-k`/`--confcutdir`/`--noconftest` 与动态调用属检测边界 |

**两个缺口裁定**：
- **R-2 `forced=False`** —— **不阻塞任务书验收**，列为 P1 后续修复项（U-03 / RK-04）。`[源码]` `pytest_collection_modifyitems`（`conftest.py:915`）的 `is_full_default` 比较在 `config.args` 为绝对路径时未命中，`forced=False` 使 `>=27` 判定未实际触发；但档 1 AST、R-3/R-4 与会话守卫仍生效，安全用例未被过滤，`[实测]` 342 passed 含 27 例。改 `conftest.py` 归子 Agent A，本轮未授权。
- **两个未授权修复项** —— 把 `migrations.py:731` 与 `initial_import.py` 的问题列入 §15 **处理恰当**：任务书第六节明确排除迁移入口与业务代码修改，第九节要求「停止后只允许只读调查和报告，不得擅自修复超出授权范围的问题」。主 Agent 未改生产代码、未弱化测试掩盖，符合「用户授权优先于 Agent 自主决策」。

## 14. 未解决问题

| # | 事项 | 状态 |
| --- | --- | --- |
| U-01 | 子 Agent C worker 无法恢复，8 项审查由主 Agent 兜底完成（§13.2）；**独立性弱于原计划**，建议最终验收另派独立方复核 | `[风险]` |
| U-02 | 并发写入者归属未查明（已排除本团队全部成员）；16:10 后无活跃进程，但不能保证不再启动 | `[风险]` |
| U-03 | **R-2 `forced=False`**：`pytest tests/` 全量命令形式下 `config.args` 为绝对路径，未命中 `is_full_default` 比较，R-2 打印「安全专项未收集，当前为单文件调试模式」，`>=27` 下限判定未实际触发。属第三方新增 R-2 机制缺陷，不在本任务验收项内；改 `conftest.py` 归子 Agent A，本轮未授权改 | `[风险]` |
| U-04 | A-4 端到端反向用例缺口（只测纯函数） | `[未验证]` |
| U-05 | A-6 ③/④ 无「新增真实违规文件即被会话拦截」的端到端反向用例 | `[未验证]` |
| U-06 | health 4 例是特征刻画：`/health` 未认证、连库两次、触发全局 `PRAGMA journal_mode=WAL`；不创建 `schema_migrations` | `[源码]` + `[风险]` |
| U-07 | `test_p0_defense_selfcheck.py` 的 B-6 是按缺陷行为断言的复现型用例，不是通过型验收 | `[风险]` |
| U-08 | 临时副本 `integrity_check` 只对 tmp 库，生产库永不可外推 | `[风险]` |
| U-09 | P0-03A §14 八项待决（P0-05 启动保护方案 B、P2-07 口径统一、第三个关键风险待用户补充等）仍未裁定 | `[风险]` |
| U-10 | `conftest.py:35-43` 自行登记的 R-1~R-4 已知未达项：类级 `Engine "connect"` 路径检查未实现、档 2 改 fail-closed 未实现、scratch 文件清理未实现、`--noconftest` 无法自防 | `[源码]` + `[风险]` |
| U-11 | 生产库 v5 未通过副本独立验证；备份/恢复入口未整改；批次 C 全部排除项未动 | `[基线]` + `[风险]` |
| U-12 | A-3 guard 的动态 `getattr` / `importlib` / 字符串拼接绕过无法静态证明被挡 | `[未验证]` |

## 15. 已发现但未授权修复的问题

| # | 问题 | 准确位置 | 未授权原因 |
| --- | --- | --- | --- |
| N-01 | `apply_pending()` 在抛阻断前仍执行只读 Schema 检视，导致验收项「迁移拒绝路径不触发 Schema 检查」**无法达成** | `jme/app/database/migrations.py:728-740`（`:731 inspection = self.inspect_schema()`）、`:672` 裸只读连接 | 属任务书第六节明确排除的**迁移入口修改**，且规定「必须停止并等待用户重新授权」。本轮只做特征刻画 + 记录位置，未改生产代码。修复需删 `:731` 并把 `PartialMigrationDetected`（`:591-592`）归位给离线诊断入口，建议与 P2-02 接口分离同批 |
| N-02 | 服务层 `run_import(dry_run=True)` 仍写入 `memory_sources` 一行且 `imported` 计数递增 | `jme/app/services/initial_import.py:40-42` → `:27` `service.create(...)`；`:64 imported += 1` 位于 `:65 if dry_run:` 之前 | 属业务逻辑修复、任务书 B-6 明确「不得擅自修改服务层业务逻辑」；本轮只在 tmp 临时库复现（`before=0 / after=1 / imported=1 / dry_run=True`），列为后续修复任务 |
| N-03 | `jme/scratch_check.py:2` 可写直连生产库、`scratch_probe.py:3/:5` 读生产 token 并调生产 API | `jme/` 根 | 删除/改写越出本任务文件清单，需单独审批；当前仅纳入 AST 档 2 已知风险清单 + `tests/**` import 禁令 |
| N-04 | 启动保护（`start.ps1` / `start_lan_test.ps1` 代码级 fail-closed）、`connection.py` 全局 WAL 监听、`current_version()` 访问整改、backup/restore 整改、App 侧 TS 自动迁移 | 批次 C 排除项 | 任务书明确「本次不实施批次 C」 |

## 16. 剩余风险

| ID | 风险 | 等级 | 说明 |
| --- | --- | --- | --- |
| RK-01 | 第三方并发写入者未查明、可能再次覆盖测试文件 | **P0** | 已发生 4 次覆盖；当前无活跃进程，但无机制保证 |
| RK-02 | 「三件套首尾哈希一致」不等于全程零访问 / L3 零副作用 | **P1** | 见 §12 验证边界 |
| RK-03 | AST 黑名单不阻止普通 Python 进程导入危险脚本 | **P1** | 作用域声明已写在 docstring / 规则表 / 会话输出 |
| RK-04 | R-2 `forced=False` 使收集期计数判定在常用全量命令形式下不触发 | **P1** | 档 1 AST / R-3 仍生效，安全用例未被过滤 |
| RK-05 | `/health` 未认证连库 + WAL pragma（批次 C 排除项未修） | **P1** | 第一阶段靠运行纪律「不启动服务、不调 API」 |
| RK-06 | A-4 / A-6 端到端反向覆盖缺口 | **P2** | 见 §14 U-04 / U-05 |
| RK-07 | 工作区混有 44 个其他阶段 `M` 与大量 `??` | **P2** | 审批 diff 须按 §7 的 4 文件清单分离 |
| RK-08 | 生产库 v5 未经副本验证、无一致性备份 | **P1** | 第一阶段零连接零写入，无变更即无回滚点需求；任何生产迁移前须完成 P2-04/P2-06 |

## 17. 后续建议

1. D 已完成当前版本六类标注复核；§13.2 已由主 Agent 兜底完成 8 项审查。建议用户与 ChatGPT 另派独立方复核 §13.2（因原定 C worker 无法恢复，独立性弱于原计划），再提交最终独立验收。
2. 查明并停止第三方并发写入来源；在此之前不要再对这 4 个文件做写入，避免验收证据与磁盘版本再次错位。
3. 单独授权修复 N-01（`migrations.py:731`）与 N-02（`initial_import.py`），两者都不宜与测试防线混在同一批次。
4. R-2 `forced=False`、A-4/A-6 端到端反向用例、scratch 文件清理列入下一批次。
5. 任何生产迁移审批前，先完成备份/恢复整改（`backup.py:78` 只读源连接、禁止对生产库 restore、`-wal/-shm` 快照保护）与 v5 副本独立验证。
6. 保持第一阶段运行纪律：不启动服务、不调用生产 API、不执行备份/迁移脚本。

## 18. 最终验收结论

**批次 A+B 实施完成，等待用户与 ChatGPT 独立验收。**

- `[实测]` 当前磁盘最终版本全量 `342 passed / 0 failed / exit 0`；阶段 5 五项专项全部 exit 0；生产库三件套 SHA-256 / size / mtime 四次采样一致。
- `[源码]` + `[测试结果]` A/B/C 判据除「迁移拒绝路径不触发 Schema 检查」外全部达成；该 ❌ 项及 N-02 已如实列入 §15，未通过弱化测试或擅自改生产代码掩盖。
- `[风险]` 并发覆盖事件、C worker 无法恢复（已由主 Agent 兜底并标注独立性限制）、R-2 缺口、端到端覆盖缺口均已列入 §14/§16，未宣称生产库绝对零访问。
- 本轮未实施批次 C、未做生产库副本验证、未擅自处理其他历史遗留问题、未自动提交 Git。

**成功标准不是让 JarvisAI 立即运行，而是让它在任何未经授权的情况下都没有能力擅自改变已有记忆数据。** 本轮交付的测试防线与专项测试服务于该目标；剩余缺口均需新一轮明确授权。

---

## 附：合规确认

`[实测]` 全程未连接/打开/复制/备份/恢复生产库；未对 `jme/data/jme.db*` 执行 SQL/PRAGMA/数据库检查；未启动服务或调生产 API；未读生产 `.jme_token` 内容或生产记忆内容；未执行生产库迁移/回滚/初始化/重建；未修改生产配置或系统/用户环境变量（pytest 进程内 `os.environ` 改动均精确恢复）；未删除覆盖重建数据库文件；未清理其他阶段改动；未执行 Git 写操作；未 import/执行 `scratch_check.py` / `scratch_probe.py`（仅 `ast.parse` 静态读源码）。所有数据库测试仅使用 pytest `tmp_path` 临时库。
