# JW-01 交互方案正式修订 · 两步遗忘模式

> 交付物：`deliverables/reports/JW-01-INTERACTION-REVISION.md`
> 任务性质：**任务书修订与影响分析**（非开发实施）
> 工作目录：`D:\JarvisAI`
> 状态：修订完成，**未修改任何代码**

---

## 0. 必须首先说明的两件事

### 0.1 原《JW-01 任务书》在仓库中不存在

指令要求"基于现有的《JW-01 · JME 记忆遗忘审批流程开发任务书》修订"。经全仓检索：

```bash
find . -iname "*JW-01*"          # 无结果
grep -rln "JW-01" --include=*.md # 仅命中两份报告：
  deliverables/reports/JME-DIRECT-WRITE-AUDIT-01-REPORT.md
  deliverables/reports/JW-00-REPORT.md
```

这两处只是把 JW-01 列为**后续建议任务编号**，不含任务书正文。因此：

- **不存在可直接"修订"的原文**。
- 本文件不是"在原文上打补丁"，而是**依据可查证的事实重建一份完整任务书**，并标注每一条的事实来源。
- 凡无代码或文档依据的内容，一律标 `INSUFFICIENT_EVIDENCE`，不做推断。

### 0.2 本次只做修订，未改代码

按指令第八节"如果仅修订任务书即可完成本次授权目标，请不要自行扩大为完整开发"，本次**未修改任何源代码、配置或测试**。

同时，本次修订发现一处**必须先由负责人裁定的技术冲突**（见 §4.3），在该冲突裁定前，按两步交互开发会违反安全要求。因此本次不进入开发是正确且必要的。

---

## 1. 负责人最新决策

| 项 | 决策 |
|---|---|
| 交互模式 | **两步遗忘**：点击「遗忘」→ 点击「确认遗忘」 |
| 核心目标 | 减少主动操作步骤；**不要求**用户进入独立遗忘申请列表、详情页或审批页面 |
| 变更范围 | 仅改变**用户交互流程** |
| 安全底线 | **不降低后端安全标准**，不改变 JW-01 核心治理目标 |
| 最终原则 | 用户操作越简单越好，后端安全控制不能减少 |

---

## 2. 原方案与新方案的差异

### 2.1 关于"原方案"的说明

原 JW-01 任务书缺失，无法逐条对比其原文。以下"原方案"指**代码中当前真实存在的行为**（可查证），而非某份文档的描述。

**当前真实实现**（`jme/app/services/lifecycle_service.py:1056-1069`）：

```python
def forget(self, *, memory_ids=None, memory_type=None, query=None,
           reason=None, confirm: bool = False, actor: str = ACTOR_USER):
    if not confirm:
        raise ValidationError(
            "Forgetting memories requires explicit confirmation (confirm=true)"
        )
```

**当前客户端真实行为**（`src/services/jme/jmeClient.ts:418-424`）：

- iOS"遗忘"按钮调用的是 **`DELETE /api/v1/memories/{id}`**，**不是** `/forget`。
- 前端**从未调用** `/api/v1/memories/forget`（全仓 `grep` 无命中）。
- JW-00 已确认：`DELETE` 是**未受门禁保护**的直写入口。

### 2.2 差异表

| 维度 | 当前真实状态 | 两步遗忘目标态 | 差异性质 |
|---|---|---|---|
| 用户操作 | 点击「遗忘」→ 系统 `Alert` 二次确认 → 调 `DELETE` | 点击「遗忘」→ 弹窗「确认遗忘」→ 调**新流程** | 交互步骤数相同（都是 2 步），但**底层接口换了** |
| 确认载体 | `Alert` 的 `onPress`（纯前端） | 弹窗「确认遗忘」按钮 | 形式相近，语义需升级 |
| 后端审批依据 | **客户端 `confirm: bool`**（`/forget`）或**无**（`DELETE`） | 必须为**可验证的授权凭据** | **根本性变更** |
| 申请单 | 无 | 需创建遗忘申请记录 | 新增 |
| 审计留痕 | `DELETE` 记 `SOFT_DELETE`（actor=`system`） | 申请/审批/执行三段留痕 | 增强 |
| 幂等 | `DELETE`：重复删返回"已删除"错误 | 必须幂等 | 增强 |
| 身份标注 | 无 | 必须标 `NOT_VERIFIED` | 增强 |

