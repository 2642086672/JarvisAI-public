# JarvisAI 2.0 · P2 JMR 现状审查报告

| 项 | 值 |
|---|---|
| 报告性质 | 任务书第十部分交付物 3：JMR 现状审查报告 |
| 阶段 | P2 · JMR 架构审查与开发规划（**只读规划任务**） |
| 工作目录 | `D:\JarvisAI` |
| 执行时间 | 2026-11-13 GMT+8 |
| 工作区基线 | `main` / HEAD `bd3361b987d9865f853fc61dfc10a0819d757499`（引自 `JARVISAI_MASTER_STATUS.md:188`，本轮未做 Git 写操作、未重新核对 HEAD） |
| 审查方式 | 四组并行全仓只读审查（Read / Glob / Grep）+ 主 Agent 一手抽验；**未修改任何业务代码、数据库、权威规格、测试、门禁或配置** |
| 测试执行 | **本轮未运行任何测试**（含 pytest / jest / 门禁 / 迁移 / 服务启动）。详见 §1.3、§12 |
| 证据口径 | 所有「已实现」结论只认当前工作树源码；历史报告中的完成声明一律只作「声称」对照，不作实现依据 |

---

## 0. 一句话结论与三条必须先纠正的事实

**结论**：JME 后端是真实落地的 FastAPI + SQLAlchemy + SQLite/FTS5 + 本地 Qdrant 记忆服务；P1 统一治理基座代码完整但**默认关闭**；**JMR 核心 Python 库与测试已真实落盘，不是零实现**；JKG、JPA、JMR HTTP 路由、调度装配、iOS 客户端集成、JMR 独立验收结论**均未落地**。

三条与任务书假设不一致、且已由一手源码核验的事实：

| # | 任务书 / 权威规格中的表述 | 本轮源码事实 | 一手证据 |
|---|---|---|---|
| F-1 | `docs/JarvisAI-2.0-Authority-Spec.md:95`「JMR 模块本体与调度本轮未实现」；`:218` U-03「代码未实现」 | `jme/app/jmr/` 下 **8 个 Python 文件全部存在且有完整实现**（`config / errors / records / detectors / provenance / store / service / __init__`），`jme/tests/` 下 **3 个 `test_jmr_*.py` 真实存在**（隔离库动态集成，非 mock 空壳）；另有一份 627 行 v1.2 契约冻结版设计文档与三轮隔离库实算记录 | `Glob jme/app/jmr/*` 返回 8 文件；`Glob jme/tests/test_jmr*` 返回 3 文件；`jme/app/jmr/service.py:75-110`、`jme/app/jmr/__init__.py:48-55`、`jme/tests/test_jmr_service.py:1-40` 主 Agent 一手 Read |
| F-2 | 任务书第二节「JMR 是记忆反思与整理模块」按待开发模块描述 | JMR 已有 `JMRService.run()` 三阶段编排、四类 `PENDING` 建议（MERGE / CONFLICT / STATUS_CHANGE / SUMMARY）、幂等 / 暂停 / 取消 / 恢复 / 成本阻断 / 审计补偿；`service.py:1-11` 自述「JMR never writes `memory_records` / `memory_candidates`」 | `jme/app/jmr/service.py:1-11, 75-110`；`jme/app/jmr/store.py:1-12`；`jme/app/jmr/provenance.py` 的 `RULES` 经 `jme/app/jmr/__init__.py:36-42` 导出 |
| F-3 | 任务书第七节要求设计「JMR 与 iOS 客户端真实接口集成」 | 后端 `jme/app/main.py:14-24` 只导入并挂载 **9 个 router**（health / governance / system / embedding / hybrid / extraction / lifecycle / memories / sources），**无 `jmr_router`**；`container.py` 无 `jmr_service` 装配；客户端 `src/` 与 `app/` 对 `JMR/JKG/JPA/reflection` **零匹配** | `jme/app/main.py:14-24, 85-143` 主 Agent 一手 Read；`Grep "jmr\|JMR" jme/app/*.py` 结果不含 `main.py` / `container.py`；客户端结论见 §7.4 |

**因此，P2 的真实剩余工作不是「从零实现 JMR」，而是：对已实现核心库做独立验收与基线固化 → 补 HTTP/调度/审核衔接 → 补来源追溯、经验提炼、关系候选等缺失能力 → iOS 真实接口集成设计 → 全量回归与负责人裁定。** 该判断是后续架构设计与任务拆解的前提。

---

## 1. 审查范围与执行方式

### 1.1 四组并行只读审查

| 组 | 覆盖范围 | 主要产出 |
|---|---|---|
| A | `jme/app/database/`、`services/`、`repositories/`、`core/`、`jmr/`、`services/reflection/`、`config.py`、`container.py`、`main.py` | JME 数据底座、检索、抽取、生命周期、Provider/Model 抽象、全量数据表清单、JMR 可复用能力与缺口 |
| B | `jme/app/governance/`、`p1_gate.py`、`services/approval_service.py`、`p0_gate_dist/`、`scripts/run_tests.py`、`tests/conftest.py` | `authorized_operation`、写入网关、三层门、审批、审计、成本、TaskRegistry、投影、测试门禁的逐行证据 |
| C | `jme/app/api/routes/`、`src/`、`app/`、`tests/`、`jest.config.js`、`package.json`、`app.json` | JKG / JPA / JMR 落地状态、完整 HTTP 路由表、客户端调用对应、测试体系、Expo Go 兼容性 |
| D | `docs/`、`deliverables/reports/`（权威规格、P1 两份报告、风险登记、P2 已有设计、5 份历史研究/路线图、V1.0 旧规格） | 冻结条款清单、P1 未关闭风险、既有 JMR 设计决策、规格冲突清单 |

### 1.2 主 Agent 一手抽验（不依赖子代理转述）

| 文件 | 抽验内容 | 结论 |
|---|---|---|
| `JARVISAI_MASTER_STATUS.md`（全文 237 行） | §8 项目负责人裁定、§8.2 完整风险登记、§8.6 下一阶段纪律 | P1 = **CONDITIONAL PASS**（方案 A），P2 JMR 已放行；RK-01、投影隔离等 10 条既有风险一条未删、未弱化；JMR 未通过独立验收前不得进入 JKG |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（全文 627 行） | v1.2 契约冻结版全部 21 章 | 已有 D-1~D-13 决策、§5 冻结 API 契约、§12 十四条验收标准、§16 十一项待裁定、§19 独立设计审查 CONDITIONAL PASS、§21 三轮隔离库实算修正；**保留，不覆盖** |
| `docs/JarvisAI-2.0-Authority-Spec.md`（全文 235 行） | §0 四项冻结基线、§5 JMR、§6 JKG Minimal、§7 JPA、§11 迁移、§12 数据流、§14 十条禁止 | 冻结条款逐条抄录见 §2.2；§5 与 §14.1 U-03 的「未实现」标注**已与源码不同步**（F-1） |
| `jme/app/main.py`（全文 160 行） | router 导入与 `include_router` 全部调用 | 无 `jmr_router`；`lifespan` 只有 `yield` + `close`，**无任何定时 / 后台调度** |
| `jme/app/jmr/service.py:1-125`、`store.py:1-45`、`detectors.py:350-380`、`__init__.py` 全文 | 实现真实性、写表范围、JKG 关系候选状态 | 非 stub；只写三张派生表；`group_related()` 明确「NOT a JKG implementation: no four predicates, no graph tables」 |
| `jme/tests/test_jmr_service.py:1-55` | 测试真实性 | 真实隔离 SQLite + `install_p1_schema` + `ReadOnlyProjection.content_digest()`，显式 14 条验收标准对齐 |

### 1.3 明确未执行的操作（不做，也不声称做过）

| 操作 | 状态 | 下一阶段可复现命令 |
|---|---|---|
| 全量 pytest / 门禁对账 | **未执行** | `cd D:\JarvisAI\jme && .venv/Scripts/python.exe scripts/run_tests.py`；预期 `≥456 passed / 0 failed / 0 skipped / EXIT=0`，conftest 门禁 `27/27 + 40/40`、插件门禁 `456/456/456` |
| Jest 前端测试 | **未执行** | `cd D:\JarvisAI && npm test -- --runInBand` |
| 数据库迁移 / `install_p1_schema` / 生产库连接 | **未执行**（严格禁止事项 3、10） | 本阶段无；隔离库验收见任务拆解 JMR-01 |
| 启动生产服务 / 调用生产 API / 读取生产凭证 | **未执行** | 本阶段无 |
| Git 写操作（add / commit / checkout / reset） | **未执行** | 本阶段无 |
| iOS 构建 / 真机测试 | **未执行**（Windows 无 Xcode / 无 `ios/` 工程） | 不具备前置条件，见 §7.5 |

> 历史口径 `456 passed, 1 warning in 135.50s / 138.25s` 来自 `JARVISAI_MASTER_STATUS.md:189` 与 `JarvisAI-2.0-P1-Third-Round-Independent-Review.md`，**属历史证据，本轮未复跑，不作为本轮实测结果**。

---

## 2. 权威基线与 P1 准入状态（只读引用，未改动）

### 2.1 阶段结论

