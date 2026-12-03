# JKG-INT-02 / INT-03 / INT-04 · 三阶段连续开发 —— 最终报告

> 阶段：JKG-INT-02 → JKG-INT-03 → JKG-INT-04（严格串行，未并行）
> 完成日期：2026-11-21
> 起始基线：`35eade5`（INT-01 收尾，1639 passed）
> 结束提交：`0a86d07`
> 后端最终：**1947 passed / 0 failed / 0 skipped**
> 前端最终：**807 passed / 4 skipped / 0 failed**，`tsc --noEmit` 0 errors
> Schema：**仍为 v6**，零 DDL，零新表

## 0. 交付声明（先读这一段）

本报告由主 Agent 依据**自己的复核**写成，不是独立审计报告。

| 声明 | 是否成立 |
|---|---|
| 三个阶段各自独立提交 | 成立（三个 commit，可分别回滚） |
| 全部推送 GitHub 并远程校验 | 成立（`HEAD == origin/main == 0a86d07`） |
| 干净工作树可独立通过 | 成立（detach worktree + bootstrap，见 §5.4） |
| 独立第三方审计通过 | **不成立，未做**。本轮只有主 Agent 验收 |
| 生产数据库验证 | **不成立，未做**。全部测试在临时 SQLite 上完成 |
| LLM 自动知识抽取完成 | **不成立，未做**。属后续独立阶段 |
| AI 对话增强完成 | **不成立，未做**。属后续独立阶段 |

---

## 1. 完成内容

### 1.1 JKG-INT-02 · 服务层正式接入

让已建成的 JKG Core 进入后端服务体系，且**不产生任何隐式副作用**。

**交付**

| 文件 | 行数 | 性质 |
|---|---|---|
| `jme/app/jkg/config.py` | 248 | 新增 |
| `jme/app/jkg/adapter.py` | 229 | 新增 |
| `jme/tests/test_jkg_integration.py` | 477 | 新增（31 用例） |
| `jme/app/container.py` | +23 | 纯追加 |
| `jme/app/jkg/__init__.py` | +36 / −2 | 导出追加 |

**核心机制**

- `JkgConfig` + `resolve_enabled()`：环境变量**硬关优先**于数据库行；无法解析的值 fail-closed（`setting_invalid` → 关闭）。这不是「读不到就用默认值」，而是「读不懂就当作危险」。
- `JkgCompositionAdapter`：构造**零 I/O**——不连库、不读设置、不探 schema。三者都在首次使用时发生并缓存。
- 三态降级：`DISABLED` / `SCHEMA_NOT_READY` / `READY`。前两态分别抛 `JkgDisabledError` / `JkgSchemaNotReadyError`（均 503，标准错误信封）。
- `status()` / `health()` 声明并实现 Never raises；配置读取与 schema 探针各自 `except Exception` 兜底为「没有」而非抛出。
- **这是 `jkg.enabled` 键的第一个读取方**（此前 INT-00 §10 D14 记录它为死键）。

**验收结果**

| 验证项 | 结果 |
|---|---|
| 导入 `app.container` 不建 JKG 表 | 通过（`test_reading_jkg_status_creates_no_table`） |
| 导入 `app.main` 不装 JKG Schema | 通过（`test_create_app_never_touches_the_jkg_adapter`） |
| 启动不执行隐式 DDL | 通过（`test_lifespan_startup_creates_no_jkg_table`） |
| JKG 不可用不影响 JME 核心 | 通过（`test_jme_http_stays_healthy_while_jkg_is_disabled`） |
| 配置关闭时不执行多余操作 | 通过（`test_default_state_services_raise_jkg_disabled`） |
| JME Core 不 import JKG | 通过（`test_no_jme_layer_imports_jkg`） |
| 组合根只惰性 import | 通过（`test_composition_root_imports_jkg_only_lazily`） |

### 1.2 JKG-INT-03 · 只读 API 与管理面板

**后端**

| 文件 | 行数 | 说明 |
|---|---|---|
| `jme/app/jkg/governance.py` | 223 | 出口脱敏层 |
| `jme/app/schemas/jkg.py` | 358 | 响应模型 |
| `jme/app/api/routes/jkg.py` | 341 | 路由 |
| `jme/tests/test_jkg_api.py` | 1149 | 47 用例 |
| `jme/app/main.py` | +16 | 纯追加（延迟导入 router） |

