# 已知问题与风险

> 基线：2026-11-17，HEAD `71311ed`。
> 本文只记录问题，不修问题。A/B 分类沿用项目规则：
>
> - **A 类（重大）**：核心功能、数据正确性/完整性、权限安全、数据丢失、关键流程不可用、严重回归。
> - **B 类（轻微）**：不影响核心功能的 UI 瑕疵、文案、非关键体验。
>
> 规则：只追加，不删除历史条目；未修复不得标“已解决”；修复必须有测试/实测证据。

---

## 1. A 类问题（重大）

### A-01 · 新环境 JME 无受支持初始化路径

| 项 | 内容 |
|---|---|
| 状态 | **未修复** |
| 发现方式 | 本次只读盘点（代码 + 脚本 + 迁移入口） |
| 证据 | `jme/data/jme.db` 不在 Git；`init_db.py` 直接 `sys.exit(2)`；`apply_pending()` / `initialize()` / `rollback_v6()` / `initialize_database()` 全部 `MigrationBlocked`；`scripts/start.ps1` 明确不建库；`upgrade_to_v6.py` 只支持 v5→v6 |
| 影响 | 新克隆/新机器无法按文档启动可用 JME；只能拿现有 DB 或走 test-only `schema_factory` |
| 风险 | 部署不可复现；新 Agent 可能误以为“服务能启动=功能可用” |
| 建议 | 单独立项：空库单事务初始化（静态白名单、拒绝已有库）或明确“只支持恢复既有库” |
| 约束 | 触及 P0-03A 迁移冻结，必须负责人裁定；本次未改 |

### A-02 · 签名密钥泄露到 Git 历史且未轮换

| 项 | 内容 |
|---|---|
| 状态 | **未修复**（已解除跟踪，已 `.gitignore`） |
| 台账 | `JW03-B03` |
| 证据 | `git show 2d05c68:jme/.p1_grant_key` 可取回；已推送 `origin/main`；当前树已删 |
| 影响 | 持旧密钥者可伪造 `TrustedPrincipal.mac` / `SignedGrant.signature`；JW-01/02/03 授权链前提被削弱 |
| 风险 | 若仓库 public，视为完全泄露 |
| 建议 | 生成新密钥 + 递增 `key_version`；确认仓库可见性；历史清理需单独授权 |
| 未做 | 轮换、改历史、强推、判断可见性 |

### A-03 · 无人员级身份认证（共享 Token）

| 项 | 内容 |
|---|---|
| 状态 | **已知架构缺口，未修复** |
| 证据 | 所有 JME 接口只校验共享 `X-API-Token`；审批/遗忘/修改审计 `authentication_level=API_TOKEN_SHARED`、`authorization_verification_result=NOT_VERIFIED` |
| 影响 | 无法证明“谁批准/谁遗忘”；持 Token 者可自建自批申请单 |
| 风险 | 多用户/共享设备场景不可用；不能宣称人员级授权 |
| 建议 | 003-C 设备/交互级授权；接入 `AUTH_PASSED` 与 PII 双授权 |
| 约束 | 架构级，单独批次；不得用客户端 `actor` 冒充身份 |

### A-04 · P1 统一治理默认关闭 + 进程内隔离边界

| 项 | 内容 |
|---|---|
| 状态 | **CONDITIONAL，未生产启用** |
| 证据 | `JME_P1_GOVERNANCE_ENABLED=0` 默认；`Container.governance` 仅启用时构建；三层门只在激活时生效；`projection.assert_read_only()` 不是隔离证据 |
| 影响 | 当前 legacy 写路径不受统一治理；启用后可能拦到 `lifecycle_service` 内部 update 导致 500 |
| 风险 | 不能宣称“所有原始记忆写入都经统一治理”；进程内任意 Python 可绕过 |
| 建议 | 启用前完整影响评估 + 全量/启用态 HTTP；生产硬前置独立只读查询进程 + OS 只读句柄 |
| 约束 | 禁止未评估直接开开关 |

### A-05 · JMR 未通过独立验收，3 个失败测试对应真实功能问题

| 项 | 内容 |
|---|---|
| 状态 | **未修复 / 未验收** |
| 证据 | `test_std1_duplicate_threshold_is_effectively_applied`、`test_build_metadata_fixed_keys_and_extra`、`test_std9_pause_then_resume_succeeds` 失败；JMR-01 `BLOCKED`；JMR-02 HTTP 未装配；JMR-04 `BLOCKED` |
| 影响 | JMR 不能作为用户功能；3 个失败分别是阈值参数未生效、metadata `extra` 丢失、暂停续跑重复写派生行 |
| 风险 | JMR 派生建议可能重复/丢字段；不能进入 JKG |
| 建议 | 先修 3 个失败（单独任务），再重跑 JMR-01 阶段 B；不要在未验收前接 JKG/JPA |
| 约束 | 不得删除/放宽失败测试 |

### A-06 · P0-03A 最终验收未通过（RK-01 口径冲突）

