# JMR-UI-01 iOS 提案管理与审核界面报告

- 任务：`JARVIS-CORE-FINISH-01` / JMR-UI-01
- 日期：2026-11-18
- 执行模型：DeepSeek V4.1 Flash 1017
- Provider：`opencode-go`（模型 ID `deepseek-v4.1-flash`）
- 结论：**PASS**（真机可滚动、提案/详情/审核入口可用；人工审核真实调用后端）

---

## 1. 目标与边界

在既有四 Tab 架构内，把 JMR 提案、详情、人工审核和运行管理整合进“记忆”Tab，不新增第五个 Tab。

安全边界：

- 不重写 JMR 后端调度、治理、反思核心；
- 不在前端修改权威记忆；
- 不绕过 JME `LifecycleService`；
- 审核必须调用 `POST /api/v1/jmr/proposals/{id}/review`；
- 无合法权限或身份时如实失败，不伪造成功；
- 自动执行授权保持关闭，不实现自动审批。

## 2. 页面结构

记忆 Tab 内使用顶部 `SegmentedControl`：

- `记忆`：JME 权威记忆、总览、搜索、修改、两步遗忘；
- `JMR 提案`：自包含 `JmrWorkspace`。

`JmrWorkspace` 包含：

1. **状态卡**：连接状态、待审核数、`automatic_execution_authorized`、治理运行态、P1 表、过期待处理、熔断器、LLM、算法版本、服务端备注、共享身份声明提示。
2. **提案列表**：提案 ID、规则类型、来源表/来源数、创建时间、置信度、状态、冲突/过期标记、分页。
3. **状态筛选**：`ALL / PENDING / APPROVED / REJECTED / VOID / RESOLVED`；`RESOLVED` 映射到后端公开的 `APPROVED` 并显示说明。
4. **提案详情**：来源记忆、before/after 快照、冲突原因、生成/过期时间、审核快照、审核意见输入。
5. **人工审核**：批准/拒绝、二次确认弹窗、审核意见、成功/失败回执；成功后重新读取服务端列表/详情/待审核数。
6. **最近运行**：从提案的 `task_id` 读取运行状态、run_id、事件数、失败原因、重试信息；暂停/恢复/取消仅在服务端状态允许时展示。

## 3. 真实 API 调用链

全部经 `src/services/jmr/jmrClient.ts`，复用 JME 的 `baseUrl`、`timeoutMs` 与 `X-API-Token`：

```text
GET  /api/v1/jmr/status
GET  /api/v1/jmr/proposals?status=&page=&page_size=
GET  /api/v1/jmr/proposals/{id}
GET  /api/v1/jmr/conflicts?conflict_class=&page=&page_size=
POST /api/v1/jmr/proposals/{id}/review
GET  /api/v1/jmr/runs/{task_id}
POST /api/v1/jmr/runs/{task_id}/pause|resume|cancel
```

审核请求体：

```json
{
  "decision": "approve | reject",
  "actor": "JarvisAI-iOS",
  "reason": "用户填写的审核意见或 null"
}
```

`actor` 是明确的共享客户端声明，不是已验证人类身份；界面显示“服务端记录为未经验证的身份”，后端返回的 `authoritative` 恒为 `false`。

## 4. 本轮修复

### 4.1 JMR 页面无法滑动

原因：`JmrWorkspace` 根节点是普通 `View`，记忆 Tab 又使用 `Screen scroll={false}`，内容超出屏幕后没有任何纵向滚动容器。

修复：

- `JmrWorkspace` 根节点改为纵向 `ScrollView`（`style.flex=1` + `contentContainerStyle`）；
- 记忆 Tab 的 `jmrShell` 去掉 `minHeight: 640`，改为 `flex: 1`；
- 详情弹窗保留自己的 `ScrollView`；
- 横向筛选条保持横向滚动，不与纵向滚动冲突。

### 4.2 未实现自动审批（设计如此）

任务要求“自动执行授权保持关闭”“人工审核”“不得绕过权限检查”。因此：

- 不自动批准提案；
- 不自动执行 JMR 运行；
- 不开启 `automatic_execution_authorized`；
- 提案保持在 `PENDING`，必须由用户在详情页点击批准/拒绝。

### 4.3 提案列表看起来全部相同（验收后追加修复）

真机截图反馈：5 张卡片全部显示成 `提案 jmr-CONFLICT…`，看起来像重复数据。

排查结论：**不是重复数据，是列表 ID 渲染缺陷。**

真实库核查（`memory_corrections`，只读）：

```text
total_rows=69
distinct_ids=69
distinct_source_pairs=69
duplicate_pairs=0
pending=62
```

所有冲突提案的 ID 前缀都是 `jmr-CONFLICT-`，原实现 `value.slice(0, 12)` 恰好只截到前缀，导致每条渲染成完全相同的文字：

```text
jmr-CONFLICT-30453b64c2fe33e1 -> old='jmr-CONFLICT'  new='30453b64c2'
jmr-CONFLICT-34c161fdf3aae27d -> old='jmr-CONFLICT'  new='34c161fdf3'
jmr-CONFLICT-37698cf9a644cff3 -> old='jmr-CONFLICT'  new='37698cf9a6'
```

修复：

