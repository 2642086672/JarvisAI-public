# JKG-INT-02 交付报告

> 任务：JKG 服务层正式接入（D21 方案 A · 组合根 adapter）
> 日期：2026-11-21
> 状态：**代码与测试完成；主 Agent 待验收。未建任何生产表、未执行 DDL、未改 MIGRATIONS v6、未接 HTTP 路由。**

---

## 1. 阶段目标与范围

JKG-INT-01 已经把 `jkg_*` 三张表的安装能力做成**显式脚本**（`scripts/upgrade_to_jkg.py`），
并证明了「启动、导入、HTTP 流量都不会自动装表」。INT-01 之后 JKG 仍然是一个
**孤岛**：`app/jkg/` 里的服务可用，但没有任何正式入口从 JME 组合根拿到它们。

INT-02 的目标就是补这个入口，且**只补入口**：

| 做 | 不做 |
|---|---|
| 提供一个可单测的启用策略解析器（`app/jkg/config.py`） | 不新增 HTTP 路由（属 INT-03） |
| 提供一个组合根 adapter（`app/jkg/adapter.py`），三态状态机 + 状态快照 | 不在启动路径、`Container.__init__`、`create_app` 里碰它 |
| 在 `Container` 上加三个惰性属性 | 不改 `app/services`、`app/repositories`、`app/database`、`app/core` |
| 加一套覆盖 A–G 的回归套件 | 不建表、不执行 DDL、不改 `MIGRATIONS`（冻结在 v6） |
| 加一份交付报告 | 不改 `app/jkg/schema.py` 的 DDL、`models.py`、`governance/projection.py` |

边界一句话：**INT-02 让 JME 能问 JKG「你能用吗」，但既不替它建表，也不替它开 HTTP 门。**

---

## 2. 架构变更说明（D21 方案 A）

### 2.1 方案内容

D21 方案 A 的要点是：JKG 与 JME 之间只允许**一个**组合根接缝，且该接缝必须满足三条：

1. **延迟导入**：`app/container.py` 的模块级导入区不出现 `jkg`；`app/main.py` 同样。
   adapter 只在 `property` 函数体内 `from .jkg.adapter import JkgCompositionAdapter`。
2. **惰性构造**：`Container(...)` 构造后 `_jkg_adapter is None`。只有真的访问
   `container.jkg_adapter` 才创建对象，而创建对象本身也不连库、不读设置、不建表。
3. **零副作用读取**：诊断接口（`status()` / `health()` / `schema_status()` / `state()`）
   永远不抛异常；只有真正索要服务实例的两个入口（`query_service()` /
   `write_service()`）会在不可用时抛错。

### 2.2 允许依赖 JKG 的文件（白名单）

| 文件 | 依赖方式 |
|---|---|
| `jme/app/container.py` | 仅 `jkg_adapter` property **函数体内**的延迟导入 |
| `jme/app/jkg/**` | 包内自由（自身） |
| `jme/tests/**` | 测试可自由导入 |

### 2.3 禁止依赖 JKG 的文件（硬边界）

`app/services/**`、`app/repositories/**`、`app/database/**`、`app/core/**`
**任何文件都不得出现** `from ..jkg` / `from .jkg` / `from app.jkg` / `import app.jkg`。
这条由测试用例 `test_no_jme_layer_imports_jkg` 静态断言（`pathlib` 读源码文本，
不使用 `subprocess`，避免触碰 P0-03A 门禁）。

`app/main.py` 与 `app/container.py` 的**模块级导入区**不得出现 `jkg`，
由 `test_composition_root_imports_jkg_only_lazily` 断言。

### 2.4 状态机

```
                    ┌──────────────────────────────────────────┐
   无设置 / 值为关 ──▶│            DISABLED                      │
   环境变量显式关 ────▶│ enabled=False, enabled_source ∈ {...}    │
                    └─────────────┬────────────────────────────┘
                                  │ jkg.enabled 解析为真
                                  ▼
                    ┌──────────────────────────────────────────┐
                    │        SCHEMA_NOT_READY                  │
                    │ schema_ready=False, missing_tables=[...] │
                    └─────────────┬────────────────────────────┘
                                  │ 三表齐备
                                  ▼
                    ┌──────────────────────────────────────────┐
                    │              READY                       │
                    │ schema_ready=True, health.usable=True    │
                    └──────────────────────────────────────────┘
```

