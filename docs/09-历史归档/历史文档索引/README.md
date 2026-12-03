# JarvisAI 历史文档索引（2026-11-17 文档集的归档）

> ## ⛔ 本目录已归档，不再是接手入口
>
> **唯一有效的交接入口是仓库根 [`DEVELOPMENT-HANDOFF.md`](../../../DEVELOPMENT-HANDOFF.md)**（2026-11-20 版）。
>
> 本目录保存 2026-11-17 那次文档盘点留下的文件与索引，链接**不再维护**。其中提到的
> `PROJECT-OVERVIEW.md`、`SYSTEM-ARCHITECTURE.md` 等文档已移动到
> `docs/00-项目总览/`、`docs/01-架构设计/`、`docs/02-技术规范/`、`docs/03-功能模块/`
> 等分类目录，当前有效版本请用 [`docs/DOCUMENT_INDEX.md`](../../DOCUMENT_INDEX.md) 查。
>
> 保留原因：历史审计报告会引用这些路径，删除会破坏可追溯性。

---

## 1. 先读哪几份

| 顺序 | 文档 | 用途 |
|---|---|---|
| 1 | [`DEVELOPMENT-HANDOFF.md`](./DEVELOPMENT-HANDOFF.md) | 三分钟了解项目是什么、现在能做什么、下一步做什么、绝对不要做什么 |
| 2 | [`PROJECT-OVERVIEW.md`](./PROJECT-OVERVIEW.md) | 产品定位、真实范围、当前阶段、术语 |
| 3 | [`PRODUCT-FEATURE-INVENTORY.md`](./PRODUCT-FEATURE-INVENTORY.md) | 逐项功能状态：可用 / 仅后端 / 部分实现 / 未实现 |
| 4 | [`SYSTEM-ARCHITECTURE.md`](./SYSTEM-ARCHITECTURE.md) | 整体架构、运行时拓扑、数据流、模块调用关系 |
| 5 | [`KNOWN-ISSUES.md`](./KNOWN-ISSUES.md) | A/B 类问题与风险台账 |

其余文档按任务需要查阅：

- [`DATABASE-DESIGN.md`](./DATABASE-DESIGN.md)
- [`API-REFERENCE.md`](./API-REFERENCE.md)
- [`AI-MODEL-ARCHITECTURE.md`](./AI-MODEL-ARCHITECTURE.md)
- [`SECURITY-AND-PERMISSIONS.md`](./SECURITY-AND-PERMISSIONS.md)
- [`DEVELOPMENT-STANDARDS.md`](./DEVELOPMENT-STANDARDS.md)
- [`TESTING-AND-QUALITY.md`](./TESTING-AND-QUALITY.md)
- [`DEVELOPMENT-ROADMAP.md`](./DEVELOPMENT-ROADMAP.md)
- [`CHANGELOG.md`](./CHANGELOG.md)

### 核心模块专项

| 模块 | 文档 | 当前状态 |
|---|---|---|
| JME 权威记忆 | [`MEMORY-SYSTEM.md`](./MEMORY-SYSTEM.md) | 可用；有已知限制 |
| 聊天与会话 | [`CHAT-AND-SESSION.md`](./CHAT-AND-SESSION.md) | 可用；未完整验收 |
| 模型接入与路由 | [`AI-MODEL-ARCHITECTURE.md`](./AI-MODEL-ARCHITECTURE.md) | 真实模型可用；无自动路由/工具 |
| JMR 反思治理 | [`JMR.md`](./JMR.md) | 仅 Python 库；无 HTTP/UI；未验收 |
| JKG / JPA | [`JKG-AND-JPA.md`](./JKG-AND-JPA.md) | 仅设计；零代码 |
| 成本中心 | [`COST-CENTER.md`](./COST-CENTER.md) | 预算可用；成本页未接入；三套账未统一 |
| 语音 | [`VOICE.md`](./VOICE.md) | 未实现；明确属 3.0 |
| iOS 四 Tab | [`IOS-UI-AND-INTERACTION.md`](./IOS-UI-AND-INTERACTION.md) | 四 Tab 可用；成本/备份为占位 |

---

## 2. 文档优先级（发生冲突时）

从高到低：

1. **当前代码与本次实测输出**：代码是功能事实的最终依据；测试输出是质量事实的最终依据。
2. [`DEVELOPMENT-HANDOFF.md`](./DEVELOPMENT-HANDOFF.md)：当前交接状态、禁止事项、下一任务授权边界。
3. 本目录 `PROJECT-OVERVIEW` / `SYSTEM-ARCHITECTURE` / `PRODUCT-FEATURE-INVENTORY` / 各专项文档：本次盘点的当前事实。
4. [`JarvisAI-2.0-Authority-Spec.md`](./JarvisAI-2.0-Authority-Spec.md)：V2.0 架构权威规格。其**架构冻结决策**仍有效；其中部分「未实现」状态标签已被后续 JMR / JW 开发推进，状态以本目录当前文档为准。
5. [`spec/`](./spec/)：V1.0 技术规格（历史权威，2026-11-09）。仅用于理解早期设计与验收基线，**不得当作当前实现说明**。
6. 早期初稿 `ARCHITECTURE.md` / `DATABASE.md` / `API.md` / `BUDGET.md` / `DEVELOPMENT.md`：历史草稿，与当前实现冲突时以当前文档与代码为准。
7. 根目录 `DEVELOPMENT-HANDOFF.md`：2026-11-17 10:40 版，已被本目录同名文档取代；因它处于未提交修改状态，本次**未覆盖**，仅保留作为历史证据。