**关键结论**：两步交互在"步骤数"上与现状相当，真正的变化是**把不可验证的确认升级为可验证的授权**。这正是负责人要求"不降低后端安全标准"的落点。

---

## 3. 前端交互流程

### 3.1 记忆管理页面

现状：`app/jme.tsx` 的 `MemoryRow` 提供「归档」「遗忘」按钮（`app/jme.tsx:308` 附近），遗忘走 `confirmDelete`。

目标流程：

```
记忆列表
 └─ 每行「遗忘」按钮
     └─ 点击 → 弹出确认框
         标题：确认遗忘
         正文：确定要遗忘这条记忆吗？确认后将执行遗忘操作。
         [取消]  [确认遗忘]
```

### 3.2 点击「取消」

必须满足（逐条对应指令第二节第 2 点）：

| 要求 | 实现约束 |
|---|---|
| 关闭确认窗口 | 仅关闭本地弹窗状态 |
| 不创建有效遗忘执行授权 | **不得**调用任何创建申请或授权的接口 |
| 不删除、不修改原记忆 | 不发起任何写请求 |
| 不产生已批准或已执行的遗忘记录 | 不得留下 APPROVED/EXECUTED 状态的记录 |

**技术含义**：取消必须是**纯前端操作，零网络请求**。若为"预创建申请"而提前调接口，则违反本条。

### 3.3 点击「确认遗忘」

前端**只发起一次**遗忘申请请求，不自行认定审批通过。

状态机（前端视角）：

```
idle
 └─ 点击确认 → submitting（按钮禁用，防重复点击）
      ├─ 拿到"已执行"结果 → success → 提示「已遗忘」→ 刷新列表
      ├─ 拿到"申请已受理但未执行" → pending → 明确提示"已提交，待处理"，不得显示"已遗忘"
      ├─ 失败（4xx/5xx） → error → 显示失败原因，列表保持原状
      └─ 网络中断/超时 → unknown → **不得自动重试执行**，提示"结果未知，请刷新确认"
```

**硬约束**（对应指令第二节第 3 点末句）：

- 前端**不得**把"申请提交成功"显示为"遗忘成功"。
- 只有拿到**执行完成**的明确结果，才可提示「已遗忘」。
- 网络中断时不得盲目重发；应通过幂等键查询真实结果。

### 3.4 结果处理

| 场景 | 前端行为 |
|---|---|
| 执行成功 | 提示「已遗忘」，刷新记忆列表 |
| 执行失败 | 明确提示失败原因；**原记忆不得显示为已删除** |
| 网络中断 | 不自动重试执行；用幂等键查询结果或提示刷新 |
| 重复点击 | 按钮置 disabled；服务端按幂等键去重 |

---

## 4. 后端申请、批准、执行流程

### 4.1 目标流程图

```
用户点击「确认遗忘」
    │
    ▼
① POST /api/v1/memories/forget-requests        创建申请
    ├─ 记录 memory_id、请求者声明、幂等键
    ├─ 状态：PENDING_AUTHORIZATION
    └─ 不触碰 memory_records
    │
    ▼
② 授权验证（在同一事务内）
    ├─ 校验幂等键 → 已有执行结果则直接返回（幂等）
    ├─ 校验申请未过期、未被消费
    ├─ 校验授权凭据（见 §4.3 待裁定）
    └─ 不通过 → 403，状态置 REJECTED，留审计
    │
    ▼
③ 记录审批结果
    ├─ status → APPROVED
    ├─ authentication_level = API_TOKEN_SHARED
    └─ authorization_verification_result = NOT_VERIFIED（当前身份能力不足，如实记录）
    │
    ▼
④ 执行遗忘（同一事务）
    ├─ memory_records.status → DELETED（软删除，保留行）
    ├─ 向量索引移除
    └─ 条件 UPDATE（status 未变更才成功）防并发覆盖
    │
    ▼
⑤ 记录执行结果与审计
    ├─ status → EXECUTED / FAILED
    ├─ memory_audit_logs 记 FORGET_EXECUTED
    └─ 幂等键绑定最终结果
    │
    ▼
⑥ 返回执行结果 → 前端刷新
```

