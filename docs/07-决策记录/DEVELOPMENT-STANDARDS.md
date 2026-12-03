# 开发决策与规范

> 基线：2026-11-17，HEAD `71311ed`。
> 本文只收录**能从仓库文档、报告、代码或测试确认**的正式决策；个人推测、研究报告建议、未批准设计单独标注，不混入“已确认”。
>
> 状态：
> - **[已确认]** 有明确文档/代码/负责人裁定依据，当前有效。
> - **[有条件]** 已接受，但带限制或未完全闭合。
> - **[建议]** 只出现在研究报告/路线图，未获批准。
> - **[历史]** 曾经有效，已被后续决策取代；保留记录。

---

## 1. 文档与事实优先级

| 优先级 | 来源 | 规则 |
|---|---|---|
| 1 | 当前代码 / 迁移 / 测试实跑 | 功能与质量的最终事实 |
| 2 | `DEVELOPMENT-HANDOFF.md`（仓库根） | 当前交接状态、禁止事项、授权边界 |
| 3 | 本目录当前事实文档 | 本次盘点结论 |
| 4 | `docs/JarvisAI-2.0-Authority-Spec.md` | 架构冻结决策有效；状态标签需对照代码 |
| 5 | `docs/spec/` V1.0 | 历史权威，不再代表当前实现 |
| 6 | 早期草稿、历史报告 | 历史证据，不覆盖当前代码 |

**规则**：文档冲突时，不得用旧文档推翻当前代码；也不得用代码现状擅自推翻 `[冻结]` 架构决策。两者冲突必须登记，交负责人裁定。

---

## 2. 架构决策

| ID | 决策 | 状态 | 依据 / 边界 |
|---|---|---|---|
| A-01 | JME 是唯一权威长期记忆底座 | [已确认] | Authority Spec §0/§1；App 本地 SQLite 不是第二套权威库 |
| A-02 | JKG Minimal：Person/Project/Event 三实体，`WORKS_ON`/`ATTENDS`/`BELONGS_TO`/`KNOWS` 四关系，三张表 | [已确认·规格] | Authority Spec §6；零代码，未实现 |
| A-03 | JPA 首期只开放 L0/L1/L2；L3–L5 不开放 | [已确认·规格] | Authority Spec §7；零代码 |
| A-04 | 权威规格采用 Upgrade，不废弃重建 | [已确认] | Authority Spec 开头；旧文档全部保留 |
| A-05 | `MIGRATIONS` 冻结在 v6，不得新增 v7 | [已确认] | P0-03A 27 条启动安全用例；新增表走独立版本线 |
| A-06 | `p1_gate.py` 必须零应用内 import，且在 `app/` 顶层 | [已确认] | 避免 `models.py` 循环导入 |
| A-07 | SQLite 权威，Qdrant 可重建；向量失败不回滚已提交结论 | [已确认] | JME-4/5；`hybrid_search_service` |
| A-08 | 软删除保留行，不物理删除记忆 | [已确认] | JW-01 / JME 生命周期 |
| A-09 | HTTP 路由层做“能不能调这个接口”的开关门禁；`MemoryRepository.update` 做“这条数据能不能这样改”的数据完整性门禁 | [已确认] | `DEVELOPMENT-HANDOFF.md` §6.1 第 6 条（与旧文档不同） |
| A-10 | `JmeError.code` 是类属性；`detail={"code":...}` 改不了响应顶层 code，必须用异常子类 | [已确认] | JW-00/JW-02 实测 |
| A-11 | 服务端标签 `shared-api-token:...` 含字面 "api-token"，不得写入 `metadata_json`（会被 003-B1 凭据门禁拦下） | [已确认] | JW-02 实测 |
| A-12 | 迁移执行入口永久阻断；拒绝路径零数据库访问 | [已确认] | P0-03 第一阶段；`apply_pending` 等 |
| A-13 | 禁止把 JMR/JKG/JPA 直写 `memory_records` / `memory_candidates` | [已确认] | Authority Spec §12/§14；JMR 代码只读投影 |
| A-14 | 禁止 JKG 引入 Neo4j / 闭包表 / 多跳推理 / 双时间链 | [已确认] | Authority Spec §6 |
| A-15 | 禁止开放 JPA L3–L5 / 自主外部执行 | [已确认] | Authority Spec §7 |
| A-16 | 新表/新列只能追加，不 drop 重建 | [已确认] | 工程红线；JME v6 迁移；独立 schema 只允许 `CREATE ... IF NOT EXISTS` |
| A-17 | JW-01/JW-03 新增表走独立版本线，不进 `MIGRATIONS` | [已确认] | `forget_schema.py` / `modification_schema.py` |

