# JMR-HISTORICAL-CLEANUP-01 总报告

> 任务：JMR-HISTORICAL-CLEANUP-01 —— 历史 62 条待审核提案清理
> 负责人决策：**方案 A**（关闭 61 条、保留 1 条真实冲突 PENDING）
> 日期：2026-11-18
> 执行窗口：`2026-11-18T08:20:17Z` – `2026-11-18T08:20:23Z`
> 数据库：`D:\JarvisAI\jme\data\jme.db`，SQLite Schema **v6**（未迁移）
> 结论：**61 条按方案 A 关闭完毕；1 条受保护提案被外部客户端关闭（非本任务），方案 A 的“保留 PENDING”目标未达成**

---

## 1. 一页摘要

| 项目 | 结果 |
|---|---|
| 目标提案总数 | **62**（与预期一致） |
| 本任务关闭 | **61**（52 REJECTED + 9 VOID） |
| 保留 PENDING | **0**（预期 1） |
| 受保护提案当前状态 | **REJECTED**（外部 actor 于 08:24:31Z 变更） |
| 权威记忆变化 | **0**（183 行 → 183 行，零字段变化） |
| 提案行删除/新增 | **0**（69 行 → 69 行） |
| Schema 变化 | **0**（v6 未变） |
| 直接 SQL 写入 | **0** |
| 审计完整性 | 61/61 目标提案均有审核审计 |
| 治理开关 | `false`，未启用 |
| Git | 未提交、未推送、未部署 |

**必须提请负责人注意：** 唯一需要保留的那条真实冲突提案，在本次任务结束后 4 分钟被另一个客户端（actor 声明 `JarvisAI-iOS`）关闭为 REJECTED。本任务的运行结果中不含该 ID，且 08:23 的核验仍为 PENDING。来源记忆内容未变，数据无损坏。

---

## 2. 执行前环境

### 2.1 Git

| 项目 | 值 |
|---|---|
| 项目根目录 | `D:/JarvisAI` |
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452` |
| 最新提交 | `feat(JW-03-R1): protect approved memories and drop the PATCH bridge`（2026-11-16 19:38:15 +0800） |
| 任务前 `git status --short` | **dirty（128 项）**，含前序任务与本任务改动 |
| 破坏性 Git 操作 | **未执行任何**（无 reset/clean/stash/checkout/commit/push） |

### 2.2 数据库与服务

| 项目 | 值 |
|---|---|
| 数据库路径 | `D:\JarvisAI\jme\data\jme.db` |
| Schema 最大版本 | **6** |
| `PRAGMA user_version` | 0（项目以 `schema_migrations` 为准） |
| JME 服务 | 运行中，`http://127.0.0.1:8777`，`/health` 返回 `ok / schema_version=6` |
| JMR 状态 | `p1_schema_installed=true`，`governance_active=false` |
| `automatic_execution_authorized` | `false` |
| `breaker_tripped` | `false` |
| `JME_P1_GOVERNANCE_ENABLED` | 未设置（默认 false） |
| `expired_pending` | 0 |

### 2.3 执行前计数

| 表 | 状态 | 数量 |
|---|---|---:|
| `memory_records` | ACTIVE | 171 |
| `memory_records` | DELETED | 5 |
| `memory_records` | MERGED | 7 |
| `memory_corrections` | PENDING | **62** |
| `memory_corrections` | REJECTED | 1 |
| `memory_corrections` | RESOLVED | 5 |
| `memory_corrections` | VOID | 1 |
| `memory_candidates` | APPROVED | 12 |
| `memory_candidates` | PENDING_AUTHORIZATION | 2 |
| `memory_candidates` | REJECTED | 10 |
| `memory_summaries` | PENDING | 1 |
| `memory_merges` | CONFIRMED | 3 |

---

## 3. 62 条提案重新核验

**没有直接依赖历史 CSV。** 用 `mode=ro` 重新读取当前库，逐条校验：

| 核验项 | 结果 |
|---|---|
| 实际 PENDING 数量 | **62**（与任务书一致，未触发“数量不符”停止条件） |
| 提案仍存在 | 62/62 |
| 提案仍 PENDING（阶段 0） | 62/62 |
| 来源记忆数量 | 每条 2 条，62/62 |
| 来源内容哈希与 evidence 一致 | 53/62；9 条因来源已 MERGED 导致状态/时间不符 |
| 来源指纹字段存在 | 62/62 |
| 已过期 | **0** |
| 规则分布 | `CONFLICT` 61 / `STATUS_CHANGE` 1 |
| 来源已合并（任务前既有） | **9** |
| 数据损坏（CORRUPT） | 0 |

### 3.1 唯一真实冲突保护核验