**前端**

| 文件 | 行数 |
|---|---|
| `src/types/jkg.ts` | 191 |
| `src/services/jkg/jkgClient.ts` | 707 |
| `src/stores/jkgStore.ts` | 420 |
| `src/features/jkg/JkgWorkspace.tsx` | 822 |
| `app/jkg.tsx` | 15 |
| `tests/unit/jkgClient.test.ts` | 581 |
| `tests/unit/jkgStore.test.ts` | 518 |
| `tests/unit/jkgWorkspace.test.tsx` | 433 |
| `app/(tabs)/settings.tsx` | +5 |

**关键设计判断（均由主 Agent 复核确认）**

1. **`main.py` 必须延迟导入 `jkg_router`** —— 既有用例 `test_composition_root_imports_jkg_only_lazily` 断言顶层导入区不得出现 `jkg`。因此 `routes/__init__.py` 不导出它。
2. **独立的 `JkgPageMeta`** —— 既有 `PageMeta.total` 是非空 `int`，无法表达「扫描被截断，所以总数未知」。填 `len(items)` 会把「我们停止查找了」变成「这就是全部」。截断时 `total=null` + `truncated=true`，前端显示「—（扫描被截断）」。
3. **`normalized_key` 与 `name` 同步脱敏** —— `normalized_key` 是 `name` 的小写折叠形式，只抹 `name` 会漏。
4. **脱敏复用 JMR 的 `evaluate()`**，不新增隐私规则，不放宽既有规则。

**验收结果**

| 验证项 | 结果 |
|---|---|
| 图数据端点只有 GET | 通过（按路径逐条断言） |
| 无 PUT/PATCH/DELETE | 通过 |
| 全部响应经出口脱敏 | 通过 |
| 响应不含记忆正文 | 通过（独特标记断言，`response.text` 全文检索） |
| 含凭据的节点被整体抑制 | 通过（原始凭据串在全文断言中零出现） |
| 一个来源遗忘不隐藏整条边 | 通过（边仍 `ACTIVE`，`valid_source_count=1`） |
| 失效知识不显示为有效 | 通过 |
| 分页上限 / 查询长度上限 | 通过（`MAX_PAGE_SIZE=100`、`MAX_QUERY_LENGTH`） |
| 空图 / 缺表 / 关闭三态 | 通过 |
| 前端五态（loading/empty/error/disabled/ready） | 通过（83 个前端用例） |
| 不伪造统计 | 通过（截断时不下发数字） |
| 未改记忆页面 / 汇总模块 / 底部 Tab | 通过（改动仅 `settings.tsx` +5 行） |

### 1.3 JKG-INT-04 · JME 生命周期同步

**交付**

| 文件 | 行数 | 说明 |
|---|---|---|
| `jme/app/jkg/extraction.py` | 667 | 纯规则抽取器（纯函数，零 I/O） |
| `jme/app/jkg/lifecycle.py` | 851+ | `JkgLifecycleSync` |
| `jme/tests/test_jkg_extraction.py` | 722 | 66 用例 |
| `jme/tests/test_jkg_lifecycle.py` | 1483 | 76 用例 |
| `jme/tests/test_jkg_sync_api.py` | 406 | 32 用例 |
| `jme/tests/test_jkg_audit_feed.py` | 272 | 25 用例 |
| `jme/app/governance/projection.py` | +86 | 纯追加（只读审计 feed） |
| `jme/app/jkg/repository.py` | +23 | 纯追加 |
| `jme/app/schemas/jkg.py` | +239 | 纯追加 |
| `jme/app/api/routes/jkg.py` | +103 | 纯追加 |
| `jme/app/container.py` | +16 | 纯追加 |

**同步架构（这是本轮最重要的设计）**

JME Core **不 import JKG**（架构不变量）。因此同步不能是「JME 写库时回调 JKG」，只能是 JKG 侧主动拉取：

```
JME 权威表 memory_records  ──写入──>  memory_audit_logs（既有审计表）
                                            │
                                            │ 只读投影（mode=ro，token 隔离）
                                            ▼
                                    ReadOnlyProjection
                                            │
                                            ▼
                        JkgLifecycleSync.tick()  ← 被动、可重入、无守护进程
                                            │
                    ┌───────────────────────┼───────────────────────┐
                    ▼                       ▼                       ▼
             jkg_edge_sources        jkg_edges.status        system_settings
             （失效/恢复）             （重算 ACTIVE/INVALID）    （游标 3 个键）
```

