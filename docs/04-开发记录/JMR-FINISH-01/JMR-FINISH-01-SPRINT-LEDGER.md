# JMR-FINISH-01 · 冲刺任务台账

> 建立时间：2026-11-17（GMT+8）
> 执行角色：JMR Integration Lead（主 Agent）
> 实际执行模型：DeepSeek V4.1 Flash（Provider `opencode-go`，Model ID `deepseek-v4.1-flash`，会话标记 `1017`）
> 基线：`main` @ `71311ede10b160865ffcd42d3e5117a524fde452`
> 说明：本台账记录任务状态与证据入口；最终结论以 `JMR-FINISH-01-FINAL-REPORT.md` 为准。

## 0. 基线保护

| 项 | 状态 |
|---|---|
| 工作区既有未提交修改 | 全部保留，未 reset / clean / checkout / stash |
| 后端测试基线（开工前） | 998 收集 / 995 通过 / 3 失败 / 0 跳过；门禁 27/27 + 40/40 |
| 数据库 | v6 冻结，`MIGRATIONS=[1..6]`，本任务零 DDL |
| 既有失败 | `test_std1_duplicate_threshold_is_effectively_applied`、`test_build_metadata_fixed_keys_and_extra`、`test_std9_pause_then_resume_succeeds` |

## 1. 任务状态

| 编号 | 任务 | 状态 | 主要证据 |
|---|---|---|---|
| JMR-01 | 独立验收 | **已完成独立复核：14 PASS / 0 CONDITIONAL**；独立 Agent 建议提交负责人裁定为通过，同时保留 JMR-03 历史口径、JMR-05/06/07 条件与既有风险 | `JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md`；独立复跑 1023/1023/0/0 |
| JMR-02 | HTTP API + Container | **完成** | `app/api/routes/jmr.py`、`container.py`、`main.py`、`tests/test_jmr_api.py` |
| JMR-03 | 审核桥接 | **完成** | `app/jmr/bridge.py`、通用 lifecycle 路由防绕过、`tests/test_jmr_review_bridge.py` |
| JMR-04 | 追溯 / TTL / 代数 / 并发 | **完成** | `provenance.py`、`store.py`、`service.py`、`tests/test_jmr_provenance_expiry.py` |
| JMR-05 | 调度 | **完成核心接入（保留条件）** | 阶段超时、手动重试决策、持久化熔断、批量规划接入 `service.py`；无后台/定时执行；未做 `batch_id` 持久化/优先级 |
| JMR-06 | 成本治理 | **完成核心接入（保留条件）** | `cost_policy` 预算视图 + 现有 `CostGovernor.enforce/record`；日/月键；单次异常；默认预算 0，无实际模型降级链 |
| JMR-07 | 安全隐私 | **完成 fail-closed（保留条件）** | 写入前 `sensitive.evaluate`；CREDENTIAL DENY、PII HOLD；PERSONAL 无外发链路；U-02 双授权未接通 |
| JMR-08 | 收口 | **进行中** | 全量回归、前端回归、静态检查、独立复核、最终报告 |

## 2. 关键接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/jmr/runs` | 真实执行一次 JMR 反思；P1 schema 缺失返回 409 |
| GET | `/api/v1/jmr/runs/{task_id}` | 任务状态与事件数 |
| POST | `/api/v1/jmr/runs/{task_id}/pause` | 阶段间暂停 |
| POST | `/api/v1/jmr/runs/{task_id}/resume` | 恢复任务状态（执行仍需 `POST /runs` + `resume=true`） |
| POST | `/api/v1/jmr/runs/{task_id}/cancel` | 取消 |
| GET | `/api/v1/jmr/proposals` | 派生建议分页查询 |
| GET | `/api/v1/jmr/proposals/{id}` | 建议详情 |
| GET | `/api/v1/jmr/conflicts` | 冲突建议 |
| POST | `/api/v1/jmr/proposals/{id}/review` | 唯一 JMR 审核入口 |
| GET | `/api/v1/jmr/status` | 真实状态、TTL、熔断、日/月成本 |

全部端点纳入 `X-API-Token` 依赖。

## 3. 契约裁定与实现口径

| 项 | 口径 |
|---|---|
| 3 个失败测试 | 均为测试契约问题：阈值改用 detector 的 `subject_similarity`；`extra` 同时保留嵌套与顶层展开；暂停测试改为“恢复后等于一次完整 run，第二次 resume 不重复写” |
| provenance | 12 个批准键全部写入；`evidence` 只含 id/status/时间戳/内容哈希，不含正文 |
| TTL | `JME_JMR_RESULT_TTL_DAYS`，默认 30 天；过期只置 `VOID`，不物理删除 |
| generation | 源 watermark 更新时递增；旧 watermark 的迟到写入被拒绝；已审核行不被覆盖 |
| 并发 | 同一 task 默认再次 `run` 返回 409；显式 `resume=True` 是恢复路径 |
| 调度 | 阶段超时、重试仅手动、熔断需人工 reset；`automatic_execution_authorized=false` |
| 成本 | `CostGovernor` 仍是唯一执行门禁；`p1.cost.daily/monthly.*` 只做同表周期视图；默认预算 0=未配置 |
| 隐私 | CREDENTIAL→DENY 不落提案；PII→HOLD 不落提案；无在线模型外发 |
| 审核 | 仅 `JMRReviewBridge`；强制人类 actor；来源二次校验；审计固定主体 `svc:jmr-review-bridge` |
| 数据库 | 零 DDL、零迁移、零新表 |

## 4. 文件清单

新增：
- `jme/app/jmr/bridge.py`
- `jme/app/api/routes/jmr.py`
- `jme/tests/test_jmr_api.py`
- `jme/tests/test_jmr_review_bridge.py`
- `jme/tests/test_jmr_provenance_expiry.py`

修改：
- `jme/app/jmr/{config,errors,provenance,query,service,store,__init__}.py`
- `jme/app/{container,main}.py`
- `jme/app/api/{errors.py,routes/__init__.py,routes/lifecycle.py}`
- `jme/app/schemas/jmr.py`
- `jme/tests/test_jmr_detectors.py`（阈值指标修正）
- `jme/tests/test_jmr_security.py`（暂停恢复断言修正）

## 5. 回归记录

| 轮次 | 收集 | 通过 | 失败 | 跳过 | 说明 |
|---|---:|---:|---:|---:|---|
| 基线 | 998 | 995 | 3 | 0 | 开工前现场复跑 |
| 第 1 轮 | 998 | 998 | 0 | 0 | JMR 主体改造后 |
| 第 2 轮 | 1021 | 1018 | 3 | 0 | 新测试首轮，3 个测试自身问题 |
| 第 3 轮 | 1021 | 1021 | 0 | 0 | 修正后 |
| 最终轮 | 1023 | 1023 | 0 | 0 | 最终代码状态；门禁 27/27 + 40/40，0 skipped；证据 `deliverables/evidence/jmr-finish-01/backend-final5.*` |

## 6. 未闭合事项

- JMR-01 独立验收结论由独立 Agent 出具，主 Agent 不自行宣布 PASS。
- AP-01/02/06/08/17 等历史审批项由本次任务书直接授权开发，但正式验收仍需负责人裁定。
- 既有风险未消除：签名密钥泄露到 Git 历史、共享 API Token、无人员身份、进程内隔离不足、审计非密码学不可伪造。
- JMR-03 为衔接现有审批链会调用 `LifecycleService`；这与历史任务拆解“保守路径不调用”不同，依据是 JMR-FINISH-01 任务书要求“与现有 JME 审批链正确衔接”。