### 4.2 与现有代码的衔接

| 环节 | 现有可复用 | 缺口 |
|---|---|---|
| 创建申请 | 无 | **需新增表与接口** |
| 授权验证 | `SignedGrant`（`identity.py:210-430`）存在，但仅治理启用时可用 | 默认关闭；**需裁定是否启用** |
| 审批记录 | `approval_events` 表存在（候选审批用） | 遗忘申请需独立表或复用 |
| 执行遗忘 | `lifecycle_service.forget` 的执行段可复用 | 现有实现以 `confirm` 为门槛 |
| 软删除 | `MemoryRepository.update(status=DELETED)` 可复用 | — |
| 幂等 | 候选审批的 `idempotency_key` 模式可复用（`security_event_repository.py:168-186`） | 需为新表实现 |
| 审计 | `memory_audit_logs` + `approval_events` 可复用 | 需定义遗忘专用 action |

### 4.3 【阻塞项】审批凭据的技术冲突

这是本次修订发现的**最核心问题**，必须先裁定才能开发。

**冲突事实**：

1. 指令第三节第 5 条明确禁止：**"禁止仅凭客户端传入 `approved=true` 就认定审批有效"**。
2. 但现有 `/forget` 的唯审批依据**正是**客户端布尔值（`lifecycle_service.py:1063-1069` 的 `confirm: bool`）。
3. 项目内唯一可验证的授权机制是 `SignedGrant`（HMAC 签名、绑定 operation/object、一次性消费、可撤销），但它**只在 `JME_P1_GOVERNANCE_ENABLED=1` 时生效**（`config.py:109` 默认 `False`；`integration.py:91-94` 未启用即空转）。
4. JW-00 与审计报告均确认：项目的身份认证是**共享 API Token**，无法区分人员，`authorization_verification_result` 恒为 `NOT_VERIFIED`。

**因此存在三种可选路径，各有代价**：

| 方案 | 做法 | 优点 | 代价 / 风险 |
|---|---|---|---|
| **A. 启用治理层** | 打开 `JME_P1_GOVERNANCE_ENABLED`，用 `SignedGrant` 作为遗忘授权凭据 | 满足"可验证授权"；已有机制 | **触碰 P0/P1 门禁状态**，原任务书禁止；且治理启用后 `lifecycle_service` 多处直接 `memory_repo.update` 会被连接门禁拦截（审计 R-06 已预警），可能引发大范围 500 |
| **B. 两步交互 + 服务端二次确认凭据** | 前端第一步取 `forget_request_id`，第二步提交该 id + 一次性 token（服务端签发、短期有效、绑定 memory_id），服务端校验后执行 | 不动治理开关；凭据服务端签发，客户端不能自造 | 需新增"确认票据"机制；本质是简化版 grant，**需明确它不等同于人员身份认证** |
| **C. 仅靠两步交互** | 前端两次点击视为确认，后端仍收 `confirm=true` | 改动最小 | **直接违反指令第三节第 5 条**，不可接受 |

**我的建议**：采用 **方案 B**，理由：

- 不触碰 `JME_P1_GOVERNANCE_ENABLED`（符合原任务书禁止项）；
- 满足"禁止仅凭客户端 `approved=true`"——凭据由服务端签发并绑定 `memory_id` 与有效期，客户端无法伪造；
- 诚实标注 `authentication_level=API_TOKEN_SHARED`、`authorization_verification_result=NOT_VERIFIED`，**不虚构人员级认证**；
- 为将来接入 003-C 留出替换点（把"确认票据"换成 `SignedGrant` 即可）。