| 项 | 内容 |
|---|---|
| 状态 | **历史结论保留，未重裁** |
| 证据 | P0-03A 整改报告：最终验收不通过，唯一 P0 阻塞为 RK-01；Authority Spec §14 #10 冻结“禁止宣称已修复”；运行时插件门禁实测已闭合，但冻结条款未改 |
| 影响 | 安全验收口径不干净；不能宣称 P0-03A 通过 |
| 风险 | 文档/验收争议；不影响当前聊天主链路 |
| 建议 | 由负责人裁定 RK-01 状态；不得由开发 Agent 自行重裁 |
| 约束 | 不改冻结条款；不删除历史结论 |

---

## 2. B 类问题（轻微）

### 2.1 本次新增 B 类

| ID | 模块 | 问题 | 证据 | 影响 | 状态 |
|---|---|---|---|---|---|
| AUDIT-B01 | 前端测试 | 全量 Jest 有 2 个负载下时序失败（providerEditScreen 超时 / 找不到 Base URL）；单文件 7/7 通过 | 本次实跑 465/2/4；隔离 7/7 | 测试基线不稳定；不影响产品逻辑 | 待处理 |
| AUDIT-B02 | 设置页文案 | 仍写“主题只保存在内存”“T1.3 设置只在运行期间”“P1/T1.3”“P1/T1.6” | `app/(tabs)/settings.tsx` | 误导用户/接手者 | 待处理 |
| AUDIT-B03 | 记忆/候选列表 | 只取前 100 条，无分页 | `PAGE_SIZE=100` | 大于 100 条时显示不全 | 待处理 |
| AUDIT-B04 | JME 管理页性能 | 嵌套 FlatList + `scrollEnabled={false}`，虚拟化失效；只加了窗口参数 | iOS-REMEDIATION-01 T04 | 数据多时卡顿；无真机 FPS 证据 | 部分处理 |
| AUDIT-B05 | 汇率 | `fx.usd_cny` 只有 seed 7.2，无设置页 | `sqliteProviderRepository` | USD 价格用户无法改汇率 | 待处理 |
| AUDIT-B06 | 占位页无入口 | `/backup` `/ledger` `/recovery` 有路由但 UI 无链接 | `settings.tsx` 无链接 | 用户找不到；也不会误用 | 待处理 |
| AUDIT-B07 | 死代码 | `memoryStore.ts` / `createDemoMemories()` / `costStore.ts` 保留但页面不引用 | 代码 | 接手者可能误用 | 待处理 |
| AUDIT-B08 | 校验死代码 | `schemas/modification.py` `_check_proposed` 在 `return` 后有不可达校验 | 代码 | 服务层仍校验；仅代码质量 | 待处理 |
| AUDIT-B09 | CI | 无 `.github/workflows` | 仓库 | 质量门禁只靠本地 | 待处理 |
| AUDIT-B10 | Lint | ESLint 未安装/无配置；`expo lint` 首跑会改 package.json | iOS-TEST-01 I-06 / iOS-REMEDIATION-01 | 无法做静态风格检查 | BLOCKED |
| AUDIT-B11 | 真机证据过期 | 最近 iOS 实测在 `2d05c68`，当前 HEAD 未重测 | 报告 HEAD | 不能把旧 PASS 当当前 PASS | 待处理 |
| AUDIT-B12 | 成本页数据 | 成本 Tab 不显示真实流水（有意“未接入”） | `budget.tsx` | 用户看不到花费；但比假数据好 | 设计如此 |
| AUDIT-B13 | JME 管理页删除/恢复限制 | 已审批记忆归档/恢复 403；与 JW03-B01 同源 | `jmeClient.archiveMemory` | 用户操作失败 | 见 JW03-B01 |
| AUDIT-B14 | 备份明文 | JME 脚本备份是明文 SQLite；App 未实现加密备份 | `backup_db.py` | 文件泄露风险 | 待处理 |
| AUDIT-B15 | 依赖版本 | 10 个 expo 包落后 SDK 58 期望 patch；`expo install --check` 曾报 | iOS-TEST-01 I-03 | 潜在兼容性 | 待处理 |

### 2.2 历史 B 类台账（`SMALL-ISSUES-BACKLOG.md`，18 项）

> 原台账保留在根文件；以下为摘要，状态不改写。

