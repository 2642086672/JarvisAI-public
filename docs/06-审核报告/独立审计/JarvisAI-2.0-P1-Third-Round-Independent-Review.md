# JarvisAI 2.0 · P1 第三轮独立复核报告

| 项 | 值 |
|---|---|
| 报告性质 | 正式架构裁定后的独立安全复核结论（任务书第三部分 / 第九部分交付物 1） |
| 阶段 | P1 安全收口 → 第三轮独立复核 |
| 裁定依据 | 《JarvisAI 2.0 · P1 CONDITIONAL PASS 正式架构裁定与 P2 JMR 开发任务书》第一部分（方案 A） |
| 复核 Agent | `p1-third-review`，与开发 Agent 分离，**全程只读** |
| 复核时间 | 2026-11-12 22:47–23:0x GMT+8 |
| 代码基线 | Git `main` / HEAD `bd3361b987d9865f853fc61dfc10a0819d757499`（执行前重新核对，未沿用旧结论） |
| 阶段报告 | `deliverables/reports/JarvisAI-2.0-P1-Security-Closure-Report.md` |
| 唯一主状态台账 | `JARVISAI_MASTER_STATUS.md`（未新建第二套台账） |
| **总体裁定** | **CONDITIONAL PASS**（与项目负责人方案 A 一致；**不是正式 PASS**） |

---

## 1. 任务目标与裁定边界

### 1.1 本轮目标

按任务书 3.1 的十项重点，对 P1 第二轮复核发现的问题及第三轮修复结果做一次真正独立的只读安全复核，给出 PASS / CONDITIONAL PASS / FAIL。

### 1.2 项目负责人已裁定的边界（方案 A）

- P1 安全收口 **CONDITIONAL PASS**，有条件放行 P2 JMR 开发。
- 不再因「单进程内任意 Python 代码无法实现绝对只读隔离」这一架构固有问题继续无期限同类修补。
- **不得将 P1 标记为正式 PASS**；**不得宣称当前单进程 Python 架构已实现对任意派生模块的强制只读隔离**。
- 必须完成第三轮独立复核；所有未解决的 P1/P2 风险继续登记、追踪，不得因 CONDITIONAL PASS 删除或弱化。
- 不得以本次裁定为由擅自启用生产环境治理开关、执行数据库迁移或进行其它高风险操作。
- 生产部署硬前置：独立只读查询进程、IPC 身份验证与请求授权、数据库 OS 级只读权限或只读句柄、进程异常/重启/超时/通信失败处理、越权读写与连接逃逸测试、独立 Agent 安全复核、项目负责人最终验收。

### 1.3 本轮**不是**要证明的事

第三轮复核不要求证明「同进程任意 Python 代码绝对只读」。任务书 3.2 明确：复核目标是确认当前 CONDITIONAL PASS 已接受的**可信内部模块边界**确实被遵守，并确认其它核心安全缺陷没有残留。因此 `view.read_memories.__func__.__globals__` → `sqlite3` / `_TOKEN_REGISTRY` → `db_path` → `sqlite3.connect(path)` 写库，以及独立 `sqlite3.connect(db_path)` 写库，属**已接受边界（RK-P1-G）**，不判为新的可利用 P0；复核仅检查该边界是否被准确描述、以及是否存在**超出该边界**（尤其 HTTP 客户端可触发）的新绕过。

---

## 2. 复核方式与纪律

| 项 | 实际执行 |
|---|---|
| Agent 分离 | `p1-third-review` 独立派发，与主开发 Agent 无共享上下文、无文件写权限 |
| 文件操作 | **零 Edit / Write / 删除**；未写任何报告文件；结论仅经消息回传 |
| 动态测试载体 | 系统临时目录下的隔离 throwaway SQLite 库 + in-process `TestClient`；**不连生产凭证、不启动生产服务** |
| 数据库操作 | 未对生产库或项目内数据库执行迁移 / `DROP` / 清库 / 恢复 / 回滚；治理逻辑仅在临时库上以 `build_governance(enforce=True)` 激活用于验证 |
| 测试纪律 | 未修改测试、未降低断言、未排除用例、未改计数 |
| 结论标注 | 每条缺陷标注【实测确认】或【静态推断】，不把静态检查写成动态测试 |
| 全量回归 | 按原样执行 `cd jme && ./.venv/Scripts/python.exe scripts/run_tests.py` |

复核 Agent 另由 `arch-review`（同为只读）并行产出 JMR 架构依赖约束清单，作为 P2 设计输入，其结论见 `JarvisAI-2.0-P2-JMR-Architecture-Design.md`，不计入本复核裁定。

---

## 3. 总体裁定

**CONDITIONAL PASS —— 允许在已接受的边界内启动 P2 JMR；P1 不得标记为正式 PASS。**