状态只由「启用位」+「表是否存在」两个独立事实折叠而成，没有任何第三种输入，
因此状态机不会出现「启用但表在、状态却是 disabled」这类自相矛盾的快照。
`status()` 与 `state()` 用同一段折叠逻辑，两者不可能不一致。

---

## 3. 新增 / 修改文件清单

### 3.1 新增 `jme/app/jkg/config.py`（248 行）

纯函数 + 冻结 dataclass，**不碰数据库**：

* `JKG_ENABLED_ENV = "JME_JKG_ENABLED"`；另有
  `JKG_PAGE_SIZE_ENV` / `JKG_MAX_SCAN_ENV` / `JKG_RECONCILE_BATCH_LIMIT_ENV`。
* `resolve_enabled(*, setting_value, env_value) -> (bool, str)`：硬关优先、fail-closed，
  见 §4.1 的语义表。
* `MAX_PAGE_SIZE = 100` / `MAX_SCAN = 1000` / `MAX_RECONCILE_BATCH_LIMIT = 5000`
  与 `DEFAULT_*` 默认值。
* `JkgConfig`（`frozen=True`）：`enabled` / `enabled_source` / `page_size` /
  `max_page_size` / `max_scan` / `reconcile_batch_limit`；
  `__post_init__` 校验区间（越界抛 `ValueError`）；
  `from_values(...)` 在 `env_value is None` 时回落到 `os.environ.get(...)`，
  数值参数同样支持 `JME_JKG_*` 环境覆盖，非法整数抛 `ValueError`。
* 自己实现了 `_env_int` 小 helper（**没有** import `app.jmr.config`，避免跨模块耦合）。

**注意点**：任务书要求 config 里的 `MAX_PAGE_SIZE` 与 `query.py` 同名，因此在
`app/jkg/__init__.py` 里以 `DEFAULT_MAX_PAGE_SIZE` 别名导出，不制造同名歧义。

### 3.2 新增 `jme/app/jkg/adapter.py`（229 行）

* `JkgDisabledError(JkgError)`：`status_code = 503`、`code = "jkg_disabled"`、
  `message = "The knowledge graph is disabled"`。放在 adapter 而非 `errors.py`，
  以免影响既有导入（这是任务书明确要求）。
* `JkgState(str, Enum)`：`DISABLED` / `SCHEMA_NOT_READY` / `READY`（用 `str` + `Enum`
  而非 `StrEnum`，兼容面更宽）。
* `JkgCompositionAdapter(manager, *, config=None)`：
  * `__init__` 只存引用（`manager` / `_config` / 两个服务缓存槽），**零 I/O**；
  * `_load_config()` 用 `SystemRepository(session).get("jkg.enabled")` 读行，
    整段包在 `try/except Exception` 里，任何失败都退化成 `setting_value=None`，
    结果缓存到 `self._config`，同一实例内不再重复读库；
  * `config()` / `schema_status()` / `state()` / `status()` / `health()` 全部
    **不抛异常**；
  * `_require_ready()` → 禁用抛 `JkgDisabledError`，缺表抛 `JkgSchemaNotReadyError`；
  * `query_service()` / `write_service()` 只有通过 `_require_ready()` 后才构造并缓存。
* `status()` 键固定为
  `enabled` / `enabled_source` / `state` / `schema_ready` / `missing_tables` /
  `present_tables` / `schema_version_expected` / `page_size` / `max_page_size` / `max_scan`。
  `schema_version_expected` 取自常量 `JKG_SCHEMA_VERSION`，**不读**
  `jkg.schema_version` 行（那一行由安装器负责，INT-02 不依赖它存在）。
* `health()` = `status()` + `"usable"`。