- **事实源**：`memory_audit_logs`（既有表，零新增）。只读四个字段 `id` / `memory_id` / `action` / `created_at`；**刻意不读** `detail_json`（可能含正文）与 `actor`（人类标签，对派生无意义）。
- **游标**：`created_at + id` 复合键，存 `system_settings` 三个键，零 DDL。带重叠窗口以容忍相同时间戳；损坏或形状错误的游标自动从头恢复并如实上报 `cursor_recovered=true`。
- **六类生命周期**（逐类有真实路径测试，不是编造的接口）：

| JME action | JKG 动作 | 结果 |
|---|---|---|
| `CREATE` | `sync_memory` | 不自动写图（抽取是独立显式动作） |
| `UPDATE` / `CORRECTION_*` | `mark_stale` + `sync_memory` | 全部来源 `CONTENT_UPDATED_STALE`，边 `INVALID` |
| `ARCHIVE` | `sync_memory` | **来源仍有效**，边仍 `ACTIVE` |
| `RESTORE` | `sync_memory` | 无多余变更 |
| `SOFT_DELETE` / `AUTO_EXPIRE` / `FORGET_*` | `sync_memory` | 来源 `MEMORY_DELETED`，边 `INVALID` |
| `MERGE_CONFIRM` | `sync_memory` | 被并来源失效，产品来源保持有效 |
| 未知 action | 只 `sync_memory` | 安全幂等下限，名字进 `unknown_actions` |

- **归档 ≠ 遗忘**：`VALID_SOURCE_STATUSES = {ACTIVE, ARCHIVED}`。归档后知识**仍然有效**，因为归档的原意是「不再出现在日常列表」，不是「事实上不成立」。这条有独立测试钉死。
- **修改使旧事实失效**：用 `CONTENT_UPDATED_STALE` 作为失效原因，**刻意不以 `MEMORY_` 开头**——因为 `sync_memory` 的复活条件是 `reason.startswith("MEMORY_")`。若用 `MEMORY_*`，下一次任何同步都会把「已修改的旧事实」复活，整个 stale 机制失效。有两条测试钉死这个性质。
- **单条失败隔离**：一条坏记忆记入 `errors`、`logger.warning`，批次继续，游标照常推进。失败重试不会永远卡在同一行。
- **C3 内存预览**：`GET /extraction/preview/{memory_id}` 走只读投影 → 纯规则 → 返回候选，**不写任何行**。无候选表，零持久化。

---

## 2. 核心架构

### 2.1 分层与依赖方向

```
        ┌──────────────────────────────────────────────┐
        │  组合根（唯一允许同时知道两边的地方）           │
        │  jme/app/main.py                             │
        │  jme/app/container.py                        │
        │  jme/app/api/routes/jkg.py                   │
        └───────────────┬──────────────────────────────┘
                        │ 惰性装配
        ┌───────────────▼──────────────┐
        │  D21 Composition Adapter      │
        │  jme/app/jkg/adapter.py      │
        └───────────────┬──────────────┘
                        │
        ┌───────────────▼──────────────┐        ┌─────────────────────┐
        │  JKG 派生层                    │  读 ──>│  JME 权威层          │
        │  extraction / lifecycle /      │        │  memory_records     │
        │  service / query / governance  │        │  memory_audit_logs  │
        │  只写 jkg_* 与 system_settings │        │  （冻结，v6）        │
        └────────────────────────────────┘        └─────────────────────┘
                                    ✗ 反向依赖被禁止
```

**不变量（均有测试）**

1. `app/services`、`app/repositories`、`app/models`、`app/api/routes/memories.py` 中 `jkg` 出现 **0 次**。
2. JKG 通过 `ReadOnlyProjection`（`mode=ro`）读 JME，不持有路径，只持不透明 token。
3. JKG **从不写** `memory_records`；只写自己的 `jkg_*` 与 `system_settings`。
4. 组合根与路由模块是唯一装配点（与既有 JMR 装配方式一致）。
5. 启动/导入/`Container.__init__` **不碰** adapter，不建表，不执行 DDL。

