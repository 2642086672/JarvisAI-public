# DEVELOPMENT-HANDOFF · JarvisAI 2.0 开发交接（2026-11-17 审计版 · 已归档）

> ## ⛔ 本文已归档，不再是接手入口
>
> **唯一有效的交接入口是仓库根目录 [`DEVELOPMENT-HANDOFF.md`](../../../DEVELOPMENT-HANDOFF.md)**（2026-11-20 版）。
>
> 本文件保留为 2026-11-17 的现场记录，仅供追溯。其中以下结论**已全部失效**：
>
> | 本文的旧结论 | 2026-11-20 的实际状态 |
> |---|---|
> | HEAD `71311ed` | `7f813cd`（与 `origin/main` 同步） |
> | 后端 998 收集 / 995 通过 / 3 失败 | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过** |
> | 前端 Jest 465 通过 / 2 失败 | **724 通过 / 4 跳过 / 0 失败** |
> | JMR 未验收、无 HTTP、无 UI | **六轮独立审计 PASS**，`/api/v1/jmr/*` 已装配，前端 JMR 页已接入 |
> | JKG 零代码 | 核心库已落盘（无表、无 API、无界面） |
> | 成本 Tab 不显示金额 | COST-UI-01 已接入真实账本 |
> | 签名密钥需轮换 | 现役密钥与泄露值不同，但历史值仍需通过 `grant_key_version` 递增废弃 |

> 基线：`main` @ `71311ed`，2026-11-17。本文所有“当前”结论来自仓库代码、迁移、测试实跑或历史报告；没有把计划写成已实现。
>
> **接手第一件事：读 §3（最高风险）和 §6（禁止事项），再看 §7（下一步）。当前没有已授权任务，不要自行开工。**

---

## 1. 三分钟速览

| 项 | 当前值 |
|---|---|
| 仓库 | `D:\JarvisAI`，`main` |
| HEAD | `71311ed`（`feat(JW-03-R1): protect approved memories and drop the PATCH bridge`） |
| 工作区（审计开始时） | 1 项未提交修改：根 `DEVELOPMENT-HANDOFF.md`；本次未覆盖 |
| 后端测试 | **998 收集 / 995 通过 / 3 失败 / 0 skipped**（`jme/.venv/Scripts/python.exe -m pytest -q` 实跑） |
| 3 个失败 | JMR 历史失败，JW-00 时期即存在：`test_std1_duplicate_threshold_is_effectively_applied`、`test_build_metadata_fixed_keys_and_extra`、`test_std9_pause_then_resume_succeeds` |
| 前端类型检查 | `npx tsc --noEmit` 退出码 0 |
| 前端 Jest | **465 通过 / 2 失败 / 4 skipped**（全量负载）；失败文件单跑 7/7 通过，属时序波动 |
| App 形态 | Expo SDK 58 / React Native 0.88.1 / TypeScript strict；四 Tab 可用 |
| 后端形态 | FastAPI + SQLAlchemy 2 + SQLite（权威）+ 本地 Qdrant + FastEmbed |
| 数据库 | JME `schema_migrations=[1..6]`，v6 冻结；JW-01/03/P1 表走独立版本线 |
| 当前阶段 | 2.0 内部开发版：聊天 + JME 记忆闭环可用；JMR 未验收；JKG/JPA/语音/工具未实现 |
| 已授权任务 | **无**。等待负责人裁定 |
| 最高风险 | ① 从零安装 JME 无受支持初始化路径；② 签名密钥已泄露到 Git 历史且未轮换；③ 无人员级身份；④ JMR 未验收 |

### 1.1 新 Agent 阅读路径（30 分钟）