### 3.3 修改 `jme/app/jkg/__init__.py`（`git diff --numstat`：+36 / -2）

* 末尾新增导出：`JkgConfig`、`JKG_ENABLED_ENV`、`resolve_enabled`、
  `JkgCompositionAdapter`、`JkgState`、`JkgDisabledError`、`DEFAULT_MAX_PAGE_SIZE`。
* `MAX_PAGE_SIZE` 以别名 `DEFAULT_MAX_PAGE_SIZE` 导入并在 `__all__` 用该名字，
  不覆盖既有 `query.MAX_PAGE_SIZE` 的语义。其余既有名字一字未动。
* 模块 docstring 追加 INT-02 段落，说明：已接入组合根 adapter，但**仍不安装 schema、
  不建表、不注册路由**。

### 3.4 修改 `jme/app/container.py`（+23 行，纯加法）

* 新字段 `_jkg_adapter: Any = field(default=None, init=False)`。
* 三个新属性：`jkg_adapter`（延迟导入 + 惰性构造）、`jkg_query_service`
  （转发 `query_service()`）、`jkg_service`（转发 `write_service()`，docstring 明确
  「JME request paths 永不调用」）。
* **没有**改 `Container.__init__`，**没有**改 `create_app`，**没有**动任何既有属性。
* `git diff --numstat`：`23 0 jme/app/container.py`（纯新增，零删除）。

### 3.5 新增 `jme/tests/test_jkg_integration.py`（477 行 / 31 个用例）

覆盖 A–G，见 §5。

### 3.6 新增 `docs/04-开发记录/JKG/JKG-INT-02-Report.md`

本文件。

**未修改**：`app/jkg/schema.py`、`app/jkg/models.py`、`app/database/**`（含
`migrations.py`、`models.py`）、`app/services/**`、`app/repositories/**`、
`app/governance/projection.py`、`app/main.py`、`app/api/**`、
`jme/tests/conftest.py`（含 `P0_ALLOWLIST`，未新增任何豁免）、
`jme/tests/_fixtures/**`。

---

## 4. 配置与降级机制

### 4.1 `resolve_enabled` 语义表

| 优先级 | `env_value`（`JME_JKG_ENABLED`） | `setting_value`（`system_settings['jkg.enabled']`） | 返回 | 说明 |
|---|---|---|---|---|
| 1 | `0`/`false`/`no`/`off` | 任意（含 `1`） | `(False, "env_disabled")` | **硬关**，优先于数据库行 |
| 2 | 其他 | `1`/`true`/`yes`/`on` | `(True, "setting")` | 运维行启用 |
| 3 | 其他 | `0`/`false`/`no`/`off` | `(False, "setting")` | 运维行关闭 |
| 4 | 其他 | 无法解析（如 `maybe`） | `(False, "setting_invalid")` | **fail-closed**，不抛异常 |
| 5 | `1`/`true`/`yes`/`on` | 缺失 / 空 | `(True, "env")` | 环境变量单独启用 |
| 6 | 缺失 / 空 | 缺失 / 空 | `(False, "default")` | 默认关闭 |

所有比较都先 `strip()` 再 `casefold()`，因此 `" TRUE "`、`"Off"`、`" YES "` 都能正确解析。

**为什么硬关优先**：进程级开关是事故处置手段（「现在就停」），如果能被一条
数据库行覆盖，它就不再是开关。反向不成立——环境变量「开」不能覆盖一条显式
「关」的运维行，只在一行都没有时作为便捷默认。

**为什么 `setting_invalid` 不抛异常**：这是健康探针会读的路径。一条手改错的
设置行应该让图关闭（能力降级），而不是让整个 API 500。

### 4.2 上限与越界

| 字段 | 合法区间 | 越界行为 |
|---|---|---|
| `page_size` | `1 .. max_page_size` | `ValueError` |
| `max_page_size` | `1 .. 100`（`MAX_PAGE_SIZE`） | `ValueError` |
| `max_scan` | `1 .. 1000`（`MAX_SCAN`） | `ValueError` |
| `reconcile_batch_limit` | `1 .. 5000` | `ValueError` |

