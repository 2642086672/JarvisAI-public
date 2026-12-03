# JW-00 · JME 直写接口第一阶段安全整改报告

> 任务编号：JW-00
> 项目：JarvisAI 2.0
> 工作目录：`D:\JarvisAI`
> 任务性质：有范围限制的安全整改开发
> **本报告仅覆盖 JW-00 第一阶段直写接口限制，不代表 JME 安全验收通过。**

---

## 1. 任务目标

依据 `JME-DIRECT-WRITE-AUDIT-01` 审计结论，为两个无活跃客户端调用方的直写接口建立默认关闭的配置开关：

- `POST /api/v1/memories`
- `PATCH /api/v1/memories/{id}`

同时保持 `DELETE /api/v1/memories/{id}` 可用（iOS "遗忘"功能依赖），不改动审批链、认证机制与门禁。

---

## 2. 实际执行模型及版本

- **任务指定**：DeepSeek
- **实际执行模型**：DeepSeek，会话环境标识为 `deepseek-v4.1-flash`
- **版本可信度说明**：模型名称与版本来自本次会话运行环境声明。**无法通过项目内文件、配置或命令行独立验证**，也无法排除服务端静默升级。此处如实记录可获得的最高精度信息，未虚构更具体的构建号。
- 全程未切换其他模型。

---

## 3. 修改文件清单

### 3.1 本轮修改（4 个文件）

| 文件 | 修改性质 | 说明 |
|---|---|---|
| `jme/app/config.py` | 新增字段 + 环境读取 | 新增 `direct_write_enabled: bool = False`，由 `JME_DIRECT_WRITE_ENABLED` 读取 |
| `jme/app/core/errors.py` | 新增异常子类 | 新增 `DirectWriteDisabledError(ForbiddenError)`，错误码 `direct_write_disabled`，状态 403 |
| `jme/app/api/routes/memories.py` | 新增门禁 | 新增 `_require_direct_write()`；接入 `POST` 与 `PATCH`；`DELETE` 未改动 |
| `jme/tests/conftest.py` | 测试基座显式启用 | `settings` fixture 传 `direct_write_enabled=True`，保持既有回归 |

### 3.2 本轮新增（1 个文件）

| 文件 | 说明 |
|---|---|
| `jme/tests/test_direct_write_gate.py` | 33 个 JW-00 专项用例 |

### 3.3 本轮未修改（明确声明）

- `jme/app/services/approval_service.py`（审批机制）
- `jme/app/services/memory_service.py`（服务层，未加门禁，见 §5.3 设计说明）
- `jme/app/governance/*`、`jme/app/p1_gate.py`（P0/P1 门禁）
- `jme/app/api/routes/lifecycle.py`（archive/restore/import 等）
- 任何数据库结构、迁移脚本、iOS 客户端代码
- `jme/.env.example`（项目未要求逐项登记开关，见 §8）

---

## 4. 每个修改点的实现说明

### 4.1 配置字段（`config.py`）

```python
# JW-00: direct-write endpoints (POST /memories, PATCH /memories/{id})
# bypass the candidate approval chain, so they are OFF by default.
direct_write_enabled: bool = False
```

读取处（`load_settings`）：

```python
direct_write_enabled=_env_bool("JME_DIRECT_WRITE_ENABLED", False),
```

- 复用既有 `_env_bool`（`config.py:54-60`），其行为：`1/true/yes/on` → True；`0/false/no/off` → False；**其它任何值（含空串、非法串）→ 返回 default**。
- 默认 `False`，即安全默认值。
- 未新增任何依赖、未改其他配置项。

### 4.2 错误类型（`errors.py`）

```python
class DirectWriteDisabledError(ForbiddenError):
    status_code = 403
    code = "direct_write_disabled"
    message = "Direct memory writes are disabled"
```

**为什么需要子类**：`JmeError` 的 `code` 是**类属性**，构造时传入的 `detail={"code": ...}` 不会覆盖响应体顶层的 `code`（`api/errors.py:29-32` 直接使用 `exc.code`）。首轮我用 `detail` 传 code，实测返回的是 `forbidden`，无法满足"明确区分配置未启用"的要求。改用子类后返回 `direct_write_disabled`，语义清晰。

这是本轮唯一一次因实测结果修正设计的地方，如实记录。

### 4.3 路由门禁（`memories.py`）