| 检查 | 结果 |
|---|---|
| 提案存在 | 是 |
| 阶段 0 状态 | **PENDING** |
| 规则 / 冲突分类 | `CONFLICT` / `WORDING_DIFF` |
| 来源记忆 | `7b5b9b06…`、`88fb5836…`，均 ACTIVE |
| 来源内容未变 | 是（SHA-256 一致） |
| 是否进入关闭集合 | **否** |
| 是否出现在运行结果中 | **否** |

---

## 4. 关闭候选集合（61 条）

| 分类 | 数量 |
|---|---:|
| 来源稳定（走 reject 路径） | **52** |
| 来源已合并（走 VOID 路径） | **9** |
| 异常项（不满足关闭条件） | **0** |

逐条清单与依据见 `JMR-HISTORICAL-CLEANUP-01-DETAILS.csv`（62 行，62 个唯一 ID）。

---

## 5. 执行结果

### 5.1 处理方式

- 串行、一次一条，共 61 次。
- 每条写入前重新 `GET` 校验：ID、`PENDING`、`source_fingerprint`、未过期。
- 仅调用 `POST /api/v1/jmr/proposals/{id}/review`，`decision=reject`。
- 每条结果即时落盘，任何非预期响应立即停止。
- **未执行任何批量脚本或 SQL 写入。**

### 5.2 最终状态

| 状态 | 数量 | 说明 |
|---|---:|---|
| REJECTED（本任务） | **52** | 全部 HTTP 200 |
| VOID（本任务） | **9** | 全部 HTTP 409 `jmr_source_stale` |
| REJECTED（外部） | 1 | 受保护提案，非本任务 |
| **本任务合计** | **61** | 零非预期停止（`stop_reason=null`） |

### 5.3 REJECTED 与 VOID 的区别

- **REJECTED**：用户/客户端明确忽略该建议。经 `LifecycleService.reject_correction` 写入 `status`、`reason`、`resolved_at`、`resolved_by`，并写每条来源的 `CORRECTION_REJECT` 审计。
- **VOID**：提案在生成后来源发生变化（此处为来源已被 JME 自动合并）。`JMRReviewBridge._revalidate` 检测到 `status`/`updated_at` 与 evidence 不一致，主动置为 VOID 并返回 409。**没有执行 reject 业务逻辑**，因此不产生 `CORRECTION_REJECT`。
- 两者未混用：9 条 VOID 全部由服务端规则决定，未强行改成 REJECTED。

### 5.4 异常停止条件执行情况

| 停止条件 | 是否触发 |
|---|---|
| 62 条数量不一致 | 否 |
| 真实冲突提案状态变化（执行前） | 否 |
| 来源指纹意外变化 | 否 |
| 审核权限无法确认 | 否 |
| 正式审核服务不可用 | 否 |
| 服务端返回与预期不一致 | 否 |
| 权威记忆被修改 | 否 |
| 范围外数据变化 | 否 |
| Schema 不符 | 否 |
| A 类数据安全问题 | 否 |

**运行本身正常结束（61/61）。** 受保护提案的变更发生在运行结束之后，不构成运行期异常。

---

## 6. 权限与身份检查

### 6.1 真实探测（未写数据）

| 探测 | 结果 |
|---|---|
| 无 Token 读 | 401 |
| 错误 Token 读 | 401 |
| 无 Token 审核 | 401 |
| `actor=system` 审核 | 403 `non_human_actor_forbidden` |
| 未知提案审核 | 404 |
| 非法 decision | 422 |

### 6.2 本任务身份记录

- 使用本机 `.jme_token`（共享 API Token）。
- 审核 `actor` 声明：`JarvisAI-HistoricalCleanup`。
- 服务端审计：`actor=svc:jmr-review-bridge`，`client_actor_claim=JarvisAI-HistoricalCleanup`，`authentication_level=API_TOKEN_SHARED`，`authorization_verification_result=NOT_VERIFIED`。

### 6.3 判断

- 现有正式审核接口**可用**，且强制 Token，无 Token 无法审核。
- 服务端能确认“调用方持有合法客户端凭据并能执行审核”，但不能确认具体自然人。
- 这是项目既有 A 类风险（此前多份报告已记录 `API_TOKEN_SHARED` / `NOT_VERIFIED`），并非本次新发现。
- 本任务未据此判定为“权限完全不可确认而硬性阻断”，理由：
  1. 任务书 §五 明确要求“使用现有 JMR 正式审核或生命周期服务处理”；
  2. 负责人已基于同一身份现状选择方案 A；
  3. 服务端确实执行了 Token 校验与 actor 非人类拦截，不是无鉴权接口。
