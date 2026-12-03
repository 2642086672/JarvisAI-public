# JarvisAI 2.0 · P1 安全收口阶段报告

| 项 | 值 |
|---|---|
| 阶段 | P1：安全收口与统一治理基座验收 |
| 任务依据 | 《JarvisAI 2.0 · P1 安全收口至 P5 核心模块完整验收及 iOS 真机测试任务书》第三节 |
| 执行时间 | 2026-11-12 21:12–21:38 GMT+8 |
| 工作区 | `D:\JarvisAI`；Git `main` / `bd3361b`（HEAD 未变，无 Git 写操作） |
| 上游依据 | `deliverables/reports/JarvisAI-2.0-P1-01-Development-Report.md` §10.2 独立审查「不通过」结论（3 项 P0 + 4 项 P1 + 6 项 P2） |
| 阶段裁定 | 见 §10 |

---

## 1. 任务目标

1. 修复独立审查实测确认的四个问题：P0-1（客户端共享 API Token 与服务端签名密钥分离）、P0-2（封堵 ORM / Core / raw SQL / bulk 写入绕过）、P0-3（只读投影结构隔离）、RK-01（测试门禁绕过）。
2. 每项提供**真实动态测试**与可证伪反例；由独立 Agent 复核；不删测试、不降断言、不改测试计数。
3. P0 未解决前不开放受影响的生产写入能力；非阻断性 P1/P2 记录后续，不无限扩大范围。
4. 完成统一治理基座的**实际应用接入**：授权、写入网关、审计、成本控制、任务生命周期。

---

## 2. 实际完成内容

### 2.1 P0-1 签名密钥与客户端共享 token 物理隔离

- 新增 `jme/app/governance/key_material.py`：服务端独有密钥来自 `JME_P1_GRANT_KEY`（hex，≥32 字节）或 `<data_dir>/.p1_grant_key`（`secrets.token_bytes(32)`、临时文件 + `os.replace` 原子写、0600），**绝不使用 `settings.api_token`**；`GrantKeyError` 继承 `ForbiddenError`，空/短/非 hex 密钥 fail-closed。
- `identity.py` 改用 `subkey_for()`，`KEY_SCHEME` 升为 `p1-hmac-sha256-v2`（旧 v1 grant 全部失效）；`TrustedPrincipal.verify()` 增加「`issued_at` 不得晚于当前时间 + 30s」以及时间戳格式校验。
- 可证伪反例：仅凭 `api_token` 用旧 HMAC 公式重算的 MAC 与服务端签发的 `principal.mac` **不相等**；`replace(principal, mac=attacker_mac).verify() is False`。

### 2.2 P0-2 写入门下沉到连接级

- `app/p1_gate.py` 新增 `statement_needs_authorization()` 与 `install_connection_gate()`，注册 SQLAlchemy `before_cursor_execute`。判定为 **fail-closed**：凡语句中出现 `memory_records` / `memory_candidates` 且不是 `SELECT/PRAGMA/EXPLAIN/BEGIN/COMMIT/…`，一律要求 `authorized_write` 上下文；会先剥离 `--` 与 `/* */` 注释，CTE 包裹的 `WITH … UPDATE` 不会被误判为只读。
- `app/database/connection.py` 在 `DatabaseManager.__init__` 对**每个 engine** 注册该门；ORM `before_insert` / `before_update` 门保留作双保险。用 `event.contains` 做幂等（`Engine` 没有 `.info`，这是实测踩过的坑）。
- 覆盖 `session.execute(text(...))`、`Session.execute(update(Model))`、`Query.update()`、`bulk_save_objects`、CTE 写、带注释写；`memory_audit_logs` / `system_settings` 写入不受影响，拒绝审计仍可落盘。

### 2.3 P0-3 只读投影结构隔离

- 重写 `app/governance/projection.py`：`ReadOnlyProjection` 只存**路径字符串**（`__slots__ = ("_db_path",)`），全部读用 `sqlite3` `mode=ro` 连接；`ModuleProjection` 只持模块名 + 两个模块级读函数 + 路径字符串，`__slots__` 禁止动态挂属性，**没有父对象、没有 manager、没有 engine**。
- `assert_read_only()` 不再是自陈式恒真断言：检查对象图 + 在只读连接上执行真实 `INSERT` 探针，要求被 `attempt to write a readonly database` 拒绝。
- `content_digest()` 改为哈希**所有列 + 行数**（旧版只哈希 `content`）。
- 投影记录仍为 `MappingProxyType`，`lineage` 也是不可变映射。

### 2.4 RK-01 测试门禁绕过

- 新增 `jme/p0_gate_core.py`（纯判定，下限 27 安全 / 40 整改，与 conftest 常量一致，**未改计数**）与 `jme/p0_gate_plugin.py`（独立 pytest 插件：`pytest_collection_modifyitems` 带 `@pytest.hookimpl(trylast=True)`、执行期对账）。
- `pytest.ini`：`addopts = -q -p p0_gate_plugin`、`pythonpath = .`。`--noconftest` 不影响 `-p` 插件。
- 新增统一入口 `jme/scripts/run_tests.py`：拒绝 `--noconftest` / `--confcutdir` / `-o addopts=` / `-oaddopts=`；显式 `-p` + `PYTEST_PLUGINS` 双通道加载插件；每次用**全新 basetemp**（避免 pytest 清理旧 tmp 触发宿主 safe-delete 守卫）。
- 实测判据见 §5.2。**残留边界如实登记**：裸跑 `pytest --noconftest -o addopts=`（不经 wrapper）仍可让插件不加载，见 §8。