```python
def _require_direct_write(container: Container, *, endpoint: str) -> None:
    if bool(getattr(container.settings, "direct_write_enabled", False)):
        return
    raise DirectWriteDisabledError(
        detail={
            "endpoint": endpoint,
            "hint": "set JME_DIRECT_WRITE_ENABLED=1 to enable this endpoint",
        },
    )
```

接入点：

```python
@router.post("", ...)
def create_memory(payload, container):
    _require_direct_write(container, endpoint="POST /api/v1/memories")
    record = container.memory_service.create(payload)   # 启用时行为完全不变

@router.patch("/{memory_id}", ...)
def update_memory(memory_id, payload, container):
    _require_direct_write(container, endpoint="PATCH /api/v1/memories/{id}")
    record = container.memory_service.update(memory_id, payload)
```

设计要点：

1. **读取配置源**：只读 `container.settings.direct_write_enabled`，**不读取任何请求字段**（query/header/body），因此不存在参数绕过。
2. **位置**：在参数校验之后、Service 调用之前。被拒绝的请求不会产生任何数据库写入（有测试断言）。
3. **启用时零差异**：门禁通过后直接走原有调用，未改动任何原有逻辑。
4. **不放宽认证**：门禁在 Token 依赖之后执行，未削弱认证（有测试断言 401 仍生效）。
5. **`DELETE` 未加门禁**：保持 iOS 遗忘功能可用，且未改动其业务语义。

### 4.4 测试基座（`conftest.py`）

```python
embedding_provider="deterministic",
qdrant_path_override=":memory:",
# JW-00: the product default for JME_DIRECT_WRITE_ENABLED is FALSE.
# The shared fixture opts in explicitly so the pre-existing regression
# suite (which uses POST/PATCH /memories to create fixtures) keeps its
# exact behaviour.
direct_write_enabled=True,
```

**为什么必须这样做**：既有回归套件大量使用 `POST /memories` 和 `PATCH` 创建测试数据（如 `test_archive.py:5-12`、`test_lifecycle.py`、`test_memories_crud.py` 等）。若不在测试基座生效，会产生大面积误报失败。

**风险控制**：默认关闭行为由 `test_direct_write_gate.py` 中用 `dataclasses.replace(settings, direct_write_enabled=False)` **独立构造**的应用验证，不依赖 conftest 的开关。因此"产品默认关闭"这一事实仍被真实覆盖。

---

## 5. 配置开关行为

| 场景 | 行为 | HTTP 结果 |
|---|---|---|
| `JME_DIRECT_WRITE_ENABLED` 未设置 | 关闭 | `POST`/`PATCH` → 403 `direct_write_disabled` |
| 设为 `1` / `true` / `yes` / `on`（大小写不限） | 启用 | 保持原有行为（201 / 200） |
| 设为 `0` / `false` / `no` / `off` | 关闭 | 403 |
| 设为非法值（`""`、`maybe`、`2`、`null` 等） | 关闭（安全默认） | 403 |
| 未携带或错误 Token | 401（先于门禁） | 401 |
| `DELETE` 任何配置 | 不受影响 | 200 |

### 5.1 受门禁影响的路由

- `POST /api/v1/memories` — 受控
- `PATCH /api/v1/memories/{id}` — 受控
- `DELETE /api/v1/memories/{id}` — **不受控**（有意保留）

### 5.2 不受门禁影响的路由（已验证）

- `GET /api/v1/memories`、`GET /api/v1/memories/{id}`、`GET /api/v1/memories/search`、`GET /api/v1/memories/hybrid-search`
- `POST /api/v1/memories/extract`（候选创建）
- `POST /api/v1/memories/candidates/{id}/approve`、`/reject`
- `GET /api/v1/memories/candidates`
- `POST /api/v1/memories/{id}/archive`、`/restore`
- `POST /api/v1/memories/import`（见 §9 已知风险）

### 5.3 门禁为何放在 HTTP 层而非 Service 层

`memory_service.create/update` 同时被审批链、lifecycle 合并/摘要、迁移导入等内部路径调用。若在 Service 层加门禁，会**同时关闭审批链与内部写入**，违反"不得影响候选审批"的硬性要求。因此门禁只加在 HTTP 路由入口，Service 行为完全不变。这一点有专门测试断言（`test_import_route_is_a_separate_known_gap...` 与 `_approve_one` 路径）。

---

## 6. 测试项目及真实结果