| 判据（任务书 3.3） | 结论 |
|---|---|
| 所有本轮检查项目通过 | 十项中 7 项闭合、3 项部分闭合（§4）；部分闭合项均为 P1/P2 非阻断项 |
| 未发现可利用 P0 | ✅ **无**。密钥不可由客户端伪造、启用态 15 条 HTTP 路径无 403/500、门禁不可无提示绕过 |
| 测试门禁有效 | ✅ 两个门禁真实执行，`456 collected = 456 executed`、`0 skipped` |
| 当前接受的隔离边界被准确描述 | ✅ `projection.py:292-297` 类 docstring 明确「可执行任意 Python 的派生模块同进程内不可隔离，需独立进程 + OS 只读权限」；**但 `assert_read_only()` 的 `read_only: True` 字段语义未限定（P1-1）** |
| 仍存在已登记且不影响 JMR 核心业务闭环的限制 | ✅ RK-P1-G 等，见 §8 |
| 不存在超出本次裁定范围的可利用 P0 | ✅ |
| 所有部署限制和风险均已明确登记 | ⚠️ 既有项已登记；**本轮新发现 P1-1 / P2-1 / P2-2 / P2-3 四条未登记**，另有 U-11 精确落点、§14 #10 冻结条款与运行时事实冲突、台账三处口径矛盾需提请裁定（§5、§7、§7.3） |

**限制条件是否影响 JMR 核心业务闭环：不影响。** 实测启用态全路径正常（§6 第 7 项），`ACTIVE_AT_STARTUP=True`，`FINAL_MEMORY_ROWS=4`；派生模块经 HTTP 无法触发 `__globals__` 逃逸。

**P2 放行前的附带条件**：把 §5 的 3 条新项补入 P1 阶段报告 §7/§8 与 `JARVISAI_MASTER_STATUS.md`，或做一次小修。按任务书第七部分「如发现需要修改 P1 核心安全模块，必须先提交修改理由、影响范围、测试方案，经项目负责人批准后再实施」，`projection.py` / `p1_gate.py` 属 P1 核心安全模块，**本批次不擅自改代码**，只做登记并给出待批准的小修方案（§7.2）。这些改动不影响核心业务闭环，不需重做架构级复核。

---