1. `shortId` 对已知 JMR 前缀只显示哈希尾段（`提案 30453b64c2…`），规则类型由顶部标签表达；
2. 卡片新增“来源记忆”短 ID（`0329871d / c38711ed`），可直接区分不同来源对；
3. `confidence` 为 `null` 时显示“未提供”，不再显示容易误读的 `—`。

新增测试 `同类提案用 ID 尾段区分，并展示来源记忆 ID`：

- 断言两条同前缀提案渲染成不同文字；
- 断言来源记忆短 ID 可见；
- 断言缺失置信度显示“未提供”。

证据：`deliverables/evidence/jarvis-core-finish-01/jmr-proposal-distinctness.txt`

逐条审核效率（62 条待审核）已登记 `SMALL-ISSUES-BACKLOG.md` 的 CORE-B09，批量操作需负责人决策后再实现。

## 5. 数据真实性

- 所有数量、状态、提案内容来自真实后端响应；
- 审核成功以服务端返回的 `status/audit_id` 为准，不在前端抢先改状态；
- 后端不可用、Token 缺失、401/403/404/409/422、超时、网络错误均有独立错误态；
- 运行创建时间后端未提供时显示“未提供”，不编造；
- 空提案显示空态，不显示“成功”或伪造数量。

## 6. 测试

```powershell
npx jest --runInBand tests/unit/jmrClient.test.ts tests/unit/jmrStore.test.ts tests/unit/jmrWorkspace.test.tsx
```

结果：**3 suites / 31 tests PASS**（含验收后追加的“同前缀提案必须显示不同文字”用例）。

覆盖：

- 客户端查询参数与响应映射；
- 401/403/404/409/422/500/超时/网络错误映射；
- 服务端稳定错误码（如 `jmr_source_stale`）；
- Token 不出现在错误信息；
- store 审核成功/失败路径、运行控制；
- 界面列表、筛选、详情、二次确认、空态、未连接提示；
- 同前缀提案 ID 渲染区分、来源记忆短 ID、缺失置信度“未提供”。

集成本轮全量：前端 `518 passed / 4 skipped`；`tsc --noEmit` 0 错误。

## 7. 真机验收

设备：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8。

| 项目 | 结果 | 说明 |
|---|---|---|
| 记忆 Tab 进入 JMR 提案 | PASS | 不新增第五 Tab |
| 提案页上下滚动 | PASS | 本轮修复后用户确认 |
| 提案列表加载 | PASS | 真实 `GET /proposals` |
| 提案可区分性 | 部分验证 | 修复后单元测试 PASS（同前缀 ID 渲染不同文字）；**尚未在新 Bundle 上真机复验**，待用户确认 |
| PENDING/APPROVED/REJECTED/VOID/RESOLVED 筛选 | PASS | 真实查询参数 |
| 提案详情 | PASS | 用户确认可打开 |
| 冲突/过期标记 | PASS | 提案字段与详情冲突原因 |
| 人工审核 | PASS | 设备日志显示两次 `POST /proposals/{id}/review` 返回 200 |
| 非人类/未验证身份提示 | PASS | 固定 `JarvisAI-iOS` + 明示未验证 |
| 后端不可用提示 | PASS | 独立错误态与重试 |
| 自动审批 | 未实现（符合要求） | 保持人工审核 |

## 8. 已知限制（B 类）

1. `RESOLVED` 在后端公开契约中归一化为 `APPROVED`，界面已说明；不支持独立 `status=RESOLVED` 查询。
2. 后端没有任务列表 API；最近运行从提案 `task_id` 推导，没有提案时不显示任务。
3. `GET /runs/{task_id}` 不返回创建时间，界面显示“未提供”。
4. 独立 `/conflicts` 客户端方法已实现，但页面以提案冲突标记/详情冲突原因呈现，未做单独冲突列表。
5. 审核历史以服务端快照与最近回执为准，API 未暴露完整审计时间线。
6. 审核 `actor` 只是客户端声明，不是人员级身份；真实身份能力依赖后续 003-C。
7. 页面只提交 approve/reject + 审核意见，未开放 `chosen_memory_id` / `corrected_content` 的 UI。
8. 当前有 62 条待审核冲突提案，逐条人工审核效率低；批量操作会改变审核安全边界，需负责人决策，本次未实现。
9. 冲突提案 `confidence` 大多为 `null` 或 0.55，置信度展示价值有限；页面如实显示“未提供”，不推算。

## 9. 变更文件

新增：

- `src/types/jmr.ts`
- `src/services/jmr/jmrClient.ts`
- `src/stores/jmrStore.ts`
- `src/features/jmr/JmrWorkspace.tsx`
- `src/features/jmr/index.ts`
- `tests/unit/jmrClient.test.ts`
- `tests/unit/jmrStore.test.ts`
- `tests/unit/jmrWorkspace.test.tsx`

修改：

- `app/(tabs)/memory.tsx`（嵌入 JMR 子页、总览 JMR 待审核数）
- `src/features/jmr/JmrWorkspace.tsx`（纵向滚动修复；提案 ID/来源/置信度显示修复）
- `tests/unit/jmrWorkspace.test.tsx`（mock 类型修正 + 同前缀提案区分用例，不降低断言）

未修改 JMR 后端核心、未新增数据库表/迁移、未开启自动执行。
