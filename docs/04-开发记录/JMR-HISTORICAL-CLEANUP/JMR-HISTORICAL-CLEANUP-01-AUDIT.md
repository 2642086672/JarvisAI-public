# JMR-HISTORICAL-CLEANUP-01 审计报告

> 任务：JMR-HISTORICAL-CLEANUP-01（负责人决策：方案 A）
> 日期：2026-11-18
> 执行窗口：`2026-11-18T08:20:17Z` – `2026-11-18T08:20:23Z`
> 数据库：`D:\JarvisAI\jme\data\jme.db`，Schema v6
> 结论：61 条按方案 A 处理完毕；1 条受保护提案被**外部客户端**关闭（非本任务）

---

## 1. 审计结论

| 项目 | 结果 |
|---|---|
| 审核通道 | 唯一：`POST /api/v1/jmr/proposals/{id}/review` |
| 直接 SQL 写入 | **0** |
| DELETE 操作 | **0** |
| 篡改审计 | **0** |
| 越权访问权威记忆 | **0** |
| 本任务产生审计行 | **165 条**（104 CORRECTION_REJECT + 52 REVIEW_REJECTED + 9 REVIEW_DENIED） |
| 每条成功提案是否有审计 | **是，52/52** |
| 每条 VOID 提案是否有审计 | **是，9/9** |
| 身份验证结果 | `NOT_VERIFIED`（共享 API Token，如实记录） |
| 外部 actor 变更 | **1 条**（受保护提案，08:24:31Z） |

---

## 2. 权限前置检查

执行前通过真实 HTTP 探测，未写任何数据：

| 探测 | 请求 | 结果 |
|---|---|---|
| 无 Token 读取 | `GET /api/v1/jmr/proposals` | **401** |
| 错误 Token 读取 | 同上 + 错误 Token | **401** |
| 无 Token 审核 | `POST .../review` | **401** |
| 非人类 actor | `POST .../review` `actor=system` | **403 `non_human_actor_forbidden`** |
| 未知提案 | `POST .../review` 合法 Token | **404 `jmr_not_found`** |
| 非法 decision | `POST .../review` `decision=approve-all` | **422 `validation_error`** |

结论：审核接口不能在没有 Token 的情况下调用；非人类 actor 被拒；参数校验生效。

**限制（既有 A 类风险，本任务未改变）**：共享 API Token 只能证明“持有客户端凭据”，不能证明具体自然人。审计固定记录 `API_TOKEN_SHARED` + `NOT_VERIFIED`。

---

## 3. 执行方式

### 3.1 逐条，不批量

- 61 条候选串行处理，**一次一条**。
- 每条写入前重新 `GET` 该提案，校验：
  1. ID 匹配；
  2. 状态仍为 `PENDING`；
  3. `source_fingerprint` 与阶段 0 基线一致；
  4. 未过期。
- 任一校验失败 → 立即停止整个运行。
- 结果在每个提案后落盘（`cleanup01-results.json`），中断不丢失。

### 3.2 跳过保护

脚本显式排除 `jmr-CONFLICT-7605dbde9359b9ed`；运行结果中不含该 ID（已验证：`protected in run? False`）。

### 3.3 预期结果处理

| 服务端返回 | 含义 | 处理 |
|---|---|---|
| `200` + `REJECTED` | 正常关闭 | 记录，继续 |
| `409 jmr_source_stale` + `VOID` | 来源已合并，服务端拒绝改写 | 接受 VOID，**不改写为 REJECTED** |
| 其他 409 / 非 200/409 | 非预期 | 立即停止 |

实际结果：**52 × 200 + 9 × 409，零非预期停止**（`stop_reason: null`）。

---

## 4. 审计行明细

### 4.1 本任务窗口内

| 动作 | Actor | 数量 | 说明 |
|---|---|---:|---|
| `CORRECTION_REJECT` | `JarvisAI-HistoricalCleanup` | **104** | 52 条提案 × 2 条来源记忆 |
| `P1:JMR_REVIEW:REJECTED` | `svc:jmr-review-bridge` | **52** | 每条成功审核 1 条 |
| `P1:JMR_REVIEW:DENIED` | `svc:jmr-review-bridge` | **9** | 来源失效，`source_changed` |

合计 **165 条**审计行，全部由正式服务写入。

### 4.2 审计字段样例（成功）

