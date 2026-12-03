# JarvisAI 2.0 · JMR-05-DEV-01 报告（离线任务调度判断引擎）

**整体状态：CONDITIONAL**（部分完成。可独立完成的判断与编排已实现并通过隔离测试；依赖 AP-02 / AP-17 / 规格裁定的功能保持关闭或未实现，详见 §12–§13。本报告不宣布 JMR-05 整体完成。）

---

## 1. 实际执行模型

- **任务书指定**：HY4。
- **本会话实际运行的模型**：`opencode-go-messages/claude-haiku-5-5`（会话启动时系统信息所示）。
- 本次开发**未切换到 HY4**，全部工作由上述实际模型完成。

更正说明：本项目此前的 JMR-02 F-1 修复报告与 JMR-07 报告把执行模型写成了 HY4。按本会话的模型信息，那两份报告的执行模型字段**不准确**，应以本节的实际模型为准。该更正不改变那两份报告中的代码、测试与哈希证据。

## 2. 权威规格依据

| 依据 | 文件位置 | 用途 |
|---|---|---|
| 架构设计 §4 调度 12 项能力对照 | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md:393-408` | 现状确认：超时、重试、熔断、优先级、触发均未实现 |
| 架构设计 §7.4 调度 | 同上 `:95` | 现状：「未实现」 |
| 缺口补齐方案（标注【新增·需批准】） | 同上 `:324` | 超时 / 重试 / 熔断的候选方案，未获批准 |
| 优先级 / 超时 / 重试 / 熔断条目 | 同上 `:401,404,405,408`（优先级标【待确认】） | 数值与语义的来源；多为【新增】或【待确认】 |
| 成本与重试约束 | 同上 `:436` | 重试沿用同一 task_id，不重置账本 |
| AP-02 | 同上 `:532` | 定时 / 条件触发未批准，默认只手动 |
| AP-17 | 同上 `:547` | `JMRConfig` 新增字段是否允许未批准 |
| JMR-05 任务拆解 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md:205-220` | 文件范围、安全风险 ①–⑥、测试要求 ①–⑦ |
| 权威规格 §10 | `docs/JarvisAI-2.0-Authority-Spec.md`（架构设计 `:393` 引用为 `:149`） | 「不引入第二套调度守护进程」冻结条款 |
| 成本熔断既有实现 | `docs/JarvisAI-2.0-Authority-Spec.md:139-145` | `CostGovernor.anomaly/trip/reset_breaker` 的既有语义 |

## 3. 开发前 Git HEAD 与工作区状态

- HEAD：`bd3361b987d9865f853fc61dfc10a0819d757499`（`feat(JME-5): memory reflection and lifecycle management`）
- 开发前工作区：`git status --short` 共 **250** 条（既有变更，本次未触碰）。其中 `jme/app/jmr/` 整体为未跟踪目录。
- 开发后：**251** 条，增加的一条为新文件 `jme/tests/test_jmr_scheduler.py`。`jme/app/jmr/scheduler.py` 位于已有未跟踪目录内，未额外计入。

## 4. 现有调度能力调查结果

| 能力 | 现状 | 来源 |
|---|---|---|
| 任务状态机 | `CREATED / RUNNING / PAUSED / SUCCEEDED / FAILED / CANCELLED`；允许的转换见 `ALLOWED_TRANSITIONS` | `app/governance/task_registry.py:30-60`（已复用其常量） |
| 时间字段 | `created_at`、`updated_at`；**每次状态转换都会更新 `updated_at`**；无 `started_at`，无 timeout 列 | `task_registry.py:transition`（`updated_at=:now`） |
| 失败原因 | `failure_reason` 文本，已有格式 `"码:细节"`（如 `content_scan_blocked:…`、`provenance_invalid:…`、`cost_governance_blocked`） | `app/jmr/service.py`、`app/governance/*` |
| 重试 | 无自动重试；`run(resume=True)` 手动恢复；`recover()` 只重置状态 | `service.py:551-552`、`task_registry.py:302` |
| 熔断 | 只有成本熔断 `CostGovernor.anomaly/trip/reset_breaker`，键 `p1.cost.breaker`；**无任务级熔断** | `app/governance/cost_governor.py:210-234` |
| 批量 | 无 `batch_id`；无批量调度 | — |
| 优先级 | `p1_tasks` 无 priority 列；设计中 `metadata_json.priority` 标【待确认】 | 架构设计 `:401` |
| 检测优先级链 | `MERGE > STATUS_CHANGE > CONFLICT`（已批准，属于**检测顺序**，不是调度优先级） | `app/jmr/detectors.py:9` |
| 触发 | 无定时、无条件触发；`main.py` lifespan 为空 | 架构设计 `:393` |
| `JMRConfig` | 10 个既有字段，**无**超时 / 重试 / 熔断 / 触发字段；新增需 AP-17 | `app/jmr/config.py` |