| 项 | 结论 | 出处 |
|---|---|---|
| P1 正式裁定 | **方案 A：CONDITIONAL PASS**，有条件放行 P2 JMR；**不得标记为正式 PASS**；不得宣称单进程架构实现任意派生模块强制只读隔离 | `JARVISAI_MASTER_STATUS.md:186`、`JarvisAI-2.0-P1-Security-Closure-Report.md §13.1` |
| 第三轮独立复核 | **CONDITIONAL PASS**；无超出裁定范围的可利用 P0；限制条件**不影响 JMR 核心业务闭环** | `JARVISAI_MASTER_STATUS.md:187`、`JarvisAI-2.0-P1-Third-Round-Independent-Review.md §3` |
| P2 准入 | ✅ 放行，但「须先完成设计审查、每个核心功能先定验收标准再实现」 | `JARVISAI_MASTER_STATUS.md:192` |
| 生产部署硬前置 | 独立只读查询进程 + IPC 授权 + OS 只读句柄 + 异常处理 + 逃逸测试 + 独立复核 + 负责人验收 | `JARVISAI_MASTER_STATUS.md:200` |
| 阶段终态纪律 | JMR 未通过独立验收前**不得进入 JKG**；P2 完成后提交项目负责人与 ChatGPT 共同审查，**不自行宣布阶段验收** | `JARVISAI_MASTER_STATUS.md:236` |

### 2.2 冻结条款清单（逐条抄录，本轮零改动）

来源 `docs/JarvisAI-2.0-Authority-Spec.md`：

| ID | 位置 | 内容摘要 |
|---|---|---|
| F-0a | §0:20 | JME 唯一记忆权威底座；App 不得建第二套权威记忆数据库 |
| F-0b | §0:21 | JKG Minimal：Person / Project / Event 三实体、四关系、三张表；不引入 Neo4j / 闭包表 / 时序图数据库 |
| F-0c | §0:22 | JPA 首期只开放 L0 / L1 / L2；**L3–L5 不开放** |
| F-0d | §0:23 | 权威规格 Upgrade，不废弃重建 |
| F-0 附 | §0:25 | 旧四谓词 `WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM` 作废 |
| F-1 | §1:39-44 | `memory_records` 唯一持久化；App `expo-sqlite` 只作缓存；JMR/JKG/JPA 一律派生、只读投影、无原始记忆写权限 |
| F-2 | §2:56 | 反思 / 图谱 / 主动任务结果不得自动覆盖 `memory_records.content`；变更须用户审批 + 一次新的签名授权写入 |
| F-6 | §6:97-118 | JKG 三表 `jkg_nodes` / `jkg_edges` / `jkg_edge_sources`；四关系 `WORKS_ON`(Person→Project) / `ATTENDS`(Person→Event) / `BELONGS_TO`(Event→Project) / `KNOWS`(Person→Person，`subject_id != object_id`)；每条边至少一行来源；遍历深度上限 1 |
| F-7 | §7:120-129 | JPA L0 被动响应 / L1 主动分析 / L2 建议卡片进现有审批；L3–L5 禁止 |
| F-11 | §11:155-165 | MIGRATIONS 保持 v1..v6，不新增 v7；四入口继续抛 `MigrationBlocked`；禁止 `DROP TABLE` 回滚 / 重建库 / 删改历史记忆行；P1 表独立版本线 |
| F-14 #1 | §14:201 | 禁止建立第二套权威记忆数据库 |
| **F-14 #2** | **§14:202** | **禁止 JMR/JKG/JPA 直接 INSERT / UPDATE / DELETE `memory_records` 或 `memory_candidates`** |
| F-14 #3 | §14:203 | 禁止把 `actor` / `actor_label` / `SERVER_ACTOR` / `required_grants_json` / 任何客户端字符串当作可信身份 |
| F-14 #4 | §14:204 | 禁止未经密码学验证的授权进入高权限执行流程 |
| F-14 #5 | §14:205 | 禁止绕过 P1 统一写入治理的任何写入口 |
| F-14 #6 | §14:206 | 禁止 JKG 引入图数据库 / 闭包表 / 多跳推理 / 双时间链 |
| F-14 #7 | §14:207 | 禁止开放 JPA L3–L5、禁止自主执行外部操作 |
| F-14 #8 | §14:208 | 禁止 `DROP TABLE` 回滚 / 物理删除历史记忆 / 擅自重建数据库 |
| F-14 #9 | §14:209 | 禁止把研究报告架构建议写成已实现功能；禁止把普通测试通过等同于安全验收通过 |
| **F-14 #10** | **§14:210** | **禁止宣称 RK-01（`--noconftest` 门禁全绕过）已修复；保留独立状态与复验证据** |

### 2.3 本轮新增 P0 判定

**未发现新的、超出既有登记范围的可利用 P0**，故按任务书第九节第 13 条**不触发「立即停止」**。理由：

1. 第三轮独立复核已裁定「无超出裁定范围的可利用 P0」；本轮四组审查发现的缺陷均落在已登记的 CONDITIONAL 限制 / P1 / P2 范围内（见 §11）。
2. 审查中「`GovernedMemoryGateway` 是唯一写入门面」不成立（见 §6.2），但两条链路**都进入 `authorized_write` 上下文、三层门均生效**，属**规格表述与实现不一致**，不是新的未授权写绕过；按 F-14 #9 登记为待裁定规格问题，不擅自判定为 P0、不擅自改规格。
3. RK-01 在 F-14 #10 冻结条款与 P0-03A 验收口径中仍为「未修复 / 最终验收不通过」，而运行时门禁已由 `p0_gate_dist` pytest11 分发包闭合（`JARVISAI_MASTER_STATUS.md:136,191`）。这一**口径冲突的裁定权归项目负责人**，本轮既不关闭也不重裁。

---

## 3. 逐模块现状矩阵（五分类 + 证据）

标注口径：**已实现** / **部分实现** / **未实现** / **实现存在缺陷** / **需要进一步确认**。

| # | 任务书要求的检查项 | 状态 | 关键证据（当前工作树源码行号） |
|---|---|---|---|
| 1 | 最新权威规格 | 已实现（文档）；**实现存在缺陷**（与源码不同步） | `docs/JarvisAI-2.0-Authority-Spec.md:89-95, 218` 仍标 JMR「未实现」，被 F-1 证伪；`:181` 数据流图仍标 `ApprovalService` 与 `:92` 修订后职责不一致 |
| 2 | P1 安全收口报告 | 已实现（文档） | `deliverables/reports/JarvisAI-2.0-P1-Security-Closure-Report.md`（336 行），§13 正式裁定 |
| 3 | P1 第三轮独立复核报告 | 已实现（文档） | `deliverables/reports/JarvisAI-2.0-P1-Third-Round-Independent-Review.md`（297 行），§3 CONDITIONAL PASS、§5 P1/P2 登记 |
| 4 | P1 风险登记及遗留事项 | 已实现（文档） | `P0-03A-Remediation-Risk-Register.md`（RK-01~RK-24）、`P0-03A-Remediation-Consolidated-Report.md` §8.1；`JARVISAI_MASTER_STATUS.md §8.2`（10 条 + 新增 4 条） |
| 5 | JME 全部核心模块 | 已实现 | `database/migrations.py:50-493`（v1..v6）、`models.py:84-282`、`services/memory_service.py:64-497`、`repositories/memory_repository.py:14-272`、`services/lifecycle_service.py:70-1154` |
| 6 | MemoryService | 已实现；部分能力受治理开关影响 | `memory_service.py:146, 250, 356` 三处写均包 `authorized_operation`；`VALID_STATUS_TRANSITIONS` `:32-38`；软删除 `status=DELETED` |
| 7 | ExtractionEngine | **部分实现** | `services/extraction/engine.py:114-651` 抽取链路完整；**仅 HTTP 显式触发** `POST /api/v1/memories/extract`（`api/routes/extraction.py:39`）；`config.py:92` `auto_save_enabled=False`、`main.py:58-62` lifespan 无调度、`engine.py:122-123` 注释「AUTO_SAVE 路径已移除」 |
| 8 | ApprovalService | **部分实现** | `services/approval_service.py:72, 95-144, 284-400` 事务/状态机/`recover_unknown` 完整；**SENSITIVE_PII 双授权未接通**（`:218-222` 直接抛 `PiiAuthorizationRequiredError`）、**`AUTH_PASSED` 从未写出**（`core/security_gate.py:40`、`repositories/security_event_repository.py:244-248`、`_confirm:426-432` 写死 `AUTH_NOT_VERIFIED`）。当前为 fail-closed 拒绝，非绕过 |
| 9 | Governance 及写入网关 | **实现存在缺陷**（「唯一门面」表述不成立）+ **存在但默认关闭** | `governance/write_governor.py:223` `GovernedMemoryGateway`；生产唯一调用点 `api/routes/governance.py:82`；`governance/integration.py:76-148` `authorized_operation`；`config.py:109` `p1_governance_enabled=False`；`container.py:126-127` 默认返回 `None`；`main.py:55-56` 启用时启动即激活 |
| 10 | Audit 与 Cost Governance | 已实现；**实现存在缺陷** | `governance/audit_bus.py:38-156`（`record()` 可任意传 `principal_id/status/trigger`，无签名绑定）；`governance/cost_governor.py:105-231`（read-modify-write **非原子**；只有单任务/批次/每分钟/30 天滚动，**无独立日/月维度**；`governance/config.py:49-53` 上限默认全 0 = 不限） |
| 11 | TaskRegistry、调度、暂停/恢复/取消/熔断 | **部分实现** | `governance/task_registry.py:59-323`：`create/start/succeed/fail/transition/pause/resume/cancel/recover` + 幂等已实现；**无超时、无自动重试、无任务级熔断、无优先级、无定时/条件触发**；`task_registry.py:27-31` 不引用治理组件，与 `AuditBus`/`CostGovernor`/grant **链路未打通**（`api/routes/governance.py:125-197` 手工补审计） |
| 12 | JKG 现有实现及规格 | **未实现**（纯规格） | `docs/JarvisAI-2.0-Authority-Spec.md:97-118` 定义三表四关系；全仓 Grep `jkg_nodes\|jkg_edges\|jkg_edge_sources` 在 `jme/` 零命中；`jme/app/jmr/detectors.py:360-378` `group_related()` 只做共享主体分组并自注「NOT a JKG implementation」；`governance/projection.py:43` 仅有 `ALLOWED_MODULES = ("JMR","JKG","JPA")` 字符串常量 |
| 13 | JPA 现有实现及权限边界 | **未实现**（纯规格） | `docs/JarvisAI-2.0-Authority-Spec.md:120-129`、`:207` 冻结禁止 L3–L5；`jme/app/` 无 `jpa/` 目录、无建议卡片表/路由；`projection.py:247-248 for_module()` **只校验模块名，无任何 L0/L1/L2 级别参数或运行时校验** |
| 14 | 现有 API 路由及客户端调用方式 | 已实现（JME）+ **未实现**（JMR/JKG/JPA） | `main.py:85-143` 共 9 组 router；完整路由表见 §7.3（约 60 条端点）；`src/services/jme/jmeClient.ts` 12 个方法全部对齐 JME；对 `JMR/JKG/JPA/reflection/api/v1/p1` 零匹配 |
| 15 | 当前测试体系与测试门禁 | 已实现；**需要进一步确认**（安装态 / 数字口径） | `jme/tests/conftest.py:80,116`（27 / 40 常量）、`p0_gate_core.py:24-25`、`p0_gate_plugin.py`、`p0_gate_dist/pyproject.toml:11-12`、`pytest.ini:12 required_plugins=jme-p0-gate`、`scripts/run_tests.py:27-28`；根 `jest.config.js`、`package.json:11`；**无 `.github/workflows` 或其它 CI 配置**；源码内**无 403/451/456/67 常量**（67 = 27+40 运行时合计，403/451/456 仅见于历史报告）；`p0_gate_dist` 是否已 `pip install -e` 无静态证据 |
| 16 | 项目内已有 P2 设计文档和历史报告 | 已实现（文档）；**实现存在缺陷**（内部冲突） | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（627 行 v1.2 契约冻结版）+ `_research/Research-B-Reflection.md` 等 5 份 + `JarvisAI-2.0-Implementation-Roadmap.md`、`JarvisAI-2.0-Technology-Selection.md`、`JarvisAI-2.0-Three-Modules-Architecture.md`；冲突清单见 §10 |