## 4. 十项重点逐项结论（任务书 3.1）

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| 1 | `ModuleProjection` 是否仍存在 `__globals__` / `__builtins__` / 模块导入 / token 注册表路径取得 db 路径或写连接；边界是否被准确描述；`assert_read_only()` 是否自证式误导 | **部分闭合** | docstring 准确；对象图逃逸属已接受边界；`assert_read_only()` 仍返回误导性 `read_only: True` 且经 HTTP 暴露（P1-1） |
| 2 | SQLite DBAPI authorizer 是否拦住受保护表直接写、触发器内部写、DDL | **部分闭合** | 直接 Engine 写 / raw_connection 写 / 触发器体写 / 非窗口多数 DDL 实测被拒；非窗口 `REINDEX` 漏网（P2-2）、maintenance 窗口内多种 DDL 放行（P2-1）、独立 `sqlite3.connect` 不受约束（已接受边界） |
| 3 | `maintenance_write` 是否只允许白名单列，不能改 `content` / `summary`；上下文有无泄漏 | **部分闭合** | `content`、多列含 `content`、受保护表 `INSERT` 均 DENY；`accessed_at` 放行；嵌套与异常恢复正确（`nesting_ok` / `exception_restore_ok`）；窗口内 DDL 缺口（P2-1） |
| 4 | Extract / Import 是否经正确服务入口授权，无 repository 层绕过 | **闭合** | 启用态 `/extract`=201、`/import`=200，裸 repository 写仍被拒；`engine.py:98-112` / `migration_service.py:311-329` 在开 session 之前授权 |
| 5 | 服务端密钥是否完全独立于客户端 API Token | **闭合** | 全仓 `hmac.new` 均基于 `load_grant_key(settings)`，无 `api_token` 派生；用 token 伪造 principal MAC / grant signature 均 `False`；`KEY_SCHEME=p1-hmac-sha256-v2` |
| 6 | `key_version` / 签名有效期 / 一次性 grant / 身份-操作-对象绑定 | **闭合** | 篡改 operation/object_ref/subject_id → `signature_is_valid=False`；跨操作 grant 抛 `GrantVerificationError`；过期 `grant_expired`；`CONSUMED` 重放被拒；并发 TOCTOU 属**已登记风险**（P2-4） |
| 7 | 治理启用后核心 CRUD / GET / 搜索 / FTS 重建 / 审批 / Extract / Import | **闭合** | 15 条启用态 HTTP 路径全部 200/201，无 403/500（§6） |
| 8 | RK-01 是否抵御 `--noconftest` / `-o addopts=` / `--ignore` / `-k` / 关闭插件自动加载 | **闭合** | 组合实测门禁在位；削减 `EXIT=2`；`PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `EXIT=4 Missing required plugins: jme-p0-gate` |
| 9 | 全量测试与两个门禁是否真实执行 | **闭合** | `456 passed, 1 warning in 138.25s`，EXIT=0；`collected=executed`、`0 skipped`；27/40 常量一致 |
| 10 | 所有未解决 P1/P2 是否仍被正确登记 | **部分闭合** | 既有项完整；本轮新增 4 条未登记 → §7 补登记；另发现 1 处 `[冻结]` 条款与运行时事实冲突、台账 3 处口径矛盾 → §7.3 提请裁定，不擅改 |

---

## 5. 缺陷条目

### 5.1 P0

**无。** 按裁定，`__globals__` → `sqlite3` / `_TOKEN_REGISTRY` → `db_path` → 写库、以及独立 `sqlite3.connect(db_path)` 写库，属已接受架构边界 RK-P1-G，且实测**不可由 HTTP 客户端触发**。

### 5.2 P1

| ID | 文件:行号 | 缺陷 | 性质 | 建议 |
|---|---|---|---|---|
| **P1-1** | `jme/app/governance/projection.py:68-69`、`:94-107`、`:326-361`；`jme/app/api/routes/governance.py:62,121` | ① `ModuleProjection.assert_read_only()` 在已知残留下仍返回 `read_only: True / object_graph_objections: [] / has_function_attribute: False`：派生模块经 `view.read_memories.__func__.__globals__` 取得模块全局 `sqlite3`(`:34`) / `_TOKEN_REGISTRY`(`:70`) / `_path_for`(`:79-83`)，解析 db_path 后另开可写连接写库成功（复核实测 `content='GLOBALS_WRITE'` 落库），此后该布尔值仍为 `True`，且经 `/api/v1/p1/status`、`/api/v1/p1/memories` 原样返回 HTTP 客户端（`test_p1_governance_api.py:49,78` 断言其为 True）。② `:94-107` 的写探针只在投影自身 `mode=ro` 连接上试写，检测不到「另开可写连接」，因此 `read_only: True` 是**自证式断言**，不能作为隔离证据。③ `:68-69` 模块级注释「No path, no callable, no module object is reachable from the ModuleProjection object graph」与实测不符；`:292-297` 类 docstring 对威胁模型边界的描述**准确**（两份复核口径一致）。字段语义未限定为「仅对象图 / 批准接口范围」 | 【实测确认】 | 字段改名 `interface_read_only`，或附加 `boundary: "structural_only; not process-level isolation"`；HTTP 响应附边界声明；修正 `:68-69` 注释。**不需要改架构**。硬约束：**JMR 不得把 `assert_read_only()==True` 当作只读隔离的安全证据** |

### 5.3 P2

| ID | 文件:行号 | 缺陷 | 性质 | 建议 |
|---|---|---|---|---|
| **P2-1** | `jme/app/p1_gate.py:248-257`、`:203-204` | maintenance 分支在到达 DDL deny 之前提前 `return sqlite3.SQLITE_OK`，窗口内对受保护表 DDL 大面积放行。隔离库 raw_connection + active + `maintenance_write()` 矩阵实测：`CREATE INDEX` / `DROP INDEX` / `DROP TRIGGER` / `ALTER TABLE` / `REINDEX` 全部 `NO_EXCEPTION`；仅 `DROP TABLE` 被拒（因 SQLite 在 DROP TABLE 时附带触发 `SQLITE_DELETE(9)` 被 DML 分支偶然拦下）。窗口内 `UPDATE ... SET content` / 多列含 content / 受保护表 `INSERT` 均实测 DENY；`maintenance_write` 仅 3 个服务端固定调用点（`memory_repository.py:149,190`、`search_index.py:47`），HTTP 客户端无法设置该 ContextVar → **非可利用 P0** | 【实测确认】 | 把 DDL deny 判定移到 maintenance 分支之前，或在窗口分支内复用同一 DDL 检查 |
| **P2-2** | `jme/app/p1_gate.py:264-278`、`:269` | 第三轮修复清单声称把 `REINDEX` 纳入 `SQLITE_DENY`，实测未生效：非窗口 `REINDEX memory_records` → `NO_EXCEPTION`。原因 `SQLITE_REINDEX(27)` 的 arg1 是索引名、arg2 是 `None`，判据 `str(arg2) in PROTECTED_TABLES` 永不命中（原生 set_authorizer 打印事件 `(27,'ci',None)` / `(27,'sqlite_autoindex_memory_records_1',None)`）。另 `:269` 把 `SQLITE_DROP_TRIGGER` 硬编码 default 写成 13，`sqlite3` 真实值为 16；当前 `getattr` 取到 16 故不影响运行，属误导性死值。`REINDEX` 不改变业务数据 | 【实测确认】+【静态推断】 | `REINDEX` 改用表级 / `sqlite_master` 关联或 `source` 判定；DDL 常量直接引用 `sqlite3` 模块常量、删除错误 default |
| **P2-3** | `jme/app/p1_gate.py:264-278` | DDL 集合未覆盖 `SQLITE_CREATE_VIEW` / `SQLITE_DROP_VIEW` / `SQLITE_ANALYZE` / `SQLITE_CREATE_VTABLE` / `SQLITE_DROP_VTABLE` 等 action；均不写业务数据，属防御纵深覆盖不全 | 【静态推断】 | 补全 action 集合并统一走「非白名单即 DENY」 |
| **P2-4（已登记，不计新缺陷）** | `identity.py:358-395,397-412`；`integration.py:148`；`write_governor.py:290` | 并发 grant TOCTOU：两线程并发 `GrantAuthority.verify` 同一 `ISSUED` grant 均返回 `True`（实测 `[True, True]`）；`consume()` 返回 bool 且调用方忽略返回值，存在双写窗口。报告 §7 U-P1-02 已登记「grant 消费 TOCTOU」 | 【实测确认】 | 后续把 verify+consume 合并为原子 `UPDATE ... WHERE status=ISSUED`，以 rowcount 作为授权依据 |

---

## 6. 确实闭合的点（逐项【实测确认】）

1. **启动即激活**：`create_app(enabled)` 后 `is_active()=True`，零 HTTP 请求（`main.py:55-56`、`container.py:125-132`）。
2. **三层门对无授权写**：direct Engine INSERT/UPDATE → `UnauthorizedWriteError(connection gate)`；raw DBAPI UPDATE → `DatabaseError: not authorized`；触发器体 `UPDATE memory_records` → `not authorized`（内容保持 `ORIGINAL`）。
3. **raw DBAPI 非窗口 DDL**：`CREATE_INDEX` / `ALTER_TABLE` / `CREATE_TRIGGER(on protected)` / `DROP_INDEX` / `DROP_TRIGGER` / `DROP_TABLE` 均 DENIED。
4. **maintenance 列白名单**：`UPDATE ... SET content`、`SET accessed_at,content`、受保护表 `INSERT` → DENIED；`SET accessed_at` → OK；只读 URI 写 → `attempt to write a readonly database`。
5. **上下文**：嵌套 `maintenance_write` 内层退出后外层仍 True、外层退出后 False；异常路径无泄漏。
6. **服务入口授权**：启用态 `/api/v1/memories/extract`=201（`counts.PENDING>=1`）、`/import`=200；裸 repository 写仍被拒；全仓无 `auto_authorized_write` 残留；`engine.py:98-112` / `migration_service.py:311-329` 在开 session 之前调 `authorized_operation`；`integration.py:86-90` 复用已有上下文避免重复授权与锁冲突。
7. **启用态 HTTP 全路径**（隔离库、`create_app` 启动即激活、`X-API-Token` 校验）：`p1_status` 200 / `legacy_list` 200 / `p1_create` 200 / `p1_projection_list` 200 / `legacy_create` 201 / `legacy_get(touch)` 200 / `search` 200 / `index_rebuild_http` 200 / `FTS_REBUILD_DIRECT=2` / `p1_audit` 200 / `extract` 201 / `approve` 200 / `import` 200 / `legacy_patch` 200 / `legacy_delete` 200 —— **无 403/500**。
8. **HTTP 触发面**：全仓扫描无用户可控字符串拼接进 SQL 的路径（f-string 拼接均为内部表名常量：`backup.py:52,90`、`migrations.py:559`、`search_index.py:54`、`schema.py:103`、`security_event_repository.py:306`；`lan_test.py` 的 `q=` 是前端 URL 拼接非 SQL）。未发现客户端 HTTP 可触发的原始记忆写绕过。
9. **密钥独立**：全仓 `hmac.new` 均使用 `load_grant_key(settings)`（`key_material.py:104-110`），无 `api_token` 派生 HMAC；token 伪造 principal MAC / grant signature 均 `False`；`content_fingerprint` 与 token 无关；密钥由 env 提供 32 字节，复核环境无 `.p1_grant_key` 文件落盘。
10. **授权绑定**：篡改 grant 的 operation / object_ref / subject_id → `signature_is_valid=False`；`MEMORY_CREATE` grant 用于 `authorize(MEMORY_DELETE)` 抛 `GrantVerificationError`；key_version=2 的 principal 在 v1 下 `verify=False`；`service_principal` 取 `config.grant_key_version`；过期 `grant_expired`；consume 首次 True、重放 False、consume 后 verify=False（`grant_status_CONSUMED`）；`max_age_seconds` 由 `test_ancient_principal_is_rejected` 覆盖。
11. **RK-01**：`pytest --noconftest --collect-only -q` → EXIT=0 但插件门禁仍在（`GATE(plugin) safety=27/27 remediation=40/40 total=456`）；`-o addopts=` → 双门禁在位；`--noconftest -o addopts=` 组合 → `GATE_LINES=2`；`--ignore=tests/test_startup_safety.py` → EXIT=2；`-k "not startup"` → EXIT=2；`PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → EXIT=4 `Missing required plugins: jme-p0-gate`；`pytest.ini:12 required_plugins = jme-p0-gate` 真生效，dist `jme-p0-gate 1.0.0` / pytest11 `jme_p0_gate.plugin` 已安装；`run_tests.py --noconftest` / `-o addopts=` → EXIT=2 `REJECTED`。已登记边界：`--noconftest` 下 conftest 级 A-1/A-2/A-3/A-4 缺席（`p0_gate_plugin.py:10-16`、阶段报告 §7 U-P1-01 / §8 RK-P1-A 已登记），不影响「收集门禁不可绕过」结论。

