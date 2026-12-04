# 开发路线与历史任务

> 基线：2026-11-17，HEAD `71311ed`。
> 本文区分：**已完成**、**完成但未验收**、**受阻/条件通过**、**仅设计**、**未开始**。
> 历史报告在 `deliverables/reports/`；本文件只做索引与状态归纳，不替代原报告。

---

## 0. v2.1.0 里程碑更新（2026-12-05）

- **手机端 + 桌面端统一单仓**：`desktop/daemon`、`desktop/web`、`desktop/src-tauri` 并入主仓，全端版本号统一升级至 `2.1.0`。
- **双模 JME 与双向增量同步**：支持手机端本地 JME 与桌面端内置 JME 双模切换及双向增量同步。
- **桌面内置 JME + CC Switch 成本管控 + 电脑端模型统一管理同步**：桌面端提供内置 JME 存储、CC Switch 成本与预算同步、以及电脑端 Provider/模型注册表与手机端双向同步。
- **Expo Go 单开关局域网发现配对**：支持手机端在 Expo Go 环境下通过局域网发现或扫码快速配对桌面守护进程。
- **首页「远程项目」原生 Agent 历史对话与续聊**：手机端首页支持查看电脑端项目下的 Claude Code / Codex / OpenCode 历史会话并直接续聊。
- **诚实口径（待办项）**：`desktop/src-tauri` 壳工程代码与配置已落盘，但本地尚待安装 Rust 工具链进行正式编译打包，真机端体验亦需持续打磨。

---

## 1. 当前进度一句话

**前端 P1/T1.x + JME 1–6 + JW-00~03-R1 已经形成可用的“聊天 + 记忆”闭环；JMR 核心库已落盘但未验收/未接 HTTP；JKG/JPA/语音/工具未开始；成本中心、备份/恢复、人员身份、新环境初始化仍未闭环。**

没有“项目完成百分比”这个官方数字；任何百分比都会误导。用下面的状态矩阵判断。

---

## 2. 阶段状态矩阵

| 领域 | 状态 | 说明 |
|---|---|---|
| V1.0 规格 / P0 文档 | ✅ 完成 | `docs/spec/`、交付包、42 项 schema 自检 |
| 前端 P1/T1.1–T1.8 | ✅ 完成 | 工程、SQLite、Provider、真实聊天、模型元数据、Persona |
| JME-1 记忆引擎 | ✅ 完成 | CRUD、搜索、审计、备份 |
| JME-2 检索 | ✅ 完成 | 中文 FTS5、来源 API |
| JME-3 自动提取 | ✅ 完成 | 本地/LLM、候选、敏感信息 |
| JME-4 混合检索 | ✅ 完成 | FastEmbed + Qdrant + RRF |
| JME-5 生命周期/反思 | ✅ 完成 | summary/correction/merge/archive/forget/review |
| JME-6 App 集成 | ✅ 完成（有整改） | 聊天前检索、聊天后提取、JME 设置/管理页 |
| 003-B / 003-B1 安全门禁 | ✅ 完成 | 内容扫描、凭证/PII、审批事务 |
| P0-03A 安全整改 | ⚠️ 部分完成，最终验收不通过 | RK-01 等；历史结论保留 |
| P1-01 统一治理 | ⚠️ CONDITIONAL PASS | 代码交付；3 项 P0 已由后续安全收口修复；治理默认关 |
| P1 安全收口 | ⚠️ CONDITIONAL PASS（负责人方案 A） | 不宣称正式 PASS；进程内隔离为已接受限制 |
| JMR-00 | ✅ 完成 | 基线报告 |
| JMR-01 | ⛔ BLOCKED | 阶段 A CONDITIONAL + 十四条标准原文不在指定文件；阶段 B 未启动 |
| JMR-02 | ⚠️ 部分完成 | core query/schemas 有；**HTTP/Container 未装配** |
| JMR-03 | ⛔ 未完成 | 依赖 02/04；AP-06 未批 |
| JMR-04 | ⛔ BLOCKED | 授权/规格冲突；阶段 D–I 未实施 |
| JMR-05 | ⚠️ CONDITIONAL | 离线调度判断有；定时/条件未批；未接服务 |
| JMR-06 | ⚠️ CONDITIONAL | 离线成本策略；未接 service/CostGovernor/HTTP；AP-08 未批 |
| JMR-07 | ✅ 模块完成，未集成 | 安全隐私模块 + 68 测试；未接入 service |
| JMR-08 | ⛔ 未开始 | 收口任务 |
| JKG | 📐 仅设计 | 三表四关系；零代码 |
| JPA | 📐 仅设计 | L0–L2；零代码 |
| iOS 四 Tab | ✅ 可用 | 聊天、记忆、成本占位、设置 |
| iOS-TEST-01/02 | ✅ 完成（历史 HEAD） | 启动/聊天/JME 读写 PASS；T04 设置持久化当时 FAIL |
| iOS-REMEDIATION-01 | ✅ 完成（T04/T06 部分） | 真实数据、主题、日志、网络异常自动化；Lint BLOCKED |
| JW-00~03-R1 | ✅ 开发完成 | 直写门禁、遗忘审批、生命周期治理、已审批记忆保护；**不构成生产验收** |
| 成本中心 | ⚠️ 部分 | 20 元预算/流水有；成本页未接 |
| 备份/恢复 | ⛔ 未实现（App） | JME 脚本有；App 占位 |
| 人员身份 | ⛔ 未实现 | 共享 Token；NOT_VERIFIED |
| 新环境 JME 初始化 | ⛔ 未实现 | A-01 |
| 语音 / 工具 | ⛔ 未实现 | 明确不做 / 3.0 |