**但这属于架构决策，超出本次修订授权。请负责人裁定后再进入开发。**

---

## 5. 安全机制是否保持不变

逐条核对指令第三节的 9 项要求：

| # | 要求 | 目标设计是否满足 | 说明 |
|---|---|---|---|
| 1 | 申请阶段不得直接修改权威记忆 | **满足** | 申请单独立表，`memory_records` 零写入 |
| 2 | 未获有效确认与后端授权验证不得删除 | **满足（依赖 §4.3 裁定）** | 方案 B 下由服务端签发凭据校验 |
| 3 | 禁止模型自行批准遗忘 | **满足** | 聊天层无工具（JME-CHAT-INTEGRATION-01 已证），遗忘仅由 UI 触发 |
| 4 | 禁止后台服务绕过用户审批 | **满足** | 无后台批量遗忘任务；如需，须单独裁定 |
| 5 | 禁止仅凭客户端 `approved=true` | **满足（方案 B）** | 凭据服务端签发、绑定对象、一次性 |
| 6 | 旧 DELETE 不得成为绕过通道 | **需处理** | 见 §5.1，当前 `DELETE` 未加门禁（JW-00 有意保留） |
| 7 | 保留申请/审批/执行/审计 | **满足** | 三态 + 双审计表 |
| 8 | 并发、幂等、事务、回滚 | **需设计** | 见 §5.2 |
| 9 | 身份不足须记 `NOT_VERIFIED` | **满足** | 不虚构人员身份 |

### 5.1 与 JW-00 的交界：`DELETE` 仍是开放通道

- JW-00 明确保留 `DELETE /api/v1/memories/{id}`（iOS 遗忘按钮在用）。
- 若新流程上线但 `DELETE` 仍开放，用户/客户端**可继续用 DELETE 绕过遗忘审批**，第 6 条要求不成立。
- **因此 JW-01 开发必须包含：切换 iOS 遗忘按钮到新流程 + 为 DELETE 加门禁或限制**。
- 这两项都触及 JW-00 的有意保留项与 iOS UI，**属原任务书边界内的必要动作，但需负责人确认**。

### 5.2 并发与幂等设计要点

| 风险 | 对策 |
|---|---|
| 重复点击 | 前端 disabled + 服务端幂等键唯一约束 |
| 两次请求同时到达 | 唯一索引 + 条件 UPDATE（`WHERE status='ACTIVE'`），rowcount≠1 即冲突 |
| 申请已执行后重放 | 幂等键命中已 EXECUTED 记录 → 直接返回原结果，不二次执行 |
| 执行中崩溃 | 申请先落盘（独立事务），执行后回写结果；未回写则停留 EXECUTING，由恢复流程收敛 |
| 删除失败需回滚 | 执行与状态更新同事务；失败则申请置 FAILED，记忆保持 ACTIVE |

---

## 6. 受影响文件和接口

### 6.1 后端（预计，未实施）

| 文件 | 变更类型 | 内容 |
|---|---|---|
| `jme/app/api/routes/lifecycle.py` | 修改 | 新增 `POST /forget-requests`、`POST /forget-requests/{id}/confirm`；或改造现有 `/forget` |
| `jme/app/services/lifecycle_service.py` | 修改 | 拆分"申请"与"执行"；移除 `confirm: bool` 作为唯一门槛 |
| `jme/app/schemas/lifecycle.py` | 修改 | 新增申请/确认请求响应模型 |
| `jme/app/database/models.py` + 迁移 | **新增表** | `memory_forget_requests`（含幂等键、状态、凭据、时间戳） |
| `jme/app/repositories/` | 新增 | 遗忘申请仓储 |
| `jme/app/api/routes/memories.py` | 可能修改 | `DELETE` 门禁（见 §5.1） |
| `jme/app/governance/identity.py` | **不改**（方案 B） | 若改走方案 A 才会涉及 |