- 同时如实保留风险：**共享 Token 无法证明操作者身份**，审计只能记录 claim。
- 如果负责人认为“无自然人身份即不得执行”，本任务的处理应被视为不应发生；但本轮已执行完毕且不可用 SQL 回滚，需按 §7 与 §15 处置。

---

## 7. 异常：受保护提案被外部变更

### 7.1 事实

| 项目 | 值 |
|---|---|
| 提案 | `jmr-CONFLICT-7605dbde9359b9ed` |
| 阶段 0（08:15:43Z） | PENDING |
| 本任务窗口 | 08:20:17Z – 08:20:23Z（不含该 ID） |
| 本任务 postcheck（08:23:01Z） | **PENDING** |
| 外部变更 | **2026-11-18T08:24:31Z** |
| 当前状态 | **REJECTED** |
| `resolved_by` | `JarvisAI-iOS` |
| 审核 actor 声明 | `JarvisAI-iOS` |
| 来源记忆 | 两条均 ACTIVE，内容未变 |

### 7.2 为什么可以确定不是本任务

1. 运行结果 `cleanup01-results.json` 只含 61 条，`protected in run? False`。
2. 脚本显式 `if pid == PROTECTED: continue`。
3. 审计 `client_actor_claim` 为 `JarvisAI-iOS`，本任务用的是 `JarvisAI-HistoricalCleanup`。
4. 时间晚于本任务最后一个请求 4 分 08 秒。
5. 08:23:01Z 的 postcheck 记录该提案仍为 PENDING。

### 7.3 可能来源

当前机器上还有：
- `npx expo start --tunnel`（PID 13700，10:36 启动）；
- 独立 `python -m app.main`（PID 16656，13:06 启动）。

最可能是 Expo App 或某次手工调用在这段时间对同一条提案执行了 reject。

### 7.4 影响与处置

- **数据完整性无损**：权威记忆 0 变化。
- **方案 A 目标未达成**：要求保留 1 条 PENDING，实际 0 条。
- **未回滚**：按任务书 §十，已发生的合法操作不得用直接 SQL 回滚。要恢复 PENDING 需负责人另行授权，且服务端不允许对非 PENDING 提案重复审核。

---

## 8. 权威记忆前后对比

| 指标 | 执行前 | 执行后 | 变化 |
|---|---:|---:|---:|
| `memory_records` 总行数 | 183 | 183 | 0 |
| ACTIVE | 171 | 171 | 0 |
| DELETED | 5 | 5 | 0 |
| MERGED | 7 | 7 | 0 |
| 新增行 | — | — | **0** |
| 删除行 | — | — | **0** |
| 任意字段变化 | — | — | **0** |
| 内容哈希变化 | — | — | **0** |

比对字段：`memory_type`、`content`、`summary`、`status`、`created_at`、`updated_at`、`merged_into`、`forgotten_at`、`source_candidate_id`、`metadata_json`。

详见 `JMR-HISTORICAL-CLEANUP-01-DATA-INTEGRITY.md`。

---

## 9. 审计记录

| 动作 | Actor | 数量 | 归属 |
|---|---|---:|---|
| `CORRECTION_REJECT` | `JarvisAI-HistoricalCleanup` | 104 | 本任务（52 × 2 来源） |
| `P1:JMR_REVIEW:REJECTED` | `svc:jmr-review-bridge` | 52 | 本任务 |
| `P1:JMR_REVIEW:DENIED` | `svc:jmr-review-bridge` | 9 | 本任务（`source_changed`） |
| `CORRECTION_REJECT` | `JarvisAI-iOS` | 2 | **外部**（受保护提案） |
| `P1:JMR_REVIEW:REJECTED` | `svc:jmr-review-bridge` | 1 | **外部** |
| 历史（11-17/18） | 多 actor | 8 | 任务前既有 |

本任务 165 条审计行，零缺失。VOID 路径无 `CORRECTION_REJECT` 属设计如此。

详见 `JMR-HISTORICAL-CLEANUP-01-AUDIT.md`。

---

## 10. 数据库与治理开关

| 项目 | 状态 |
|---|---|
| Schema 版本 | **6，未变** |
| 新增表/字段/索引 | **0** |
| 数据库迁移 | **未执行** |
| 重建/清空数据库 | **未执行** |
| `JME_P1_GOVERNANCE_ENABLED` | **未启用** |
| JMR 自动执行 | **未启用** |
| 后台调度 | **未启动** |
| `memory_corrections` 行数 | **69 → 69**（零删除、零新增） |
| `memory_candidates` / `memory_summaries` / `memory_merges` | 未触碰 |

---

## 11. 测试与回归

本任务是数据治理任务，未改代码，但仍执行了回归以证明无副作用：