构造期拒绝，意味着**不存在**一个比查询层 `app.jkg.query` 更宽的 config 能流到运行时。
构造期同时拒绝 `bool` 冒充 `int`（`isinstance(True, int)` 在 Python 里为真）。

### 4.3 降级矩阵

| 接口 | 禁用时 | 缺表时 | 库不可用 / 行读不到时 | 是否可能抛异常 |
|---|---|---|---|---|
| `status()` | 正常返回 `state=disabled` | 返回 `state=schema_not_ready` | 返回 `state=disabled`（读不到行→默认关） | **否** |
| `health()` | 同上 + `usable=False` | 同上 + `usable=False` | 同上 | **否** |
| `schema_status()` | 正常返回 `schema_ready=False` | `missing_tables` = 三表名 | `schema_ready=False` + 三表全缺 | **否** |
| `state()` | `DISABLED` | `SCHEMA_NOT_READY` | `DISABLED` | **否** |
| `config()` | 正常返回 | 正常返回 | 正常返回（默认值） | **否** |
| `query_service()` | `JkgDisabledError` | `JkgSchemaNotReadyError` | 视为禁用（`JkgDisabledError`） | 是（设计如此） |
| `write_service()` | 同上 | 同上 | 同上 | 是（设计如此） |

`JkgDisabledError` / `JkgSchemaNotReadyError` 都是 `JmeError` 子类，已被
`app/api/errors.py` 的既有处理器映射为 `{"error": {"code", "message", "details"}}`，
HTTP 状态 503。**INT-02 不新增任何路由，所以这条映射目前只是能力就绪，不会真的被触发。**

---

## 5. 测试证据

### 5.1 用例清单（31 个，A–G 分组）