| 编号 | 模块 | 摘要 | 严重度 | 状态 |
|---|---|---|---|---|
| JW02-B01 | `lifecycle_service.py` | `confirm_merge` 提交后才做向量索引，冷启动可能拖慢响应 | 轻微 | 待处理 |
| JW02-B02 | `lifecycle.py` | 四个生命周期开关只在启动读取，改环境变量需重启 | 轻微 | 设计如此 |
| JW02-B03 | `migration_service.py` | 导入允许 `skip_duplicates=false` 强制写重复 | 轻微 | 设计如此 |
| JW02-B04 | `lifecycle_service.py` | `preview_merge` 不返回 `merge_id`，需再查列表 | 轻微 | 待处理 |
| JW02-B05 | `lifecycle_service.py` | 合并/总结/修正无条数上限校验 | 轻微 | 待处理 |
| JW02-B06 | `migration_service.py` | 导入无条数上限，大文档一次性载入 | 轻微 | 待处理 |
| JW02-B07 | `lifecycle.py` 等 | 四条生命周期仍用共享 Token，无人员级身份 | 中 | 已知缺口 |
| JW01-B01 | iOS `app/jme.tsx` | 遗忘二次确认正文偏长，小屏折行多 | 轻微 | 待处理 |
| JW01-B02 | `jmeManagementStore.ts` | `unknown` 态需手动对账，无自动重试/刷新入口 | 轻微 | 待处理 |
| JW01-B03 | `forget_service.py` | 遗忘 token TTL 只能改环境变量，无设置页 | 轻微 | 待处理 |
| JW01-B04 | `forget_service.py` | `_looks_non_human` 是关键词黑名单，可被自定义 label 规避 | 轻微 | 设计如此 |
| JW01-B05 | `forget_service.py` | 向量移除在提交后 best-effort，Qdrant 不可用可能残留 | 中 | 待处理 |
| JW01-B06 | `lifecycle.py` 等 | 四条入口仍是未治理直写 | 中 | **JW-02 已处理**（保留记录） |
| JW01-B07 | `conftest.py` | `ApprovedForget` 测试助手封装两步，失败信息可能不直观 | 轻微 | 设计如此 |
| JW01-B08 | 全局 | 后端全量 3–5 分钟，门禁禁止子集，调试成本高 | 轻微 | 既有，未处理 |
| JW03-B01 | iOS `jmeClient.ts` | 已审批记忆归档/恢复需 modification request，前端未接 → 403 | 中 | 待处理 |
| JW03-B02 | `modification_service.py` | PATCH 桥接令牌语义弱于 approve | 轻微 | **JW-03-R1 已解决**（保留记录） |
| JW03-B03 | `jme/.p1_grant_key` | 签名密钥已提交并推送，需轮换 | 中 | 已解除跟踪，待裁定轮换 |

**计数**：18 项；其中 2 项已解决/已处理（JW01-B06、JW03-B02），其余保留。

---

## 3. 功能缺口（不是 bug，但不要误以为已实现）

| 缺口 | 状态 | 说明 |
|---|---|---|
| 成本中心真实数据 | 未实现 | 成本 Tab 是“未接入”状态页；Provider 页有预算 banner |
| App 备份/恢复 | 未实现 | 仅占位页；无加密备份 |
| App 恢复入口 | 未实现 | 仅占位页 |
| JMR HTTP / iOS | 未实现 | 无路由/页面 |
| JKG | 仅设计 | 零代码/零表 |
| JPA | 仅设计 | 零代码；L3–L5 禁止 |
| 语音 | 未实现 | 3.0 |
| 工具调用 | 未实现 | 无 tools/tool_calls |
| 自动模型路由 | 未实现 | 只有手动/默认 |
| 按会话关闭记忆 | 部分 | `memory_mode` 列存在，无逻辑/UI |
| 人员身份 | 未实现 | 共享 Token |
| 新环境 JME 初始化 | 未实现 | A-01 |
| CI | 未实现 | 无 workflows |

---

## 4. 风险登记（按影响）

| 风险 | 级别 | 触发条件 | 缓解 |
|---|---|---|---|
| 密钥泄露被利用 | 高 | 仓库 public / 旧副本 | 轮换；确认可见性；历史清理 |
| 新环境无法启动 | 高 | 新克隆/新机器 | 恢复既有 DB；立项初始化 |
| 无人员身份导致授权不可证 | 高 | 多用户/共享设备 | 003-C；NOT_VERIFIED 诚实标注 |
| P1 治理启用导致 500 | 中 | 直接开 `JME_P1_GOVERNANCE_ENABLED` | 影响评估；隔离库先跑 |
| JMR 重复/丢字段 | 中 | 启用 JMR | 修 3 个失败；独立验收 |
| 向量残留已遗忘记忆 | 中 | Qdrant 不可用 | `index/reconcile` |
| 成本口径不一致 | 中 | 接成本中心 | 统一账本口径 |
| 备份明文泄露 | 中 | 备份文件外泄 | 加密备份 |
| 旧 HEAD 真机 PASS 被误用 | 中 | 当前 HEAD 未重测 | 每次改动重测 |
| 测试通过被误读为验收 | 中 | 报告口径 | 明确“不等于” |
| 前端时序失败掩盖真实回归 | 低/中 | 全量运行 | 单独修测试稳定性 |
| 100 条上限导致漏数据 | 低 | 记忆 >100 | 分页 |
| 占位页被误认为功能 | 低 | 用户点不到/看到占位 | 文案/入口 |

---

## 5. 问题维护规则

1. 新增问题必须写：ID、模块、现象、证据、影响、严重度、状态、建议。
2. A 类立即报告，不擅自扩大修复范围；B 类只追加，不顺手修。
3. 修复后状态改为“已解决”，保留原记录 + 证据；不得删除。
4. 不得把“未验证”写成“已修复”。
5. 不得把“测试通过”写成“功能验收通过”。
6. 跨 HEAD 的问题要注明证据 HEAD。

---

*本文与 `SMALL-ISSUES-BACKLOG.md` 并用；历史条目以根台账原文为准。*