### 6.1 执行方式

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest
```

说明：项目安装了 `jme-p0-gate` 插件（`pytest.ini: required_plugins`），它**拒绝子集运行**（要求全量执行且无 skip，否则 session 退出）。因此所有结果均为**全量运行**结果。

### 6.2 结果汇总

| 运行 | 用例结果 | 说明 |
|---|---|---|
| 真实基线（临时还原我改的 4 个文件，移除新测试） | **836 passed, 3 failed** | 确证 3 个失败是既有问题 |
| JW-00 完成后全量 | **869 passed, 3 failed** | 新增 33 用例全部通过 |
| 差值 | **+33 passed，失败项完全一致** | 零回归 |

### 6.3 任务书要求的 9 项覆盖

| # | 要求 | 对应用例 | 结果 |
|---|---|---|---|
| 1 | 默认配置下 POST 被拒绝 | `test_default_config_rejects_post`、`test_rejected_post_persists_nothing` | **PASS** |
| 2 | 默认配置下 PATCH 被拒绝 | `test_default_config_rejects_patch` | **PASS** |
| 3 | 显式启用后 POST 保持原有功能 | `test_enabled_post_still_works` | **PASS** |
| 4 | 显式启用后 PATCH 保持原有功能 | `test_enabled_patch_still_works` | **PASS** |
| 5 | 候选创建、候选审批不受影响 | `test_candidate_extract_and_approve_work_when_closed`、`test_candidate_reject_works_when_closed`、`test_candidate_listing_works_when_closed` | **PASS** |
| 6 | JME 记忆读取不受影响 | `test_memory_list_and_get_not_gated`、`test_search_endpoints_not_gated` | **PASS** |
| 7 | DELETE 遗忘功能仍正常 | `test_delete_forget_still_works_when_closed`、`test_archive_and_restore_still_work_when_closed` | **PASS** |
| 8 | 配置异常时安全默认值 | `test_settings_default_is_disabled`、`test_env_bool_malformed_falls_back_to_false`（6 组参数）、`test_env_bool_absent_falls_back_to_false`、`test_env_bool_true_values`（5 组）、`test_env_bool_false_values`（4 组） | **PASS** |
| 9 | 不存在其他路由绕过 | `test_no_request_field_bypasses_the_gate`、`test_alternative_write_verbs_do_not_exist` | **PASS** |

### 6.4 额外验证

| 验证项 | 结果 |
|---|---|
| 门禁不削弱 Token 认证（启用态下错误 Token → 401） | **PASS** |
| 被拒绝的 POST 不产生任何持久化 | **PASS** |
| 不存在 `PUT` / `/bulk` / `/batch` 旁路 | **PASS**（404/405） |
| query/header 无法开启门禁 | **PASS** |
| AST 档1 合规扫描 | **PASS**（违规 0） |

### 6.5 3 个既有失败（与本任务无关）

```
FAILED tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
FAILED tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
FAILED tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

- **确证方式**：临时 `git checkout HEAD --` 还原本轮改动的 4 个文件并移走新测试，全量重跑，**同样出现这 3 个失败**（836 passed / 3 failed）。随后已完整恢复改动。
- **性质**：JMR 检测算法（相似度阈值、元数据构建）与断点续跑的派生计数断言，均为纯逻辑测试，不涉及 HTTP 路由、配置开关或本次修改的任何代码。
- **归属**：属既有问题（JMR 模块），非 JW-00 引入。

### 6.6 未测试项（NOT TESTED）

| 项 | 原因 |
|---|---|
| 真实环境变量下的进程级开关生效（重启 JME 服务） | 需启动服务，任务禁止 |
| 生产环境配置行为 | 无生产访问权限，且任务禁止 |
| iOS 客户端"遗忘"按钮端到端 | 需真机 + 运行服务，超出本轮范围 |
| 并发调用下的门禁一致性 | 门禁为纯读配置、无状态，未专门压测 |

### 6.7 阻塞项（BLOCKED）

**无。**

---

## 7. Git 前后状态对比

### 7.1 环境

| 项 | 值 |
|---|---|
| 分支 | `main`（前 / 后一致） |
| HEAD | `2d05c6834d94c005be8e5da5f0d64bf42d824955`（前 / 后一致） |
| 提交 / 推送 / 部署 | **均未执行** |

### 7.2 已跟踪修改对比

**任务开始前（13 项）**：