### 2.2 隐私治理如何覆盖 JKG

| 环节 | 机制 |
|---|---|
| 抽取准入 | `extraction.py` 对每条来源记忆调用 JMR 的 `evaluate()`；`DENY` 不产生候选，`HOLD` 不产生候选 |
| API 出口 | `governance.py` 的 `sanitize_node_payload` / `sanitize_edge_payload` 再次评估，敏感标签/元数据在出口被整体抑制 |
| 日志 | `redact_for_log` 真实调用（有计数包装测试证明它确实被执行）；正文类字段替换为 `<omitted:type:len=N>` |
| 标识符 | `run_id` / `memory_id` **豁免**内容过滤（见 §3.2），其余字段照旧过滤 |
| 记忆正文 | 响应**从不**包含 `content`，只下发 5 个元数据字段 |

### 2.3 数据一致性语义

| 场景 | 语义 |
|---|---|
| 多来源支持同一知识 | 一个来源失效，只要还有有效来源，知识**保持有效** |
| 全部来源失效 | 知识失效（`INVALID`），不再提供给检索层 |
| 来源恢复 | 复用既有 `sync_memory` 复活分支 |
| 遗忘 | 与 JMR 同事务 void 派生行的语义一致；幂等 |
| 归档 | 来源**仍有效**，下游通过 `memory_status` 标注 |
| 重复事件 | 全部动作幂等（upsert + 条件失效） |
| 事件乱序 | 按 `created_at + id` 稳定排序，重叠窗口容忍同时间戳 |
| 游标损坏 | 从头恢复，如实上报 `cursor_recovered=true` |

---

## 3. 验收阶段发现并修复的三处缺陷

这三处**都不是子 Agent 报告里提到的**，是主 Agent 审查代码 / 写探针时发现的。如实记录是因为任务书 §9 要求不得隐瞒。

### 3.1 单条失败隔离被破坏（P1）

`_process_memory` 的 docstring 声明 "Never raises"，但 `self.adapter.write_service()` 在 `try` **外面**。`write_service()` 内部调 `_require_ready()`，在「schema 在 tick 中途被删」「开关被翻转」「数据库短暂不可用」时会抛异常，穿透整个 tick 循环：

- 该批剩余 memory 全部不处理
- 游标**不推进**
- 单条失败隔离契约失效（任务书 §7.5 硬要求）

**发现方式**：读代码 + 写探针直接调用 `_process_memory`，得到 `RESULT: RAISED -> RuntimeError schema vanished mid-tick`。

**修复**：把获取动作移进隔离边界。`reconcile` 同样处理（每 memory 获取一次并缓存在局部变量，这样中途失效可归因到具体 `memory_id`，且下一行会重试）。新增 3 条测试，其中一条用独特异常 message 断言原文不泄漏，一条断言游标仍然推进。

### 3.2 标识符被内容脱敏器随机改写（P2，可观测性）

`run_id = uuid.uuid4().hex` 被送进 `redact_for_log`。`app/core/sensitive.py` 的容错规则 `_TOLERANT_REDACT["phone_sep"]`（`1[3-9]\d` 加 8 位）**没有数字边界守卫**（对比 `_TOLERANT_RULES` 同名规则有 `(?<!\d)` / `(?!\d)`），因此 32 位十六进制中偶发的 `1[3-9]\d{9}` 子串被当作手机号抹掉。

**实测**：`18/2000 ≈ 0.9%`。例：`911bcb80491449298860697cb2d6ec7e` → `911bcb8049[REDACTED]97cb2d6ec7e`。

**后果**：约 1% 的 tick，日志里的 `run_id` 与 API 响应里的对不上，「用 id 关联日志」这个唯一用途失效；`system_settings.last_tick.run_id` 同样被改写。

**修复原则**：**不放宽隐私代码**（`core/sensitive.py`、`jmr/sensitive.py` 是隐私核心，且「日志侧过度脱敏可接受」是既有设计选择）。正确做法是区分语义：`run_id` / `memory_id` 是**我们生成的机器标识符**，不是用户正文，本来就不该走内容过滤器。

新增 `_log_payload(run_id, /, *, memory_id=None, **fields)`：标识符在过滤**之后**赋值（即使调用方误把 `run_id` 塞进 `fields`，原值仍胜出），其余字段继续过滤，正文类字段仍被 `BODY_FIELDS` 替换为长度标记。