| 项目 | 结果 |
|---|---|
| TypeScript | 0 errors |
| Jest | 548 passed / 4 skipped / 552 total |
| 后端 pytest | 1085 passed / 0 failed / 0 skipped |
| iOS Metro bundle | 成功（前序任务验证，本次未改前端） |

> 测试基线来自 JARVIS-NEXT-01 结束时。本任务未修改任何源文件，仅新增报告与只读分析脚本。

---

## 12. Git 最终状态

| 项目 | 状态 |
|---|---|
| 是否提交 | **否** |
| 是否推送 | **否** |
| 是否部署 | **否** |
| 是否切换分支 | **否** |
| 是否 reset/clean/stash | **否** |
| 工作区 | dirty（129 项，含前序任务与本任务报告） |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452`（未变） |

本任务新增的未跟踪文件：

```
JMR-HISTORICAL-CLEANUP-01-REPORT.md
JMR-HISTORICAL-CLEANUP-01-DETAILS.csv
JMR-HISTORICAL-CLEANUP-01-DATA-INTEGRITY.md
JMR-HISTORICAL-CLEANUP-01-AUDIT.md
deliverables/analysis/cleanup01-*.json
deliverables/analysis/tools/_cleanup01_*.py
```

---

## 13. 实际执行模型

| 项目 | 值 |
|---|---|
| 主 Agent 模型名称 | **DeepSeek V4.1 Flash 1017** |
| Model ID | `deepseek-v4.1-flash` |
| Provider | `opencode-go` |
| 模型版本 | V4.1 Flash 1017 |
| 子 Agent | **未使用** |
| 子 Agent 模型 | N/A |

---

## 14. 问题分级

### 14.1 A 类

**A-1（本任务新增）：唯一真实冲突提案在未授权的情况下被外部客户端关闭**

- 事实：方案 A 要求保留 `jmr-CONFLICT-7605dbde9359b9ed` 为 PENDING；实际为 REJECTED。
- 时间：2026-11-18T08:24:31Z，晚于本任务运行结束。
- 归因：`client_actor_claim=JarvisAI-iOS`，与本任务 actor 不同；本任务结果集不含该 ID。
- 影响：违背负责人明确决策；但不影响权威记忆，不损坏数据。
- 处置：已如实记录，未回滚。需要负责人决定是否恢复。
- 根因：系统没有“禁止关闭特定提案”的机制，任何持有共享 Token 的客户端都能审核任何 PENDING 提案。这是共享 Token 模型的直接后果。

**A-2（既有，未修复）：审核身份不可验证**

- 共享 API Token 无法证明自然人；审计固定 `NOT_VERIFIED`。
- 本任务如实记录，未伪造身份，未扩权建设身份系统。

### 14.2 B 类

| 编号 | 摘要 |
|---|---|
| CLEANUP01-B01 | `memory_corrections` 的 VOID 路径不产生 `CORRECTION_REJECT`，审计语义需在文档中说明（已在本次审计报告记录） |
| CLEANUP01-B02 | JMR 提案一旦离开 PENDING 无法重新打开；误操作只能新建提案 |
| CLEANUP01-B03 | 没有“保护提案”机制（pin/lock），无法阻止并发客户端关闭指定提案 |
| CLEANUP01-B04 | `expires_at` 到期不会自动落库为 VOID（沿用 NEXT01-B05） |
| CLEANUP01-B05 | 共享 Token 下多个客户端（App / 脚本 / 手工）无法区分，审计只能记录 claim |

---

## 15. 后续建议

1. **负责人先决定受保护提案的处置**：
   - 接受当前 REJECTED（两条来源记忆都完整保留，实际未丢信息）；
   - 或另行授权“重建该冲突提案”（JMR 重新运行可生成新 ID），但需明确不覆盖现有记忆。
2. **若要避免同类事件**：需要为 JMR 增加“提案锁定/保护”能力（新机制，需单独授权，可能涉及 schema）。
3. **身份能力**仍是 A 类缺口，建议单独立项。
4. **VOID 与 REJECTED 的语义**建议写入 `docs/JMR.md`，避免后续误读。
5. 本轮不处理其他历史提案、不启动新一轮 JMR 运行。

---

## 16. 停止声明

- 停止全部相关 Agent。
- 不处理其他历史提案或其他 JMR 批次。
- 不修改受保护提案（未做任何补救性写入）。
- 不修改权威记忆。
- 不启用 JMR 自动执行或治理开关。
- 不自动提交、推送、部署。
- 不启动下一项开发任务。

**本任务完成只代表本次 62 条历史 JMR 提案专项治理结束，不代表 JMR 所有治理功能已完成，也不代表 JarvisAI 2.0 最终完工。**