> **注意**：新增数据库表属于"修改数据库结构"，原任务书禁止项中列有该条。**这是一个需要明确授权的边界**，见 §9。

### 6.2 前端（预计，未实施）

| 文件 | 变更类型 | 内容 |
|---|---|---|
| `app/jme.tsx` | 修改 | 「遗忘」→「确认遗忘」两步弹窗；结果状态处理 |
| `src/stores/jmeManagementStore.ts` | 修改 | 新增 `requestForget` / `confirmForget`，含幂等与状态机 |
| `src/services/jme/jmeClient.ts` | 修改 | 新接口客户端；`deleteMemory` 改为新流程或标注弃用 |

### 6.3 不改动

- JMR / JKG / JPA 架构
- import / merge / summary / correction 写入治理
- archive / restore（除 §5.1 明确要求外）
- 聊天记忆工具调用机制
- 人员身份认证、003-C
- `JME_P1_GOVERNANCE_ENABLED`

---

## 7. 测试计划及结果

### 7.1 本次执行的测试

**本次为文档修订任务，未新增代码，因此未新增测试。**

为确认基线状态，我执行了 JW-00 收尾时的全量回归作为**历史失败基线**：

| 运行 | 结果 |
|---|---|
| JW-00 完成态全量 | **869 passed, 3 failed** |
| 真实 HEAD 基线（JW-00 时临时还原后） | **836 passed, 3 failed** |

**3 个既有失败**（与 JW-00、JW-01 均无关，已在 JW-00 报告中确证）：