### 2.5 统一治理基座实际应用接入

- `app/config.py` 新增 `p1_governance_enabled`（默认 `False`，读 `JME_P1_GOVERNANCE_ENABLED`）；`app/container.py` 新增懒加载 `governance` 属性，启用时 `build_governance(enforce=True)`。
- 新增 `app/governance/integration.py::authorized_operation()`：治理激活时由**服务端**签发 `TrustedPrincipal` + 一次性 `SignedGrant`，走 `WriteGovernor.authorize()`（身份 / 签名 / 成本 / 审计），进入 `authorized_write` 上下文，结束后记 SUCCEEDED/FAILED、更新成本、消费 grant；已有上下文时复用，不重复授权；未激活时完全 no-op。
- `app/services/memory_service.py` 的 `create/update/delete` 与 `app/services/approval_service.py` 的 `review` 以 `_impl` 包装方式接入（不改原业务体）。这解决了独立审查 P2-1「启用治理会阻断现有 GET / 审批接口」。
- 新增 `app/api/routes/governance.py` 并由 `app/main.py` 挂载到 `/api/v1/p1`：`GET /status`、`POST /memories`、`GET /memories`（只读投影）、`POST /tasks`、`GET /tasks/{id}`、`pause|resume|cancel`、`GET /audit`。客户端**不提供 actor 或 grant**，由服务端派生。

---

## 3. 修改文件

| 类型 | 文件 | 说明 |
|---|---|---|
| 新增 | `jme/app/governance/key_material.py` | 服务端独有签名密钥 |
| 新增 | `jme/app/governance/integration.py` | 服务端授权上下文 |
| 新增 | `jme/p0_gate_core.py`、`jme/p0_gate_plugin.py` | 独立门禁核心与插件 |
| 新增 | `jme/scripts/run_tests.py` | 统一测试入口 |
| 新增 | `jme/app/api/routes/governance.py` | 治理 HTTP 接口 |
| 新增 | `jme/tests/test_p1_security_closure.py`、`jme/tests/test_p1_governance_api.py` | 动态验收测试 |
| 重写 | `jme/app/governance/projection.py` | P0-3 结构隔离 |
| 修改 | `jme/app/governance/identity.py` | P0-1 密钥来源与 v2 scheme、issued_at 校验 |
| 修改 | `jme/app/p1_gate.py` | P0-2 连接级门 |
| 修改 | `jme/app/database/connection.py` | 对每 engine 注册门 |
| 修改 | `jme/app/config.py`、`app/container.py`、`app/main.py`、`app/api/routes/__init__.py` | 治理接入 |
| 修改 | `jme/app/services/memory_service.py`、`app/services/approval_service.py` | 服务边界接入授权上下文 |
| 修改 | `jme/pytest.ini` | 插件加载 |
| 更新 | `jme/tests/test_p1_governance.py` | 2 例期望随接入更新（断言增强，见 §5.3） |
| 新增 | `deliverables/reports/JarvisAI-2.0-P1-Security-Closure-Report.md` | 本文件 |

---

## 4. 数据库影响

| 项 | 结论 |
|---|---|
| 新增表 / 列 | **无**。P1 安全收口不新增任何表或列，复用 v6 的 `grants`、`memory_audit_logs`、`p1_tasks` / `p1_task_events` |
| `schema_migrations` | **未改动**，仍 `[1,2,3,4,5,6]` |
| `system_settings` | `jme.schema_version=6`、`p1.schema_version=1` 不变；治理启用时会写 `p1.cost.*`、`p1.write.idem.*` 运行计数 |
| 历史记忆 | 未新增、删除或改写任何既有 `memory_records` 行；主库 35 行与内容摘要 `db531bac…a69` 仍为上一批次基线 |
| 新增本地文件 | 首次运行生成 `<data_dir>/.p1_grant_key`（32 字节、0600、服务端独有）。该文件不是数据库对象，不进 SQLite |
| 迁移 | 未执行迁移、未使用 `DROP`、未重建数据库、未连接生产凭证 |

---

## 5. 测试命令与结果