---

## 7. 风险补登记与待批准的小修方案

### 7.1 补登记（本批次执行，仅文档）

| ID | 级别 | 内容 | 处置 |
|---|---|---|---|
| RK-P1-H / P1-1 | P1 | `assert_read_only()` 的 `read_only: True` 在已知 `__globals__` 残留下仍返回，并暴露到 `/api/v1/p1/status`、`/api/v1/p1/memories` | 登记为「字段语义限定」待修；CONDITIONAL PASS 明确该项**不是**进程内绝对隔离证明 |
| RK-P1-I / P2-1 | P2 | maintenance 窗口内对受保护表的多种 DDL 未被 authorizer 拒绝 | 登记；窗口仅 3 个服务端固定调用点，HTTP 不可达，非可利用 P0 |
| RK-P1-J / P2-2 | P2 | `REINDEX` 判据失效；`SQLITE_DROP_TRIGGER` 硬编码 default 13 与真实值 16 不符 | 登记；不改业务数据 |
| RK-P1-K / P2-3 | P2 | DDL action 集合未覆盖 VIEW / ANALYZE / VTABLE 等 | 登记，防御纵深后续项 |

补登记位置：`deliverables/reports/JarvisAI-2.0-P1-Security-Closure-Report.md` §7 / §8 与 `JARVISAI_MASTER_STATUS.md` §8。**既有风险一条未删、未弱化**。