---

## 3. 产品与交互决策

| ID | 决策 | 状态 | 依据 / 边界 |
|---|---|---|---|
| P-01 | 四个 Tab：对话、记忆、成本、设置 | [已确认] | `PROJECT.md`、`app/(tabs)/_layout.tsx` |
| P-02 | Apple 原生风格、深浅色、iPhone 14 Pro 优先 | [已确认] | `PROJECT.md`、`docs/spec/07` |
| P-03 | 本地优先；不做账号、登录、云同步、自有公网服务端 | [已确认] | `PROJECT.md`；JME 是本机服务，不是公网 |
| P-04 | 隐私表述：本地持久化，但模型请求会把必要上下文发给所选服务商 | [已确认] | `PROJECT.md` §1.1 / §6 第 9 条 |
| P-05 | 语音交互、工具调用、自主执行不在 2.0；语音属 3.0 | [已确认] | `PROJECT.md`、JMR 任务拆解 §0.3 / §8 |
| P-06 | 真实模型请求必须有价格；价格未知不按 0 放行 | [已确认] | `budgetGuard.reserve` / `costMath` |
| P-07 | 预算不足不静默放行；20 元测试预算，50/80/90/100 阈值，100% 硬停不可解除 | [已确认] | `budgetGuard.ts`；注意这是当前真实请求预算，非 V1.0 双账本 |
| P-08 | 不自动重试；手动重试 = 新请求、新预留、新流水 | [已确认] | `chatEngine` / `budgetGuard` |
| P-09 | 路由只向低价降级，不自动升价 | [已确认·规格] | 工程红线；**当前没有自动路由实现**，不要写成已实现 |
| P-10 | 聊天记录不无差别写长期记忆；必须候选 + 去重 + 审批 | [已确认] | `PROJECT.md` §6 第 5 条；JME 抽取 |
| P-11 | 记忆 Tab 是只读真实 JME，不再用演示数据 | [已确认] | iOS-REMEDIATION-01 T01 |
| P-12 | 成本 Tab 在真实接口获批前不显示任何金额，明确“未接入” | [已确认] | iOS-REMEDIATION-01 T02 |
| P-13 | 备份默认加密；明文导出必须主动确认 | [已确认·规格] | `PROJECT.md` §6 第 10 条；**App 未实现** |
| P-14 | 主题偏好写入 `app_settings.ui.theme_preference`，重启保留 | [已确认] | iOS-REMEDIATION-01 T03 |
| P-15 | 聊天链路日志只记元数据，不记正文/Key | [已确认] | iOS-REMEDIATION-01 T05；`chatEngine` |
| P-16 | 错误分类与中文提示；失败不伪装成功 | [已确认] | `chatStore` 13 phase；`networkFailure` |
| P-17 | 成本页/流水/备份/恢复是占位页时，不得显示假数据 | [已确认] | iOS-REMEDIATION-01；`budget.tsx` |
| P-18 | 不宣称“所有数据只在本机” | [已确认] | 工程红线 |

---

## 4. 记忆写入与遗忘规则