```
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

本次未再运行全量（无代码变更，结果必然相同）。

### 7.2 开发阶段必须新增的测试（计划，未实施）

指令第五节要求至少覆盖 8 类场景：

| # | 场景 | 预期断言 |
|---|---|---|
| 1 | 取消 | 无网络请求；`memory_forget_requests` 无新增记录；记忆状态不变 |
| 2 | 确认成功 | 申请 → APPROVED → EXECUTED；记忆 status=DELETED；双审计记录存在 |
| 3 | 重复点击 | 第二次返回同一结果；只执行一次；审计只 1 条执行记录 |
| 4 | 网络失败 | 记忆保持 ACTIVE；申请为 FAILED 或 PENDING；前端不显示"已遗忘" |
| 5 | 无效授权 | 伪造/过期/错绑 memory_id 的凭据 → 403；记忆不变 |
| 6 | 并发审批 | 两请求并发 → 一个成功一个冲突；不重复删除 |
| 7 | 删除失败 | 注入 DB 异常 → 事务回滚；记忆 ACTIVE；申请 FAILED |
| 8 | 审计记录 | 申请/审批/执行三段均可查；`authorization_verification_result=NOT_VERIFIED` |

---

## 8. Git 状态

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `2d05c6834d94c005be8e5da5f0d64bf42d824955` |
| 已跟踪修改 | 17 项（与 JW-00 结束时**完全一致**，本次未增删） |
| 本轮新增文件 | 仅本报告 |
| 提交 / 推送 / 部署 | **均未执行** |

JW-00 的 4 个改动完好保留：

```
M jme/app/api/routes/memories.py
M jme/app/config.py
M jme/app/core/errors.py
M jme/tests/conftest.py
?? jme/tests/test_direct_write_gate.py
```

任务前既有的 13 项未提交修改（含任务点名的 `jme/app/jmr/cost_policy.py`、`jme/tests/test_jmr_cost_policy.py`）全部完好。

**本次未修改任何代码、配置、数据库或测试。**

---

## 9. 未解决风险与待裁定项

### RK-1｜BLOCKED｜审批凭据方案未裁定

见 §4.3。方案 A（启用治理）、B（服务端确认票据）、C（仅两步）三选一，**必须负责人裁定**。在裁定前开发必然违反指令。

### RK-2｜BLOCKED｜新增数据表与"不改数据库结构"冲突

遗忘申请单需要持久化（否则无法留痕、无法幂等）。但原任务书禁止"修改 `memory_records`、`memory_candidates` 的数据库结构"。

- **辨析**：禁止项字面只列了两张表，新增 `memory_forget_requests` **不修改**这两张表。
- **但**新增表仍是 schema 变更，需明确授权。
- **若不新增表**：只能复用 `approval_events`（语义为候选审批）或内存态（无法幂等/留痕）。前者语义污染，后者不满足安全要求。
- **建议**：批准新增一张独立表，不动 `memory_records` / `memory_candidates`。

### RK-3｜HIGH｜`DELETE` 通道仍是绕过口

见 §5.1。不处理则指令第 6 条不成立。处理需触及 JW-00 有意保留项 + iOS UI。

### RK-4｜MEDIUM｜身份认证不足导致审批语义弱化

即便采用方案 B，`authorization_verification_result` 仍只能是 `NOT_VERIFIED`。**"谁确认了遗忘"依然不可证**。这是项目整体身份能力的缺口，非 JW-01 可解决。

### RK-5｜MEDIUM｜治理启用可能引发连锁 500

若选方案 A，`lifecycle_service` 多处直接 `memory_repo.update`（`656/843/845/919/955`）会被连接门禁拦截（审计 R-06 已预警）。需先补齐治理包裹，成本远大于方案 B。

### RK-6｜LOW｜前端结果状态机复杂度

"申请成功≠遗忘成功"要求前端维护 submitting/pending/unknown 三态。若实现草率，易出现"提示已遗忘但实际未执行"，必须用测试锁死。

---

## 10. 实际执行模型信息

| 项 | 值 |
|---|---|
| 实际使用模型 | DeepSeek |
| 会话环境标识 | `deepseek-v4.1-flash` |
| 版本核实状态 | **未验证** — 来自会话运行环境声明，无法通过项目文件、配置或命令行独立确认 |
| 是否存在模型自动切换 | **未观察到切换**；本次会话全程同一模型响应 |
| 实际模型与配置模型是否一致 | **一致**（任务要求 DeepSeek，实际为 DeepSeek） |
| 无法核实的内容 | 具体构建号、服务端是否静默升级 —— 均**未验证**，未做猜测 |

---

## 11. 结论与下一步

### 11.1 本次修订的结论

1. **两步交互本身可行**，且与现有"点击遗忘 → Alert 确认"的步骤数相当，不增加用户负担。
2. **真正的难点不在交互，而在授权凭据**：现有 `/forget` 以客户端 `confirm: bool` 为唯一门槛，直接违反负责人第 5 条禁止项。
3. **三个待裁定项**（审批凭据方案、是否允许新增表、`DELETE` 如何处置）未解决前，开发无法在不违规的前提下进行。

### 11.2 请求负责人裁定

请就以下三项给出决定，我才能在不扩大授权的前提下进入开发：

| # | 问题 | 选项 |
|---|---|---|
| 1 | 遗忘审批凭据采用哪种？ | A 启用治理 / **B 服务端确认票据（建议）** / C 仅两步（不可接受） |
| 2 | 是否允许新增 `memory_forget_requests` 表？ | 允许（不动 `memory_records`/`memory_candidates`） / 不允许（需给替代方案） |
| 3 | `DELETE /memories/{id}` 如何处置？ | 加门禁并切换 iOS 到新流程 / 暂时保留（则第 6 条不成立，需书面接受该风险） |

### 11.3 声明

- 本次**只输出修订与影响分析**，未改任何代码、配置、数据库或测试。
- 未启动 JW-02、JW-03、CHAT-MEM。
- 未改变 JMR / JKG / JPA 架构决策。
- 未扩大到 import / merge / summary / correction 治理。
- 未修改 archive / restore。
- 未接入生产数据库、未部署、未推送、未提交 Git。
- 未覆盖或清理任何既有未提交修改。

**本任务已停止，等待负责人下一步指令。**