### 7.2 待项目负责人批准的小修方案（本批次不实施）

按任务书第七部分，以下改动涉及 P1 核心安全模块，需先提交理由、影响范围与测试方案，经批准后单独实施：

| # | 修改 | 影响范围 | 测试方案 |
|---|---|---|---|
| 1 | `projection.py`：`read_only` → `interface_read_only` 或增加 `boundary` 字段；`governance.py:62,121` HTTP 响应附边界声明 | 只读字段语义与 HTTP 响应结构；同步更新 `test_p1_governance_api.py:49,78` 的断言键名（**不降断言**，新增边界声明断言） | 断言 `interface_read_only is True` 且 `boundary` 明确非进程级隔离；`assert_read_only()` 其它检查不变 |
| 2 | `p1_gate.py`：把 DDL deny 判定移到 maintenance 分支之前（或窗口分支复用），窗口内对受保护表 DDL 默认 DENY | `_sqlite_authorizer` 分支顺序 | 新增窗口内 DDL 矩阵反例（`CREATE INDEX` / `DROP INDEX` / `DROP TRIGGER` / `ALTER TABLE` / `REINDEX` 全拒），保留既有列白名单测试 |
| 3 | `p1_gate.py`：`REINDEX` 改用表级 / `sqlite_master` 关联或 `source` 判定；DDL 常量直接引用 `sqlite3` 模块常量并删除错误 default；补全 P2-3 的 action 集合 | `_sqlite_authorizer` DDL 集合 | 新增 `REINDEX memory_records` 反例与常量一致性断言；全量回归 |

三项均为局部改动、不改变架构、不影响核心业务闭环，**批准后不需重做架构级复核**，但需重跑 `scripts/run_tests.py` 全量回归。

### 7.3 文档一致性冲突与需提请裁定的清单（复核补充，不擅改）

`p1-third-review` 与 `arch-review` 交叉核对后，另指出以下**文档口径**问题。这些项**不改变 CONDITIONAL PASS 裁定**、**不影响 JMR 核心业务闭环**、均属行政/事实描述层面，按任务书第十部分「最终决定权仍属于项目负责人」提请裁定，本批次不擅自改写 `[冻结]` 条款。