**结论**：超时与熔断没有可直接复用的任务级实现；可复用的是 `TaskRegistry` 的状态常量、`updated_at` 时间语义、`"码:细节"` 失败格式，以及检测优先级链的已批准定义。

## 5. 新增功能及实现说明

新增 `jme/app/jmr/scheduler.py`，**纯计算模块**：不写 `p1_tasks`，不调用 `TaskRegistry` 的写入方法，不启动线程、定时器或 Worker，不导入 `service.py`。

### 5.1 超时判断（`judge_timeout`）
- 参考时间为 `updated_at`（进入 RUNNING 的时刻，`TaskRegistry` 每次转换都会更新）。
- 仅对 `RUNNING` 任务判断；其它状态返回 `NOT_RUNNING`。
- 已超时定义为：已用时间**严格大于**阈值；等于阈值为 `WITHIN`。
- 缺失、非法、**无时区**的时间戳，以及晚于 `now` 的时间戳，统一返回 `INVALID_TIME`，不判为正常。
- 返回值的 `cancels_task` 恒为 `False`：这只是判断，取消需要另外的显式操作。
- 阈值 `TimeoutPolicy(stage_timeout_seconds)` **没有默认值**，必须显式传入。

### 5.2 重试策略（`decide_retry`）
- 失败码取 `failure_reason` 中 `:` 之前的部分。
- 判断顺序：非 FAILED → `NOT_APPLICABLE`；`retry_count` 非法（布尔、负数、非整数）→ `INVALID`；命中**拒绝码集合** → `NOT_RETRYABLE`；不在调用方提供的可重试集合中 → `NOT_RETRYABLE`；已达 `max_retries` → `BUDGET_EXHAUSTED`；否则 `MANUAL_RETRY_ELIGIBLE`。
- 结果的 `automatic` 恒为 `False`：重试只能通过手动 `resume`。
- 拒绝码集合（来自现有代码中的真实失败码）：`credential_blocked`、`unsafe_metadata`、`pii_dual_authorization_required`、`content_scan_blocked`、`provenance_invalid`、`cost_governance_blocked`、`circuit_breaker_tripped`、`write_without_authorized_context`、`permission_denied`、`forbidden`、`unauthorized`。
- `RetryPolicy` 构造时若把拒绝码加入可重试集合，直接抛错，因此配置无法让安全或权限拒绝绕过重试。
- 可重试集合**必须显式给出，允许为空**。默认不假定任何失败是可重试的（见 §12）。

### 5.3 熔断与恢复（`record_outcome` / `admit_run` / `manual_reset`）
- 纯状态转换，返回新状态，不写 `system_settings`：
  - `FAILED`：连续计数加一，达到阈值则置 `tripped`。
  - `SUCCEEDED`：计数清零，但仅在未熔断时生效。
  - `CANCELLED` 和其它状态：不计入失败，计数不变（规格未将其定义为失败）。
- 熔断后，任何函数都不会自动清除状态。`auto_recovery_allowed` 对已熔断状态恒为 `False`。
- 唯一的恢复路径是 `manual_reset(state, operator_confirmed=True)`，调度模块自身从不调用它。`operator_confirmed` 只是防误调用的保护，真正的身份校验属于服务端调用方。
- `admit_run` 只表示「允许进入运行」，不代表执行。
- 阈值 `BreakerPolicy(failure_threshold)` 没有默认值。

### 5.4 批量调度（`plan_batches`）
- 按顺序切分为互不重叠的批次，每个 `task_id` 恰好出现一次。
- 重复 `task_id` 直接拒绝，不静默合并；空白 id 拒绝。
- `batch_id = {namespace}-b{序号}-{内容哈希前12位}`，同样的输入得到同样的 id。
- 不修改输入列表。