| 组 | 用例 | 作用 |
|---|---|---|
| A | `test_resolve_enabled_default_is_off_when_nothing_is_set` | 两来源都空 → `(False, "default")`；空串/空白等价于未设 |
| A | `test_resolve_enabled_reads_the_setting_row` | `"1"`→`(True,"setting")`；`"0"`→`(False,"setting")` |
| A | `test_resolve_enabled_environment_off_overrides_an_enabled_setting` | env 关闭 + setting `"1"`/`"true"` → 硬关 `env_disabled` |
| A | `test_resolve_enabled_environment_on_without_setting` | 无行 + env `"1"`/`"yes"` → `(True, "env")` |
| A | `test_resolve_enabled_unparseable_setting_fails_closed` | `"maybe"` → `setting_invalid`，不抛异常 |
| A | `test_resolve_enabled_tolerates_case_and_surrounding_spaces` | `" TRUE "` / `"On"` / `" Off "` / `" YES "` 变体 |
| A | `test_jkg_config_rejects_out_of_range_bounds`（6 参数化） | `page_size=0`、`max_page_size=101`、`max_scan=0`、`reconcile_batch_limit=5001`、`max_scan=1001`、`page_size>max_page_size` 全被拒 |
| A | `test_jkg_config_from_values_uses_environment_when_none_is_passed` | `from_values` 回落读 `JME_*`；非法整数抛 `ValueError` |
| B | `test_default_state_is_disabled_and_reports_the_default_source` | 默认态 `state=disabled`、`enabled=False`、`enabled_source="default"`、`schema_version_expected==JKG_SCHEMA_VERSION` |
| B | `test_default_state_services_raise_jkg_disabled` | 两个服务属性抛 `JkgDisabledError`，`code=="jkg_disabled"`、`status_code==503` |
| B | `test_reading_jkg_status_creates_no_table` | 反复读状态 + 触发拒绝后，`present_jkg_tables` 仍为空 |
| C | `test_enabled_without_schema_reports_schema_not_ready` | `jkg.enabled=1` 无表 → `schema_not_ready`、`missing_tables` 恰为三表名 |
| C | `test_enabled_without_schema_raises_schema_not_ready_with_missing_tables` | 两服务入口抛 `JkgSchemaNotReadyError`，`code=="jkg_schema_not_ready"`，detail 带 `missing` |
| C | `test_reporting_schema_not_ready_never_installs_the_schema` | 报告缺表后 `present_jkg_tables` 仍为空（没偷偷建表） |
| D | `test_ready_state_after_the_authorised_test_schema_install` | `create_jkg_schema` 后 `state=ready`、`schema_ready=True`、`health.usable=True` |
| D | `test_ready_graph_lists_no_nodes` | 空图 `list_nodes()` → `items=[]`、`total=0`、`limit=50`、`offset=0` |
| D | `test_ready_graph_integrity_report_is_all_zero_and_not_truncated` | `integrity_report()` 的 `counts` 全 0、`truncated is False`、`orphan_edges==[]` |
| D | `test_end_to_end_write_then_read_through_the_adapter` | 插 ACTIVE 记忆 → `upsert_node`×2 + `create_edge` → `list_edges()` 见 1 条边、`valid_source_count==1` |
| D | `test_jkg_writes_leave_memory_records_untouched` | JKG 写入前后 `COUNT(*)` 与 `(id, status)` 有序摘要完全一致 |
| E | `test_disabled_after_schema_is_installed_degrades_but_jme_stays_alive` | 已装表但 `jkg.enabled=0` → `disabled` + 服务抛错，`manager.verify_connection()` 仍为真 |
| E | `test_jme_http_stays_healthy_while_jkg_is_disabled` | `GET /api/v1/memories` 与 `GET /health` 均 200，且 HTTP 流量未创建 JKG 表 |
| E | `test_status_survives_a_broken_session` | `manager.session` 打桩抛 `RuntimeError`：`schema_status()` 不抛、`state()` 返回 `disabled`；显式注入 `enabled=True` 配置时返回 `schema_not_ready` |
| F | `test_no_jme_layer_imports_jkg` | 扫 `services`/`repositories`/`database`/`core` 全部 `.py`，无任何 JKG 导入串 |
| F | `test_composition_root_imports_jkg_only_lazily` | `container.py` 的 `@dataclass` 之前、`main.py` 的 `def create_app` 之前均不含 `jkg`；且容器里确有延迟导入语句 |
| G | `test_lifespan_startup_creates_no_jkg_table` | 走完整 `TestClient` lifespan（含一次 `/health`）后无 JKG 表、无 `jkg.enabled` 行 |
| G | `test_create_app_never_touches_the_jkg_adapter` | `create_app(...)` 后 `container._jkg_adapter is None`（读两次仍为 `None`） |

### 5.2 运行命令与结果

工作目录 `jme/`，venv 为 `jme/.venv`，Python 3.13。

**命令 1（新套件）**

任务书要求的原样命令是：

```text
./.venv/bin/python -m pytest tests/test_jkg_integration.py -p no:cacheprovider -q
```

**该单文件命令在本仓库必然失败，退出码 2**，原因与 INT-02 无关：
`p0_gate_plugin.py` 是**已安装的 pytest11 插件**，它无条件要求
`safety >= 27` 且 `remediation >= 40`，而单文件运行必然 `0/27`、`0/40`。
实际输出尾行：

```text
! _pytest.outcomes.Exit: [P0-03A GATE(plugin)] FAIL 安全专项用例不足：收集 0，下限 27; 整改专项用例不足：0/40 !
```

这是**门禁按设计拒绝部分运行**（INT-01 报告 §4.1 已登记同一现象），
不是测试失败。因此命令 1 采用「新套件 + 门禁要求的两个安全套件」的组合，
让门禁正常放行，从而真正执行到 31 个新用例：

```text
./.venv/bin/python -m pytest tests/test_jkg_integration.py tests/test_startup_safety.py \
  tests/test_p0_remediation_gate.py tests/test_p0_remediation_r2.py \
  tests/test_p0_remediation_r3.py tests/test_p0_remediation_r4.py \
  -p no:cacheprovider -q
```

尾行：

```text
98 passed, 1 warning in 3.76s
```

（98 = 31 新增 + 27 `test_startup_safety` + 40 整改专项；门禁行
`collected=98 executed=98 passed=98 failed=0 skipped=0 collect_only=False`）