```
M app/(tabs)/budget.tsx
M app/(tabs)/memory.tsx
M app/_layout.tsx
M app/jme.tsx
M jme/app/jmr/cost_policy.py
M jme/tests/test_jmr_cost_policy.py
M src/services/ai/chatEngine.ts
M src/services/repositories/contracts.ts
M src/services/repositories/sqliteProviderRepository.ts
M src/stores/costStore.ts
M src/stores/settingsStore.ts
M tests/unit/costScreen.test.tsx
M tests/unit/memoryScreen.test.tsx
```

**任务结束后（17 项 = 上述 13 项 + 本轮 4 项）**：

本轮新增的 4 项：
```
M jme/app/api/routes/memories.py     ← 本轮
M jme/app/config.py                  ← 本轮
M jme/app/core/errors.py             ← 本轮
M jme/tests/conftest.py              ← 本轮
```

**结论**：原有 13 项全部存在且未被覆盖。任务点名的 `jme/app/jmr/cost_policy.py`、`jme/tests/test_jmr_cost_policy.py` 均完好；iOS 相关 7 项修改均完好。

### 7.3 未跟踪文件对比

- 原有未跟踪：报告若干、`jme/data/`、`src/stores/jmeMemoryReadStore.ts`、若干前端测试 —— **全部保留**。
- 本轮新增：`jme/tests/test_direct_write_gate.py`、本报告。

### 7.4 无越界修改

本轮变更严格限定在 §3.1、§3.2 所列 5 个文件内。

---

## 8. 未完成事项

| 项 | 状态 | 说明 |
|---|---|---|
| `DELETE` 接口治理 | **未做（有意）** | 任务书明确要求本轮保留，且 iOS 遗忘功能依赖 |
| `archive` / `restore` 治理 | **未做（有意）** | 同上，属客户端活跃功能 |
| `/import`、`/merges/confirm`、`/summaries/{id}/review`、`/corrections/{id}/resolve` 治理 | **未做（超出范围）** | 属审计报告 R-01 / W5–W8，需 JW-01 或后续任务 |
| 已审批记录的内容保护（PATCH 对已 APPROVED 来源的限制） | **未做（超出范围）** | 属审计 R-05 |
| `.env.example` 登记新开关 | **未做（见说明）** | 项目未逐项登记开关（`JME_AUTO_SAVE_ENABLED`、`JME_P1_GOVERNANCE_ENABLED` 均未登记），保持一致性 |
| 人员级身份、003-C 接入审批 | **未做（明确禁止）** | 任务书禁止 |

---

## 9. 已知风险

### RK-1｜MEDIUM｜`/import` 仍可绕过门禁写入权威记忆

- `/api/v1/memories/import` 直接调用 `migration_service.import_document` → `memory_repo.create`，不经过本门禁。
- 我用 `test_import_route_is_a_separate_known_gap_not_a_bypass_of_this_gate` **显式固定了这一事实**（断言它返回 200），防止后续有人误以为本次门禁已覆盖它。
- **影响**：持有 Token 者可经 `/import` 批量写入权威记忆，绕过候选审批。
- **归属**：审计 R-01 / W8，本次未治理。

### RK-2｜MEDIUM｜`DELETE` 仍是未治理的直写入口

- 任务书要求本轮保留。它在生产 UI 上活跃使用（`app/jme.tsx:197`）。
- **影响**：可未经审批删除（软删除）权威记忆。
- **登记**：明确记录为待治理入口，不得宣称"全部直写接口已关闭"。

### RK-3｜LOW｜测试基座显式启用可能掩盖默认值

- `conftest.py` 的 `settings` fixture 传 `direct_write_enabled=True`。
- **缓解**：默认关闭行为由独立构造的应用验证（§4.4），不依赖该 fixture。
- **残留风险**：若未来有人新增测试并误以为"默认就是开启"，可能写出错误假设。

### RK-4｜LOW｜门禁为进程级配置，无热更新

- 配置在 `load_settings()` 时读取一次，修改环境变量需重启进程生效。
- 这与项目其他开关（`JME_P1_GOVERNANCE_ENABLED` 等）行为一致，非本次引入的缺陷。

### RK-5｜INFORMATIONAL｜错误响应包含 endpoint 与 hint

- 403 响应体含 `endpoint` 与 `hint`（提示设置环境变量）。
- 不含任何秘密、路径或内部细节，且仅在已通过 Token 认证后返回。信息暴露风险可接受。

---

## 10. 是否存在超出授权范围的操作

**不存在。**