### 5.5 优先级排序（`order_tasks`）
- 排序键为 `(rank, created_at, task_id)`，完全确定。
- `rank_of` 由调用方提供；本模块不凭经验定义优先级等级。无法排序的任务（rank 缺失、布尔值、`created_at` 缺失）直接报错，不给默认位置。
- `rank_from_detection_chain(rule)` 复用已批准的检测优先级链（`MERGE=0, STATUS_CHANGE=1, CONFLICT=2`）。`SUMMARY` 不在链中，返回 `None`。该链属于检测顺序，**不是调度优先级**。

### 5.6 触发条件判断（`evaluate_trigger`）
- `AUTO_TRIGGER_APPROVED = False` 是模块常量，不可配置，也没有任何参数可以打开它。
- 返回 `condition_met`（条件是否成立）和 `execution_authorized`（恒为 `False`），原因码为 `AP-02_NOT_APPROVED`。条件成立**不是执行授权**。
- 阈值 `TriggerThresholds(new_memories, interval_hours)` 没有默认值。`hours_since_last_run` 为负数、NaN 或无穷大时拒绝。

### 5.7 结构化结果（`build_plan`）
- 把排序、批次、超时判断、重试判断、准入结果和触发评估合并为 `SchedulePlan`（不可变）。
- `executed` 恒为 `False`。
- 同样的输入多次调用得到相等的结果；输入任务不被修改。

## 6. 修改文件清单

| 文件 | 性质 | 说明 |
|---|---|---|
| `jme/app/jmr/scheduler.py` | 新增 | 调度判断模块 |
| `jme/tests/test_jmr_scheduler.py` | 新增 | 隔离测试，合成内存快照，无数据库访问 |

未修改任何其它文件。禁止清单中的文件全部保持原样（见 §7）。

## 7. 修改前后 SHA256

新增文件：

| 文件 | 修改前 | 修改后 |
|---|---|---|
| `jme/app/jmr/scheduler.py` | 不存在 | `0a155c5a7312c6e2bee69e0b0c1349764cd7566d1c4a4fd548312e06b6f96dc7` |
| `jme/tests/test_jmr_scheduler.py` | 不存在 | `c05eaa236d984925f0aa0c4993f40282cf555e248fca85a1f4a5080c9f2a89c2` |

禁止修改及参照文件（修改前后一致，已逐一核对）：

| 文件 | SHA256（修改前 = 修改后） |
|---|---|
| `jme/app/jmr/service.py` | `accfce9c440485b630ff849d83b36bbe169bd54b0a5ee94494fe10223a9a7a00` |
| `jme/app/jmr/config.py` | `37715786b7d65d144280f8f3d349c8604aaa881c8686774f024e57b95633bb06` |
| `jme/app/jmr/store.py` | `4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46` |
| `jme/app/jmr/query.py` | `e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233` |
| `jme/app/jmr/provenance.py` | `01c620f0680ea57aabe5046fc41e4efa115a179ace765f0e7c71bcc755d74acf` |
| `jme/app/jmr/detectors.py` | `a36bdb7269ed5fcecf68bc40d42e34b8e459bdbdc90ba9553d18d5260cd581cd` |
| `jme/app/jmr/sensitive.py`（JMR-07 交付物） | `c1aae6b1eaa826bc2a205e65dc55fd9a470ae0f5f239857ab837241d85ab8361` |
| `jme/app/main.py` | `21fe5a48f7d5f0b5ca339a89f24fc6b83bc863ca39bed6f7437b091ae6bfb92f` |
| `jme/app/container.py` | `1201b6d0ce25b625e4373105061c684ac675803d306281953c86ad12b73f9da1` |
| `jme/app/governance/task_registry.py`（只读引用） | `bb0908a6642b34c907fb00184b89db7afc0da506dd69b5fccff16ace059c86b3` |
| `jme/app/governance/cost_governor.py`（只读引用） | `77a14ec346e3b08097f05f0cbabdf70d098012e0138206983bd9cd3ddd559914` |

说明：两个新增文件在开发开始前均不存在，因此「修改前」为不存在。「修改后」哈希在全量测试通过之后计算。禁止及参照文件的「修改前」哈希取自开发开始时的记录，修改后重新计算，二者一致。

## 8. 测试命令及完整结果

门禁说明：P0 门禁插件拒绝单文件运行（"安全专项用例不足：收集 0，下限 27"），此为门禁的正确行为，未绕过。以下全部结果来自全量套件。

```
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider --tb=short -rf
→ [P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=727 ok=True
→ RESULT collected=727 executed=727 passed=724 failed=3 skipped=0
```