**回归测试用确定性方式**：monkeypatch 模块内 `uuid4().hex` 为 `"13800138000138001380013800138001"`（32 位、含多个 `phone_sep` 命中），保证修复前必失败、修复后必通过；并带前提守卫（若将来隐私核心收窄该规则，守卫会先失败并提示换值，而不是让断言悄悄变恒真）。

### 3.3 三处「全部 GET」声明与路由表不符（P3，文档虚假）

INT-04 新增两个 POST 后，以下三处仍在声明纯只读：

| 位置 | 原文 | 实际 |
|---|---|---|
| `jme/app/api/routes/jkg.py` 模块 docstring | "No POST/PATCH/DELETE is registered" | 注册了 2 个 POST |
| `docs/03-功能模块/JKG/JKG-INT-03-API.md` | "全部 7 个端点都是 GET" | 现在 9 GET + 2 POST = 11 |
| `jme/tests/test_jkg_api.py:104` | "/status 之外的全部只读端点" | 还有 `/sync/status`、`/extraction/preview` |

**修复**：只改文档与注释，不改任何代码逻辑。保留 INT-03 的历史事实（那段是当时真实的），改为**加注记说明适用范围并指向 INT-04**，而不是抹掉历史。

子 Agent 在这次修正中还发现 INT-04 报告自身存在自相矛盾：短统计 `519 insertions` 与逐行相加 `524` 不符，且「只改了一个测试」与后文「同时扩展了另一个测试」矛盾。已一并修正为实测值 `+52 / −5`、两个测试。

---

## 4. 文件修改总清单

**整个轮次的实测总量**（`git diff --shortstat d8036f8..HEAD`，即本轮的三个 commit）：

```
32 files changed, 13668 insertions(+), 2 deletions(-)
```

其中 26 个新文件、6 个修改文件。唯一的 2 行删除在 `jkg/__init__.py` 导出区（尾逗号修正）。

### 4.1 新增文件（26 个）

**后端实现（7）**

| 路径 | 行数 |
|---|---|
| `jme/app/jkg/config.py` | 248 |
| `jme/app/jkg/adapter.py` | 229 |
| `jme/app/jkg/governance.py` | 223 |
| `jme/app/jkg/extraction.py` | 667 |
| `jme/app/jkg/lifecycle.py` | 913 |
| `jme/app/api/routes/jkg.py` | 452 |
| `jme/app/schemas/jkg.py` | 597 |

**后端测试（6）**

| 路径 | 行数 | 用例 |
|---|---|---|
| `jme/tests/test_jkg_integration.py` | 477 | 31 |
| `jme/tests/test_jkg_api.py` | 1196 | 47+ |
| `jme/tests/test_jkg_extraction.py` | 722 | 66 |
| `jme/tests/test_jkg_lifecycle.py` | 1483 | 76 |
| `jme/tests/test_jkg_sync_api.py` | 406 | 32 |
| `jme/tests/test_jkg_audit_feed.py` | 272 | 25 |

**前端（8）**

| 路径 | 行数 |
|---|---|
| `src/types/jkg.ts` | 191 |
| `src/services/jkg/jkgClient.ts` | 707 |
| `src/stores/jkgStore.ts` | 420 |
| `src/features/jkg/JkgWorkspace.tsx` | 822 |
| `app/jkg.tsx` | 15 |
| `tests/unit/jkgClient.test.ts` | 581 |
| `tests/unit/jkgStore.test.ts` | 518 |
| `tests/unit/jkgWorkspace.test.tsx` | 433 |

**文档（5）**

- `docs/03-功能模块/JKG/JKG-INT-03-API.md`
- `docs/03-功能模块/JKG/JKG-INT-04-Lifecycle.md`
- `docs/04-开发记录/JKG/JKG-INT-02-Report.md`
- `docs/04-开发记录/JKG/JKG-INT-03-Report.md`
- `docs/04-开发记录/JKG/JKG-INT-04-Report.md`

### 4.2 修改文件（6 个）