**命令 2（INT-01 回归）**

同样受门禁约束，附上两个安全套件后运行：

```text
./.venv/bin/python -m pytest tests/test_jkg_core.py tests/test_upgrade_to_jkg.py \
  tests/test_startup_safety.py tests/test_p0_remediation_gate.py \
  tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py \
  tests/test_p0_remediation_r4.py -p no:cacheprovider
```

尾行：

```text
168 passed, 1 warning in 8.73s
```

（168 = 35 `test_jkg_core` + 66 `test_upgrade_to_jkg` + 67 安全套件；无回归）

**命令 3（全量）**

```text
./.venv/bin/python -m pytest -p no:cacheprovider
```

尾行：

```text
1670 passed, 1 warning in 148.86s (0:02:28)
```

门禁行（逐字）：

```text
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1670 executed=1670 passed=1670 failed=0 skipped=0 collect_only=False
```

基线 1639 → 1670，**净增 31**（全部为本任务新增用例），
`failed=0` / `skipped=0` / `collect_only=False`，P0 门禁全部通过。

---

## 6. 明确声明

* **未建任何生产表**：`present_jkg_tables` 在默认态、启用未装表态、HTTP 流量后、
  完整 lifespan 后均为空列表。
* **未执行 DDL**：`app/jkg/schema.py` 的 DDL 语句一字未改；生产代码路径上没有
  任何 `CREATE TABLE` 执行点。
* **未改 MIGRATIONS v6**：`app/database/migrations.py` 未修改，版本仍冻结在 v6。
* **未接 HTTP 路由**：`app/api/**` 未修改；`JkgDisabledError` /
  `JkgSchemaNotReadyError` 虽已被既有 `JmeError` 处理器覆盖，但目前没有路由会抛它们（属 INT-03）。
* **未在启动时安装 schema**：`create_app` / `Container.__init__` / lifespan 均未触碰
  `jkg_adapter`；`test_create_app_never_touches_the_jkg_adapter` 与
  `test_lifespan_startup_creates_no_jkg_table` 双重复核。
* **未改 `P0_ALLOWLIST`**：`jme/tests/conftest.py` 未修改。
* **未做任何 git 写操作**：无 `add` / `commit` / `push` / `reset` / `clean` / `checkout`。

---

## 7. 已知限制与后续项

| # | 限制 / 后续项 | 归属 |
|---|---|---|
| 1 | 没有 HTTP 路由暴露 JKG 能力；`JkgDisabledError` 的 503 映射目前是「已具备未启用」 | INT-03 |
| 2 | `status()["schema_version_expected"]` 只给期望常量，不校验实际安装版本；版本核对仍由安装器负责 | INT-01 / 运维 |
| 3 | 生产表仍未创建；INT-02 完全不依赖它们存在，因此启用后必然先看到 `schema_not_ready` | 需单独批准的数据库变更 |
| 4 | `JkgConfig.from_values` 读取 `JME_JKG_PAGE_SIZE` / `JME_JKG_MAX_SCAN` / `JME_JKG_RECONCILE_BATCH_LIMIT`，但 adapter 目前**不在启动时**解析它们，只在首次访问时解析一次；运行中改环境变量对已构造的 adapter 无效 | 设计如此（缓存） |
| 5 | adapter 缓存 `self._config`，运维行变更需要重启进程或新建 adapter 才能生效；目前没有热重载入口 | INT-03 可考虑加显式 `reload()` |
| 6 | `write_service()` 只应被 JKG 自有 worker 调用；目前**没有**静态门禁阻止 JME 请求路径调用它，只有 docstring 约定 | 后续可加 AST 断言 |
| 7 | 单文件运行 `tests/test_jkg_integration.py` 会被 P0 门禁拒绝（退出码 2），这是既有门禁设计而非本任务缺陷 | 既有约束 |
| 8 | 报告未经过独立审计；**主 Agent 待验收** | — |

---

## 8. 验收状态

**主 Agent 待验收。** 本报告不声称通过独立审计。