失败项仅 3 个，与 JMR-02 / JMR-07 基线完全一致，本次未处理：
- `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
- `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
- `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds`

**过程记录**（如实披露）：首轮全量运行中，`test_jmr_scheduler.py` 出现 3 个新增失败，均为测试代码自身问题，已修复，未修改任何生产代码：
1. `test_importing_scheduler_starts_no_threads` 调用了 `importlib.reload(sched)`，reload 会生成新的 `SchedulerPolicyError` 类对象，导致其它用例的 `pytest.raises` 无法匹配。已改为在 `build_plan` 前后比较线程数，不再 reload。
2. `test_plan_is_deterministic_across_repeated_calls` 的 fixture 缺少 `rule` 字段，导致测试内的 lambda 抛出 `KeyError`。已补齐字段。
3. 上述两项修复后，`test_build_plan_rejects_naive_now` 与 `test_missing_task_id_fails_closed` 自动恢复通过（根因同第 1 项）。

修复后全量套件中，scheduler 文件全部用例通过。

## 9. P0 Gate 状态

- 全量运行时门禁输出 `forced=True safety=27/27 remediation=40/40 total=727 ok=True`。
- 门禁未被修改、未被绕过、未被跳过。
- 单文件运行被门禁拒绝（退出原因：安全专项用例不足），此为预期行为，已如实记录。

## 10. AP-02 执行边界验证

| 要求 | 验证方式 | 结果 |
|---|---|---|
| 定时触发保持关闭 | `AUTO_TRIGGER_APPROVED is False`；`evaluate_trigger` 签名中无启用参数 | 通过 |
| 条件触发保持关闭 | 条件成立时仍 `execution_authorized=False`，原因 `AP-02_NOT_APPROVED` | 通过 |
| 不注册后台任务 | 模块导入无副作用；源码无 `threading / asyncio / sched / apscheduler / signal / multiprocessing / concurrent` 导入；规划前后线程数不变 | 通过 |
| 不启动常驻线程或 Worker | 同上；`build_plan` 前后 `threading.active_count()` 相等 | 通过 |
| 不新增自动执行入口 | 模块不导入 `TaskRegistry` 的写入方法；`SchedulePlan.executed` 恒为 `False`；测试中将全部状态写入方法替换为断言失败，规划仍能完成 | 通过 |
| 条件通过不等于授权 | `condition_met=True` 与 `execution_authorized=False` 同时成立 | 通过 |
| 熔断不自动恢复 | 熔断状态经过 30 天后仍 `admit_run` 拒绝；`auto_recovery_allowed` 为 `False` | 通过 |
| 调度模块不调用人工重置 | `build_plan` 不调用 `manual_reset`；熔断计划准入为拒绝 | 通过 |
| 不接入生产路径 | 无任何生产模块导入 `scheduler`（见 §11） | 通过 |

## 11. 生产路径影响分析

- **不影响。** 全仓库中没有任何模块导入 `app.jmr.scheduler`。
- `main.py`、`container.py`、HTTP 路由、`service.py`、`config.py`、`store.py`、`query.py`、`provenance.py`、`detectors.py` 均未修改（哈希已核对）。
- `TaskRegistry`、`CostGovernor` 仅作只读引用（导入常量与类型），未修改。
- 数据库 Schema、Migration 未改动；未写入任何数据库。
- 未安装或启用 `p1_tasks`。未修改生产数据库。未执行 Git 的提交、暂存、重置、清理。

## 12. 未完成事项

**按任务书 §七要求，以下功能因规格缺失而未实现或保持关闭，已登记，未自行推测补全：**