---

## 4. JME 已具备能力详表

### 4.1 数据底座

| 能力 | 状态 | 证据 |
|---|---|---|
| SQLite 主表 `memory_records`（**20 列**） | 已实现 | `migrations.py:73-88` + v2/v4/v5/v6 ALTER；字段含 `id / memory_type / content / summary / importance / confidence / status / source_id / created_at / updated_at / accessed_at / expires_at / metadata_json / search_text / vector_status / vector_updated_at / forgotten_at / forget_reason / merged_into / source_candidate_id` |
| FTS5 双虚表 + 6 触发器 | 已实现 | `migrations.py:109-135`（`memory_records_fts`）、`:151-177`（`memory_records_fts_zh`，`unicode61 remove_diacritics 2`）；`database/search_index.py:14-56` |
| 迁移 v1..v6 | 已实现但**运行期硬阻断** | `migrations.py:50-493` 定义；`:731-772` 四入口全 `raise MigrationBlocked`；`init_db.py:7-24` `sys.exit(2)`；唯一显式写入通道 `jme/scripts/upgrade_to_v6.py:241-320` |
| 全量数据表 | 22 普通表 + 2 FTS5 虚表 | 20 张 v1..v6 + `p1_tasks` / `p1_task_events`（`governance/schema.py:42-63`，独立版本线 `p1.schema_version`，**不在 MIGRATIONS 内**）；其中 `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions` 为 v6 **预留表**，`jme/app/` 内无业务读写 |
| 无任何 reflection / suggestion / cost / `jmr_runs` 独立表 | **已核实（零）** | 全仓 Grep `CREATE TABLE` 仅 `migrations.py` 与 `governance/schema.py` 两处；派生建议复用 `memory_summaries` / `memory_corrections` / `memory_merges` |

> **澄清**：JME 后端**没有名为 `memories` 的表**。`memories` 只是 Qdrant collection 名（`config.py:97`）、JSON 导出字段名、路由 tag；`docs/spec/schema/v1_init.sql:248-289` 与 `src/services/database/migrations/v001Init.ts:250-290` 中的 `memories` 表属 **V1.0 客户端草案**，不是运行时 schema。

### 4.2 检索与抽取

| 能力 | 状态 | 证据 |
|---|---|---|
| 本地 Qdrant 向量库 | 已实现（真接入，非 stub） | `services/vector_store.py:59-306`（`QdrantClient(path=...)` / `:memory:`）；`requirements.txt:7` `qdrant-client>=1.20` |
| Embedding provider | 已实现；降级需区分 | `services/embedding.py:35-305`：`FastembedEmbeddingProvider`（默认 `BAAI/bge-small-zh-v1.5`）/ `DeterministicEmbeddingProvider` / `DisabledEmbeddingProvider`；初始化失败降级 deterministic（伪语义向量），须按 `is_available` / `model_name` 区分 |
| 混合检索（FTS5 + 向量 RRF） | 已实现 | `services/hybrid_search_service.py:37-400`；`w_fts/(k+rank) + w_vec/(k+rank)`（`:158-164`）；`degraded_to_fts` / `rebuild_index` / `check_consistency` / `reconcile_vector_state` |
| 自动抽取 | **部分实现**（见 §3 #7） | `services/extraction/engine.py:114-651` + `extraction/local.py:19-253` 真实规则分类器；抽取**永不直接写 `memory_records`**，正式记忆须 `ApprovalService.review` |
| LLM Provider / Model 抽象 | **部分实现** | `services/llm/base.py:14-49`（`LLMResult` 含 `input_tokens/output_tokens`）、`openai_compatible.py:16-102`（token 取响应 `usage`）、`factory.py:15-30`、`budget.py:23-111`（`BudgetGuard` 30 天滚动，键 `llm.spent_cny` / `llm.period_start`）；**LLM 侧无 `providers` / `models` / `model_prices` / `api_usage_logs` 表或元数据类**（仅 embedding 侧有 `EmbeddingModelInfo`） |

### 4.3 生命周期与审批

| 能力 | 状态 | 证据 |
|---|---|---|
| 去重 / 冲突基础算法 | 已实现 | `core/dedup.py:16-131`：`normalize` / `token_set` / `similarity`(Jaccard) / `is_duplicate`(0.82 / 0.65) / `is_conflict` / `find_matches` |
| 生命周期（总结 / 纠正 / 合并 / 归档 / 遗忘 / 过期复核） | 已实现 | `services/lifecycle_service.py:70-1154` + `repositories/lifecycle_repository.py:40-418`；`review_summary`(`:320-338`) / `resolve_correction` / `confirm_merge`(`:645-713`) / `forget`(`:1056-1154`，`confirm=true` 硬校验、上限 500、禁止全量清空) |
| 审批事务与崩溃恢复 | 已实现 | `services/approval_service.py:95-182, 284-432`；`APPROVABLE_STATUSES` `:49`；`recover_unknown` `:146-182`；条件 UPDATE 带 `decision_version` + `content_fingerprint` 防 TOCTOU |
| 凭证 / PII 内容扫描 | 已实现（**只扫凭证，不扫 PII**） | `core/security_gate.py:198-224 assert_writable`、`core/sensitive.py`；见 §11 风险登记 |

---

## 5. JMR 真实状态（本轮核心发现）

### 5.1 已落盘文件（Glob 一手核实）

```
jme/app/jmr/__init__.py     公共 API / build_jmr_service()（:48-55）
jme/app/jmr/config.py       JMRConfig（10 字段，JME_JMR_* 外置）
jme/app/jmr/errors.py       JMRError / JMRTaskPaused / JMRTaskCancelled / JMRProvenanceError / JMRUnsafeTextError
jme/app/jmr/records.py      SourceRecord（14 字段适配层）+ digest_of_records
jme/app/jmr/detectors.py    纯函数检测：去重 / 冲突 / 状态变化 / 关联分组 / 总结草稿
jme/app/jmr/provenance.py   RULES / deterministic_id / validate_sources / build_metadata
jme/app/jmr/store.py        DerivedStore：只写三张派生表，VOID 复活 / 逻辑作废
jme/app/jmr/service.py      JMRService.run()：三阶段 READ/DETECT/WRITE + 任务/成本/审计/恢复编排

jme/tests/test_jmr_detectors.py   纯函数单测
jme/tests/test_jmr_service.py     隔离库动态集成（14 条验收标准主体）
jme/tests/test_jmr_security.py    安全反例
```

### 5.2 已实现（源码事实）