```json
{
  "action": "P1:JMR_REVIEW:REJECTED",
  "actor": "svc:jmr-review-bridge",
  "extra": {
    "proposal_id": "jmr-CONFLICT-…",
    "rule": "CONFLICT",
    "decision": "reject",
    "client_actor_claim": "JarvisAI-HistoricalCleanup",
    "authentication_level": "API_TOKEN_SHARED",
    "authorization_verification_result": "NOT_VERIFIED",
    "source_revalidation_digest": "…",
    "source_count": 2
  }
}
```

### 4.3 审计字段样例（VOID）

```json
{
  "action": "P1:JMR_REVIEW:DENIED",
  "actor": "svc:jmr-review-bridge",
  "failure_reason": "source_changed"
}
```

`failure_reason=source_changed` 与 9 条来源已 MERGED 的提案一一对应。

### 4.4 审计缺口

- 52 条 REJECTED 提案：审核审计 52/52，correction 审计 104/104。
- 9 条 VOID 提案：审核审计 9/9；无 `CORRECTION_REJECT`（**设计如此**，VOID 路径在来源再验证阶段返回，不进入 `reject_correction`）。
- 总计：61/61 目标提案均有可追溯审核审计。

---

## 5. 本任务窗口外的审计变化

### 5.1 受保护提案被外部关闭

| 项目 | 值 |
|---|---|
| 提案 | `jmr-CONFLICT-7605dbde9359b9ed` |
| 时间 | `2026-11-18T08:24:31.545Z` |
| actor（DB 列） | `JarvisAI-iOS` |
| 审核 actor 声明 | `JarvisAI-iOS` |
| 审计动作 | `CORRECTION_REJECT` ×2 + `P1:JMR_REVIEW:REJECTED` ×1 |
| 本任务是否参与 | **否** |

时间线：本任务最后请求 `08:20:23Z`，postcheck `08:23:01Z` 仍为 PENDING，外部变更 `08:24:31Z`。

### 5.2 其他历史审计（非本任务）

| 时间 | 动作 | Actor | 数量 |
|---|---|---|---:|
| 2026-11-17T08:38 | `CORRECTION_REJECT` | `device-test-user` | 2 |
| 2026-11-17T08:39 | `P1:JMR_REVIEW:DENIED` | `svc:jmr-review-bridge` | 1 |
| 2026-11-17–18 | `P1:JMR_REVIEW:APPROVED` | `svc:jmr-review-bridge` | 5 |

这些均为任务前既有记录，本任务未修改、未删除。

---

## 6. 边界合规

| 禁止项 | 是否发生 |
|---|---|
| 直接 SQL UPDATE 提案状态 | 否 |
| 直接 SQL DELETE 提案 | 否 |
| 删除审计记录 | 否 |
| 删除来源记忆 | 否 |
| 修改权威记忆内容 | 否 |
| 修改记忆状态/置信度/来源 | 否 |
| 修改 JME LifecycleService | 否 |
| 绕过正式审核服务 | 否 |
| 伪造 actor | 否 |
| 冒充真实认证 | 否 |
| 处理范围外提案 | 否 |
| 启用 `JME_P1_GOVERNANCE_ENABLED` | 否（仍为 false） |
| 启用 JMR 自动执行 | 否（`automatic_execution_authorized=false`） |
| 启动后台调度 | 否 |
| 数据库迁移 | 否（v6 未变） |

---

## 7. 配置状态

| 项目 | 值 |
|---|---|
| `JME_P1_GOVERNANCE_ENABLED` | 未设置（默认 false） |
| JMR `governance_active` | `false` |
| `automatic_execution_authorized` | `false` |
| `breaker_tripped` | `false` |
| `p1_schema_installed` | `true` |
| `algorithm_version` | `jmr-v1` |
| Schema 最大版本 | 6 |
| `expired_pending` | 0 |

---

## 8. 结论

1. 审计记录完整：61 条目标提案全部可追溯，无缺口。
2. 所有写入都经正式 JMR 审核桥接与 LifecycleService。
3. 身份记录如实：`API_TOKEN_SHARED` / `NOT_VERIFIED`。
4. 9 条 VOID 走服务端 `source_changed` 规则，未强行改为 REJECTED。
5. 受保护提案的关闭**不是本任务所为**，已按事实记录时间、actor 与审计 ID，未做任何掩盖或回滚。