| ID | 规则 | 状态 | 依据 |
|---|---|---|---|
| M-01 | 抽取永不直接写 `memory_records`；只产生候选 | [已确认] | `extraction/engine.py` 文档 + 代码 |
| M-02 | 只有候选审批可以创建正式记忆；`source_candidate_id` 是审批证明 | [已确认] | `approval_service`；JW-03 |
| M-03 | 自动保存默认关闭；旧“置信度自动批准”路径已移除 | [已确认] | `config.auto_save_enabled=False`；D1 |
| M-04 | 重复判定：归一化相同、互为子串、Jaccard ≥0.82、短文本包含度 ≥0.65（≥4 token） | [已确认] | `core/dedup.py` |
| M-05 | 冲突判定：共享显著 token 且整体相似度 ≤0.80；冲突保留双原件，不自动覆盖 | [已确认] | `core/dedup.py` / 抽取 |
| M-06 | 凭证命中 → BLOCK，只写去标识 `block_events`；PII → HOLD / PENDING_AUTHORIZATION | [已确认] | `sensitive.py` / `security_gate.py` |
| M-07 | PII 双授权未接入前保持 fail-closed，不提供普通放行路径 | [已确认] | Authority Spec U-02；`approval_service` |
| M-08 | 遗忘必须两步：创建申请 → 一次性 token 批准；创建申请不修改记忆 | [已确认] | JW-01；`forget_service` |
| M-09 | `approve()` 是唯一把记忆置为 DELETED 的路径 | [已确认] | JW-01；旧 DELETE/forget 收口 |
| M-10 | 同一记忆最多一个 PENDING 遗忘申请 | [已确认] | 部分唯一索引 `uq_forget_pending_per_memory` |
| M-11 | 已审批记忆 = `source_candidate_id IS NOT NULL` | [已确认] | JW-03 |
| M-12 | 已审批记忆的受保护字段只能通过“申请单 → approve 冻结值”修改 | [已确认] | JW-03 |
| M-13 | PATCH 桥接已删除；旧桥接头一律 403 `patch_bridge_removed` | [已确认] | JW-03-R1 |
| M-14 | 不可变字段：`id` / `created_at` / `source_candidate_id` | [已确认] | `approved_protection.py` |
| M-15 | 内部合法流程用 `internal_write(reason)` 白名单，不伪造申请单 | [已确认] | `INTERNAL_SCOPE_REASONS` |
| M-16 | 遗忘/修改申请 token 只存 SHA-256 摘要；一次性；默认 300s TTL | [已确认] | JW-01/JW-03 |
| M-17 | 向量移除是事务提交后 best-effort；失败不改变 SQLite 权威结论 | [已确认] | JW-01 / JW-02 |
| M-18 | 记忆/候选 UI 只取前 100 条是当前限制，不是规则 | [事实] | `PAGE_SIZE=100`；待分页 |

---

## 5. 权限与安全规则

| ID | 规则 | 状态 | 依据 |
|---|---|---|---|
| S-01 | API Key 只进 SecureStore；不进 SQLite/日志/Git | [已确认] | 工程红线；`apiKeyStore.ts` |
| S-02 | JME Token 只进 SecureStore（App 侧）；JME 侧 `data/.jme_token` | [已确认] | `apiKeyStore.ts` / `config.py` |
| S-03 | 共享 API Token 只证明客户端，不证明自然人 | [已确认] | `security.py`；JW-01/02/03 |
| S-04 | 禁止把客户端 `actor` / `actor_label` / `server_actor` / `required_grants_json` 当身份 | [已确认] | Authority Spec §4；`lifecycle_policy.py` |
| S-05 | 审批审计必须标 `API_TOKEN_SHARED` + `NOT_VERIFIED`；不得伪造 `PASSED` | [已确认] | JW-01/02/03 |
| S-06 | 服务端签名密钥必须独立于客户端 Token | [已确认] | P0-1；`key_material.py` |
| S-07 | 签名 scheme `p1-hmac-sha256-v2`；一次性 grant；TTL 300s | [已确认] | `identity.py` |
| S-08 | P1 治理默认关闭；启用需完整影响评估 | [已确认] | `config.p1_governance_enabled=False`；禁止事项 |
| S-09 | 三层门 + 派生表不在保护范围；进程内隔离不足是已接受限制 | [有条件] | Authority Spec §3/§13；独立进程为生产硬前置 |
| S-10 | `assert_read_only()` 不得当隔离证据 | [已确认] | RK-P1-H；Authority Spec |
| S-11 | 审计字段齐备 ≠ 不可伪造 | [已确认] | Authority Spec §8 |
| S-12 | JME 默认回环绑定；LAN 测试需显式开关 + 防火墙 + stop | [已确认] | `config.py` / 脚本 |
| S-13 | CORS 默认关闭；显式 origins 才开 | [已确认] | `main.py` |
| S-14 | 不宣称人员级身份认证完成；不宣称安全验收通过 | [已确认] | 禁止事项 |
| S-15 | 签名密钥泄露到 Git 历史是真实风险，必须轮换 | [已确认·未完成] | JW03-B03 |
| S-16 | 新环境初始化缺失是真实风险，必须单独裁定 | [已确认·未完成] | 本次审计 A-01 |

---

## 6. Agent 开发规范

### 6.1 交付形态

- **单一整合报告**：用户 2026-11-13 明确要求“合并成一个 md”；即使任务书列多个路径，也只交一份整合报告，把各分区全文收录为 Part/附录。
- 报告要求：关键数字逐字可复现；结论不软化；无法验证项明确标注；无占位符/TODO/省略；附可复现命令。
- 报告红线：不宣称未验证的事；不把测试通过等同于功能正确；不隐瞒失败；模型/版本无法独立核实时如实标注。