| 能力 | 状态 | 证据 |
|---|---|---|
| 只读投影读记忆，不写权威表 | 已实现 | `service.py:1-11, 94-110`（`ReadOnlyProjection(manager).for_module("JMR")`）；`store.py:1-12` 只 import `MemorySummary / MemoryCorrection / MemoryMerge` 三个 ORM |
| 去重（MERGE 建议） | 已实现 | `detectors.py` `find_duplicate_clusters`；规范化相等 / 子串+长度比 / 显著 token Jaccard；不用含 CJK 单字的 `dedup.similarity` |
| 冲突检测（CONFLICT 建议） | 已实现 | `detectors.py` `find_conflict_pairs`；`_MIN_SUBJECT_SIMILARITY = 0.20` 下限；`exclude_pairs` 排除已合并/状态对 |
| 状态更新建议（STATUS_CHANGE） | 已实现 | `detectors.py` `find_status_changes`；`STATUS_TOKENS` 原文子串匹配；按 `created_at` 升序相邻比较；before/after 快照 |
| 跨记忆总结（SUMMARY） | 已实现 | `detectors.py` `build_summary_draft` 复用 `services/reflection/local.build_summary`；`group_related` 产出 `related_memory_ids` / `related_groups` 写入 SUMMARY 行 metadata |
| 优先级链互斥 | 已实现 | `service.py` 调用顺序 `MERGE > STATUS_CHANGE > CONFLICT`（历史设计 v1.2 D-11）；`cluster_pairs` / `status_pairs` 排除 |
| 来源追溯 | **部分实现** | `provenance.py` `validate_sources()` 校验 id 在投影内、`lineage.authority=="JME"` / `table=="memory_records"` / `memory_id==row.id`；`deterministic_id="jmr-<rule>-<sha256[:16]>"`；**但追溯是 `metadata_json` 上的运行时 JSON 约定，三表无 `source_memory_id` 单列、无 FK** |
| 幂等 / 暂停 / 恢复 / 取消 / 失败恢复 / 逻辑作废重建 | 已实现 | `store.py` `upsert_*` 三态（新建 True / VOID 复活 True / 非 VOID 跳过 False）；`service.py` 复用 `TaskRegistry`；`void_and_rebuild()` 不 DELETE |
| 成本 / 审计补偿 | 已实现 | `service.py:51-54` 固定 `SERVICE_SUBJECT="svc:jmr"` / `TRIGGER="JMR"` / `TASK_TYPE="JMR_REFLECTION"`；`AuditBus.record` + `CostGovernor.enforce/record` 在编排层显式补偿 |
| 参数外置 | 已实现 | `config.py` `JMRConfig.from_env()` 读 `JME_JMR_*`；默认值 `page_size=100 / max_memories=200 / duplicate_threshold=0.82 / conflict_max_similarity=0.80 / subsumption_threshold=0.65 / status_min_group=2 / algorithm_version="jmr-v1" / expected_cost_cny=0.0 / expected_tokens=0 / model_calls_per_stage=1`（历史设计 §20.1 冻结值） |
| 离线确定性（不联网、不新增依赖） | 已实现 | `service.py:26` 只 import `services.reflection.local`；未调用任何 LLM provider |

### 5.3 未实现 / 部分实现（P2 真实缺口）

| 缺口 | 状态 | 证据 |
|---|---|---|
| JMR HTTP 路由 | **未实现** | `main.py:14-24` 导入 9 router 无 jmr；`api/routes/__init__.py` 无 `jmr_router`；全仓无 `/api/v1/jmr/*` |
| `Container` 装配 | **未实现** | `container.py` 无 `jmr_service` 属性；JMR 只能经 `build_jmr_service(manager=...)` 进程内 Python 调用 |
| 手动 / 定时 / 条件 / 批量触发与调度器 | **未实现** | `main.py:58-62` lifespan 为空（仅 `yield` + close）；无 cron / APScheduler / startup 触发；`TaskRegistry` 无超时、自动重试、优先级、熔断 |
| 审核结果与 JMR 派生行状态回写闭环 | **未实现** | 派生行恒 `PENDING`；JMR 不调用任何 review/resolve/confirm（设计 D-9）；现有 `/summaries/{id}/review` 等由 `LifecycleService` 承接，但**无来源二次校验、无审核状态回写 JMR 结果、无 `rule` 感知** |
| 经验提炼（区分原始事实 / 推导结论 / 模型推测） | **未实现** | `RULES = ("MERGE","CONFLICT","STATUS_CHANGE","SUMMARY")`（`__init__.py:36-42` 导出）；无 EXPERIENCE / `claim_type` / `scope` / 置信度适用范围字段 |
| JKG 四谓词关系候选 | **未实现**（有分组输入） | `detectors.py:360-378` `group_related()` 只做共享主体分组，自注「NOT a JKG implementation: no four predicates, no graph tables」 |
| 结果过期 / TTL / 并发冲突处理 | **未实现** | 派生表无 `expires_at` / `generation` 单列；无过期扫描；并发只靠 `deterministic_id` + `TaskRegistry` 幂等，无显式冲突检测 |
| 敏感记忆处理 / PII / 提示词注入防护 / 日志脱敏 / 审核权限分级 | **部分实现** | `assert_writable` 只扫凭证、不扫 PII；离线策略天然无模型输入泄露，但派生文本落库、日志未做 JMR 专项脱敏；审核端点仅 `X-API-Token` 单因子 |
| iOS 客户端集成 | **未实现** | `src/` / `app/` 对 `JMR\|JKG\|JPA\|reflection\|api/v1/p1` 零匹配；`app/jme.tsx` 只有「候选审批」「记忆列表」两个 Tab |
| 独立验收 Agent 复核结论 | **未实现 / 未见回传** | 历史设计 §18 第 6 步、§19 只有「独立**设计**审查」CONDITIONAL PASS；`JARVISAI_MASTER_STATUS.md:236` 要求「JMR 未通过独立验收前不得进入 JKG」；项目内未见独立**验收**报告 |
| 生产治理开关启用 | **未实现（按裁定保持关闭）** | `config.py:109` `p1_governance_enabled=False`；`JARVISAI_MASTER_STATUS.md:193` 明确「生产治理开关未启用、不得擅自提前启动」 |

### 5.4 与权威规格的同步缺口（登记，不擅改）

| 位置 | 现状表述 | 源码事实 | 处置 |
|---|---|---|---|
| `Authority-Spec.md:89-95` §5 | `[规格·未实现]` / 「JMR 模块本体与调度本轮未实现」 | 模块本体已实现；调度仍未实现 | 记录为「规格状态标注过时」，**提交负责人裁定后**修订，本轮不改 |
| `Authority-Spec.md:218` U-03 | 「JMR / JKG / JPA 模块本体…代码未实现」 | JMR 已实现，JKG/JPA 未实现 | 同上 |
| `Authority-Spec.md:91` / `:195` | 把 `memory_candidates` 列为 JMR / 派生建议落点 | F-14 #2 `[冻结]` 禁止写该表；P2 设计 D-3 已保守「完全避开」 | 历史设计 §16 裁定项 1 已登记，本轮不改 |
| `Authority-Spec.md:181` §12 数据流图 | 标「现有审批体系（ApprovalService）」 | `:92` 已修订为 `ApprovalService`(candidates) + `LifecycleService`(summaries/corrections/merges) | 历史设计 §16 裁定项 9 已登记 |
| `Authority-Spec.md:210` §14 #10 / `:219` U-04 | RK-01「未修复 / P0 阻塞 / 382 collected」 | 运行时门禁已由 `p0_gate_dist` 闭合；`456 collected` | 第三轮复核 §7.3 D-5 裁定「重裁权归负责人」；**F-14 #10 冻结，本轮不改、不宣称已修复** |

---

## 6. 统一治理链路真实现状

### 6.1 三层门（已实现，默认关闭）

| 层 | 实现 | 判定 |
|---|---|---|
| ORM 事件门 | `database/models.py:27-81` `_scan_persisted_text` / `_register_write_gate`；`:281-282` 只注册 `MemoryRecord` / `MemoryCandidate` | 只覆盖 ORM 路径、只两个模型 |
| Engine 连接级门 | `p1_gate.py:195-221` `_before_cursor_execute`；`database/connection.py:55-60` 每 engine 注册；`statement_needs_authorization` `:167-192` | 覆盖 raw SQL / Core / bulk / CTE 写；`PROTECTED_TABLES` `:133` = `memory_records, memory_candidates` |
| DBAPI `set_authorizer` | `p1_gate.py:224-282`；`database/connection.py:19-34` 每条 DBAPI 连接安装 | 覆盖触发器体内写 / `raw_connection()` / 受保护表 DDL；maintenance 列级白名单 `MAINTENANCE_COLUMNS = {accessed_at, vector_status, vector_updated_at, search_text}`（`:137-139`） |

**默认关闭证据**：`config.py:109` `p1_governance_enabled=False` → `container.py:126-127` 返回 `None` → 三层门在 `is_active()==False` 时全部放行（`p1_gate.py:197-198, 235-236`；`models.py:42-46`）→ `authorized_operation` no-op（`integration.py:91-94`）。启动时激活仅在开关为 True 时发生（`main.py:55-56`）。

### 6.2 「唯一写入门面」表述与实现不一致（登记，不擅自修）