---

## 3. 历史任务明细

### 3.1 V1.0 / P0 / P1 前端

| 任务 | 目标 | 实际改动 | 交付 / 测试 | 遗留 | 验收 |
|---|---|---|---|---|---|
| P0 文档 | 架构、数据库、API、预算、UI、安全、测试、任务 | `docs/`、`docs/spec/`、schema、contracts、交付包 | 42 项 schema 自检；契约 0 error | 未写真机/供应商验证 | 文档阶段完成 |
| T1.1 环境 | 锁定工具链 | 环境实测、SDK 58 | 记录在 `docs/DEVELOPMENT.md` | 依赖镜像缺口 | 完成 |
| T1.2 / T1.2.2 | 工程骨架 / 页面 | Expo Router、四 Tab、Provider 页面骨架 | 代码 + 报告 | 早期 Provider 占位 | 完成 |
| T1.3 | 可交互聊天 | 本地 mock 聊天、消息、设置 | 报告 | 后续被真实模型替代 | 完成（历史） |
| T1.4 | SQLite 持久化 | `expo-sqlite`、迁移 v1 | 报告 + DB 测试 | — | 完成 |
| T1.5 | Provider 管理 | Provider/模型/价格/Keychain/连接测试 | 报告 + 测试 | — | 完成 |
| T1.6 / T1.6.1/2 | 真实对话 / 崩溃修复 / UX | RealChatEngine、SSE、预算、模型选择 | 报告 + 测试 | — | 完成 |
| T1.7 | 聊天 UX | 停止/重生成/复制/错误提示 | 报告 | — | 完成 |
| T1.8 / T1.8-B | 模型元数据 / Persona | models.dev、元数据状态、5 内置 Persona | 报告 + 测试 | — | 完成 |

### 3.2 JME 1–6