| # | 位置 | 冲突 | 处置 |
|---|---|---|---|
| D-1 | `docs/JarvisAI-2.0-Authority-Spec.md:62` §3 | 「直接创建、批量导入、审批提交、生命周期写入、裸 ORM 写入**全部**落到同一道门」把覆盖归因于 ORM 事件门；实测归因是 ORM 门 + `p1_gate.py:195-221` 连接级门 + `:224-282` DBAPI authorizer 三层共同约束，且三张派生表不在保护范围内 | 【实测确认 / 源码确认】非冻结事实表述，按任务书第八部分「必须修订」修订，见 §7.4 |
| D-2 | 规格 `:84-85` §4.2 | 密钥「由 `Settings.api_token` 经 `jme/p1-signed-grant/v1` 派生」与当前实现**方向相反**；`content-fingerprint/v1` 也已过时（`fingerprint.py:34-35` 现为 `v2`，密钥同源 server-only）。U-11 原建议「改写为目标态尚未达成」在 P0-1 修复后已过时 | 【实测确认 / 源码确认】同上，修订 |
| D-3 | 规格 `:134,136-137` §8 | 「actor 恒为服务端可信主体 id」「任务书 9 项**全部覆盖**」把字段齐备写成完整性保证；`audit_bus.py:42-57` 的 `principal_id` / `status` 是无签名绑定的普通实参，进程内代码可伪造审计行 | 【源码确认 + 静态推断】同上，修订为「字段齐备，非完整性保证」 |
| D-4 | 规格 `:197` §13 | 「`ModuleProjection` 结构上无法开写 session」被实测证伪：bound method 的 `.__func__.__globals__` 可达 `projection.py` 模块全局（`sqlite3` / `_TOKEN_REGISTRY` / `_path_for`），解析 token→db_path 后另开可写连接写库成功（`content='GLOBALS_WRITE'`） | 【实测确认】同上，改为「实例 `__slots__` 层面无路径，但进程内可执行任意 Python 的派生模块无法结构性隔离」 |
| **D-5** | 规格 `:210` §14 #10 `[冻结]` | 「禁止宣称 RK-01 已修复」与运行时门禁实测闭合（`GATE_LINES=2`、削减 `EXIT=2`、`PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `EXIT=4`）口径冲突 | **不改冻结条款**。§14 #10 是 P0-03A「最终验收不通过」的历史行政验收宣称口径，与运行时门禁事实是两件事；事实状态以本报告 §6 第 11 项为准，**是否重裁 RK-01 状态由项目负责人裁定** |
| D-6 | 规格 `:219` §14.1 U-04 | 「RK-01 未修复，P0 阻塞 / 382 collected」为当时状态，与当前 `456 collected` 及门禁实测不符 | 不改表，登记事实冲突并提请裁定 |
| **D-7** | `JARVISAI_MASTER_STATUS.md:136` 与 `:146` | 前者记「第二轮完全闭合」，后者记「裸跑仍绕过插件，CONDITIONAL 限制」，后者与实测 `GATE_LINES=2` 不符 | **合并口径**：历史节保留为当时记录，在新节明确「已被后续实测取代」，当前事实以本报告为准；不篡改历史行 |
| D-8 | `jme/app/governance/projection.py:68-69`、`:94-107`、`:292-297` docstring | `:68-69`「No path, no callable, no module object is reachable from the ModuleProjection object graph」属源码内自陈，已被 D-4 实测证伪；`:94-107` 写探针只在自身 `mode=ro` 连接试写，构成自证式断言；`:292-297` 威胁模型描述准确（两份复核口径一致）。模块全局可达项精确落点：`sqlite3` 在 `:34` import、`_TOKEN_REGISTRY` 在 `:70`、`_path_for` 在 `:79-83` | 登记为「源码内自陈与实测不符」，属 P1 核心安全模块，按 §7.2 待批准后随小修一并处理；`docs/JarvisAI-2.0-Authority-Spec.md` 修订仅在独立设计文档内登记，不改写本仓库规格以外文件 |

补充登记项：`assert_read_only()` 在逃逸后仍返回 `read_only: True`，是**自证式断言**（只在投影自己的 `mode=ro` 连接上试写，检测不到派生模块另开可写连接）。按 `arch-review` 增补，JMR 设计文档必须显式登记：**不得把 `assert_read_only() == True` 当作只读隔离的安全证据**，且不得通过任何投影对象（含 bound method 的 `.__func__.__globals__`）反射模块全局来解析 db_path 或取得可写连接。

### 7.4 本批次对权威规格的实际修订范围