| 声称 | 源码事实 |
|---|---|
| `Authority-Spec.md:60`、`governance/__init__.py:19`、`JARVISAI_MASTER_STATUS.md:201`：`GovernedMemoryGateway` 是**唯一**写入门面 | 生产代码中 Gateway 只被 `api/routes/governance.py:82` 调用一次；**全部 legacy 写入走 `authorized_operation` 链路**：`memory_service.py:146/250/356`、`approval_service.py:110`、`migration_service.py:321`、`extraction/engine.py:106`。即**两条并行授权链路**，二者都进 `authorized_write` 上下文、三层门都生效 |

判定：属**规格 / 注释表述不准确**（F-14 #9 相关），不是新的未授权写绕过；**不在本轮修改规格或代码**，列入 §14 需批准事项。

### 6.3 已知绕过与缺陷（全部为已登记项）

| ID | 内容 | 证据 |
|---|---|---|
| RK-P1-G | 进程内可执行任意 Python 的派生模块可经 `__func__.__globals__` / `_TOKEN_REGISTRY` / 自行 `sqlite3.connect(db_path)` 绕过三层门；**单进程架构不可闭合** | `governance/projection.py:70-83, 292-297`；`Authority-Spec.md:197`；`JARVISAI_MASTER_STATUS.md:199` |
| RK-P1-H (P1-1) | `assert_read_only()` 自证式断言，经 `/api/v1/p1/status` 等暴露 `read_only: True`；**不得当隔离证据** | `projection.py:257-280, 326-361`；`Third-Round §5.2` |
| RK-P1-I / J / K (P2-1/2/3) | maintenance 窗口内 DDL 全放行；`REINDEX` 判据失效；`SQLITE_DROP_TRIGGER` 硬编码 13≠16；DDL 集合缺 VIEW/ANALYZE/VTABLE | `p1_gate.py:203-204, 248-278` |
| P2-4 | 并发 grant TOCTOU，两线程 `verify` 同一 ISSUED grant 均 True，`consume()` 返回值被忽略 | `identity.py:358-412`、`integration.py:148`、`write_governor.py:290` |
| 审计可伪造 | `AuditBus.record()` 是公开方法，任意传 `principal_id/status/trigger`，无签名绑定 | `audit_bus.py:42-93` |
| 成本非原子 | `_read` / `_write` 各自独立 session，read-modify-write 无 SQL 原子累加、无锁；`check` 与 `record` 分离 | `cost_governor.py:64-86, 105-208` |
| 拒绝审计静默吞异常 | `models.py:45-50` `except Exception: pass` | `Authority-Spec.md:137` 已如实登记 |
| `deactivate_governance()` 不还原 `previous` | `governance/__init__.py:148-151` | 测试 teardown 须 `yield + try/finally` |
| `--noconftest` | conftest 级防线整体缺失，wrapper 拒绝该参数、插件保住收集下限；**F-14 #10 冻结口径仍为未修复** | `conftest.py:42-46`、`scripts/run_tests.py:27-28`、`p0_gate_dist/pyproject.toml:11-12` |

---

## 7. JKG / JPA / API / 客户端 / 测试门禁

### 7.1 JKG Minimal（**未实现**）

- 规格：`Authority-Spec.md:99-105` 三表（`jkg_nodes` / `jkg_edges` / `jkg_edge_sources`）、`:107-114` 四关系、`:116-118` 禁止项。
- 源码：`jme/` 全仓 Grep `jkg_nodes|jkg_edges|jkg_edge_sources` **零命中**；`WORKS_ON|ATTENDS|BELONGS_TO|KNOWS` 只命中历史报告与规格，**`jme/` / `src/` / `app/` 零命中**。
- 无建表、无 ORM、无路由、无客户端页面、无 `jkg/` 包。
- 唯一沾边：`jmr/detectors.py:360-378` `group_related()` 产出共享主体分组，可作为**未来** JKG 关联候选输入，但明确不产出四谓词、不建图谱。

### 7.2 JPA（**未实现**）

- 规格：`Authority-Spec.md:120-129`，L0 被动 / L1 主动分析 / L2 建议卡片进现有审批 / **L3–L5 不开放**（`:207` F-14 #7 冻结）。
- 源码：无 `jme/app/jpa/`；无建议卡片表 / 路由 / 服务；`governance/__init__.py:22` 只有文档字符串 `JPA is L0-L2 only`；`projection.py:247-248 for_module()` 不校验任何 L 级别。
- **P2 不得提前开放 L3–L5**；本次设计不引入任何 JPA 实现。

### 7.3 HTTP 路由现状（JME 侧，节选）

注册入口 `main.py:85-143`，全部（除 `/health`）带 `Depends(token_dependency)`，鉴权头 `X-API-Token`。注册顺序 hybrid → extraction → lifecycle → memories，避免 `/{memory_id}` 捕获静态子路径。

| 分组 | 路径前缀 | 端点示例 | 处理文件 |
|---|---|---|---|
| 治理 | `/api/v1/p1` | `GET /status`、`POST /memories`、`GET /memories`、`POST /tasks`、`GET /tasks/{id}`、`POST /tasks/{id}/pause|resume|cancel`、`GET /audit` | `api/routes/governance.py:48,67,100,125,156,200,205,210,215` |
| 抽取 / 候选 | `/api/v1/memories` | `POST /extract`、`GET /candidates`、`POST /candidates/{id}/approve|reject`、`/extraction/status`、`/block-events`、`/extraction-events`、`/extraction/stats`、`POST /approval/recover` | `api/routes/extraction.py:39-210` |
| 混合检索 / 索引 | `/api/v1/memories` | `GET /hybrid-search`、`/index/status`、`POST /index/rebuild`、`/index/consistency`、`POST /index/reconcile` | `api/routes/hybrid.py:23-69` |
| 生命周期 / 审批 | `/api/v1/memories` | `/summaries*`、`/corrections*`、`/merges*`、`/expiring`、`/expired`、`/expiry-review`、`/archive`、`/restore`、`/forget*`、`/export`、`/import*` | `api/routes/lifecycle.py:49-393` |
| 记忆 CRUD | `/api/v1/memories` | `GET /`、`GET /search`、`POST /`、`GET /{id}`、`GET /{id}/audit-logs`、`PATCH /{id}`、`DELETE /{id}` | `api/routes/memories.py:37-167` |
| 其它 | `/health`、`/api/v1/system/info`、`/api/v1/embedding/status`、`/api/v1/memory-sources/*`、`/api-test*` | — | `health.py` / `system.py` / `embedding.py` / `sources.py` / `lan_test.py` |

**全表无任何 `/jmr` / `/jkg` / `/jpa` / `/reflection` 路由。**

### 7.4 客户端与后端对应

| 项 | 事实 |
|---|---|
| base URL | `src/types/jme.ts:34-44` `DEFAULT_JME_SETTINGS`：`baseUrl='http://127.0.0.1:8777'`、`timeoutMs=8000`、`enabled=false`；真机须改局域网 IP |
| HTTP 封装 | `src/services/jme/jmeClient.ts:170-500` `JmeClient`：`AbortController` 超时、`X-API-Token` 仅发送瞬间入头（`:473-483`）、错误经 `redact` 脱敏（`:135,154`） |
| 已对齐的 12 个方法 | `health / searchMemories / extractMemories / listCandidates / reviewCandidate / createMemory / listMemories / archiveMemory / restoreMemory / deleteMemory / exportMemories / importMemories` —— 全部有服务端对应路由 |
| 未被客户端调用 | 全部 `/api/v1/p1/*`（9 条）、`/search`、`/index/*`(5)、`/summaries|corrections|merges|expiring|expired|forget*|archive-records|import/preview|extraction/*|block-events|approval/recover`、`/{id}` GET/PATCH、`/audit-logs|reviews`、`/memory-sources/*`、`/system/info`、`/embedding/status` |
| 页面 | `app/jme.tsx:72` `JmeScreen`，Tab「候选审批」「记忆列表」(`:44-47`)；`src/features/jme/JmeSettingsSection.tsx:147,152` 两个入口 `router.push('/jme')`；`app/` 共 22 个路由页，**无 JMR/JKG/JPA 页面或占位** |
| 类型契约 | `src/types/jme.ts` 是真正与 JME HTTP 对齐的传输模型；`docs/spec/contracts/jarvis-contracts.d.ts` 与 `src/types/jarvis-contracts.d.ts` 是 V1.0 客户端草案（camelCase / `memories` 表 / 小写候选状态），**与 V2.0 服务端两套模型**；无 `reflection.ts` / `approval.ts` / `jkg.ts` / `jpa.ts` |

### 7.5 Expo Go 兼容性与 iOS 环境

| 项 | 结论 |
|---|---|
| 依赖 | `package.json:15-35` 全为 Expo 官方模块（expo ~58 / expo-router / expo-sqlite / expo-secure-store / expo-crypto 等），**无自定义原生模块、无 dev-client** |
| 插件 | `app.json:17-25` 仅 `expo-router` 与 `expo-sqlite{enableFTS:true}` |
| 原生工程 | 顶层无 `ios/` / `android/`、无 `*.podspec`；业务 ts/tsx 对 `NativeModules|requireNativeComponent|TurboModuleRegistry|dev-client` **零命中** |
| 结论 | 纯 Expo 托管工作流，Expo Go 兼容；JME 走 HTTP + Token，**不需要自定义原生桥**。JMR 集成应沿用同一 `JmeClient` 通道，**不得引入必须自定义原生模块的功能** |
| iOS 构建 | Windows 10 无 Xcode / `xcodebuild` / `ios/` 工程（`JarvisAI-2.0-P1-Security-Closure-Report.md §8` RK-P6-ENV）；**本轮及 P2 均不把 Mac / Xcode 作为前置**；语音系统属 JarvisAI 3.0，明确排除 |