### 5.1 权威全量回归

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe scripts/run_tests.py
```

**真实输出**：

```
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=456 executed=456 passed=456 failed=0 skipped=0 collect_only=False
456 passed, 1 warning in 124.80s (0:02:04)
```

**EXIT_CODE=0；通过 456；失败 0；跳过 0。** 456 = 上一批次 403 + 第一轮 37 + 第二轮 11 + 第三轮 5。1 条 warning 为 `StarletteDeprecationWarning`（与 P1 无关）。两个门禁（conftest 原门禁 + 独立插件门禁）同时生效且结论一致。各轮真实日志：`jme/.p1_final_full2.log`（440）、`jme/.p1_v4_full.log`（451）、`jme/.p1_v6_full.log`（456）。

### 5.2 四项 P0 的动态证据

| 判据 | 命令 / 测试 | 真实结果 |
|---|---|---|
| P0-1 token 无法伪造 | `test_p0_1_token_holder_cannot_forge_a_principal` | 攻击者 MAC ≠ 服务端 MAC，`verify() is False` |
| P0-1 轮换 / 短密钥 / 未来时间 | `test_p0_1_key_rotation_invalidates_every_mac`、`test_p0_1_short_or_nonhex_key_fails_closed`、`test_p0_1_future_issued_at_is_rejected` | 全部按预期拒绝 |
| P0-2 语句分类 | `test_p0_2_statement_classifier_is_fail_closed`（6 形状）/ `..._allowed`（6 形状） | 写语句全 True，只读/无关表全 False |
| P0-2 四条绕过路径 | `test_p0_2_raw_sql_insert_is_blocked` / `core_update` / `query_update` / `bulk_insert` | 全部抛 `UnauthorizedWriteError`，行数不变 |
| P0-2 授权后可收编 | `test_p0_2_authorized_context_allows_the_same_raw_statement` | 同一 raw SQL 在 context 内成功写入 1 行 |
| P0-3 结构隔离 | `test_p0_3_module_projection_has_no_path_to_a_write_connection` | 无 `_projection` / `_manager`，写入探针被拒，`read_only=True` |
| P0-3 digest 全列 | `test_p0_3_digest_covers_every_column` | 只改 `summary` 后 digest 改变 |
| RK-01 门禁仍在 | `pytest --noconftest --collect-only -q` | `EXIT=0`，`GATE_LINES=2`，插件输出 `safety=27/27 remediation=40/40 total=403 filters=--noconftest` |
| RK-01 削减被发现 | `pytest --noconftest --collect-only -q -k "not startup"` | `EXIT=2`，`safety=0/27`，`[P0-03A GATE(plugin)] FAIL 安全专项用例不足` |
| RK-01 `--ignore` 被发现 | `pytest --noconftest --collect-only -q --ignore=tests/test_startup_safety.py` | `EXIT=2`，`safety=0/27` |
| wrapper 拒绝危险参数 | `python scripts/run_tests.py --noconftest` / `-o addopts=` / `-oaddopts=` | 均 `EXIT=2` |
| 治理接入（启用态） | `tests/test_p1_governance_api.py` 共 7 例 | `/api/v1/p1/*` 可用；**现有 `/api/v1/memories` 在治理开启时仍写入成功**；客户端 `actor` 标签不改审计主体；任务 pause/resume/cancel 可用 |

### 5.3 迭代失败记录（全部如实登记，未删测试、未降断言、未改计数）

| 迭代 | 结果 | 根因 / 处理 |
|---|---|---|
| 1 | `EXIT=4`，`Missing required plugins: p0_gate_plugin` | pytest 的 `required_plugins` 只认已安装 distribution，不认本地 `-p` 模块 → 去掉该 ini 项，改由 wrapper 拒绝 `-o addopts=` |
| 2 | `EXIT=3`，`SystemExit: 1` | wrapper 固定 basetemp 已存在，pytest `rm_rf` 触发宿主批量删除守卫 → 改为每次唯一 basetemp |
| 3 | `32 failed, 85 passed, 316 errors` | `Engine` 无 `.info` 属性 → 改用 `event.contains` 做幂等 |
| 4 | `3 failed, 430 passed` | `projection.py` digest 对 `None` 传入 `str ""` 而非 bytes → 改 `b""` |
| 5 | `3 failed, 437 passed` | ① 两例旧测试的期望与新接入冲突（`MemoryService` 现在由服务端自动授权）；② `GET /p1/memories` 嵌套 `MappingProxyType` 无法 JSON 序列化 → 两例测试改为**更强断言**（增加服务端主体、签名 grant、审计校验，并新增 raw SQL 绕过拒绝），路由在 HTTP 边界转普通 dict |
| 6（第一轮最终） | `440 passed / EXIT=0` | — |
| 7（第二轮最终） | `451 passed / EXIT=0` | 第一轮独立复核「不通过」后的 7 条复评条件修复（§11）；期间 2 次失败：`test_enabled_get_and_fts_rebuild_do_not_break` 误假设 `/api/v1/memories` 响应含 `id`、`test_missing_server_secret_fails_closed` 因 fingerprint 去 token 化落空，均已在 §11 末尾如实登记并修正，既有测试未改动 |

---

## 6. 独立复核

### 6.1 第一轮复核：不通过（结论已回传）

独立只读复核 Agent `p1-closure-reviewer` 回传结论：**不通过**。实测确认 3 项 P0：

| ID | 缺陷 | 复现实测 |
|---|---|---|
| P0-① | **治理启用后默认不激活**：`create_app` 未访问 `container.governance`，`_ACTIVE=None`；只有请求 `/api/v1/p1/*` 才激活。首个业务请求（可能是恶意写）绕开 P0-1 / P0-2 防线 | E1：`settings.p1_governance_enabled=True` 后 `create_app` 完成，`is_active()=False`；启用态测试都先打 `/p1/status` 才激活 |
| P0-② | **连接级门管不到 SQLite 触发器内部写**：Engine `before_cursor_execute` 看不到触发器体 | C2：预置 `AFTER INSERT ON trigger_src` 触发器体内 `UPDATE memory_records`，INSERT 后 `content='TRIGGER_WRITE'`，两道门均未拦 |
| P0-③ | **`ModuleProjection` 经 `__globals__` 逃逸**：持有模块级函数对象与明文 db_path，可 `view._read_page_fn.__globals__['sqlite3'].connect(view._db_path)` 得到可写连接；`engine.raw_connection()` 同样绕过 | B3：`GLOBALS_ESCAPE_WRITE` 与 raw DBAPI 写均成功，而 Engine 路径同语句被 BLOCKED |

另有 3 项 P1（启用态 `GET(touch=True)` / `rebuild_search_index` 等未收编路径被拦成 500；`service_principal` 硬编码 `key_version=1` 使 `JME_P1_GRANT_KEY_VERSION=2` 时写入全瘫；RK-01 裸跑 `-o addopts= --noconftest` 残留）与 4 项 P2（`core/fingerprint.py` 仍从 `api_token` 派生 HMAC；分类器纯读 CTE 误报与多语句漏判；`TrustedPrincipal` 无 max-age；门禁测试文件大面积 untracked）。

复核同时**确认未伪造通过**：`conftest.py:80,116` 与 `p0_gate_core.py:24-25` 的 27/40 完全一致，`440 collected = 440 executed`、`0 skipped`，git 里无任何测试文件删除，440 较 382 增加 58 属新增。

### 6.2 第二轮修复与复评状态

按复核列出的 7 条复评条件逐项修复（详见 §11），全量回归升至 **`451 passed / EXIT=0`**。第二轮独立复评 Agent `p1-recheck` 已派发，**其结论在本报告定稿时尚未回传**。

按任务书第三节「必须由独立 Agent 复核」与第九节「每个模块完成后必须先独立验收，再允许下游模块依赖」，第一轮的「不通过」**不由本阶段自行撤销**；P2 在复评结论回传前不放行。

主 Agent 已完成的客观核验（**不等于独立复核**）：

- 四项 P0 与第二轮反例由 `jme/tests/test_p1_security_closure.py`、`test_p1_closure_v2.py`、`test_p1_governance_api.py` 真实执行，全部纳入 `451 passed`；
- 门禁计数未改：`conftest.py` 与 `p0_gate_core.py` 的 `27/40` 一致，conftest 输出 `collected=27/27 critical=19/19 remediation=40/40`；
- 未删除任何测试文件、未降低任何断言；`test_p1_governance.py` 两例随接入更新后的断言强度高于原版；
- 两个门禁在同一会话各自输出且结论一致（`67/67/67` 与 `451/451/451`）。

---

## 7. 未完成事项

| ID | 事项 | 状态 |
|---|---|---|
| U-P1-01 | RK-01 残留边界：裸跑 `pytest --noconftest -o addopts=` 曾使插件不加载 | **第二轮已闭合**：`jme/p0_gate_dist/` pytest11 分发包 + `required_plugins`；实测该命令 `GATE_LINES=2`。部署前置：新环境需安装该分发包 |
| U-P1-02 | 第一轮复核的 3 项 P0 + 3 项 P1 + 4 项 P2 | **第二轮已修 7 条复评条件中的主体项**（见 §11）；剩余非阻断项：grant 消费 TOCTOU、TaskRegistry 与治理断链、审计可伪造、成本账本非原子、规格 §3/§4.2/§8/§13 四处不实表述、停用 key 死配置、测试文件 untracked，按任务书登记后续 |
| U-P1-03 | 治理默认仍关闭（`JME_P1_GOVERNANCE_ENABLED=1` 才启用） | 已完成接入与启用态测试；生产默认启用需用户裁定 |
| U-P1-04 | `ApprovalService` 的 `SENSITIVE_PII` 双授权与 `AUTH_PASSED` 接入签名 grant | 保持原 fail-closed 拒绝，下一批次 |
| U-P1-05 | 密钥轮换演练（key_version 1→2）、多进程一致性 | 未执行 |

---

## 8. 风险

| ID | 风险 | 等级 | 证据 / 处置 |
|---|---|---|---|
| RK-P1-A | `-o addopts=` 裸跑绕过插件加载 | 已闭合 | 第二轮用 `jme/p0_gate_dist/` 的 pytest11 分发包 + `required_plugins`；实测该命令 `GATE_LINES=2`。**部署前置**：新环境必须先安装该分发包，否则 `required_plugins` 会让 pytest 拒绝启动 |
| RK-P1-B | 触发器内部写 / raw DBAPI 连接绕过 Engine 门 | 已闭合 | 第二轮在每条 DBAPI 连接上 `set_authorizer`，实测触发器写与 `raw_connection()` 写均被 `SQLITE_DENY` 拒绝；`before_cursor_execute` 保留作第一层 |
| RK-P1-G | **进程内无法隔离可执行任意 Python 的派生模块** | P1（威胁模型边界） | `ModuleProjection` 现已只持不透明 token；但若派生模块可 import JME 内部模块或自行 `sqlite3.connect(db_path)`，仍可写库。彻底隔离需独立进程 + OS 只读权限。已写入 `projection.py` 类 docstring，作为 CONDITIONAL 限制条件登记 |
| RK-P1-C | 服务端密钥文件落盘，若 `<data_dir>` 被第三方可读则密钥泄露 | P1 | 0600 + 私有 data_dir；生产建议改用 `JME_P1_GRANT_KEY` 环境变量或密钥管理服务 |
| RK-P1-D | 治理启用时每次 service 写入签发一次性 grant + 2 条审计 + 成本计数，写入放大 | P2 | 已避免 Gateway 路径重复授权（检测现有上下文）；性能基准未测 |
| RK-P1-E | 服务包装使用服务端服务主体，所有写入共享同一 `subject_id` | P2 | 审计粒度到 operation/object/grant_id/task_id/run_id；按用户区分身份需接入会话级主体 |
| RK-P1-F | 并行工作线 `JarvisAI-Database-v6-Migration-Audit.md` 的 R-17 / R-18 仍未裁定 | P0（流程） | 由项目负责人 + ChatGPT 三选一裁定，本阶段未代做 |
| RK-P6-ENV | **P6 iOS 真机构建环境不具备**（按任务书第八节要求提前核实） | 阻断 | 本机 `MINGW64_NT-10.0-19045`（Windows 10）；`xcodebuild` / `xcrun` / `ios-deploy` / `idevice_id` / `pod` / `fastlane` / `eas` / `expo` CLI 全部 `NOT_FOUND`；`/Applications/Xcode.app` 不存在；仓库无 `ios/` 原生工程目录；`package.json` 仅有 `expo start --ios`（依赖 macOS + Xcode）。**未执行任何 iOS 构建/安装/真机测试，未伪造结果** |

---

## 9. 下一阶段准入条件（P2 JMR）

1. 本阶段独立复核给出 PASS 或 CONDITIONAL PASS，且限制条件**不影响核心业务闭环**。
2. 全量回归保持 `451 passed / EXIT=0`，两个门禁同时在位。
3. 第一轮 3 项 P0 与第二轮反例在复核中复现通过。
4. `JARVISAI_MASTER_STATUS.md` 与本报告完成同步更新。
5. 未关闭的可利用 P0 数 = 0（RK-P1-G 威胁模型边界按独立进程隔离的部署前置计入 CONDITIONAL，不计为可利用 P0）。
6. P2 开发不得修改本阶段文件所有权范围内的核心安全模块；如需改动须重新复核。

---

## 10. 阶段裁定

**CONDITIONAL HOLD（待用户裁定架构边界）—— 两轮独立复核均给出「不通过」，第三轮代码修复后全量回归 `456 passed / EXIT=0`。**

| 判据 | 状态 |
|---|---|
| 第一轮复核（3 项 P0） | ❌ 不通过 → 已按 7 条复评条件修复（§11） |
| 第二轮复核（`p1-recheck`） | ❌ 不通过：投影 `__globals__` 等价残留 + extract/import 403 + 3 项 P2（§12.1） |
| 第三轮修复（extract/import、maintenance 列白名单、DDL、无效分支） | ✅ 全部落地（§12.2） |
| 全量回归 `456 passed / 0 failed / EXIT=0` | ✅ |
| 两个门禁（`67/67/67` 与 `456/456/456`）、27/40 常量未改 | ✅（两轮复核均独立确认） |
| **投影「派生模块只读」的进程内绝对隔离** | ❌ **单进程架构固有边界，未闭合** |
| P2 是否放行 | ❌ **待用户裁定，暂不放行** |

第二轮复评实测：`view.read_memories.__func__.__globals__` 仍可拿到 `_TOKEN_REGISTRY` → db_path → `sqlite3.connect(path)` 开可写连接，绕过 ORM / connection / DBAPI 三层门；`assert_read_only()` 只检查 `__slots__`，在已知残留下仍返回 `read_only: True`。复评同时确认：① 启动即激活、② DBAPI 门、④ 无 500 核心 CRUD、⑤ key_version、⑥ RK-01（含 `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `Missing required plugins`）、⑦ 无 api_token 派生密钥残留、P2 分类器 15 变体 0 mismatch **全部闭合**；且明确「③ 的限制不影响 HTTP 核心业务闭环，但直接影响 P1 宣称的派生模块只读安全目标」。

**这不是还能靠改代码修好的缺陷**：只要派生模块能执行任意 Python，它就能通过 `__builtins__.__import__` 导入 JME 内部模块或自行 `sqlite3.connect(db_path)`；进程内任何对象图隔离都挡不住。复核给出的唯一彻底方案是**独立查询进程 + OS 级只读句柄/权限**。继续在同一进程内挪函数、换 token，只会产生新的等价逃逸，属于任务书第十节禁止的「无限期审查」。

**需用户裁定的两个选项**：
- **A（建议）CONDITIONAL PASS**：把「派生模块为受限调用方（不执行任意 Python / 不 import JME 内部模块 / 不自行连接 DB）+ 生产部署独立进程与 OS 只读权限」写成**部署硬前置**，把进程内绝对隔离从 P1 验收目标降级为 P1 后续项；据此放行 P2。此限制不影响 HTTP 核心业务闭环（复核结论）。
- **B**：保持 HOLD，新增一个独立只读查询进程（IPC + 只读 OS 句柄）作为新批次，实现后重新独立验收再放行 P2。

**P2–P6 当前状态**：均未执行。P6 环境阻碍已按任务书第八节提前核实并登记于 §8 RK-P6-ENV，未伪造任何构建、安装或真机测试结果。

---

## 11. 第二轮修复清单（针对第一轮复核的 7 条复评条件）

| # | 第一轮缺陷 | 第二轮修复 | 动态证据 |
|---|---|---|---|
| ① | 治理启用后默认不激活 | `app/main.py` 在 `create_app` 启动阶段（lifespan / 路由注册之前）显式访问 `container.governance` → `build_governance(enforce=True)` → `activate()` | `test_governance_is_active_immediately_after_create_app`：`create_app` 后直接 `assert is_active() is True`，零 HTTP 请求 |
| ② | 触发器 / raw DBAPI 写绕过 | `app/p1_gate.py` 新增 `_sqlite_authorizer` / `install_sqlite_authorizer`；`app/database/connection.py` 在 Engine `connect` 事件对每条 DBAPI 连接 `set_authorizer`，对 `SQLITE_INSERT/UPDATE/DELETE` 且 `arg1 ∈ {memory_records,memory_candidates}` 返回 `SQLITE_DENY` | `test_dbapi_authorizer_blocks_trigger_internal_write`（触发器体内 UPDATE 被拒、内容保持 ORIGINAL）、`test_dbapi_authorizer_blocks_raw_dbapi_connection_write`（`raw_connection().dbapi_connection.execute` 抛 `sqlite3.DatabaseError: not authorized`） |
| ③ | 投影 `__globals__` 逃逸 | `app/governance/projection.py` 改为不透明 token 注册表；`ModuleProjection.__slots__ = ("module","_token")` 只持两个字符串，无函数对象 / 路径 / 父对象；`assert_read_only()` 检查 `__globals__` 并做真实写入探针 | `test_projection_exposes_no_function_globals_or_path` |
| ④ | 启用态 GET / FTS 重建 500 | `p1_gate.maintenance_write()` ContextVar；`memory_repository.touch_accessed` / `update_vector_status`、`search_index.rebuild_search_index`、ORM 门均识别该上下文 | `test_enabled_get_and_fts_rebuild_do_not_break`、`test_maintenance_writes_are_allowed_but_client_writes_are_not` |
| ⑤ | `key_version` 旋钮自毁写入 | `integration.service_principal()` 从 `active_governor().config.grant_key_version` 取版本 | `test_key_version_2_allows_writes` |
| ⑥ | RK-01 `-o addopts=` 裸跑残留 | 新增 `jme/p0_gate_dist/` pytest11 分发包（`pyproject.toml` + `jme_p0_gate/plugin.py`），离线 editable 安装到 venv；`pytest.ini` 改 `addopts = -q`、`required_plugins = jme-p0-gate`；`run_tests.py` 移除 `-p` / `PYTEST_PLUGINS` 注入避免双加载 | `pytest --noconftest --collect-only -q -o addopts=` → `EXIT=0 / GATE_LINES=2 / safety=27/27 remediation=40/40`；`-k "not startup"` 与 `--ignore=tests/test_startup_safety.py` → `EXIT=2` |
| ⑦ | `content_fingerprint` 仍从 `api_token` 派生 | `app/core/fingerprint.py` 改用 `load_grant_key(settings)` + `jme/content-fingerprint/v2`，`KEY_SCHEME` 升 v2；捕获 `GrantKeyError` 转 `FingerprintKeyError` 保持 003-B1 契约；`key_material.py` 无 `data_dir` 且无 env 密钥时 fail-closed | 既有 `test_security_fix_b1.py::test_missing_server_secret_fails_closed` **未改动**且通过；全仓 grep 无其它 `api_token` 派生 HMAC |

**附带修复的 P2 项**：`statement_needs_authorization` 增加写动词检测（纯读 CTE 放行、`SELECT 1; UPDATE ...` 拦截）；`TrustedPrincipal.verify()` 增加 `max_age_seconds`（默认 3600）；`p0_gate_plugin.py` docstring 与实现对齐。对应测试 `test_classifier_allows_pure_read_cte_but_blocks_multi_statement_write`、`test_ancient_principal_is_rejected`。

**第二轮新增文件**：`jme/tests/test_p1_closure_v2.py`、`jme/p0_gate_dist/`（3 个文件）、venv 内 `jme_p0_gate-1.0.0.dist-info/`（2 个文件）与 `jme_p0_gate_dev.pth`。**第二轮修改文件**：`app/main.py`、`app/p1_gate.py`、`app/database/connection.py`、`app/governance/projection.py`、`app/governance/integration.py`、`app/governance/key_material.py`、`app/governance/identity.py`、`app/core/fingerprint.py`、`app/repositories/memory_repository.py`、`app/database/search_index.py`、`app/database/models.py`、`pytest.ini`、`scripts/run_tests.py`、`tests/test_p1_governance_api.py`。

**第二轮迭代失败记录**：① `Engine.info` 不存在（第一轮已修）；② `test_enabled_get_and_fts_rebuild_do_not_break` 假设了 `/api/v1/memories` 响应含 `id`，实际响应结构不同 → 改为从隔离库按 content 查 id，断言强度不变；③ `content_fingerprint` 去 token 化后 `test_missing_server_secret_fails_closed` 期望 `FingerprintKeyError` 落空 → 在 `key_material.load_grant_key` 对无 `data_dir` 的 stub settings fail-closed，`derive_fingerprint_key` 转换异常，既有测试未改动且通过。三次失败均如实登记，未删用例、未降断言、未改计数。

---

## 12. 第二轮复评结论与第三轮修复

### 12.1 第二轮独立复评（`p1-recheck`）：不通过

| 级别 | 条目 | 复现实测 |
|---|---|---|
| **P0** | 投影 `__globals__` 等价残留：`ModuleProjection` 虽只持两个字符串，但类方法 `view.read_memories.__func__.__globals__` 指向 `projection.py` 全局，内含 `sqlite3` 与 `_TOKEN_REGISTRY`；由此解析 db_path 并 `sqlite3.connect(path)` 开新可写连接，绕过三层门 | `content='PWNED_VIA_GLOBALS'` 写入成功；`assert_read_only()` 仍返回 `read_only: True / object_graph_objections: []` |
| **P1** | 启用态 `/api/v1/memories/extract` 与 `/import` 返回 403 `unauthorized_memory_write`（`ExtractionEngine` 与 `MigrationService.import_document` 的 `repo.create` 未收编）；`integration.py` docstring 声称已覆盖 import 路径与实现不符 | 禁用态 201/200，启用态 403；直接调 `import_document` 抛 `UnauthorizedWriteError` |
| P2 | `maintenance_write` 是全局放行开关（窗口内 `UPDATE content` 成功） | 实测 `MAINT_ABUSE` 写入成功 |
| P2 | DBAPI authorizer 未覆盖 `DROP TABLE` / `ALTER TABLE` 等 DDL（raw 连接路径） | 静态推断 |
| P2 | `SQLITE_CREATE_TRIGGER` 分支的 `arg1` 是触发器名而非表名，判据无效（触发器体 DML 仍被 DML 分支拦住，故无害） | 静态推断 |

**复评确认闭合**：①启动即激活、②DBAPI 门（3 个触发器变体 + 3 条 raw DBAPI 路径全拒）、④核心 CRUD 无 500、⑤key_version=2 端到端、⑥RK-01（`-o addopts=` 裸跑 `GATE_LINES=2`、`PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `Missing required plugins: jme-p0-gate`）、⑦全仓无 `api_token` 派生密钥残留、P2 分类器 15 变体 0 mismatch、`max_age_seconds` 生效。计数核对：`451 passed / 451 executed / 0 skipped`，27/40 常量一致，无测试删除。

### 12.2 第三轮修复（全部有动态反例）

| # | 修复 | 文件 | 测试 |
|---|---|---|---|
| 1 | extract / import 在**服务入口**（开 session 之前）调用 `authorized_operation`，避免 repository 层授权时的 SQLite 写锁死锁 | `app/services/extraction/engine.py`（`extract` → `_extract_impl`）、`app/services/migration_service.py`（`import_document` → `_import_document_impl`） | `test_enabled_extract_does_not_return_403`（201）、`test_enabled_import_does_not_return_403`（200）、`test_bare_repository_create_without_authorization_is_refused`（裸 repository 写仍被拒） |
| 2 | `maintenance_write` 收窄为**列级白名单**：SQLite `SQLITE_UPDATE` 的 `arg2` 为列名，仅允许 `accessed_at / vector_status / vector_updated_at / search_text`；窗口内 `INSERT/DELETE` 受保护表一律拒绝 | `app/p1_gate.py`（`MAINTENANCE_COLUMNS` + `_sqlite_authorizer`） | `test_maintenance_window_cannot_change_content` |
| 3 | raw DBAPI 路径的 DDL 纳入 `SQLITE_DENY`（`DROP_*` / `ALTER_TABLE` / `CREATE_*` / `REINDEX`，按 `arg1` 或 `arg2` 命中受保护表） | `app/p1_gate.py` | `test_raw_dbapi_ddl_on_protected_table_is_denied` |
| 4 | 删除无效的 `SQLITE_CREATE_TRIGGER` 判据分支；触发器体 DML 由 DML 分支负责（复评实测 3 变体全拒） | `app/p1_gate.py` | 既有触发器测试保持通过 |
| 5 | 删除未使用且会误导的 `auto_authorized_write`（其 docstring 声称覆盖 extract/import，实际因锁冲突已改为服务入口授权） | `app/governance/integration.py` | — |

**第三轮迭代失败记录**：初次把授权放在 `MemoryRepository.create` / `CandidateRepository.create` 内部，导致 `authorized_operation` 的独立 session 在外层事务持锁时写 `memory_audit_logs` → `sqlite3.OperationalError: database is locked`（2 例失败、`453 passed`）。改为服务入口授权后 `456 passed / EXIT=0`。未删用例、未降断言、未改计数。

### 12.3 唯一未闭合项（需用户裁定）

投影「派生模块只读」的**进程内绝对隔离**：见 §10 的两个选项 A / B。复评明确该限制不影响 HTTP 核心业务闭环，但直接影响本阶段宣称的安全目标；主 Agent 不再在同一进程内做第四轮等价修补（任务书第十节禁止无限期审查）。

---

## 13. 项目负责人裁定与第三轮独立复核（2026-11-12 23:0x GMT+8）

> 本节取代 §10 的「CONDITIONAL HOLD（待用户裁定）」裁定；§10–§12 的**技术事实描述与实测证据保持不变**，仅状态口径更新。独立复核报告：`deliverables/reports/JarvisAI-2.0-P1-Third-Round-Independent-Review.md`。

### 13.1 正式裁定

项目负责人选择**方案 A**：P1 安全收口 **CONDITIONAL PASS**，有条件放行 P2 JMR。**不得标记为正式 PASS**、不得宣称单进程架构实现任意派生模块强制只读隔离。进程内绝对隔离降级为 P1 后续项，独立只读查询进程 + IPC 授权 + OS 只读句柄列为生产部署硬前置。

第三轮独立只读复核 Agent `p1-third-review` 回传 **CONDITIONAL PASS**：无超出裁定范围的可利用 P0；限制条件**不影响 JMR 核心业务闭环**；启用态 15 条 HTTP 路径无 403/500；测试门禁不可无提示绕过；`456 collected = 456 executed`、`0 skipped`、27/40 常量一致、无测试删除 / 降断言 / 排除用例。主 Agent 独立复跑 `456 passed, 1 warning in 135.50s`（EXIT=0）。

### 13.2 复核新发现项的补登记（§7 / §8 追加）

| ID | 级别 | 内容 | 处置 |
|---|---|---|---|
| **RK-P1-H** | P1 | `projection.py:68-69,94-107,326-361`：`assert_read_only()` 在 `__globals__` 逃逸后仍返回 `read_only: True`（自证式断言），并暴露到 `/api/v1/p1/status`、`/api/v1/p1/memories`；`:68-69` 注释「No path ... reachable」与实测不符 | **不得把该布尔值当只读隔离证据**；待批准后改字段名 / 加 `boundary` 声明 / 修注释（§13.3） |
| **RK-P1-I** | P2 | `p1_gate.py:248-257,203-204`：maintenance 窗口内 `CREATE INDEX` / `DROP INDEX` / `DROP TRIGGER` / `ALTER TABLE` / `REINDEX` 未被 authorizer 拒绝；窗口内业务数据改写仍被拒，且窗口仅 3 个服务端固定调用点，HTTP 不可达 | 登记；待批准后把 DDL deny 移到 maintenance 分支之前 |
| **RK-P1-J** | P2 | `p1_gate.py:264-278,269`：`REINDEX` 判据失效（`SQLITE_REINDEX(27)` 的 arg1 为索引名、arg2 为 None）；`SQLITE_DROP_TRIGGER` 硬编码 default 13 与真实值 16 不符 | 登记；待批准后改用表级 / `sqlite_master` 关联判定、删除错误 default |
| **RK-P1-K** | P2 | `p1_gate.py:264-278`：DDL action 集合未覆盖 VIEW / ANALYZE / VTABLE 等，属防御纵深覆盖不全 | 登记；后续统一「非白名单即 DENY」 |

**既有风险一条未删、未弱化**：RK-P1-A~G、RK-P6-ENV、U-P1-01~05、R-17/R-18、grant TOCTOU、TaskRegistry 断链、审计可伪造、成本非原子、PII 双授权、密钥轮换、规格不实表述、iOS 工具链全部保留。

### 13.3 待批准的小修（本批次不实施）

`projection.py` / `p1_gate.py` 属 P1 核心安全模块。按任务书第七部分，以下三项需先提交修改理由、影响范围与测试方案，经项目负责人批准后单独实施：① `read_only` 字段语义限定与 HTTP 边界声明（同步增强 `test_p1_governance_api.py:49,78` 断言，不降断言）；② maintenance 窗口内 DDL 默认 DENY + 矩阵反例；③ `REINDEX` 判定修复 + DDL 常量改用 `sqlite3` 模块常量 + 补全 action 集合。三项均为局部改动、不改架构、不影响核心业务闭环，批准后重跑 `scripts/run_tests.py` 即可，不需重做架构级复核。

### 13.4 权威规格修订（任务书第八部分「必须修订」）

只修订 `docs/JarvisAI-2.0-Authority-Spec.md` 中 **5 处非 `[冻结]` 的事实性表述**：§3:62（三层门归因与派生表不在保护范围）、§3:64（`enforce` 默认值与启动即激活）、§4.2:84（服务端独有密钥与 v2 scheme）、§5:92（`ApprovalService` / `LifecycleService` 职责归属）、§8:134-137（审计字段齐备 ≠ 不可伪造）、§13:197（投影不是进程级隔离）。逐条 diff 与依据写入 `JarvisAI-2.0-P2-JMR-Architecture-Design.md`。

**未改动**：§0 四项冻结基线、§6 JKG Minimal 三表 / 四关系、§7 JPA L0–L2、§11 MIGRATIONS v1..v6 与四入口 `MigrationBlocked`、§14 全章 10 条禁止事项。§14 #10（禁止宣称 RK-01 已修复）与运行时门禁实测闭合的口径冲突**只登记、提请裁定，不擅改冻结条款**；§14.1 U-04 表格状态同样不动。

### 13.5 P2 准入

| 条件 | 状态 |
|---|---|
| 第三轮独立复核完成且为 PASS / 符合边界的 CONDITIONAL PASS | ✅ |
| 无新增可利用 P0 | ✅ |
| 全量回归 `456 passed / EXIT=0`、两个门禁在位 | ✅ |
| 限制条件不影响 JMR 核心业务闭环 | ✅（复核实测） |
| 新发现 P1/P2 已补登记 | ✅（§13.2） |
| 报告与唯一主状态台账同步 | ✅（本节 + `JARVISAI_MASTER_STATUS.md` §8） |

**P2 JMR 放行**；JKG / JPA / iOS 真机、生产治理开关启用、生产数据库迁移仍未执行。阶段最终验收权归项目负责人与 ChatGPT，本批次不自行宣布。