| 路径 | 新增 | 删除 | 性质 |
|---|---|---|---|
| `jme/app/container.py` | 39 | 0 | 纯追加（三个阶段各加一段） |
| `jme/app/jkg/__init__.py` | 36 | 2 | 导出追加（2 行删除是尾逗号修正） |
| `jme/app/main.py` | 16 | 0 | 纯追加（延迟导入 router） |
| `jme/app/governance/projection.py` | 86 | 0 | 纯追加（只读审计 feed） |
| `jme/app/jkg/repository.py` | 23 | 0 | 纯追加 |
| `app/(tabs)/settings.tsx` | 5 | 0 | 纯追加（入口） |

（以上为 `git diff --diff-filter=M --numstat d8036f8..HEAD` 的实测值，与 §4 开头的总量一致。）

**确认零改动的关键文件**

`jme/app/services/**`、`jme/app/repositories/**`（除 `jkg/repository.py`）、`jme/app/database/**`、`jme/app/models*`、`jme/app/core/**`、`jme/app/jmr/**`、`jme/app/jkg/schema.py`、`models.py`、`service.py`、`query.py`、`normalization.py`、`serialization.py`、`errors.py`、`jme/tests/conftest.py`、`jme/tests/test_startup_safety.py`、`P0_ALLOWLIST`。

`app/(tabs)/memory.tsx`、记忆汇总模块、底部 Tab 结构：**未改**。

---

## 5. 测试证据

### 5.1 各阶段末全量（后端）

| 阶段 | 命令 | 结果 | 增量 |
|---|---|---|---|
| 起始基线 | `pytest -p no:cacheprovider` | 1639 passed / 0 failed / 0 skipped | — |
| INT-02 | 同上 | **1670 passed** / 0 failed / 0 skipped | +31 |
| INT-03 | 同上 | **1745 passed** / 0 failed / 0 skipped | +75 |
| INT-04 | 同上 | **1947 passed** / 0 failed / 0 skipped | +202 |

门禁行（INT-04 末）：

```
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1947 executed=1947 passed=1947 failed=0 skipped=0 collect_only=False
```

`collect_only=False` 是关键：门禁没有退化成只收集不执行。

### 5.2 前端

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | 退出码 0，0 errors |
| `npx jest` | **807 passed / 4 skipped / 0 failed**（共 811） |
| JKG 三个测试文件单独 | 83 passed / 83 total |

4 个 skipped 是既有跳过项，非本轮引入。

### 5.3 阶段内专项

| 专项 | 结果 |
|---|---|
| INT-02 接入（含启动不建表、降级、边界） | 31 用例全绿 |
| INT-03 API（401/503/404/422、分页、截断、脱敏、多来源） | 47 用例全绿 |
| INT-04 抽取器 | 66 用例全绿 |
| INT-04 生命周期（六类 + 幂等 + 游标 + 隔离） | 76 用例全绿 |
| INT-04 同步 API | 32 用例全绿 |
| INT-04 只读审计 feed | 25 用例全绿 |
| `test_jkg_lifecycle.py` 连跑 20 次 | 20/20 全绿（修复 §3.2 后无抖动） |

### 5.4 干净工作树独立复核

依据项目记忆中的教训（`p0_gate_dist` 插件会把**主**工作树的 `jme` 插入 `sys.path[0]`，导致 worktree 里直接跑 pytest 实际测的是主工作树），本次使用 bootstrap 脚本：

```python
sys.path.insert(0, JME)        # worktree 的 jme 置顶
sys.path.insert(0, TESTS)
os.chdir(JME)
import app                     # 先钉住 worktree 的包
sys.exit(pytest.main(["-p", "no:cacheprovider", "-q"]))
```

**结果**：

```
app from: /tmp/jkg_verify/jme/app
[P0-03A GATE(plugin)] RESULT collected=1947 executed=1947 passed=1947 failed=0 skipped=0 collect_only=False
```

并额外验证导入源正确：`app.__file__` 指向 `/tmp/jkg_verify/jme/app`，`len(router.routes) == 11`，`hasattr(lifecycle, '_log_payload') is True`。

**结论**：提交 `0a86d07` 自身是自洽的，不依赖工作区里未提交的内容。

---

## 6. Git 提交与推送

| 阶段 | Commit | 提交信息 | 文件数 | 变更 |
|---|---|---|---|---|
| INT-02 | `73bf90d` | `feat(jkg): integrate knowledge graph services` | 6 | +1383 / −2 |
| INT-03 | `3dcdac5` | `feat(jkg): add read-only API and management UI` | 16 | +6526 / −0 |
| INT-04 | `0a86d07` | `feat(jkg): synchronize knowledge graph lifecycle` | 15 | +5771 / −12 |