| 任务 | 目标 | 实际改动 | 测试 / 报告 | 遗留 | 验收 |
|---|---|---|---|---|---|
| JME-1 | 记忆引擎 | FastAPI、SQLite、CRUD、FTS、审计、备份 | `JarvisAI-P1-JME-1-...` | 早期 README 过时 | 完成 |
| JME-2 | 检索 | 中文 FTS5、来源 API、导出 | `JME-2` 报告 | — | 完成 |
| JME-3 | 自动提取 | 本地/LLM、候选、敏感信息 | `JME-3` 报告 | — | 完成 |
| JME-4 | 混合检索 | FastEmbed、Qdrant、RRF、降级 | `JME-4` 报告 | — | 完成 |
| JME-5 | 生命周期/反思 | summary/correction/merge/archive/forget/review | `JME-5` 报告 | 部分 B 类 | 完成 |
| JME-6 | App 集成 | JmeClient、检索/提取、设置页、管理页 | `JME-6` 报告 + 独立审查 | 真机依赖 LAN | 完成（有整改） |
| 003-B / 003-B1 | 审批安全门禁 | 扫描、指纹、事务、凭证/PII | 多份报告 | PII 双授权未接 | 完成 |
| JME-DIRECT-WRITE-AUDIT-01 | 直写接口审计 | 13 条写入入口审计 | 报告 | 后续由 JW-00~03 治理 | 审计完成 |
| JME-CHAT-INTEGRATION-01 | 聊天写入架构核验 | 工具缺失、审批链分析、推荐方案 D | 报告 | 推荐未批准 | 审查完成 |
| JARVIS-CACHE-AUDIT-01 | 缓存命中审计 | 上游缓存/客户端 Prompt 分析 | 报告 | 优化未实施 | 审计完成 |

### 3.3 P0 安全 / P1 治理

| 任务 | 目标 | 结果 | 遗留 | 验收 |
|---|---|---|---|---|
| P0-01 / P0-02 / P0-02A | 启动迁移安全 / 整改 | 迁移阻断、测试门禁、路径白名单 | 部分风险 | 历史 |
| P0-03 / P0-03A / P0-03B | 迁移审计 / 整改 / 批次 B | 27 安全用例、40 整改用例、`p0_gate_dist` | RK-01 历史口径冲突；A-01 新环境初始化缺失 | 整改部分完成，最终验收不通过 |
| P1-01 | 统一治理基座 | TrustedPrincipal、SignedGrant、AuditBus、CostGovernor、TaskRegistry、投影 | 初始 3 P0 | 独立审查不通过 |
| P1 安全收口 | P0-1/2/3 修复 + 启用态接入 | 服务端密钥、连接级门、只读投影、RK-01 插件 | U-02 / U-03 / 进程内隔离 | **CONDITIONAL PASS（负责人方案 A）**；不宣称正式 PASS |
| P1 第三轮复核 | 独立复核 | CONDITIONAL PASS；无超出边界可利用 P0 | RK-P1-G/H/I/J/K | 有条件放行 P2 |

### 3.4 JMR

| 任务 | 目标 | 结果 | 遗留 | 验收 |
|---|---|---|---|---|
| JMR-00 | 基线固化 | Git/环境/门禁/JMR 文件核验 | 未跑测试 | 完成 |
| JMR-01 | 独立验收 | **BLOCKED**；阶段 B 未启动 | 十四条标准原文不在指定文件 | 未验收 |
| JMR-02 | HTTP API + Container | core query/schemas 有；**HTTP 未装配** | AP-01 未批；JMR-03 依赖 | 部分 |
| JMR-02-CORE remediation / conflict-write | 查询门面修复 / 冲突写 | 查询修复；冲突写 CONDITIONAL | conflict_class 写入 BLOCKED | CONDITIONAL |
| JMR-04 | 追溯/过期/并发 | **BLOCKED**；阶段 D–I 未实施 | 授权/规格冲突 | 未完成 |
| JMR-05 | 调度补齐 | 离线超时/重试/熔断/批量/优先级判断 | 定时/条件未批；未接服务 | CONDITIONAL |
| JMR-06 | 成本治理 | 离线成本策略 112 用例 | 未接 service/CostGovernor/HTTP；AP-08 | CONDITIONAL |
| JMR-07 | 安全隐私 | `sensitive.py` 68 用例 | 未接 service；PERSONAL 不发出 | 模块完成，未集成 |
| JMR-03 / 08 | 审核桥接 / 收口 | 未开始 | 依赖 02/04/05/06/07 | 未完成 |