| 编号 | 项目 | 状态 | 原因 |
|---|---|---|---|
| U-1 | 超时阈值 `stage_timeout_seconds=300` 的采用 | 仅实现判断逻辑，阈值由调用方提供 | 架构设计中为【新增】方案，AP-17 未批准 `JMRConfig` 新字段 |
| U-2 | 重试的「可重试失败」清单 | 未定义，默认空集合（无任何失败可自动判定为可重试） | 规格未定义哪些失败是瞬时的；按任务书 §七.7 不得自行假定 |
| U-3 | 重试次数 `max_retries=3` 的采用 | 仅实现计数逻辑，值由调用方提供 | 【新增】方案，AP-17 |
| U-4 | 熔断阈值 `连续 3 次 FAILED` 的采用 | 仅实现状态转换，阈值由调用方提供 | 【新增】方案，未批准 |
| U-5 | 熔断状态持久化到 `system_settings` 键 `p1.cost.breaker.jmr` | **未实现** | 需写入共享账本，属于集成工作，需在服务层接入（见 §14） |
| U-6 | 任务级调度优先级（`metadata_json.priority`，默认 `NORMAL`） | **未实现**，仅提供由调用方注入的确定性排序 | 设计中标【待确认】；不得凭经验增加等级 |
| U-7 | 超时的实际检查点（阶段边界读时钟） | **未实现** | 需修改 `service.py`，本批次禁止 |
| U-8 | 重试计数写入 `p1_tasks.metadata_json.retry_count` | **未实现** | 写入属于服务层，本批次只读取该字段 |
| U-9 | 定时 / 条件触发的实际启动 | **未实现，保持关闭** | AP-02 未批准 |
| U-10 | 批量任务的实际执行与 `batch_id` 落库 | **未实现**，仅提供纯计算的划分 | 执行与落库属于服务层 |
| U-11 | 「可重试」与「不可重试」的完整分类表 | 仅实现拒绝码清单，其它失败码默认不可重试 | 规格未给出完整分类 |

## 13. 规格冲突和待批准事项

1. **AP-02（定时 / 条件触发与优先级调度）**：未批准。本模块保留常量关闭，不提供启用方式。
2. **AP-17（`JMRConfig` 新增字段）**：超时、重试、熔断、触发阈值的默认值全部未批准。本模块要求调用方显式提供，不内置默认值。
3. **优先级定义冲突**：架构设计将任务调度优先级标为【待确认】，而已批准的优先级链只针对检测顺序。二者不可互相替代。需负责人裁定调度优先级是否存在、等级有哪些。
4. **可重试失败清单**：规格缺失（见 U-2、U-11）。
5. **熔断统计规则未定义的情形**：`CANCELLED` 是否计入或清零连续计数，规格未说明。本模块选择「不计入、不清零」，需确认。
6. **失败码标准化**：服务层当前写入的失败原因格式不统一（如 `TypeError: …` 这类通用异常文本）。拒绝码依赖「码:细节」格式，若服务层不标准化，非标准文本一律按不可重试处理（偏保守）。需在集成时统一。

## 14. 后续集成依赖

以下工作**不在本批次范围内**，需要单独批准并在对应批次完成：

1. **服务层阶段边界超时检查**（需修改 `service.py`，与 JMR-02 / JMR-04 的文件所有权协调）：在阶段边界调用 `judge_timeout`，`EXCEEDED` 时由服务层显式 `fail(reason="stage_timeout")`，并确保失败码符合 `"码:细节"` 格式。
2. **重试计数落库**（服务层写入 `metadata_json.retry_count`）：只能在 `run(resume=True)` 的手动路径中递增，并沿用同一 `task_id`，不重置成本账本。
3. **熔断持久化**（`p1.cost.breaker.jmr`）：由服务层读取 `BreakerState`、写入 `system_settings`，`admit_run` 作为 `enforce` 的前置检查；解除只能通过人工 `manual_reset` 路径。
4. **配置**：待 AP-17 批准后，在 `config.py` 中追加字段（追加式、带默认值），并把阈值从 `JMRConfig` 传入本模块。
5. **可重试清单与优先级定义**：待负责人裁定（§13）。
6. **`main.py` lifespan**：仅当 AP-02 批准时才可能涉及，且须与 JMR-02 串行合并。

## 15. 最终结论

- **已完成**：超时判断、重试分类与预算、熔断状态转换与准入、批量划分、确定性排序、触发条件判断（仅判断，不授权）、结构化结果。全部为纯计算，零副作用。
- **测试**：隔离测试 `test_jmr_scheduler.py` 全部通过；全量套件中仅剩 3 个 JMR-02 基线既有失败，与本次无关。P0 门禁 `ok=True`。
- **未完成**：U-1 至 U-11（见 §12），主要因 AP-02 / AP-17 与规格裁定缺失，以及服务层集成未获授权。
- **状态**：**CONDITIONAL**。不宣布 JMR-05 整体完成。
- 本报告为唯一交付物。本批次不修改禁止文件，不接入生产路径，不启动 JMR-03 / JMR-06，不修改 JMR-07 的 `sensitive.py`、JMR-02 F-1 修复或 JMR-01 状态。
- 完成后停止，等待负责人下一步指令。