1. 本文件 §1–§7（现状、风险、禁止、下一步）。
2. [`PRODUCT-FEATURE-INVENTORY.md`](./PRODUCT-FEATURE-INVENTORY.md) §0 与 §8（到底哪些能用）。
3. [`SYSTEM-ARCHITECTURE.md`](./SYSTEM-ARCHITECTURE.md) §1–§4（运行时与一次请求的数据流）。
4. 按任务读专项：记忆 → `MEMORY-SYSTEM.md`；聊天 → `CHAT-AND-SESSION.md`；模型 → `AI-MODEL-ARCHITECTURE.md`；JMR → `JMR.md`；成本 → `COST-CENTER.md`；UI → `IOS-UI-AND-INTERACTION.md`；安全 → `SECURITY-AND-PERMISSIONS.md`。
5. 动手前读 [`DEVELOPMENT-STANDARDS.md`](./DEVELOPMENT-STANDARDS.md) §6–§10 与 [`KNOWN-ISSUES.md`](./KNOWN-ISSUES.md)。
6. 需要命令时看本文件 §8。

**如果只能读一份**：本文件足够回答“是什么、能做什么、处于什么阶段、下一步、不要做什么”；但要改代码/做验收，必须继续读专项与测试文档。

**不要相信的旧说法：**

- 根 `README.md` 曾经写「代码尚未开始」——已过时，本次已更新入口。
- `Jme/README.md` 写「无向量库、无服务端」——那是 JME-1 旧文；当前有 Qdrant 与混合检索。
- `JarvisAI-2.0-Authority-Spec.md` §5/§14.1 写「JMR/JKG/JPA 未实现」——JMR 核心库已落盘，但仍无 HTTP/UI/验收；JKG/JPA 仍为零实现。
- 任何「后端口径 998/995/3」以外的绿色结论，都要自己复跑。

---

## 2. 项目结构

```text
D:/JarvisAI/
├── app/                         # Expo Router 页面（四 Tab + Stack）
│   ├── (tabs)/                  # 对话 / 记忆 / 成本 / 设置
│   ├── chat/[id].tsx
│   ├── conversations.tsx
│   ├── jme.tsx                  # JME 候选审批 / 记忆管理
│   ├── models/, model-picker.tsx
│   ├── personas/, personas/edit.tsx
│   ├── providers/               # list / create / new / [id]
│   ├── backup.tsx               # 占位
│   ├── ledger.tsx               # 占位
│   └── recovery.tsx             # 占位
├── src/                         # 业务层（104 个 ts/tsx）
│   ├── services/ai/             # 真实聊天引擎、上下文、模型选择、Persona prompt
│   ├── services/providers/      # OpenAI-compatible adapter、SSE、目录、元数据、连接测试
│   ├── services/jme/            # JME HTTP client、检索/提取装配、上下文构建
│   ├── services/budget/         # 20 元预算守护、SQLite 账本、费用计算
│   ├── services/database/       # expo-sqlite 连接与 v1..v6 迁移
│   ├── services/repositories/   # Provider / Chat / Persona SQLite 仓储
│   ├── services/security/       # SecureStore Key/Token 存储
│   └── stores/                  # Zustand：chat / provider / persona / jme / settings
├── tests/                       # 70 个 Jest 测试文件（unit / db / integration）
├── jme/                         # Python 后端（115 个 .py）
│   ├── app/api/routes/          # HTTP 路由
│   ├── app/core/                # 错误、去重、敏感信息、生命周期策略、JME 保护
│   ├── app/database/            # ORM、迁移定义（v6 冻结）、独立 schema 安装器
│   ├── app/governance/          # P1 治理（默认关闭）
│   ├── app/jmr/                 # JMR 核心库（无 HTTP）
│   ├── app/repositories/
│   ├── app/schemas/
│   ├── app/services/            # 记忆、审批、生命周期、遗忘、修改、混合检索、抽取、反思
│   ├── tests/                   # 47 个 pytest 文件 / 998 用例
│   ├── p0_gate_dist/            # pytest11 门禁分发包
│   └── scripts/                 # 启动、LAN 测试、备份/恢复、v6 升级
├── docs/                        # 当前事实文档 + V1.0/V2.0 历史规格
├── deliverables/reports/        # 全部历史交付报告
├── deliverables/evidence/       # 测试证据（本次新增 docs-audit-*）
└── SMALL-ISSUES-BACKLOG.md      # B 类问题台账（18 项）
```

---

## 3. 最高风险与必须先知道的事

### 3.1 A-01：从零安装 JME 没有受支持的初始化路径（本次新发现，重大）