### 7.6 测试体系与门禁

| 项 | 事实 |
|---|---|
| 前端 | `jest.config.js:1-17`（`jest-expo` preset、忽略 `docs/deliverables/scripts`、`@/` → `src/`）；`package.json:11` `test: jest --runInBand`；根 `tests/` 约 40 个 unit + db + integration |
| 后端 | `jme/tests/` 42 个 `test_*.py` + `conftest.py` + `_fixtures/`；`jme/pytest.ini:11-12` `addopts=-q` / `required_plugins=jme-p0-gate` |
| 门禁常量 | `conftest.py:80` `_P0_SAFETY_CASE_COUNT=27`、`:116` `_P0_REMEDIATION_CASE_COUNT=40`、`:85-107` 19 个 critical 用例名；`p0_gate_core.py:24-25` 同值；`p0_gate_plugin.py` 收集/执行对账；`scripts/run_tests.py:27-28` 拒绝 `--noconftest` / `--confcutdir` / `-o addopts=` |
| 双层门禁 | conftest 门禁（AST 档1/档2、环境隔离、配置守卫、路径白名单）+ `jme/p0_gate_dist/` pytest11 分发包（收集下限 + 执行期对账），后者需 `pip install -e jme/p0_gate_dist` 才生效 |
| **需要进一步确认** | ① 源码内**无 403 / 451 / 456 / 67 常量**（`67 = 27+40` 运行时合计；403/451/456 仅历史报告口径），当前实际通过数须实跑 pytest 才能确定；② 仓库内 Glob `*.egg-info|dist-info|pth|egg-link` 零命中，**无法静态证明 `jme-p0-gate` 分发已安装**，未安装时 `required_plugins` 会让 pytest 拒绝启动 |
| CI | **未实现**：顶层无 `.github/`；全仓（排除 node_modules/.venv）无 `*.yml/*.yaml`，唯一 `.toml` 是 `p0_gate_dist/pyproject.toml`；`run_tests.py:9` 的 "CI-fixed entry point" 是注释措辞，无 CI 文件落地 |

---

## 8. 「报告声称」vs「源码事实」对照（任务书第六节硬要求）

| # | 报告 / 规格声称 | 源码事实 | 判定 |
|---|---|---|---|
| 1 | `Authority-Spec.md:95, 218`「JMR 模块本体未实现」 | `jme/app/jmr/` 8 文件 + 3 测试文件真实落盘 | **规格过时**（F-1） |
| 2 | `Authority-Spec.md:60`、`governance/__init__.py:19`「`GovernedMemoryGateway` 唯一写入门面」 | Gateway 生产调用点仅 1 处；legacy 写走 `authorized_operation`，两条并行链路 | **表述不准确**（§6.2） |
| 3 | `JarvisAI-2.0-Technology-Selection.md:96,142`「`jmr_runs` 表 + 增量调度 + 建议审核」 | 全仓无 `jmr_runs` 表；无增量水位；`TaskRegistry` 无调度触发 | **报告声称 X，源码未见实现** |
| 4 | `JarvisAI-2.0-Implementation-Roadmap.md:166`「1 个增量调度器 + 2 张派生表」 | 无调度器；派生表复用既有 3 张，未新建 | 同上 |
| 5 | `JarvisAI-Memory-2-Architecture-Audit.md:475`「反省结果表含 `reflection_id/findings/suggestions/result/needs_approval/synced`」 | 无 `reflection*` 表；结果落 `memory_summaries` / `memory_corrections` / `memory_merges` | 同上 |
| 6 | `JarvisAI-2.0-Three-Modules-Architecture.md:215`「`jmr_proposals` 表 + `/jmr/proposals/{id}/approve|reject`」 | 无该表、无该路由；`Authority-Spec.md:92` 明令不建 | **旧 `[架构建议]` 与 V2.0 冲突** |
| 7 | `Research-C-Proactive.md:612`「`proactive_jobs` 等业务表」 | 无；且与 §11 迁移冻结 / JPA 未启动边界冲突 | 同上 |
| 8 | `Research-A-Knowledge-Graph.md:892,926-930`「`jkg_facts` 双时间 / 递归 CTE / LSH 桶 / 图谱 RRF」 | 无；`Authority-Spec.md:116` 逐条禁止 | 同上 |
| 9 | `docs/spec/schema/v1_init.sql:30-96,161-193`「`providers` / `models` / `model_prices` / `api_usage_logs`」 | JME 后端无这些表；成本只以 `system_settings` 键值 + `memory_audit_logs` 承载 | **V1.0 客户端草案，非运行时 schema** |
| 10 | 历史口径「预算维度 单任务 / 日 / 月」 | `CostGovernor` 只有单任务 / 批次 / 每分钟 / 30 天滚动全局 | **表述不准确** |
| 11 | 历史口径「TaskRegistry 具备熔断 / 重试 / 超时」 | 只有 pause/resume/cancel/recover + 幂等 | **表述不准确** |
| 12 | 历史口径「67 门禁常量」 | 源码只有 27、40 两个显式常量；67 是运行时相加 | **表述不准确** |
| 13 | 历史口径「SENSITIVE_PII 双授权 / AUTH_PASSED 已闭合」 | `approval_service.py:218-222` 永久拒绝；`security_event_repository.py:244-248` 禁止写 `AUTH_PASSED` | **未实现（fail-closed）** |
| 14 | `Authority-Spec.md:219` U-04「RK-01 未修复 / 382 collected」 vs `JARVISAI_MASTER_STATUS.md:136,191`「运行时门禁实测闭合 / 456」 | 源码有 `p0_gate_dist` + `required_plugins` + wrapper 三重修复；`--noconftest` 裸跑仍使 conftest 防线缺失 | **口径冲突，裁定权归负责人**；F-14 #10 冻结不改 |

---

## 9. 对 JMR 闭环的缺口清单

| # | 缺口 | 影响 | 是否需负责人批准才能动 |
|---|---|---|---|
| G-01 | JMR 核心库已实现但**无独立验收 Agent 结论** | 违反 `JARVISAI_MASTER_STATUS.md:236` 前置；不能进入 JKG | 否（验收动作本身） |
| G-02 | 无 HTTP 路由 / 无 Container 装配 | 客户端无法真实调用，只能进程内 Python | **是**（历史设计 §16 裁定项 2 保守路径为「本批次不新增」） |
| G-03 | 无调度器（手动/定时/条件/批量/优先级/超时/重试/熔断） | 只能人工 Python 调用 | **是**（§10 冻结「不引入第二套调度守护进程」） |
| G-04 | 审核链无来源二次校验、无审核状态回写、无 `rule` 感知 | 审批后无法闭环、追溯可能在审批期失效 | **是**（涉及 `LifecycleService` / 治理模块） |
| G-05 | 派生表无 `source_memory_id` 单列 / 无 FK | 追溯是 JSON 运行时约定，非 DB 约束 | **是**（涉及 §11 迁移冻结） |
| G-06 | 无结果过期 / TTL / 并发冲突显式处理 | 陈旧建议长期悬挂 | 否（可在编排层补偿） |
| G-07 | 经验提炼未实现、无「事实/推导/推测」区分 | 任务书 4.5 未满足 | **是**（扩 `RULES` 会破坏 §5 冻结契约；保守路径用 SUMMARY subtype 亦需确认） |
| G-08 | JKG 四谓词关系候选未实现 | 任务书 4.6 未满足 | **是**（历史设计 §16 裁定项 1 待裁定） |
| G-09 | `CostGovernor` 无独立日/月维度、非原子、默认全 0；无模型降级 / 重试成本限制 / 调用记录审计 | 任务书 7.5 未满足 | **是**（改 `governance/cost_governor.py` 属治理组件） |
| G-10 | 敏感记忆 / PII / 提示词注入 / 日志脱敏 / 审核权限分级未系统化 | 任务书 7.6 未满足 | 部分（新增独立模块否；改 P1 核心模块是） |
| G-11 | iOS 无 JMR 页面与接口契约 | 任务书 7.7 未满足 | 否（本轮只设计，实现属后续阶段） |
| G-12 | 规格 §5 / U-03 / §12:181 / §14 #10 与源码或修订后职责不同步 | 后续 Agent 读规格会得到错误前提 | **是**（权威规格修订须批准） |
| G-13 | 生产治理开关默认关闭；`p1_tasks` 默认不安装 | JMR 依赖 `TaskRegistry` 在默认配置下会失败 | **是**（U-01 / U-P1-03，P0 批次 C 禁区） |

---

## 10. 规格与文档冲突清单（只登记 + 建议，不修改）