### 3.5 iOS 测试与整改

| 任务 | 目标 | 结果 | 遗留 | 验收 |
|---|---|---|---|---|
| iOS-TEST-01 | Expo Go 首轮 | Expo LAN + JME LAN 启动成功；自动化健康；实机项当时 NOT_TESTED | 实机未执行 | 环境 PASS |
| iOS-TEST-02 | 核心真实后端交互 | T01 聊天 PASS；T02 读取 PASS；T03 审批写入 PASS；T04 设置持久化 FAIL；T05 未测；T06 重进 PASS | T04/T05；I-01 日志缺口 | 测试完成 |
| iOS-REMEDIATION-01 | 数据真实性/稳定性 | 记忆真实只读、成本未接入、主题持久化、日志、网络异常自动化 | T04 性能部分；T06 真机未测；Lint BLOCKED | 完成（部分） |

### 3.6 JW 系列

| 任务 | 目标 | 实际改动 | 测试 | 遗留 | 验收 |
|---|---|---|---|---|---|
| JW-00 | 直写接口开关 | `POST/PATCH` 默认关；`DELETE` 保留 | 33 专项；951/948/3 基线 | `/import`、`DELETE` 仍为缺口（后续处理） | 完成 |
| JW-01 | 遗忘审批 | 创建申请 → 一次性 token 批准；旧 DELETE/forget 收口 | 39 专项；913/910/3 | 无人员身份；向量 best-effort | 完成（开发） |
| JW-02 | 四条生命周期写入治理 | import 默认关；merge/summary/correction 单事务/幂等/身份策略 | 38 专项；951/948/3 | 无人员身份；无多进程压测 | 完成（开发） |
| JW-03 | 已审批记忆保护 | 6 个修改申请接口；PATCH/archive/restore/expiry 收口 | 46 专项；997/994/3 | 前端未接；密钥泄露 | 完成（开发） |
| JW-03-R1 | 验收整改 | 删除 PATCH 桥接；密钥 `.gitignore`；停止并报告泄露 | 998/995/3 | 密钥未轮换；前端未接 | **完成整改**；不构成生产验收 |

> JW-03-R1 后 HEAD `71311ed` 已推送；当前工作区只有根交接文档的未提交修改。JW 系列是**开发完成**，不是“生产验收通过”。

---

## 4. 已批准 vs 仅讨论

### 4.1 已批准 / 已确认

- V1.0 规格、V2.0 Authority Spec 的冻结架构。
- P1 安全收口 CONDITIONAL PASS（负责人方案 A），有条件放行 P2 JMR。
- JMR-02 跳过 JMR-01 阶段 A/B 直接启动开发（负责人决定；JMR-01 仍记 `SKIPPED / NOT VERIFIED`）。
- JW-00~03-R1 的开发范围与整改。
- iOS-REMEDIATION-01 的整改范围。
- 20 元全局测试预算、真实请求价格门槛、无自动重试。
- 单一整合报告交付形态。
- JME v6 冻结、独立版本线。

### 4.2 有条件 / 未完全闭合

- P1 治理默认关闭；生产启用需裁定。
- P1 进程内隔离不足（已接受限制；生产需独立只读进程）。
- PII 双授权未接；审批 `NOT_VERIFIED`。
- JMR-05/06 CONDITIONAL；JMR-04 BLOCKED；JMR-01 BLOCKED。
- JMR-07 模块完成但未集成。
- JMR-02 HTTP 未装配（AP-01 未批）。