| 任务书禁止项 | 是否触碰 | 证据 |
|---|---|---|
| 修改 `memory_records` / `memory_candidates` 结构 | 否 | 未改迁移、未改 models |
| 修改真实数据库内容 | 否 | 测试全部使用 `tmp_path` 隔离库 |
| 修改 ApprovalService | 否 | 未改该文件 |
| 修改聊天记忆工具调用机制 | 否 | 未改前端、未改 chatEngine |
| 启用自动记忆写入 | 否 | 未触碰 `auto_save_enabled` |
| 启用 JMR 生产治理 | 否 | 未触碰 JMR 代码 |
| 修改 P0/P1 门禁 | 否 | 未改 `p1_gate.py`、`governance/*` |
| 修改 `JME_P1_GOVERNANCE_ENABLED` | 否 | 该字段未动 |
| 修改人员身份认证 | 否 | 未改 `identity.py`、`security.py` |
| 修改 003-C | 否 | 未改签名授权 |
| 关闭 DELETE/archive/restore | 否 | 均有测试证明仍工作 |
| 修改 iOS UI | 否 | 前端零改动 |
| 生产部署 / Git 提交 / 推送 | 否 | 未执行 |
| 清理任务前未提交修改 | 否 | §7.2 已核对，13 项完好 |

**唯一的过程性风险动作（已恢复）**：为确证 3 个 JMR 失败为既有问题，临时用 `git checkout HEAD --` 还原本轮 4 个文件并移走新测试，跑完全量后立即从备份恢复。恢复后再次全量运行确认结果为 869 passed / 3 failed，与还原前一致；`git status` 确认 4 个文件均已回到本轮修改状态。此操作未涉及任何**任务前既有**的未提交修改。

---

## 11. 后续建议

| 建议 | 内容 | 前提 |
|---|---|---|
| JW-01 | 治理 `DELETE` / `archive` / `restore`，同时为 iOS 提供等价的经审批遗忘流程 | 需 iOS 配合，且需明确"遗忘"是否应经审批 |
| JW-02 | 治理 `/import`、`/merges/confirm`、`/summaries/{id}/review`、`/corrections/{id}/resolve` | 需裁定这些是否为管理能力、是否需治理审计 |
| JW-03 | 已审批记录的内容保护：`PATCH` 对 `source_candidate_id` 非空的记录拒绝改 `content` | 需确认审批语义 |
| JW-04 | 为直写路径统一写入 `channel` 审计标注，使审计可区分来源 | 可与 JW-02 合并 |
| JW-05 | 在 `.env.example` 或部署文档中集中登记所有安全开关（含本次） | 文档类，需负责人确认格式 |

> 以上均为建议，**未获授权，不得自行启动**。

---

## 12. 完成标准核对

| 完成标准 | 结果 | 依据 |
|---|---|---|
| POST 默认关闭 | **PASS** | `test_default_config_rejects_post` |
| PATCH 默认关闭 | **PASS** | `test_default_config_rejects_patch` |
| 显式启用后两接口仍可用 | **PASS** | `test_enabled_post_still_works`、`test_enabled_patch_still_works` |
| DELETE 遗忘功能兼容 | **PASS** | `test_delete_forget_still_works_when_closed` |
| 候选审批链正常 | **PASS** | 3 个 candidate 用例 + 全量回归 |
| 记忆读取正常 | **PASS** | `test_memory_list_and_get_not_gated`、`test_search_endpoints_not_gated` |
| 测试结果真实可复现 | **PASS** | §6 命令与结果，含基线对照 |
| 未修改生产数据 | **PASS** | 全部使用 `tmp_path` |
| 未破坏工作区修改 | **PASS** | §7.2 前后比对 |
| 未发生未授权架构变更 | **PASS** | §10 |

**全部满足。**

---

## 13. 最终声明

本次 JW-00 完成的是**第一阶段直写接口限制**，具体为 `POST` 与 `PATCH /memories` 的默认关闭开关。

**不表示**：

- 全部直写接口已关闭（`DELETE`、`archive`、`restore`、`import`、`merges/confirm` 等仍未治理）；
- JME 安全验收通过；
- 候选审批链已具备人员级授权；
- 003-C 签名授权已接入审批；
- P0/P1 门禁通过；
- JMR 生产治理已启用；
- JarvisAI 2.0 已正式发布。

本任务已停止。**不得自行启动 JW-01、JW-02 或 CHAT-MEM 系列任务。**