| 优先级 | ID | 冲突 | 建议 |
|---|---|---|---|
| 高 | C-01 | F-14 #10 冻结「禁止宣称 RK-01 已修复」vs 运行时门禁实测闭合 `GATE_LINES=2` / 削减 `EXIT=2` / `456 collected` | 负责人二选一重裁：① 保留冻结条款并明确其为「历史行政验收口径」，重写 §14.1 U-04 状态说明；② 单独批次修订 §14。**开发批次不得擅改** |
| 高 | C-02 | `Authority-Spec.md:91, 195` 把 `memory_candidates` 列为 JMR 落点 vs F-14 #2 `[冻结]` 禁止写该表 | 以冻结条款优先，回填正文措辞；P2 设计 D-3 已保守「完全避开」 |
| 高 | C-03 | `Authority-Spec.md:89-95, 218` JMR 状态标注与源码不同步（F-1） | 负责人批准后修订 §5 / §14.1 U-03 的 `[规格·未实现]` / `[现状]` 标注，注明「核心库已实现，集成与独立验收未完成」 |
| 高 | C-04 | 规格修订处数在四份文档中有 **4 / 5 / 6 三种口径**（`Security-Closure §13.4` 写 5 处但列 6 落点；`Third-Round §7.4` 写 4 处；`MASTER_STATUS §8.4` 写 5 处；`P2-JMR §15` 写 6 处） | 统一为 6 处（P2 设计 §15），回改其余三份计数表述 |
| 高 | C-05 | `docs/spec/12-技术风险与待确认事项.md §3:94`「以 `docs/spec` 为准」vs `Authority-Spec.md:9`「以本文件为准」两层权威链 | 负责人书面确认「V2.0 唯一权威、`docs/spec` 降为历史证据链」，并逐条标注 12 号 Q1–Q17 / C1–C25 / V1–V19 / D1–D6 现状 |
| 中 | C-06 | `Authority-Spec.md:60`「唯一写入门面」vs 两条并行授权链路（§6.2） | 单独批次修订为「两条受治理写入链路，均进入 `authorized_write`」；不改代码 |
| 中 | C-07 | `Authority-Spec.md:181` 数据流图标 `ApprovalService` vs `:92` 修订后的 `LifecycleService` 职责 | 历史设计 §16 裁定项 9；统一措辞 |
| 中 | C-08 | R-17 / R-18 跨三文档「未裁定」vs v6 迁移已由 `upgrade_to_v6.py` 执行 | 三选一裁定（追认 / 回滚 / 保留）并回填所有台账 |
| 中 | C-09 | `Security-Closure §9:207` 准入「451 passed」vs `§13.5` / `Third-Round`「456 passed」；`§10` HOLD vs `§13` PASS | 加「已被 §13 取代」指针，不篡改历史行 |
| 中 | C-10 | 旧研究文档（10 类实体 / 10 谓词 / 双时间 / 闭包表 / `jmr_proposals` / `reflection_runs` / `proactive_jobs`）与 V2.0 §6 / §5 / §8 / §11 冲突 | 统一加「历史 `[架构建议]`，以 V2.0 为准」头部失效标注，**不删原文**（V2.0 `:9` 要求保留） |
| 低 | C-11 | `Three-Modules-Architecture.md` / `Technology-Selection.md` / `Research-Executive-Summary.md` 的「独立审查 No-Go / 待裁定前置」未被后续 CONDITIONAL PASS 标注取代 | 统一加「已被 2026-11-12 方案 A 裁定取代」 |
| 低 | C-12 | V1.0 旧规格 05 / 06 / 08 / 03 与 V2.0 的方向性冲突（记忆底座、两本账、无自建服务端、`DROP TABLE` 表重建、硬删除） | V2.0 §0.1 已裁决部分；旧文件头加「历史证据，以 V2.0 为准」 |

---

## 11. 风险登记（既有全部保留，一条未删、未弱化）

### 11.1 P0 / 验收口径（不得写成已修复）

| ID | 原文状态 | 出处 |
|---|---|---|
| **RK-01** | `--noconftest` 使 conftest 全套防线失效，`EXIT=0 / GATE_LINES=0 / 382 collected`；**未修复，P0 阻塞，最终验收不通过** | `Authority-Spec.md:210, 219`、`P0-03A-Remediation-Risk-Register.md §2:42-70`、`P0-03A-Remediation-Consolidated-Report.md §9.3`、`MASTER_STATUS §4:70` |
| RK-13 / 14 / 15 / 21 / 23 | `PYTEST_ADDOPTS` 检测死代码 / `--collect-only` 跳过对账 / 关键用例同名空壳 / 门禁常量无外部锚点 / conftest 缺席无独立告警 | `Risk-Register §1:27-37` |
| P0-03A  RK-01~RK-24 | 共 24 条，P0 仅 RK-01，RK-24 为唯一「已修复」（纯注释） | `Consolidated-Report §8.1:404-431` |

> **口径冲突如实并列**：`MASTER_STATUS §8.1:191` 与 `Third-Round §6:126` 记载运行时门禁实测已闭合；`Third-Round §7.3 D-5` 裁定「是否重裁 RK-01 状态由项目负责人裁定」。**本轮不擅自统一、不关闭、不重裁。**

### 11.2 CONDITIONAL 限制 / 生产部署硬前置（方案 A 已接受但未实现）

| 风险 | 状态 | 出处 |
|---|---|---|
| 进程内任意 Python 隔离不足（RK-P1-G） | **已接受的 CONDITIONAL 限制，未闭合**；禁止加载不可信第三方 Python；**不得把 `assert_read_only()==True` 当隔离证据** | `Authority-Spec.md:197`、`Security-Closure §10:231`、`MASTER_STATUS §8.2:199` |
| 独立只读查询进程 + IPC 授权 + OS 只读句柄 | **未实现，生产部署硬前置** | `MASTER_STATUS §8.2:200` |

### 11.3 `MASTER_STATUS §8.2` 既有 10 条（原样保留）

1. 进程内任意 Python 代码隔离不足（见上）。
2. 独立查询进程未完成（见上）。
3. grant 消费 TOCTOU（实测两线程 verify 同一 ISSUED 均 True）→ JMR 不自行签发/消费 grant。
4. TaskRegistry 与治理链路不完整 → JMR 编排层显式 `AuditBus.record` + `CostGovernor.enforce/record` 补偿。
5. 审计伪造及审计完整性 → JMR 只用固定 `trigger="JMR"` 与固定服务端主体，不接收客户端身份串。
6. 成本账本非原子 → `enforce` 前置 / `record` 后置；非 `CostBlockedError` 异常不吞、走 `TaskRegistry.fail`。
7. PII 双授权与 `AUTH_PASSED` → **保持 fail-closed，未完成前不得开放**；JMR 派生文本自行 `assert_writable`。
8. 密钥轮换与多进程一致性 → JMR 不接触密钥、不缓存 principal/grant。
9. 规格中不准确的完整覆盖表述 → 已修订 6 处非冻结事实表述；§14 #10 冻结条款冲突只登记提请裁定。
10. 数据库迁移 R-17 / R-18 → 单独保持待裁定；JMR 不执行迁移、不新增表列、不连生产库。

### 11.4 第三轮复核新增 4 条（原样保留）

| ID | 级别 | 内容 | 处置 |
|---|---|---|---|
| RK-P1-H | P1 | `projection.py:68-69,94-107,326-361` `assert_read_only()` 在 `__globals__` 逃逸后仍返回 `read_only: True`（自证式断言），经 `/api/v1/p1/status`、`/api/v1/p1/memories` 暴露；`:68-69` 注释与实测不符 | 不得当隔离证据；待批准后改字段名 / 加 `boundary` / 修注释 |
| RK-P1-I | P2 | `p1_gate.py:248-257,203-204` maintenance 窗口内多种 DDL 未被 authorizer 拒绝（窗口仅 3 个服务端固定点，HTTP 不可达） | 待批准后把 DDL deny 移到窗口分支之前 |
| RK-P1-J | P2 | `p1_gate.py:264-278,269` `REINDEX` 判据失效、`SQLITE_DROP_TRIGGER` default 13 与真实值 16 不符 | 待批准后改表级判定、删除错误 default |
| RK-P1-K | P2 | DDL action 集合未覆盖 VIEW / ANALYZE / VTABLE | 后续统一「非白名单即 DENY」 |

> 上述三项涉及 `projection.py` / `p1_gate.py`（P1 核心安全模块），按 `MASTER_STATUS §8.2:220` 须先提交修改理由、影响范围、测试方案，经项目负责人批准后单独实施；**本轮未改这两处代码**。

### 11.5 P1 / P2 其余未完成（原样保留）

U-01（治理默认关闭）、U-02（SENSITIVE_PII / AUTH_PASSED）、U-03（JKG 三表 / JPA 建议卡片与路由未实现；**JMR 部分已实现，见 F-1**）、U-05（密钥轮换演练）、RK-P1-C（密钥文件落盘）、RK-P1-F（R-17/R-18 未裁定）、RK-P6-ENV（iOS 工具链缺失）、RK-P1-D（写入放大性能未测）、RK-P1-E（单一服务主体）、P2-4（grant TOCTOU）、U-P1-01 残留（新环境须先装 `p0_gate_dist`）。

### 11.6 本轮新增登记（不覆盖既有编号）