- 分支：`main`
- 推送：三次均 `git push origin main` 成功
- 远程校验：`git rev-parse HEAD origin/main` → 两者均为 `0a86d07de2bf1125c9e209f21fd9ea4da601b0e1`
- 未使用 `git add .` / `git add -A` / `git reset` / `git clean` / 强制推送；每个 commit 都显式列出文件

---

## 7. 未完成事项

**按任务书要求，这些不属于本轮范围，如实列出而非隐瞒。**

| 项 | 状态 | 说明 |
|---|---|---|
| LLM 自动知识抽取 | **未做** | 任务书 §7 明确本轮优先规则提取、不启动 LLM。`extraction.py` 是纯规则，无网络无模型 |
| AI 对话增强 | **未做** | 属后续独立阶段 |
| 持久化候选表 / 审批队列 | **未做** | 任务书 §7 要求「不创建未经批准的持久化候选表」。当前用 C3 内存预览 |
| JPA | **暂停** | 任务书 §4 明令继续暂停 |
| 自动调度（定时触发 tick） | **未做** | 当前 tick 是**被动**的，需显式 POST 或调用方触发。未启动线程/守护进程/APScheduler |
| 新增记忆自动写图 | **未做** | `CREATE` 只做 `sync_memory`（无派生行可动），不自动写图。抽取是独立显式动作 |
| 节点状态更新 | **未做** | `sync_memory` 不碰 `jkg_nodes.status`（INT-00 已记录该限制） |
| 合并产品节点的自动重抽取 | **未做** | `MERGE_CONFIRM` 只处理被并来源失效 |
| `jkg.enabled` 热重载 | **未做** | `_load_config` 缓存后不重读；改配置需重启或新建 adapter |
| `jkg.schemas.jkg` 首行 docstring 精确化 | **未做** | 首行写 "read-only JKG HTTP surface"，现在含 sync/preview 模型。属文档细节，未改因该文件在本轮被限制修改 |
| 前端接入 sync/preview | **未做** | `jkgClient.ts` 只有 3 个查询方法，未接管理动作。面板是只读展示 |
| 独立第三方审计 | **未做** | 本轮只有主 Agent 验收 |
| 生产数据库验证 | **未做** | 全部测试在临时 SQLite 上完成 |

---

## 8. 已知风险

### 8.1 设计层面

| # | 风险 | 严重度 | 说明 |
|---|---|---|---|
| R1 | 修改记忆后，图谱中的旧事实只会失效、不会自动重新抽取 | 中 | 新内容需另行触发抽取。当前设计是「旧事实必须失效」优先于「新事实自动出现」，符合任务书 §7.2 但会产生空窗 |
| R2 | 合并产品节点不自动出现 | 中 | 被并来源失效，但产品节点的知识需重新抽取才可见 |
| R3 | 节点 `status` 永不更新 | 低 | 只保留首次来源；所有来源失效后节点本身仍存在 |
| R4 | tick 无自动调度 | 低 | 需外部显式触发；这是刻意选择（不启动守护进程），但生产部署需要接一个触发方 |
| R5 | 配置缓存不可热重载 | 低 | 运维改 `jkg.enabled` 需重启 |

### 8.2 测试与门禁

| # | 风险 | 严重度 | 说明 |
|---|---|---|---|
| R6 | 门禁要求任何 pytest 调用都含 27 条安全 + 40 条整改用例 | 中 | 单文件/局部运行会退出码 2。这是既有结构性约束，非本轮引入；已在三份阶段报告中登记 |
| R7 | `p0_gate_dist` 插件污染 `sys.path` | 中 | 在 worktree 里直接跑 pytest 会测到主工作树。已按记忆中的方法用 bootstrap 规避 |
| R8 | 隐私规则的 `_TOLERANT_REDACT["phone_sep"]` 缺数字边界守卫 | 低 | 仍会对含长数字串的文本过度脱敏。**未改**（不放宽隐私），仅让标识符绕开；若未来要修，需单独评估 |

### 8.3 未验证项

