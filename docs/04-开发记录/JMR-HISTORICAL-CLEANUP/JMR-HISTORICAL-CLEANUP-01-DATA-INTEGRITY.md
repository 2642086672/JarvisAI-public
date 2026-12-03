# JMR-HISTORICAL-CLEANUP-01 数据完整性报告

> 任务：JMR-HISTORICAL-CLEANUP-01（方案 A）
> 日期：2026-11-18
> 数据库：`D:\JarvisAI\jme\data\jme.db`
> Schema：v6（`schema_migrations` 最大版本 = 6，未变）
> 性质：**只读核验**；本文件中的数字全部来自真实数据库查询
> 结论：**权威记忆不变性通过；受保护提案发生非本任务的外部变更（见 §7）**

---

## 1. 结论摘要

| 验收项 | 结果 |
|---|---|
| Schema 版本 | **6，未变** |
| `memory_records` 总数 | **183 → 183，未变** |
| `memory_corrections` 总数 | **69 → 69，未变**（无删除/新增） |
| 新增权威记忆 | **0** |
| 删除权威记忆 | **0** |
| 修改权威记忆内容 | **0** |
| 修改权威记忆状态 | **0** |
| 修改权威记忆关系（merged_into） | **0** |
| 越权写入 `memory_records` | **0** |
| 62 条目标提案 | 61 条由本任务关闭；1 条被外部客户端关闭 |
| 目标范围最终状态 | REJECTED 53 / VOID 9 / PENDING **0** |
| 唯一真实冲突提案 | **已由外部 actor 改为 REJECTED（非本任务所为）** |

> 受保护提案的变更是一个必须上报的异常，不能掩盖。详见 §7。

---

## 2. 核验方法

### 2.1 快照方式

| 阶段 | 方法 | 文件 |
|---|---|---|
| 执行前 | SQLite `mode=ro` 全表快照 `memory_records`（183 行，含内容哈希） | `deliverables/analysis/cleanup01-memory-before.json` |
| 执行前 | 62 条 PENDING 提案 + 来源再验证 | `deliverables/analysis/cleanup01-precheck.json` |
| 执行后 | 同一 SQL 再次全表读取并逐字段比对 | `deliverables/analysis/cleanup01-final.json` |

比对字段：`memory_type`、`content`、`summary`、`status`、`created_at`、`updated_at`、`merged_into`、`forgotten_at`、`source_candidate_id`、`metadata_json`。

内容不改性另用 SHA-256 独立比对，避免仅看文本字段漏掉编码差异。

### 2.2 写入边界

本次数据变更**只经过一个通道**：

```
POST /api/v1/jmr/proposals/{id}/review   {decision:"reject", actor:"JarvisAI-HistoricalCleanup"}
  → JMRReviewBridge.review()
  → 来源再验证
  → LifecycleService.reject_correction()
  → memory_corrections.status / reason / resolved_at / resolved_by
  → memory_audit_logs
```

- 没有任何直接 SQL `UPDATE` / `DELETE`。
- 没有调用 `resolve_correction`、`confirm_merge`、`review_summary`。
- 没有写 `memory_records`、`memory_candidates`。
- 没有修改 Schema、索引、迁移。

### 2.3 复现命令

```powershell
cd D:\JarvisAI
python deliverables\analysis\tools\_cleanup01_precheck.py
python deliverables\analysis\tools\_cleanup01_plan.py
python deliverables\analysis\tools\_cleanup01_run.py --dry-run
python deliverables\analysis\tools\_cleanup01_run.py
python deliverables\analysis\tools\_cleanup01_postcheck.py
python deliverables\analysis\tools\_cleanup01_audit.py
python deliverables\analysis\tools\_cleanup01_final.py
python deliverables\analysis\tools\_cleanup01_crosscheck.py
python deliverables\analysis\tools\_cleanup01_protected.py
python deliverables\analysis\tools\_cleanup01_csv.py
```

除 `_cleanup01_run.py`（只调用 HTTP 审核接口）外，其余脚本均为 `mode=ro` 只读。

---

## 3. 权威记忆不变性

### 3.1 总体计数

| 状态 | 执行前 | 执行后 | 差异 |
|---|---:|---:|---:|
| ACTIVE | 171 | 171 | 0 |
| DELETED | 5 | 5 | 0 |
| MERGED | 7 | 7 | 0 |
| **合计** | **183** | **183** | **0** |

### 3.2 逐行比对

| 项目 | 数量 |
|---|---:|
| 执行前行数 | 183 |
| 执行后行数 | 183 |
| 新增行（`added`） | **0** |
| 删除行（`removed`） | **0** |
| 任意字段变化（`changed_count`） | **0** |
| 内容哈希变化（`content_changed_count`） | **0** |