> 特别说明：`JarvisAI-2.0-Authority-Spec.md` 的 §5 / §14.1 仍把 JMR / JKG / JPA 记为「未实现」。这是 2026-11-12 的规格状态。JMR 核心库此后已落盘（仍无 HTTP 路由、未通过独立验收），JKG / JPA 仍为零实现。本目录按 2026-11-17 代码事实记录，不修改权威规格原文。

---

## 3. 本次盘点的证据口径

每个结论按以下标签区分：

| 标签 | 含义 |
|---|---|
| `[事实]` | 直接来自当前仓库代码、配置、迁移或数据库结构 |
| `[实测]` | 本次或仓库内已有可复现命令的真实输出 |
| `[报告]` | 来自 `deliverables/reports/` 的历史交付报告；可能对应旧 HEAD |
| `[推断]` | 由代码结构推导，未做端到端验证 |
| `[计划]` | 设计、路线图或建议；**未获授权，未开发** |
| `[待核实]` | 仓库证据不足，不能下结论 |

盘点基线：

- 分支 `main`，HEAD `71311ed`（`feat(JW-03-R1): protect approved memories and drop the PATCH bridge`）。
- 工作区在盘点开始时已有 1 项未提交修改：根目录 `DEVELOPMENT-HANDOFF.md`（本次保留，未覆盖）。
- 本次新增了文档与测试证据文件，详见 [`CHANGELOG.md`](./CHANGELOG.md)。
- 后端全量：`998 collected / 995 passed / 3 failed / 0 skipped`。
- 前端 `tsc --noEmit`：退出码 0；Jest 全量：`465 passed / 2 failed / 4 skipped`（失败项单文件重跑 7/7 通过，属负载下时序波动）。
- 未在本次审计中启动 JME 服务、未在 iPhone 上重新做真机测试、未调用真实付费模型。

---

## 4. 历史文档地图

| 位置 | 性质 | 处置 |
|---|---|---|
| `docs/PROJECT.md` | V1.0 产品定位/范围/红线，2026-11-09 | 保留；红线仍有效，范围部分已被当前实现扩展；当前总览见 `PROJECT-OVERVIEW.md` |
| `docs/spec/01`–`12`、`schema/`、`contracts/` | V1.0 技术规格，2026-11-09 | 保留；历史权威，不再代表当前实现 |
| `docs/ARCHITECTURE.md` | 早期初稿（分层、目录、数据流） | 保留；已被 `SYSTEM-ARCHITECTURE.md` 取代 |
| `docs/DATABASE.md` | 早期初稿（9 张表） | 保留；已被 `DATABASE-DESIGN.md` 取代 |
| `docs/API.md` | 早期初稿（Provider 接口） | 保留；已被 `AI-MODEL-ARCHITECTURE.md` / `API-REFERENCE.md` 取代 |
| `docs/BUDGET.md` | 早期初稿（双账本） | 保留；成本现状见 `PRODUCT-FEATURE-INVENTORY.md` 与 `AI-MODEL-ARCHITECTURE.md` |
| `docs/DEVELOPMENT.md` | 环境与构建记录 | 保留；命令以 `DEVELOPMENT-HANDOFF.md` §10 为准 |
| `docs/JarvisAI-2.0-Authority-Spec.md` | V2.0 架构权威规格 | 保留；冻结决策仍有效，状态标签需对照当前代码 |
| `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | JMR 设计（含 AP-01–AP-17） | 保留；设计，不等于已实现或已批准 |
| `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` | JMR 任务拆解 | 保留；任务状态见 `DEVELOPMENT-ROADMAP.md` |
| `deliverables/reports/` | 全部历史交付报告 | 保留；唯一报告形态为单一整合报告 |

---

## 5. 维护规则

1. **先改事实文档，再改规格**：代码变更后，更新本目录对应文档；权威规格的 `[冻结]` 条款不得由开发 Agent 自行修改。
2. **不把计划写成已实现**：新增能力必须有代码位置、测试或实测证据；否则标 `[计划]` / `[未实现]`。
3. **不删除历史结论**：已被取代的结论保留并标注「已被 X 取代」。
4. **问题台账只追加**：A/B 类问题不得因「看起来修了」而删除；必须有测试或实测证据才能标「已解决」。
5. **每份文档注明基线**：HEAD、日期、证据命令。跨 HEAD 的历史证据必须注明来源 HEAD。
6. **报告形态**：本项目长期约定为「一份整合报告」，不要把同一任务拆成多份互不一致的报告。

---

*本次文档建设基线：2026-11-17，HEAD `71311ed`。*