事实：

- `jme/data/jme.db` 不在 Git 中（`.gitignore` 排除数据库）。
- `jme/app/init_db.py` 现在直接 `sys.exit(2)`；`MigrationRunner.apply_pending()` / `initialize()` / `rollback_v6()` / `initialize_database()` 全部抛 `MigrationBlocked`。
- `scripts/start.ps1` 明确「不再触发数据库初始化或迁移」，`create_app()` 启动时零数据库连接。
- `scripts/upgrade_to_v6.py` 只支持 **v1..v5 已存在** 的库升级到 v6，不负责从 0 建库。
- 测试能用，是因为 `jme/tests/_fixtures/schema_factory.py` 提供了 test-only 的建库路径。

后果：

- **新克隆的仓库无法按文档从零启动一个可用的 JME**；必须拿到现有 `jme/data/jme.db`（或备份）才能跑现有功能。
- 这不是“JME 坏了”，而是 P0-03A 的 fail-closed 安全策略与“新环境可部署”之间的真实冲突。未经负责人授权，不要自行解除迁移阻断。

处置建议：单独立项“新环境初始化 / 部署引导”任务，明确是否允许一个受审计的 `initialize_new_database.py`（只允许空库、单事务、静态白名单、拒绝已有库），或明确“只支持恢复既有库”的运维边界。**本次只记录，未修改。**

### 3.2 A-02：签名密钥已泄露到 Git 历史，未轮换

- 文件：`jme/.p1_grant_key`（注意是 `jme/` 下一级）。
- 引入 commit：`2d05c68`；已推送到 `origin/main`。
- 当前树已删除（`9b48b1e` + `71311ed`），但 `git show 2d05c68:jme/.p1_grant_key` 仍可取回。
- 它是 `TrustedPrincipal.mac` / `SignedGrant.signature` 的防伪根；泄露后 JW-01/02/03 的授权链前提被削弱。
- `.gitignore` 已覆盖 `data/.p1_grant_key` 和 `.p1_grant_key`；当前未跟踪。
- **未做**：轮换密钥、改 `key_version`、改写历史、确认仓库可见性。需负责人授权。