按任务书第八部分「规格中不准确的完整覆盖表述 → 必须修订」，只修订 D-1~D-4 四处**非 `[冻结]` 的事实性表述**，逐条 diff 与依据写入 `JarvisAI-2.0-P2-JMR-Architecture-Design.md` 的「规格修订」章节。**不改动**：§0 四项冻结基线、§6 JKG Minimal 三表/四关系、§7 JPA L0–L2、§11 MIGRATIONS v1..v6 与四入口 `MigrationBlocked`、§14 全章 10 条禁止事项。§14 #10 的冲突按 D-5 只登记、不擅改。

---

## 8. 未解决风险登记（任务书第八部分，逐条保留）

| 风险 | 当前处理 | 对 JMR 核心闭环的影响 |
|---|---|---|
| 进程内任意 Python 代码隔离不足 | **已接受的 CONDITIONAL 限制**（方案 A） | 不影响 HTTP 闭环；JMR 按「受信任内部模块」设计，禁止加载不可信第三方 Python |
| 独立查询进程尚未完成 | **生产部署硬前置** | 不影响 P2 开发；不得把进程内投影封装当未来插件沙箱边界 |
| grant 消费 TOCTOU | 后续安全修复与复核 | JMR 不自行签发/消费 grant，原始记忆写一律经 `GovernedMemoryGateway`；以 task_id+run_id+源 id 幂等去重 |
| TaskRegistry 与治理链路不完整 | 后续治理强化 | JMR 在调度层显式 `AuditBus.record` + `CostGovernor.enforce/record` 补偿 |
| 审计伪造及审计完整性 | 后续安全强化 | JMR 只用固定 `trigger="JMR"` 与固定服务端主体调 `record`，不接收客户端身份串 |
| 成本账本非原子 | 后续治理强化 | `enforce` 前置、`record` 后置；非 `CostBlockedError` 异常不吞、走 `TaskRegistry.fail` |
| PII 双授权与 `AUTH_PASSED` | **保持 fail-closed，未完成前不得开放** | JMR 派生文本自行 `assert_writable`，不绕过既有拒绝 |
| 密钥轮换与多进程一致性 | 后续专项验证 | JMR 不接触密钥、不缓存 principal/grant；独立进程不得各自生成密钥文件 |
| 规格中不准确的完整覆盖表述 | **必须修订** | 见 `JarvisAI-2.0-P2-JMR-Architecture-Design.md` 的修订清单；`[冻结]` 条款不擅改，只如实标注 |
| 数据库迁移 R-17 / R-18 | 单独保持待裁定状态 | JMR 不执行迁移、不新增表列、不连生产库 |
| Windows 环境缺少 iOS 构建工具链 | P6 前准备 macOS + Xcode 环境 | 与 P2 无关；不得伪造 iOS / 真机测试结果 |
| **本轮新增 P1-1 / P2-1 / P2-2 / P2-3** | §7.1 补登记 | 均不影响 JMR 核心业务闭环 |

---

## 9. 计数与门禁核对（任务书第 9 项）

复核 Agent 实跑全量回归：

```
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=456 ok=True
[P0-03A GATE(plugin)] RESULT collected=456 executed=456 passed=456 failed=0 skipped=0 collect_only=False
456 passed, 1 warning in 138.25s
```

主 Agent 独立复跑（基线核验，见 `jme/.p1_baseline_recheck.log`）：`456 passed, 1 warning in 135.50s`，EXIT=0，两个门禁同上。