比对结果：`added=[]`，`removed=[]`，`changed=[]`。

### 3.3 目标来源记忆

62 条提案共涉及来源记忆（含重复引用）：

- 所有来源记忆仍存在（`exists=true`）。
- 内容 SHA-256 与提案生成时记录的 `content_sha256` 一致（52 条未变来源）。
- 9 条来源在任务前已处于 MERGED，属于任务前既有状态，不是本任务造成。
- 本任务没有改动任何来源记忆的 `status`、`updated_at`、`merged_into`。

### 3.4 受保护提案来源

| 记忆 ID | 存在 | 状态 | 内容未变 |
|---|---|---|---|
| `7b5b9b06046b42c8aae0953b77c08289` | 是 | ACTIVE | 是 |
| `88fb583681c64120a4221cd529744e0b` | 是 | ACTIVE | 是 |

即使该提案被外部客户端关闭，两条来源记忆的内容与状态仍然未被改写。

---

## 4. 提案状态变化

### 4.1 目标范围

| 状态 | 执行前 | 执行后 |
|---|---:|---:|
| PENDING | 62 | **0** |
| REJECTED | 0 | **53** |
| VOID | 0 | **9** |
| RESOLVED | 0 | 0 |

> 53 = 52（本任务 reject）+ 1（受保护提案被外部 reject）。
> 9 = 本任务触发的 `source_changed` → VOID。

### 4.2 全表状态

| 状态 | 执行前 | 执行后 | 说明 |
|---|---:|---:|---|
| PENDING（目标 62 条） | 62 | **0** | 目标范围全部离开 PENDING |
| 目标范围 REJECTED | 0 | **53** | +52 本任务，+1 外部 |
| 目标范围 VOID | 0 | **9** | 本任务 `source_changed` |
| 非目标既有记录 | 7 | **7** | 5 RESOLVED + 1 VOID + 1 REJECTED，未动 |
| **全表合计** | **69** | **69** | **未删除任何行** |

### 4.3 逐行对账

`_cleanup01_reconcile.py` 直接比较执行前后的 ID 集合：

| 检查 | 结果 |
|---|---|
| 执行前 `memory_corrections` 行数 | 69 |
| 执行后行数 | 69 |
| 消失的行（`before - now`） | **[]（零）** |
| 新增的行（`now - before`） | **[]（零）** |
| 状态分布 | 目标 62（53 REJECTED + 9 VOID）+ 非目标 7（5 RESOLVED + 1 VOID + 1 REJECTED） |

> 说明：本报告初稿曾把 69 与目标范围 62 混算，产生“69→68”的错误印象。经 `_cleanup01_split.py` 与 `_cleanup01_reconcile.py` 核对，**没有任何行被删除或新增**；68 这个数字不成立，正确总数始终是 69。

---

## 5. 候选、总结、合并表

| 表 | 执行前 | 执行后 | 差异 |
|---|---|---|---|
| `memory_candidates` APPROVED | 12 | 12 | 0 |
| `memory_candidates` PENDING_AUTHORIZATION | 2 | 2 | 0 |
| `memory_candidates` REJECTED | 10 | 10 | 0 |
| `memory_summaries` PENDING | 1 | 1 | 0 |
| `memory_merges` CONFIRMED | 3 | 3 | 0 |

本任务未触碰以上任何表。

---

## 6. 审计完整性

### 6.1 本任务窗口内（08:20:17Z – 08:20:23Z）

| 动作 | Actor | 数量 |
|---|---|---:|
| `CORRECTION_REJECT` | `JarvisAI-HistoricalCleanup` | **104** |
| `P1:JMR_REVIEW:REJECTED` | `svc:jmr-review-bridge` | **52** |
| `P1:JMR_REVIEW:DENIED` | `svc:jmr-review-bridge` | **9** |

- 52 条成功 reject → 52 条 JMR 审核审计 + 104 条 correction 级审计（每条提案 2 条来源记忆）。
- 9 条来源失效 → 9 条 DENIED 审计（`source_changed`）。
- 每条目标提案都有可追溯的审核审计，**无缺失**。

### 6.2 本任务窗口外

| 动作 | Actor | 数量 | 说明 |
|---|---|---:|---|
| `CORRECTION_REJECT` | `JarvisAI-iOS` | 2 | 受保护提案，08:24:31Z |
| `CORRECTION_REJECT` | `device-test-user` | 2 | 2026-11-17 历史测试 |
| `P1:JMR_REVIEW:REJECTED` | `svc:jmr-review-bridge` | 2 | 对应上述 |
| `P1:JMR_REVIEW:APPROVED` | `svc:jmr-review-bridge` | 5 | 历史 |
| `P1:JMR_REVIEW:DENIED` | `svc:jmr-review-bridge` | 1 | 历史 |