### 4.3 仅讨论 / 未批准

- JMR HTTP `/api/v1/jmr/*`（AP-01）。
- JMR 定时/条件触发（AP-02）。
- JKG 四谓词候选（AP-03）。
- 经验提炼（AP-04）。
- 派生表加 `source_memory_id` 列/FK（AP-05）。
- 审核桥接改既有服务（AP-06）。
- 改 `p1_gate.py` / `projection.py`（AP-07）。
- CostGovernor 日/月维度（AP-08）。
- 在线 LLM 反思（AP-09）。
- 权威规格状态修订（AP-10）。
- RK-01 重裁（AP-11）。
- `memory_candidates` 作为 JMR 落点（AP-12）。
- v6 迁移/生产治理策略（AP-13）。
- `p1_tasks` 默认部署（AP-14）。
- 测试计数口径（AP-15）。
- CI 固化（AP-16）。
- JMRConfig 新字段（AP-17）。
- 聊天内分级审批方案 D（JME-CHAT-INTEGRATION-01 推荐）。
- 缓存优化 OPP-01~07。
- 自动模型路由、语音、工具、JKG/JPA 具体实现。

---

## 5. 下一阶段路线（建议，未授权）

### 阶段 0：止血（最高优先）

1. **密钥轮换**：A-02。
2. **新环境 JME 初始化**：A-01；需要负责人裁定“空库建库”还是“只支持恢复”。
3. **JMR 3 个失败修复 + JMR-01 重验**：A-05。
4. **测试基线稳定**：前端 2 个时序失败、后端 3 个失败单独处理；不混入功能开发。

### 阶段 1：产品闭环

5. 前端 modification request → 已审批记忆归档/恢复。
6. 记忆/候选分页。
7. 成本中心真实数据（需先批准 AP-08/读取接口）。
8. 备份/恢复（加密设计先行）。
9. 设置页过时文案、占位页入口（B 类，需授权）。

### 阶段 2：身份与治理

10. 人员级身份 / 003-C 接入审批；PII 双授权。
11. P1 治理启用影响评估；独立只读查询进程。
12. 审计完整性、密钥轮换演练、多进程一致性。
13. 统一成本账口径。

### 阶段 3：JMR / JKG / JPA

14. JMR HTTP + Container + iOS JMR 页面；JMR-03/08。
15. JMR 独立验收通过后，才允许 JKG Minimal。
16. JKG 三表四关系。
17. JPA L0–L2（L3–L5 永久禁止）。

### 阶段 4：3.0

18. 语音输入/输出。
19. 工具调用 / 受限执行（需身份、授权、审计、预算全部就绪）。
20. 跨应用主动感知（不在 2.0）。

---

## 6. 依赖与门禁

```mermaid
flowchart LR
  K["密钥轮换"] --> I["身份/003-C"]
  N["新环境初始化"] --> D["可部署 JME"]
  J3["JMR 3 失败修复"] --> J1["JMR-01 验收"]
  J1 --> JH["JMR HTTP + UI"]
  JH --> JG["JKG Minimal"]
  JG --> JP["JPA L0–L2"]
  I --> JG
  I --> JP
  D --> P["生产部署"]
  I --> P
  C["成本/备份"] --> P
```

门禁：

- JMR 未通过独立验收前不得进入 JKG（`JARVISAI_MASTER_STATUS.md` §8.6 / 任务拆解）。
- JPA L3–L5 永久禁止。
- P1 治理未做影响评估不得启用。
- 新环境初始化未裁定前，不得宣称“可部署”。
- 语音不进 2.0。

---

## 7. 当前“下一项任务”

**无已授权任务。** 本文件不构成授权；需要负责人填写 `DEVELOPMENT-HANDOFF.md` §7.4 的边界模板。

---

*历史任务状态以各报告为准；本文件是索引与当前状态归纳，不替代原报告。*