### 6.2 工作方式

- 先给结论，再给依据。
- 不写模板词堆砌。
- 数字必须来自实际执行，不能估算。
- 有疑问先问，不要猜着做。
- 任务结束即停止；不自动开始下一阶段。
- 不自行宣布阶段验收通过；需要独立验收 Agent / 负责人裁定。

### 6.3 模型记录

- 必须如实记录实际执行模型名称/版本；不能把指定模型冒充实际模型。
- 无法独立核实版本时标 `NOT_VERIFIED`，不虚构构建号。
- 发生了模型切换要写清。

### 6.4 事实标注

建议使用：

- `[事实]` 代码/结构
- `[实测]` 可复现输出
- `[报告]` 历史报告
- `[推断]` 未端到端验证
- `[计划]` 未授权设计
- `[待核实]` 证据不足

### 6.5 范围纪律

- 不顺手修 B 类问题。
- 不擅自扩大任务范围（JMR、身份、iOS 其他页面、成本、备份）。
- 不修改无关文件；不删除历史报告。
- 遇到重大安全发现：只记录并报告，不擅自扩大任务范围。

---

## 7. 测试与回归规范

| ID | 规则 | 状态 | 依据 |
|---|---|---|---|
| T-01 | 后端全量测试必须走 `pytest -q`；门禁强制全量 | [已确认] | `jme/pytest.ini` / `p0_gate_dist` |
| T-02 | 禁止 `--noconftest`、`-k`、`-m`、`--ignore` 绕开门禁；会 exit 2 | [已确认] | 门禁插件 |
| T-03 | 禁止删除/skip/xfail 既有测试 | [已确认] | 禁止事项 |
| T-04 | 禁止降低断言强度、修改 27/40 下限 | [已确认] | `p0_gate_core.py` 常量 |
| T-05 | 前端 `tsc --noEmit` 必须 0 错误；Jest 全量必须如实记录通过/失败/skip | [已确认] | 命令 |
| T-06 | 测试通过不等于功能正确/安全验收 | [已确认] | 报告红线 |
| T-07 | 3 个 JMR 历史失败必须保留并如实报告；修它们需单独任务 | [已确认] | 当前基线 |
| T-08 | 数据库迁移必须用隔离临时库，不连生产库 | [已确认] | 测试方案 / P0 |
| T-09 | 真机测试必须注明 HEAD；旧 HEAD 的 PASS 不自动适用新 HEAD | [已确认] | iOS 报告 |
| T-10 | 不得用 mock 冒充真实 API 结果；真实 API 测试需负责人批准并受预算约束 | [已确认] | `PROJECT.md` / 测试方案 |

---

## 8. Git 规范

| ID | 规则 | 状态 |
|---|---|---|
| G-01 | 禁止 `git reset --hard`、`git clean`、`git checkout --`、`git stash` 等破坏工作区操作 | [已确认] |
| G-02 | 禁止未经负责人明确要求 commit / push | [已确认] |
| G-03 | 禁止生产部署 / 生产迁移 / 生产治理开关 | [已确认] |
| G-04 | 禁止清理 `jme/data/`（token/db/密钥/Qdrant/模型） | [已确认] |
| G-05 | 保留仓库既有未提交修改 | [已确认] |
| G-06 | 禁止把密钥/DB/Token 加入索引；`.gitignore` 必须覆盖 | [已确认] |
| G-07 | 提交信息格式 `P<n>: <模块> <动作>`（V1.0 规范）；JW 系列使用 `feat(JW-xx): ...` | [已确认·历史] |
| G-08 | 不得改写历史来“解决”泄露；轮换优先，历史清理单独授权 | [已确认] |
| G-09 | 分支 `main`；远端 `origin/main`；本次审计未做任何 Git 写操作 | [事实] |

---

## 9. A/B 类问题处理规范

### 9.1 定义

- **A 类（重大）**：核心功能、数据正确性/完整性、权限安全、数据丢失、关键流程不可用、严重回归。
- **B 类（轻微）**：不影响核心功能的 UI 瑕疵、文案、非关键体验。

### 9.2 规则

1. B 类问题本次不修；等 JarvisAI 2.0 接近完结时统一评估。
2. 唯一例外：B 类转为 A 类（核心功能不可用 / 严重安全漏洞 / 数据丢失 / 审批绕过）。
3. 台账只追加，不删除历史条目；已解决标“已解决”并保留原记录。
4. 不得擅自把“未修复”标成“已解决”；必须有测试/实测证据。
5. 不顺手修；需要明确授权。
6. 当前台账：`SMALL-ISSUES-BACKLOG.md` 18 项（历史 15 + JW-03 新增 3）；本次新增问题见 `KNOWN-ISSUES.md`。