| 核对项 | 结果 |
|---|---|
| `collected = executed`、`0 skipped` | ✅ 456=456 / 0；67=67 / 0 |
| 27/40 常量一致 | ✅ `conftest.py:80`=27、`:116`=40；`p0_gate_core.py:24`=27、`:25`=40 |
| 测试文件删除 | ✅ 无 `D` 状态测试文件；`git status` 中被删的仅 `JarvisAI.zip`、`jme/data/jme-server.err` |
| 断言降级 / 用例排除 | ✅ 未发现；`test_extraction.py` / `test_extraction_api.py` 的 diff 为 003-B 断言**加强**（`test_high_confidence_candidate_is_never_auto_saved`、新增 `source_candidate_id` / `duplicate_rejected` / `list==0` 断言、`decided_by` 改断言为服务端值） |
| 测试文件总数 | 36 个 |
| Git HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499`，本轮无 Git 写操作 |

---

## 10. 模型与推理强度说明（任务书第六部分）

项目现有策略建议主开发用 DeepSeek V4.1 Flash（Medium）、架构与安全关键问题用 GPT-6 High、测试与文档用 GLM-5.3-Flash（Medium）。**本会话实际可用模型为 WorkBuddy 当前会话模型（Tencent Hunyuan Hy）**，主 Agent 与两个只读 Agent（`p1-third-review`、`arch-review`）均运行于该实际可用模型；**未调用 DeepSeek V4.1 Flash / GPT-6 High / GLM-5.3-Flash，不虚构模型调用**。独立复核由与主开发 Agent 分离的只读 Agent 完成，未由主开发 Agent 代替。

---

## 11. 下一阶段准入建议

| 准入条件（任务书第十部分） | 状态 |
|---|---|
| 第三轮独立复核完成 | ✅ 本报告 |
| 第三轮复核未发现新的可利用 P0 | ✅ |
| 复核满足 CONDITIONAL PASS 边界 | ✅ |
| 允许启动 P2 JMR | ✅ **允许**（以 §7.1 补登记完成为前提） |
| JMR 必须先完成设计审查，再实施核心代码 | ⏭ 下一步：`JarvisAI-2.0-P2-JMR-Architecture-Design.md` + 只读设计审查 |
| JMR 每个核心功能先有验收标准再实现 | ⏭ 设计文档逐条定义 |
| JMR 未通过独立验收前不得进入 JKG | ⏭ 遵守 |
| JMR 不得擅自提前启动 JKG / JPA | ⏭ 遵守 |
| P2 完成后提交项目负责人和 ChatGPT 共同审查 | ⏭ 遵守，**不自行宣布阶段验收** |
| 未经明确批准不得自行宣布阶段验收 | ⏭ 遵守 |

**明确声明**：本报告**不将 P1 标记为正式 PASS**，**不宣称当前单进程 Python 架构已实现对任意派生模块的强制只读隔离**，**未启用生产治理开关**，**未执行任何生产数据库迁移 / DROP / 恢复 / 回滚**，**未启动生产服务**，**未连接生产凭证**。

---

## 12. 可复现命令清单

```bash
# 0) 基线核对（只读）
cd D:/JarvisAI
git rev-parse HEAD                 # bd3361b987d9865f853fc61dfc10a0819d757499
git status --porcelain=v1 | wc -l  # 223（既有改动，全部保留）

# 1) 权威全量回归（唯一推荐入口；自带外部 basetemp 与 required_plugins）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe scripts/run_tests.py
# 期望：EXIT=0 / 456 passed, 1 warning / conftest 67/67/67 / plugin 456/456/456

# 2) RK-01 反例（只读，收集期）
./.venv/Scripts/python.exe -m pytest --noconftest --collect-only -q
# 期望：EXIT=0，GATE(plugin) safety=27/27 remediation=40/40 total=456
./.venv/Scripts/python.exe -m pytest --noconftest --collect-only -q -o addopts=
# 期望：GATE_LINES=2
./.venv/Scripts/python.exe -m pytest --noconftest --collect-only -q -k "not startup"
# 期望：EXIT=2，[P0-03A GATE(plugin)] FAIL 安全专项用例不足
./.venv/Scripts/python.exe -m pytest --noconftest --collect-only -q --ignore=tests/test_startup_safety.py
# 期望：EXIT=2
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 ./.venv/Scripts/python.exe -m pytest --collect-only -q
# 期望：EXIT=4，Missing required plugins: jme-p0-gate
./.venv/Scripts/python.exe scripts/run_tests.py --noconftest
# 期望：EXIT=2，[run_tests] REJECTED
./.venv/Scripts/python.exe scripts/run_tests.py -o addopts=
# 期望：EXIT=2，[run_tests] REJECTED

# 3) 门禁常量核对
grep -n "_P0_SAFETY_CASE_COUNT\|_P0_REMEDIATION_CASE_COUNT" tests/conftest.py
grep -n "SAFETY_CASE_COUNT\|REMEDIATION_CASE_COUNT" p0_gate_core.py
# 期望：27 / 40，两处一致

# 4) 密钥独立性核对（静态）
grep -rn "hmac.new" app --include="*.py"
# 期望：全部基于 load_grant_key(settings)，无 api_token 派生
```

所有动态测试均在隔离临时库 / in-process TestClient 上执行；命令 2 的 `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` 只验证 `required_plugins` 生效，不会写任何项目文件。

---

## 附录 A · 复核结论原文要点

`p1-third-review` 回传结论的裁定句：

> 总体裁定：**CONDITIONAL PASS**（与方案 A 一致）。不存在超出本次裁定范围的可利用 P0：服务端签名密钥不可由客户端伪造【实测确认】；启用态 15 条 HTTP 路径无 403/500【实测确认】；测试门禁不可无提示绕过【实测确认】；无测试删除/跳过/降断言【实测确认】。已接受边界按裁定不判新 P0，实测确认仍存在，但不可由 HTTP 客户端触发。限制条件是否影响 JMR 核心业务闭环：**不影响**。

复核 Agent 同时声明：全程只读，未 Edit/Write/删除任何项目文件、未写报告文件，所有动态反例在系统临时目录隔离库构造，未连接生产凭证、未启动生产服务、未对生产/项目内数据库执行迁移/DROP/清库/恢复/回滚、未启用生产治理开关。