| # | 项 | 说明 |
|---|---|---|
| R9 | 并发 tick | 无锁；两个 tick 并发时靠幂等性兜底，但未做并发测试 |
| R10 | 大图性能 | 未做 >10k 节点/边的性能测试；`MAX_SCAN=1000` 会截断 |
| R11 | iOS 真机 / 模拟器 | 前端测试是 Jest + RNTL，未在真机跑过 |
| R12 | 长期运行 | 未做长时间 soak 测试 |

---

## 9. 后续建议

**优先级 P1（下一轮应做）**

1. **接入一个显式触发方**：在 macOS 脚本或运维入口加 `POST /sync/tick` 的定期调用（例如每小时一次），并接入 `POST /sync/reconcile` 作为兜底。不要引入线程或 APScheduler，保持被动语义。
2. **修改后的重抽取**：当前「旧事实失效」已正确，但「新事实出现」需要触发。建议在 `tick` 处理 `UPDATE` 时可选地立即跑一次规则抽取（仍不碰 LLM）。
3. **合并产品节点重抽取**：`MERGE_CONFIRM` 处理完被并来源后，对产品 `memory_id` 也跑一次抽取。

**优先级 P2**

4. **`jkg.enabled` 热重载**：给 adapter 加 `invalidate_config()`，或按 TTL 缓存。
5. **并发 tick 保护**：用 `system_settings` 里的租约键做轻量互斥（零 DDL，与既有 `p1.cost.governance.mutex` 模式一致）。
6. **节点状态更新**：当所有来源失效时，把 `jkg_nodes.status` 置为 `ORPHANED`（需先确认是否与既有语义冲突）。

**优先级 P3**

7. **`jkg/schemas.py` 首行 docstring** 精确化。
8. **前端接入 sync 管理动作**：面板加一个「立即同步」按钮 + 结果展示（含 `dry_run` 预览）。
9. **`_TOLERANT_REDACT["phone_sep"]` 补边界守卫**：需单独评估误判影响，不得顺手改。

**下一轮任务候选**

- JKG-INT-05：LLM 自动抽取（需先批准候选表或明确 C3 边界）
- JKG-INT-06：知识检索融入 AI 对话
- JMR/JKG 联动：把 `wrap_untrusted` / `build_prompt_segments` 接入真实 prompt 构造路径（当前零生产调用，B-2 已按「如实修正文档」处理）

---

## 10. 三阶段验收结论

| 阶段 | 功能完成 | 测试证据 | Git 提交 | 远程校验 | 结论 |
|---|---|---|---|---|---|
| INT-02 | 是 | 1670 passed | `73bf90d` | 通过 | **验收通过** |
| INT-03 | 是 | 1745 passed + 807 前端 | `3dcdac5` | 通过 | **验收通过** |
| INT-04 | 是 | 1947 passed | `0a86d07` | 通过 | **验收通过** |

**本轮总体达成任务书 §10 的 12 个目标**

1. JKG 正式接入后端 — 达成（D21 adapter + 三态降级）
2. JKG 可通过只读 API 查询 — 达成（9 个 GET 端点）
3. iOS 可以查看知识图谱 — 达成（`JkgWorkspace` 五态面板）
4. JME 新增记忆可以进入知识提取流程 — 达成（抽取预览端点 + 显式触发；**不自动**）
5. JME 修改记忆能够使旧知识失效 — 达成（`CONTENT_UPDATED_STALE`）
6. JME 遗忘记忆能够同步处理关联知识 — 达成（来源失效 + 边重算）
7. JME 归档记忆能够正确同步状态 — 达成（归档保持有效，有测试钉死）
8. 知识节点可以追溯来源 — 达成（`source_memory_id` + 只读投影）
9. 多来源知识能够正确维护 — 达成（一个来源失效不隐藏整条边）
10. JMR 隐私治理能够覆盖 JKG 生命周期 — 达成（抽取准入 + 出口脱敏 + 日志过滤）
11. 不破坏 JME Schema v6 — 达成（`MIGRATIONS[-1].version == 6`，零 DDL）
12. JME 唯一权威记忆库定位不变 — 达成（JME Core 中 `jkg` 零出现，有测试）

**未达成的**：LLM 自动抽取、AI 对话增强、持久化候选表、JPA —— 均属任务书明确排除的后续独立阶段，不构成本轮欠账。