---

## 10. 授权与交付规范

### 10.1 任务边界模板

```text
任务编号：______
授权范围：______（明确允许修改的文件/接口）
明确禁止：______（明确不得触碰的部分）
数据库变更：允许 / 不允许
接口兼容性：必须保持 / 可调整（需说明影响）
交付形式：单一整合报告（默认）
停止条件：______
```

### 10.2 交付要求

- 单一整合报告。
- 关键数字可复现。
- 结论不软化。
- 无法验证项明确标注。
- 无占位符/TODO/省略。
- 附可复现命令清单。
- 不自行宣布验收通过。

### 10.3 停止条件（典型）

- 发现真实密钥/凭据泄露且超出授权。
- 需要数据库迁移/生产操作但未授权。
- 需要修改冻结架构/安全模块但未批准。
- 测试门禁被破坏或无法全量运行。
- 任务范围与授权冲突。

> 本次审计即按“只读盘点 + 文档建设”停止；未进入功能开发。

---

## 11. 文档维护规范

| 变更 | 必须更新 |
|---|---|
| 表结构 / 迁移 | `DATABASE-DESIGN.md`、`API-REFERENCE.md`、相关测试 |
| API / 错误码 | `API-REFERENCE.md`、`AI-MODEL-ARCHITECTURE.md`（如涉及模型） |
| 预算规则 | `AI-MODEL-ARCHITECTURE.md`、`PRODUCT-FEATURE-INVENTORY.md` |
| 记忆规则 | `MEMORY-SYSTEM.md`、`SECURITY-AND-PERMISSIONS.md` |
| UI / 路由 | `IOS-UI-AND-INTERACTION.md`、`PRODUCT-FEATURE-INVENTORY.md` |
| 安全机制 | `SECURITY-AND-PERMISSIONS.md`、`DEVELOPMENT-STANDARDS.md` |
| 任务/阶段 | `DEVELOPMENT-ROADMAP.md`、`CHANGELOG.md`、`DEVELOPMENT-HANDOFF.md` |
| 问题 | `KNOWN-ISSUES.md`、`SMALL-ISSUES-BACKLOG.md` |

规则：

- 不删除历史结论；被取代的标“已被 X 取代”。
- 不把“计划”写成“已实现”。
- 文档中的数字必须能对应命令/报告。
- 权威规格 `[冻结]` 条款不得由开发 Agent 自行修改。

---

## 12. 明确未批准 / 不要当决策的事

以下只出现在研究报告、路线图或讨论中，**没有负责人批准**：

- JMR HTTP `/api/v1/jmr/*`（AP-01）。
- JMR 定时/条件触发、优先级调度（AP-02）。
- JKG 四谓词关系候选（AP-03；且权威规格已改为 `WORKS_ON` 等四关系，旧四谓词作废）。
- 经验提炼扩 `RULES` 五词表（AP-04）。
- 派生表新增 `source_memory_id` 单列/FK（AP-05）。
- 修改 `LifecycleService` / `ApprovalService` 打审核回写（AP-06）。
- 修改 `p1_gate.py` / `projection.py`（AP-07）。
- 扩 CostGovernor 日/月维度、非零默认上限（AP-08）。
- 接入在线 LLM 反思（AP-09）。
- 权威规格状态标注修订（AP-10）。
- RK-01 重裁（AP-11）。
- `memory_candidates` 作为 JMR 落点（AP-12；与冻结条款冲突，JMR 避开）。
- v6 迁移三选一 / 生产治理启用策略（AP-13）。
- `p1_tasks` 默认部署策略（AP-14）。
- 测试计数口径统一（AP-15）。
- CI 固化（AP-16）。
- JMRConfig 新增字段（AP-17）。

另外，以下也是**建议/计划**，不是已确认决策：

- ChatGPT/WorkBuddy 分级审批方案（JME-CHAT-INTEGRATION-01 推荐方案 D）。
- 缓存优化 OPP-01~07。
- 自动模型路由。
- 语音、工具调用、JKG/JPA 的具体实现方案。
- 新环境初始化脚本的具体形式（本次只提出建议）。

---

*本文只记录可核实决策；新决策必须由负责人书面确认后再写入。*