建议命令（不是本次执行）：

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -c "import secrets; print(secrets.token_bytes(32).hex())"
# 写入 jme/data/.p1_grant_key（覆盖），重启服务
```

台账编号：`JW03-B03`。

### 3.3 A-03：没有人员级身份认证

- 所有 JME HTTP 接口只校验共享 `X-API-Token` / `Bearer`；Token 证明“持有客户端”，不证明自然人。
- 审批、遗忘、修改、生命周期审计中的 `authentication_level` 恒为 `API_TOKEN_SHARED`，`authorization_verification_result` 恒为 `NOT_VERIFIED`。
- 任何人拿到 Token 都可以自己创建并批准申请单；这是当前架构的固有限制，不是某个接口的 bug。
- 003-C 签名授权（TrustedPrincipal / SignedGrant）已在 P1 治理层实现，但**审批服务尚未接入** `SENSITIVE_PII` 双授权；且 P1 治理默认关闭。
- 禁止宣称“人员级身份认证已完成”。

### 3.4 A-04：P1 统一写入治理默认关闭，且存在已接受的进程内隔离边界

- `JME_P1_GOVERNANCE_ENABLED=0` 默认；`Container.governance` 只在启用时构建并激活。
- 三层门（ORM / Engine / DBAPI）在激活时生效；未激活时 legacy 写路径保持原行为。
- 已接受的 CONDITIONAL 限制：可执行任意 Python 的派生模块可在进程内绕过三层门；`assert_read_only()` 是自证式断言，不是隔离证据；生产需独立只读查询进程 + OS 只读句柄。
- 不要为了“让治理生效”直接打开开关：`lifecycle_service` 多处 `memory_repo.update` 会被连接级门拦，可能大范围 500。必须先做完整影响评估。

### 3.5 A-05：JMR 未通过独立验收，且没有 HTTP / iOS 入口

- `jme/app/jmr/` 当前 12 个 Python 文件（初始 8 个 + JMR-02/05/06/07 追加）；但 `main.py` / `routes/__init__.py` / `container.py` 没有装配 JMR。
- 全仓没有 `/api/v1/jmr/*` 路由，iOS 没有 JMR 页面。
- JMR-01 独立验收 `BLOCKED`（阶段 A CONDITIONAL + 十四条标准原文不在指定文件）；JMR-04 `BLOCKED`；JMR-05/06 `CONDITIONAL`；JMR-03/08 未完成；JMR-07 模块完成但未接入。
- 当前 3 个后端失败全部在 JMR 测试，且对应真实功能问题：阈值参数未按预期生效、`metadata_json.extra` 丢失、暂停后恢复重复写派生行。
- 不要把 JMR 代码存在当成“JMR 已完成”；也不要在 JMR 未验收前启动 JKG。

---

## 4. 当前实际能用的功能（用户视角）

### 4.1 对话

- 真实 OpenAI-compatible Chat Completions 流式聊天；Provider 必须已启用、Key 已存 SecureStore、模型价格已配置、预算未耗尽。
- 多会话、首条消息自动标题、SQLite 持久化、重进恢复。
- 手动选模型 / 默认模型；最近模型；模型目录（预设 + `/models` 探测 + models.dev 元数据同步）。
- 停止生成、重新生成、复制、删除单条消息、删除会话。
- Persona（5 个内置 + 自定义）：名称、简介、性格、风格、主动程度、称呼、自定义指令；只影响提示词，不授予权限。
- JME 记忆注入（可选）：聊天前检索当前消息相关记忆，最多 6–8 条 / 2400–3000 字符；失败静默降级，不阻断聊天。
- 聊天后自动提取（可选，默认关）：异步、非阻塞、同一 assistant message 去重、短消息跳过、最多 2 个并发；只产生候选，不自动写正式记忆。

### 4.2 记忆

- 底部「记忆」Tab：**只读** JME 中 ACTIVE 记忆，按 `memory_type` 筛选，前端本地搜索；不提供新建/编辑/删除。
- 设置 →「长期记忆 · JME」：地址、Token（SecureStore）、启用开关、聊天前检索、聊天后自动提取、健康检查。
- `app/jme.tsx`：候选审批（PENDING → approve/reject）与记忆列表（ACTIVE/ARCHIVED/DELETED/all）；归档、恢复、遗忘（两步：申请 → 确认）；审批走真实 JME API。
- **限制**：已审批记忆的归档/恢复需要 modification request + 两个凭据头，App 未实现，因此会 403；记忆/候选列表只取前 100 条，无分页。

### 4.3 成本

- 真实请求有预算门禁：20 元全局测试预算；50%/80%/90% 提示，100% 硬停；所有 Provider 共用；预留 → 结算；失败/取消也结算；usage 缺失标 `estimated`；过期预留按上限入账。
- Provider 管理页顶部显示真实预算状态。
- **成本 Tab 不显示任何金额**，明确写「功能未接入」；这是 2026-11-16 整改后的诚实状态，不是 bug。
- `ledger.tsx` 是占位页且没有入口。

### 4.4 设置

- 主题：跟随系统/浅色/深色，持久化到 `app_settings.ui.theme_preference`。
- Provider / Persona / 模型选择入口。
- JME 设置。
- 隐私说明、数据存储说明、版本信息。
- 文案仍有过时处：设置页 footer 写「主题偏好只保存在内存中」，subtitle 写「T1.3 的设置只保存在运行期间」，About 写「P1 / T1.3」；实际主题已持久化。属 B 类。

### 4.5 未接通的页面

- `backup.tsx`、`ledger.tsx`、`recovery.tsx`：占位页，且当前 UI 没有入口链接。备份/恢复、流水明细、数据库恢复均未实现。

---

## 5. 当前不能用 / 不要宣称

| 能力 | 真实状态 |
|---|---|
| 成本中心真实数据 | 未接入；成本 Tab 无金额 |
| 备份 / 恢复（App） | 仅占位页，无入口 |
| JME 备份/恢复 | 后端脚本存在（`backup_db.py` / `restore_db.py`），不是 App 功能 |
| JMR 用户功能 | 无 HTTP、无 UI、未验收 |
| JKG | 零代码、零表、零页面 |
| JPA | 零代码、零路由、零页面；L3–L5 永久禁止 |
| 语音 | 零代码；明确属 JarvisAI 3.0 |
| 工具调用 / 自主执行 | 零代码；聊天请求不声明 tools，不解析 tool_calls |
| 自动模型路由 | 未实现；只有手动/默认模型选择 |
| 按会话关闭记忆 | `memory_mode` 列存在但 UI/逻辑未使用；只有全局 JME 开关 |
| 人员级身份 | 无；共享 Token + `NOT_VERIFIED` |
| 新环境 JME 初始化 | 无受支持路径（A-01） |
| CI | 无 `.github/workflows` |

---

## 6. 绝对禁止事项

### 6.1 Git / 部署

1. 禁止 `git reset --hard`、`git clean`、`git checkout --`、`git stash` 等破坏工作区。
2. 禁止未经负责人明确要求 commit / push。
3. 禁止生产部署、生产数据库迁移、生产治理开关启用。
4. 禁止清理 `jme/data/`（含 token、db、密钥、Qdrant、模型缓存）。
5. 禁止改写 Git 历史来“解决”密钥泄露；轮换才是根治，历史清理需单独授权。

### 6.2 测试 / 质量

6. 禁止删除、skip、xfail 既有测试。
7. 禁止降低断言强度、修改 27/40 门禁下限、改测试让结果变绿。
8. 禁止用 `--noconftest`、`-k`、`-m`、`--ignore` 绕开门禁跑子集（会 exit 2；`--noconftest` 还会让 conftest 防线失效）。
9. 禁止把“测试通过”写成“功能正确”或“安全验收通过”。
10. 已知 3 个后端失败与 2 个前端时序失败必须如实保留；修它们需要单独任务。

### 6.3 安全 / 架构

11. 禁止绕过 JW-01 遗忘审批；`approve()` 是唯一把记忆置为 DELETED 的路径。
12. 禁止重新打开 `DELETE` / `/forget` 直删能力。
13. 禁止把客户端传入的 `actor` / `actor_label` / `server_actor` / `required_grants_json` 当身份。
14. 禁止宣称人员级身份认证已完成（必须标 `NOT_VERIFIED`）。
15. 禁止重新引入“凭据 + 客户端载荷”授权组合（JW-03-R1 删除 PATCH 桥接的原因）。
16. 禁止在未做影响评估时启用 `JME_P1_GOVERNANCE_ENABLED`。
17. 禁止把 JMR / JKG / JPA 直写 `memory_records` / `memory_candidates`；派生模块只能读投影、产出 PENDING 建议。
18. 禁止新增 v7 到 `MIGRATIONS`；新增表走独立版本线 + `CREATE ... IF NOT EXISTS`。
19. 禁止把 JKG 扩成 Neo4j / 闭包表 / 多跳推理 / 双时间链。
20. 禁止开放 JPA L3–L5 或任何自主外部执行。

### 6.4 范围 / 交付

21. 禁止顺手修 B 类问题；只追加台账。
22. 禁止擅自扩大任务范围（JMR、身份架构、iOS 其他页面、成本、备份等）。
23. 禁止未授权启动新任务。
24. 交付形态默认“一份整合报告”，不要把同一任务拆成多份互不一致的报告。

---

## 7. 当前没有已授权任务；候选任务如下

### 7.1 状态

JW-03-R1 已完成并推送；**任务已停止，本交接不构成新任务授权。** 任何开发前，让负责人填写 §7.4 边界模板。

### 7.2 候选任务（均未授权）

| 优先级 | 候选 | 内容 | 风险 / 备注 |
|---|---|---|---|
| P0 | 新环境 JME 初始化 | 解决 A-01；空库单事务建库或明确只支持恢复既有库 | 触及 P0 迁移冻结，必须负责人裁定 |
| P0 | 密钥轮换 | 生成新 `p1_grant_key`，递增 `key_version` | 旧 grant 全部失效；成本最低的真实泄露修复 |
| P0 | JMR 独立验收 / 失败修复 | 先修 3 个失败，再重跑 JMR-01 阶段 B | 不能在未验收前进 JKG |
| P1 | 前端接 modification request | 让 App 能归档/恢复已审批记忆（JW03-B01） | 功能可用性，非安全缺口 |
| P1 | 成本中心真实数据 | 接入已批准的成本读取接口 | 需先裁定 AP-08 / 账本口径 |
| P1 | 备份 / 恢复 UI | 实现 App 备份加密、恢复、迁移失败恢复 | 原计划 P6；安全敏感 |
| P1 | 人员级身份 / 003-C | 设备/交互级授权，接入审批 | 架构级，大 |
| P2 | JMR HTTP + iOS JMR 页面 | JMR-02/03 + F1 | 依赖 JMR 验收 |
| P2 | JKG Minimal | 三表四关系 | 依赖 JMR 独立验收 |
| P2 | JPA L0–L2 | 建议卡片 + 审批 | 依赖 JKG / JMR |
| P3 | 自动模型路由 | 按任务类型选模型，只降级不升价 | 当前只有手动 |
| P3 | 语音 | 输入/输出 | 明确 JarvisAI 3.0，不进 2.0 |
| P3 | 工具调用 | tools / tool_calls / 执行器 | 当前明确不做 |

### 7.3 建议优先级（仅是建议）

1. **密钥轮换**（唯一已确认的真实泄露，成本最低）。
2. **新环境 JME 初始化**（否则新 Agent / 新机器无法真正跑起来）。
3. **JMR 3 个失败修复 + 独立验收**（否则 JMR 永远是“代码在、功能不可用”）。
4. 前端 modification request（让已审批记忆可管理）。
5. 成本 / 备份（用户体验闭环）。
6. 身份 / JKG / JPA（架构级，单独批次）。

### 7.4 授权边界模板（负责人填写）

```text
任务编号：______
授权范围：______（明确列出允许修改的文件 / 接口）
明确禁止：______（明确列出不得触碰的部分）
数据库变更：允许 / 不允许
接口兼容性：必须保持 / 可调整（需说明影响）
测试要求：全量回归 / 指定新增测试
交付形式：单一整合报告（默认）
停止条件：______
```

---

## 8. 环境与命令

> **2026-11-19：当前开发机已迁移到 macOS。** 本节下方仍保留 Windows 命令作为历史环境记录。macOS 的命令、启动/停止脚本与已验证版本见根 `README.md`「快速开始」和 `jme/scripts/*_macos.sh`。

### 8.1 工具链

| 项 | 值 |
|---|---|
| Python | `jme/.venv`（本次实测 CPython 3.13.14） |
| pytest | 9.x（门禁要求 `jme-p0-gate` 已安装） |
| Node | **v24.19.0**（本次实测）；iOS-TEST-01 当时为 22.22.2 |
| npm | **11.17.0**（本次实测） |
| Expo CLI | 58.1.19 |
| 数据库 | SQLite（JME `jme/data/jme.db`；App 端 expo-sqlite） |

### 8.2 后端

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
./.venv/Scripts/python.exe -m pytest -q --junitxml=../deliverables/evidence/backend.xml
./.venv/Scripts/python.exe -m app.main     # 工厂模式；不要用 uvicorn app.main:app
```

注意：

- 门禁强制全量；`-k` / `-m` / 单文件 / `--ignore` 会 exit 2，这是拒绝，不是失败。
- `app/main.py` 是 `create_app()` 工厂，没有模块级 `app` 对象；`uvicorn app.main:app` 会 ImportError。
- 启动不会建库/迁移；见 A-01。
- `/health` 不需要 Token；其余 `/api/v1/*` 需要 `X-API-Token` 或 `Authorization: Bearer`。

### 8.3 前端

```bash
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
npx expo start --lan
```

真机：

- iPhone 与电脑同一 WLAN。
- Expo Go 扫码；JME 地址填 `http://<电脑局域网IP>:8777`，不要填 `127.0.0.1`。
- 需要 JME 时用 `JME_LAN_TEST=1` + `scripts/start_lan_test.ps1`，结束后 `stop_lan_test.ps1`。

### 8.4 Git 只读核对

```bash
git rev-parse --short HEAD
git status --porcelain
git log --oneline -5
```

---

## 9. 关键实现位置

| 主题 | 位置 |
|---|---|
| 真实聊天引擎 | `src/services/ai/chatEngine.ts` |
| 上下文裁剪 | `src/services/ai/contextBuilder.ts` |
| 模型选择 | `src/services/ai/modelSelection.ts` |
| OpenAI-compatible / SSE | `src/services/providers/openAICompatibleAdapter.ts`、`sseParser.ts` |
| Provider / 模型 / 价格仓储 | `src/services/repositories/sqliteProviderRepository.ts` |
| 预算门禁 / 账本 | `src/services/budget/budgetGuard.ts`、`sqliteBudgetLedger.ts` |
| 聊天状态 / 持久化 | `src/stores/chatStore.ts`、`src/services/repositories/sqliteChatRepository.ts` |
| JME HTTP 客户端 | `src/services/jme/jmeClient.ts` |
| JME 检索 / 提取 | `src/services/jme/memoryRetrievalService.ts`、`memoryExtractionService.ts`、`jmeProvider.ts` |
| JME 管理页状态 | `src/stores/jmeManagementStore.ts`、`app/jme.tsx` |
| 记忆 Tab 只读 | `src/stores/jmeMemoryReadStore.ts`、`app/(tabs)/memory.tsx` |
| 后端入口 | `jme/app/main.py`、`jme/app/container.py` |
| 记忆服务 | `jme/app/services/memory_service.py` |
| 候选审批 | `jme/app/services/approval_service.py`、`extraction/engine.py` |
| 生命周期 | `jme/app/services/lifecycle_service.py` |
| 遗忘审批 | `jme/app/services/forget_service.py` |
| 已审批记忆保护 | `jme/app/core/approved_protection.py`、`modification_service.py` |
| 混合检索 | `jme/app/services/hybrid_search_service.py`、`embedding.py`、`vector_store.py` |
| JMR | `jme/app/jmr/` |
| P1 治理 | `jme/app/governance/`、`jme/app/p1_gate.py` |
| 数据库定义 | `jme/app/database/migrations.py`、`models.py`；App 端 `src/services/database/migrations/` |
| 测试门禁 | `jme/tests/conftest.py`、`jme/p0_gate_dist/`、`jme/pytest.ini` |

---

## 10. 交接检查清单

接手后按顺序确认：

- [ ] `git log --oneline -5` 顶部是 `71311ed`（或负责人指定的新 HEAD）。
- [ ] `git status --porcelain` 只有负责人已知的未提交内容；不要清理。
- [ ] `cd jme && ./.venv/Scripts/python.exe -m pytest -q` 得到 998/995/3（或负责人给出的新基线）。
- [ ] `npx tsc --noEmit` 退出码 0。
- [ ] `npx jest --runInBand` 记录真实通过/失败数；不要把失败说成通过。
- [ ] 读 §3 的 A-01 ~ A-05。
- [ ] 读 §6 禁止事项。
- [ ] 读 `KNOWN-ISSUES.md` 的 A/B 台账，不擅自修。
- [ ] 需要开发时，让负责人填 §7.4 授权模板。
- [ ] 未获授权，只做只读分析或文档，不改业务代码。

---

## 11. 本次审计新增的文档与证据

| 文件 | 说明 |
|---|---|
| `JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md` | 单一整合汇总报告（根目录） |
| `docs/README.md` | 文档中心与优先级 |
| `docs/PROJECT-OVERVIEW.md` | 项目总览 |
| `docs/DEVELOPMENT-HANDOFF.md` | 本文件 |
| `docs/PRODUCT-FEATURE-INVENTORY.md` | 功能清单 |
| `docs/SYSTEM-ARCHITECTURE.md` | 架构 |
| `docs/DATABASE-DESIGN.md` | 数据库 |
| `docs/API-REFERENCE.md` | API |
| `docs/AI-MODEL-ARCHITECTURE.md` | 模型接入 |
| `docs/MEMORY-SYSTEM.md` | JME 专项 |
| `docs/CHAT-AND-SESSION.md` | 聊天/会话专项 |
| `docs/JMR.md` | JMR 专项 |
| `docs/JKG-AND-JPA.md` | JKG/JPA 专项（仅设计） |
| `docs/COST-CENTER.md` | 成本中心专项 |
| `docs/VOICE.md` | 语音专项（未实现） |
| `docs/IOS-UI-AND-INTERACTION.md` | iOS UI |
| `docs/SECURITY-AND-PERMISSIONS.md` | 安全与权限 |
| `docs/DEVELOPMENT-STANDARDS.md` | 正式决策与规范 |
| `docs/TESTING-AND-QUALITY.md` | 测试与质量 |
| `docs/DEVELOPMENT-ROADMAP.md` | 任务与路线 |
| `docs/KNOWN-ISSUES.md` | A/B 问题 |
| `docs/CHANGELOG.md` | 本次文档变更记录（追加） |
| `deliverables/evidence/docs-audit-backend.xml` | 本次后端 JUnit 证据（未提交） |
| `deliverables/evidence/docs-audit-backend.log` | 本次后端测试日志（被 `.gitignore` 忽略） |
| `deliverables/evidence/docs-audit-jest.log` | 本次前端测试日志（被忽略） |

**未修改**：业务代码、测试、数据库、运行环境、`package.json`、迁移、JMR/JKG/JPA、P0/P1 安全模块。未执行 commit / push / deploy / 迁移。

---

## 12. 尚未核实 / 证据不足的事项

| 事项 | 状态 | 说明 |
|---|---|---|
| 当前 HEAD 真机回归 | 未做 | 最近 iOS 实测在 `2d05c68`；当前 `71311ed` 未上 iPhone |
| JME 服务实跑 / OpenAPI | 未做 | 本次未启动服务；API 端点来自代码与测试 |
| 真实付费模型调用 | 未做 | 未消耗预算；聊天证据来自历史 iOS 测试 |
| 生产/其他机器 JME 数据库 | 未核实 | 只读本机 `jme/data/jme.db` 快照 |
| 当前签名密钥是否等于泄露值 | 未核实 | 未读取/比对密钥；只确认文件存在与历史泄露 |
| 仓库可见性（public/private） | 未核实 | 影响 A-02 严重度 |
| `check-secrets` 当前结果 | 未重跑 | 历史基线 3653 命中（测试假 token/研究文档）；需复核增量 |
| `expo install --check` 当前结果 | 未重跑 | 历史报告 10 个 expo 包落后 |
| 前端迁移 v1→v6 完整升级矩阵 | 未核实 | 现有测试覆盖部分场景，未做全矩阵 |
| `memory-sources` 删除返回形状 | 未实跑 | 只读代码 |
| JMR 3 个失败的根因 | 未修复/未深挖 | 测试输出足够定位现象，未改代码 |
| 首包/空闲超时是否接入聊天 | 待核实 | 模型字段存在；聊天主要用总超时 |
| 成本页未来接口 | 未定义 | AP-08 / 读取接口未批 |
| JKG/JPA 具体 API | 未定义 | 仅规格，不得编造 |
| 语音方案 | 未定义 | 明确 3.0 |

---

## 13. 本次执行模型（如实记录）

- 会话环境声明：**DeepSeek V4.1 Flash**，provider `opencode-go`，model ID `deepseek-v4.1-flash`，会话标记 `1017`。
- 版本可核实性：名称/版本来自会话运行环境声明，**无法通过仓库文件或命令行独立验证服务端具体构建**；未虚构更精确版本号。
- 未切换模型；未调用真实付费模型；未在 iPhone 上做真机测试；未启动 JME 生产服务。

---

## 14. 给下一位 Agent 的一句话

**JarvisAI 现在是一个“聊天 + JME 记忆闭环可用、但安全与治理未收口、JMR/JKG/JPA 未完成、且没有新环境引导”的内部开发版；先修真实泄露与新环境启动，再谈功能扩展。没有授权就不要改代码。**

---

*本文基线：2026-11-17，HEAD `71311ed`。所有数字可复现；命令见 §8。*