### 6.3 身份记录

本任务 52 条成功审核：

- `actor` = `svc:jmr-review-bridge`（服务端固定）
- `client_actor_claim` = `JarvisAI-HistoricalCleanup`
- `authentication_level` = `API_TOKEN_SHARED`
- `authorization_verification_result` = `NOT_VERIFIED`

没有伪造身份，没有声称已验证自然人。

---

## 7. 异常：受保护提案被外部变更

### 7.1 事实

| 项目 | 值 |
|---|---|
| 提案 ID | `jmr-CONFLICT-7605dbde9359b9ed` |
| 阶段 0 状态（08:15:43Z） | **PENDING** |
| 本任务运行窗口 | 08:20:17Z – 08:20:23Z |
| 本任务是否包含该 ID | **否**（`protected in run? False`） |
| 本任务 postcheck（08:23:01Z） | **PENDING** |
| 外部变更时间 | **2026-11-18T08:24:31Z** |
| 当前状态 | **REJECTED** |
| `resolved_by` | `JarvisAI-iOS` |
| 审核 actor 声明 | `JarvisAI-iOS` |
| 审核来源 | `jmr_review_bridge` |
| 来源记忆内容 | **未变**（两条均 ACTIVE） |

### 7.2 时间线

```
08:15:43Z  阶段 0 precheck：受保护提案 = PENDING
08:20:17Z  本任务开始处理 61 条候选
08:20:23Z  本任务处理完毕（61/61）
08:23:01Z  阶段 4 postcheck：受保护提案仍 = PENDING
08:24:31Z  外部客户端（actor 声明 JarvisAI-iOS）将其 reject → REJECTED
08:29:58Z  本报告生成时的真实状态：REJECTED
```

### 7.3 归因

- 本任务脚本在 `close_items` 上循环，且显式跳过 `PROTECTED`；运行结果文件中不含该 ID。
- 审计 `client_actor_claim` 为 `JarvisAI-iOS`，与本任务使用的 `JarvisAI-HistoricalCleanup` 不同。
- 时间戳晚于本任务最后一个 HTTP 请求 4 分钟以上。
- 当前环境有另一个进程在运行：`npx expo start --tunnel`（PID 13700，10:36 启动），以及一个独立的 `python -m app.main`（PID 16656）。

**结论：该变更不是本任务造成的。** 最可能是另有客户端（Expo App / 手工调用）在此期间调用了同一个审核接口。

### 7.4 影响

- 权威记忆：**无影响**（两条来源内容与状态未变）。
- 数据完整性：**无损坏**。
- 方案 A 目标：**未达成**——负责人要求保留 1 条 PENDING，但当前为 REJECTED。
- 可恢复性：**不可通过本任务回滚**。按任务书 §十，已完成/已发生的合法操作不得用直接 SQL 回滚。若要恢复 PENDING，需要负责人另行授权，并走正式流程（且 JMR 提案一旦离开 PENDING，服务端不允许重复审核）。

---

## 8. 与任务书预期的差异

| 任务书预期 | 实际 | 差异原因 |
|---|---|---|
| 62 条目标 | 62 | 一致 |
| 保留 1 条 PENDING | **0 条 PENDING** | 受保护提案被外部关闭 |
| 关闭 61 条 | 61 条全部离开 PENDING | 一致（52 REJECTED + 9 VOID） |
| 权威记忆内容变化 0 | 0 | 一致 |
| 权威记忆删除 0 | 0 | 一致 |
| 越权写入 0 | 0 | 一致 |
| Schema v6 | v6 | 一致 |

---

## 9. 结论

1. **权威记忆不变性完全成立**：183 行、0 新增、0 删除、0 字段变化、0 内容变化。
2. **61 条关闭候选全部处理完毕**：52 REJECTED + 9 VOID，均有审计。
3. **唯一真实冲突提案被外部客户端关闭**，不满足方案 A 的“保留 PENDING”要求；本任务未参与该变更，且已如实记录时间线与归因。
4. **Schema v6 未变**，未新增表/字段/索引，未迁移。
5. **每一条目标提案都仍存在**，`memory_corrections` 执行前后均为 69 行。
6. **没有越权写入、没有 SQL 直改、没有删除审计**。
7. 需要负责人就 §7 的外部变更做出决定：接受当前 REJECTED，或另行授权恢复/重建该提案。