| ID | 级别 | 内容 | 建议 |
|---|---|---|---|
| JMR-R-01 | P1 | **规格与源码状态不同步**：`Authority-Spec.md:89-95, 218` 标 JMR 未实现，源码已实现核心库 | 后续开发 Agent 若以规格为唯一依据会重复实现或误判；提请裁定后修订状态标注 |
| JMR-R-02 | P1 | **JMR 核心库缺独立验收结论**：`MASTER_STATUS:236` 硬前置未满足，项目内未见独立验收报告 | 作为 P2 第一个任务（JMR-01） |
| JMR-R-03 | P2 | **「唯一写入门面」表述与两条并行链路不一致**（§6.2） | 单独批次修订规格 / 注释，不改代码 |
| JMR-R-04 | P2 | **`p0_gate_dist` 安装态无静态证据**；`required_plugins` 未安装会让 pytest 拒绝启动 | 下一条可复现命令：`cd D:\JarvisAI\jme && .venv/Scripts/python.exe -m pip show jme-p0-gate` |
| JMR-R-05 | P2 | **测试计数 403/451/456/67 无源码锚点**，仅历史报告口径 | 以实跑 `scripts/run_tests.py` 输出为唯一口径；不引入新常量 |
| JMR-R-06 | P2 | **派生表追溯无 FK / 无单列、无过期 / 无并发冲突显式处理** | 编排层补偿（不新增列），或提请裁定 G-05 |
| JMR-R-07 | P2 | **P1 表默认不安装**：`install_p1_schema` 只在治理开关打开或测试 fixture 显式调用时执行；JMR 依赖 `TaskRegistry` 在默认配置下会失败 | 部署/集成前明确 P1 表安装与治理开关策略，须负责人裁定 |

---

## 12. 未验证 / 需要进一步确认项（不臆断）

| # | 事项 | 需要的证据 |
|---|---|---|
| V-01 | 本轮未跑 pytest / jest；`456 passed` 为历史口径 | 实跑 `jme/scripts/run_tests.py` 的完整输出（≥456 / 0 failed / 0 skipped / EXIT=0、两门禁计数） |
| V-02 | `jme-p0-gate` 分发包是否已安装在当前 venv | `pip show jme-p0-gate` 与 `pytest --trace-config` 输出 |
| V-03 | `JMRService.run()` 在**治理激活态**下是否 14 条验收标准全通过 | 隔离库动态集成 + 独立验收 Agent 复核报告（当前只有隔离库 smoke 记录，见历史设计 §21） |
| V-04 | JMR 三个测试文件是否已被全量门禁收集并执行（无 skip / xfail） | `pytest --collect-only -q` 与执行期对账日志 |
| V-05 | 历史设计 §21 三轮 smoke 的真实输出是否可在当前工作树复现 | 重跑该内联脚本（隔离库，不连生产库） |
| V-06 | HEAD `bd3361b…` 与工作区改动状态 | `git rev-parse HEAD` / `git status --short`（本轮未执行 Git 命令） |
| V-07 | 生产库 v6 三件套哈希与 35 条原始记忆摘要 | 属生产环境，本轮禁止连接；维持历史证据 |
| V-08 | 独立只读查询进程 / IPC 授权 / OS 只读句柄 | 未实现，生产部署硬前置 |
| V-09 | iOS 真机表现 | 无 Xcode / 无 `ios/` 工程，本轮及 P2 均不伪造 |

---

## 13. 实际检查过的关键文件清单（绝对路径）

**主 Agent 一手 Read**：
`D:\JarvisAI\JARVISAI_MASTER_STATUS.md`、`D:\JarvisAI\README.md`、`D:\JarvisAI\package.json`、
`D:\JarvisAI\docs\JarvisAI-2.0-Authority-Spec.md`、
`D:\JarvisAI\deliverables\reports\JarvisAI-2.0-P2-JMR-Architecture-Design.md`、
`D:\JarvisAI\jme\app\main.py`、`D:\JarvisAI\jme\app\jmr\service.py`（1-125）、
`D:\JarvisAI\jme\app\jmr\store.py`（1-45）、`D:\JarvisAI\jme\app\jmr\detectors.py`（350-380）、
`D:\JarvisAI\jme\app\jmr\__init__.py`、`D:\JarvisAI\jme\tests\test_jmr_service.py`（1-55）。

**四组只读审查完整 / 部分打开（节选，完整清单见各组审查回报）**：
`jme\app\database\{migrations,models,search_index,connection}.py`、`jme\app\init_db.py`、
`jme\scripts\upgrade_to_v6.py`、`jme\tests\_fixtures\schema_factory.py`、
`jme\app\jmr\{config,errors,records,detectors,provenance,store,service}.py`、
`jme\app\governance\{__init__,integration,key_material,identity,context,config,schema,write_governor,audit_bus,cost_governor,task_registry,projection,errors}.py`、
`jme\app\p1_gate.py`、`jme\app\services\{memory_service,approval_service,migration_service,lifecycle_service}.py`、
`jme\app\services\extraction\{engine,local}.py`、`jme\app\services\llm\{base,factory,openai_compatible,budget}.py`、
`jme\app\services\{vector_store,embedding,hybrid_search_service}.py`、
`jme\app\repositories\{memory_repository,lifecycle_repository,security_event_repository}.py`、
`jme\app\core\{dedup,security_gate,sensitive}.py`、`jme\app\config.py`、`jme\app\container.py`、
`jme\app\api\routes\{governance,extraction,lifecycle,memories,hybrid,sources,health,system,embedding,lan_test}.py`、
`jme\tests\conftest.py`、`jme\p0_gate_core.py`、`jme\p0_gate_plugin.py`、`jme\pytest.ini`、
`jme\p0_gate_dist\pyproject.toml`、`jme\scripts\run_tests.py`、
`jme\tests\test_jmr_{detectors,service,security}.py`、
`src\services\jme\{jmeClient,jmeProvider}.ts`、`src\stores\jmeStore.ts`、`src\types\{jme,memory,jarvis-contracts.d}.ts`、
`src\features\jme\JmeSettingsSection.tsx`、`app\jme.tsx`、`app.json`、`jest.config.js`、
`docs\spec\contracts\jarvis-contracts.d.ts`、`docs\spec\schema\v1_init.sql`、
`docs\spec\{03,05,06,08,12}*.md`、`docs\JarvisAI-2.0-Authority-Spec.md`、
`deliverables\reports\JarvisAI-2.0-P1-Security-Closure-Report.md`、
`deliverables\reports\JarvisAI-2.0-P1-Third-Round-Independent-Review.md`、
`deliverables\reports\P0-03A-Remediation-{Risk-Register,Consolidated-Report,Independent-Review,Test-Evidence,Execution-Report}.md`、
`deliverables\reports\_research\{Research-A-Knowledge-Graph,Research-B-Reflection,Research-C-Proactive,Master-Architecture-Decisions,Review-E-Independent-Architecture}.md`、
`deliverables\reports\JarvisAI-2.0-{Three-Modules-Architecture,Implementation-Roadmap,Technology-Selection,Research-Executive-Summary,OpenSource-Research}.md`。

---

## 14. 可复现命令清单（本轮**未执行**，供下一阶段）

```bash
# 1) 全量回归 / 两个门禁（唯一正式入口，不叠加 --noconftest / -o addopts= / -q）
cd D:\JarvisAI\jme && .venv/Scripts/python.exe scripts/run_tests.py
# 预期：>=456 passed, 0 failed, 0 skipped, EXIT=0；conftest 27/27 + 40/40；插件 456/456/456

# 2) 确认 pytest11 分发包安装态（JMR-R-04）
cd D:\JarvisAI\jme && .venv/Scripts/python.exe -m pip show jme-p0-gate

# 3) 只收集 JMR 用例，确认无 skip / xfail、已被门禁收集
cd D:\JarvisAI\jme && .venv/Scripts/python.exe -m pytest tests/test_jmr_detectors.py tests/test_jmr_service.py tests/test_jmr_security.py --collect-only

# 4) 前端类型检查与测试（本轮未执行）
cd D:\JarvisAI && npm run typecheck
cd D:\JarvisAI && npm test -- --runInBand

# 5) 核对工作区基线（本轮未执行任何 Git 写操作）
cd D:\JarvisAI && git rev-parse HEAD && git status --short

# 6) 只读确认 JMR 文件与 router 缺口
cd D:\JarvisAI && grep -n "jmr" jme/app/main.py jme/app/container.py || echo "NO_JMR_ROUTER_AS_EXPECTED"
```

---

## 15. 本轮未做的动作（严格禁止事项逐条对照）

| 任务书第九节禁止项 | 本轮状态 |
|---|---|
| 1 修改业务代码 | 未做（只新增 4 份 Markdown 文档） |
| 2 修改数据库结构 | 未做 |
| 3 执行数据库迁移 | 未做 |
| 4 修改权威规格 | 未做（冲突只登记，见 §10） |
| 5 修改 P1 冻结基线 | 未做 |
| 6 删除或修改测试 | 未做 |
| 7 降低测试断言 | 未做 |
| 8 修改测试门禁 | 未做 |
| 9 修改生产配置 | 未做 |
| 10 操作生产数据库 | 未做 |
| 11 读取 / 导出 / 修改生产凭证 | 未做 |
| 12 执行不可逆操作 | 未做 |
| 13 擅自关闭或弱化 P1 风险 | 未做（§11 一条未删、未弱化） |
| 14 擅自改变 JME / JMR / JKG / JPA 权责关系 | 未做 |
| 15 擅自扩大 JPA 权限 | 未做（L3–L5 冻结保持） |
| 16 将语音系统加入 JarvisAI 2.0 | 未做 |

---

*本报告为只读审查结论，不替代独立验收，不宣布任何阶段验收通过。所有「已实现」判定以当前工作树源码为准；所有历史报告数字均标注为历史证据。*
