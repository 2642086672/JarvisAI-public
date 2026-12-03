# JARVIS-NEXT-01 总报告

> 任务：JarvisAI 2.0 记忆体验重构与产品完善
> 日期：2026-11-18
> 基线 HEAD：`71311ede10b160865ffcd42d3e5117a524fde452`（`main`）
> 数据库：SQLite Schema v6（冻结）
> 结论：**CONDITIONAL PASS** —— 自动化与数据完整性通过；真机验收未执行；62 条提案未处理，等待负责人决策。

---

## 1. 完成摘要

| 方向 | 状态 | 说明 |
|---|---|---|
| A. JMR 用户端重构 | **已完成（自动化）** | 记忆 Tab → 整理 = 智能记忆整理中心；真实 API；无后端越权 |
| B. 关于 JarvisAI | **已完成（自动化）** | 动态版本/Build、平台、版权、19 个直接依赖许可证 |
| C. 62 条历史提案分析 | **已完成（只读）** | 62 条逐条分析；3 份交付文件；无任何提案/记忆变更 |
| 阶段 0 盘点 | 完成 | Git/架构/API/DB/权限/页面检查 |
| 阶段 4 验收 | 部分完成 | TS/Jest/pytest/bundle 通过；真机未执行 |

### 1.1 最重要的产品结论

1. 用户不再需要逐条审核普通记忆；整理中心只把真正无法判断的差异交给用户。
2. 62 条历史提案不是 62 个真实冲突：复核为 **真实冲突 1 / 重复表达 21 / 明确更新 0 / 不再可比 40**，其中 **9 条来源已被自动合并**。
3. 本轮没有处理任何提案；没有启用 JMR 自动执行；没有修改生产治理开关。
4. 审核身份仍是共享 API Token，无法证明具体自然人；本轮保持并明确披露，未扩权建设身份系统。

---

## 2. 阶段 0：项目状态盘点

### 2.1 Git

| 项目 | 结果 |
|---|---|
| 项目根目录 | `D:/JarvisAI` |
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452` |
| 最新提交 | `feat(JW-03-R1): protect approved memories and drop the PATCH bridge` |
| 任务前工作区 | **dirty**：大量前序任务修改与未跟踪文件 |
| 是否假设干净 | 否；全部保留 |
| 是否执行 reset/clean/stash/checkout | 否 |

任务前 `git status --short` 已保存；最终状态见 `JARVIS-NEXT-01-GIT-STATUS.md`。

### 2.2 数据库

- `jme/data/jme.db` 可读。
- `schema_migrations` 最大版本：**6**（initial → search → candidates → hybrid → lifecycle → security gate）。
- `PRAGMA user_version` 为 0（项目使用 `schema_migrations` 表，不以 user_version 表示 schema）。
- 关键计数（任务前）：

| 表 | 状态 | 数量 |
|---|---|---:|
| `memory_records` | ACTIVE | 171 |
| `memory_records` | DELETED | 5 |
| `memory_records` | MERGED | 7 |
| `memory_corrections` | PENDING | 62 |
| `memory_corrections` | REJECTED | 1 |
| `memory_corrections` | RESOLVED | 5 |
| `memory_corrections` | VOID | 1 |
| `memory_candidates` | APPROVED | 12 |
| `memory_candidates` | PENDING_AUTHORIZATION | 2 |
| `memory_candidates` | REJECTED | 10 |
| `memory_summaries` | PENDING | 1 |
| `memory_merges` | CONFIRMED | 3 |

### 2.3 架构与代码检查

- 后端：FastAPI + SQLAlchemy + SQLite；JME 权威记忆；JMR 三张派生表（`memory_summaries` / `memory_corrections` / `memory_merges`）。
- iOS：Expo Router + React Native + Zustand；四 Tab：对话/记忆/成本/设置。
- JMR 客户端：`src/services/jmr/jmrClient.ts`、`src/stores/jmrStore.ts`、`src/features/jmr/`。
- JME 客户端：`src/services/jme/jmeClient.ts`、`src/stores/jmeManagementStore.ts`。
- 已阅读：`docs/PROJECT-OVERVIEW.md`、`docs/SYSTEM-ARCHITECTURE.md`、`docs/MEMORY-SYSTEM.md`、`docs/JMR.md`、`docs/IOS-UI-AND-INTERACTION.md`、`docs/SECURITY-AND-PERMISSIONS.md`、`docs/DEVELOPMENT-STANDARDS.md`、`SMALL-ISSUES-BACKLOG.md` 等。

### 2.4 权限检查（阶段 0 结论）

| 检查 | 结果 |
|---|---|
| 服务端是否验证 Token | 是；`TokenAuth` + `hmac.compare_digest` |
| 是否只凭客户端 actor 字段就能审核 | 否；必须持有共享 Token；actor 只作为 claim |
| 共享 Token 是否导致身份不可区分 | **是，已知缺口** |
| 普通用户是否能冒充管理员 | 无管理员/角色模型；Token 持有者即授权客户端；审计标记 `NOT_VERIFIED` |
| 审核是否有审计 | 是；JMR_REVIEW + Lifecycle 审计 |
| 是否存在重复提交竞态 | 客户端有 submitting 防重；服务端 status 检查 + lifecycle 条件更新；存在窄窗口 TOCTOU（见 B 类） |
| JMR 是否直接写权威记忆 | 否；只写派生表，审核走 LifecycleService |

---

## 3. 任务 A：JMR 用户端重构

### 3.1 产品定位

从“JMR 提案与审核中心”改为 **JarvisAI 智能记忆整理中心**：

- 普通记忆由 JME 自动维护；
- 重复/明确更新由 JME 自动处理；
- JMR 只在无法安全判断时提出建议；
- 用户看到的是“发现了什么、为什么需要处理、系统做了什么、你可以怎么做、操作影响”，而不是内部算法字段。

### 3.2 信息架构

记忆 Tab 保留两个分段：

- **记忆**：浏览/搜索/修改/遗忘 JME 记忆；
- **整理**：新的智能记忆整理中心。

整理中心自上而下：

1. **概览**
   - 长期记忆、自动保存（累计）、自动合并（累计）、待确认；
   - 维护状态胶囊（维护正常/部分受限/需要检查）；
   - 最近一次整理时间；
   - 最近 10 条治理记录计数（保存/更新/合并/归档，明确标注窗口）。

2. **记忆维护状态**
   - 普通记忆自动保存；
   - 重复记忆识别；
   - 明确修改自动更新；
   - 敏感信息保护；
   - JMR 记忆反思。
   - 明确区分“功能可用”与“已经发生过治理”：无记录时显示“已启用，目前还没有自动保存”等，而不是“正常”。

3. **需要你留意**
   - JMR 待确认差异（前 3 条预览 + 展开全部）；
   - 敏感信息已保护数量（说明当前版本不提供应用内授权）；
   - JME 冲突候选（保留旧值 / 保存新内容，并明确“保存新内容会新增一条记忆，原记忆不会被删除”）。

4. **全部整理建议**
   - 按需展开；
   - 状态筛选：待确认/已确认/已忽略/已失效/全部；
   - 10 条/页，分页；
   - 卡片使用“记忆差异 / 可合并记忆 / 状态变化 / 记忆总结”，不把内部 ID 当标题。

5. **整理历史**
   - 自动保存、自动更新、自动合并、自动归档；
   - 已确认、已忽略、已失效的提案；
   - 每条标注“已完成 / 已处理 / 已失效”；
   - 待确认事项不计入已完成；
   - 由于公开契约不返回 `resolved_at`，已处理提案显示“创建于”而非伪装成处理时间。

6. **高级诊断与维护工具**（默认折叠）
   - JMR 连接、自动执行、P1 表、过期、熔断、算法版本、待审核总数；
   - 审核身份：共享 API Token / NOT_VERIFIED；
   - 维护工具：整理重复、归档过期（先预览再确认）；
   - 运行记录与暂停/恢复/取消。

7. **详情 Modal**
   - 记忆 A/B 原文、创建时间；
   - 发现时间、当前状态、来源数量、可信度（仅当真实提供）；
   - “自动覆盖/自动合并/自动删除：没有”；
   - 操作及影响：
     - CONFLICT/STATUS_CHANGE：“保留现状，结束检查”只记录判断，不改写记忆；
     - MERGE：“确认合并”由 JME 执行；
     - SUMMARY：“采纳这条总结”会写入反思记忆；
     - 拒绝/忽略只关闭建议；
   - 二次确认；
   - 高级诊断：提案 ID、来源、指纹、算法版本、任务/运行、快照。

### 3.3 交互与状态

- 加载：局部 `ActivityIndicator`，不把加载当空。
- 空数据：区分“没有待确认差异”和“JMR 不可用”。
- 网络错误：顶部 Banner + 重试；已保存记忆不受影响。
- 刷新：一次刷新 JMR 状态/提案/历史 + JME 概览/候选。
- 分页：上一页/下一页，页面状态保留。
- 防重复：`reviewPhase === submitting` 时按钮禁用；服务端仍为最终裁决。
- 后台恢复：组件重新挂载时刷新；不做本地状态伪造。
- 深色/浅色：使用主题 token；Hero 使用浅蓝/淡紫方向的双层色调，不新增渐变依赖。
- 小屏：统计卡 2×2 换行，列表卡片自适应，文本 `numberOfLines` 防止挤压。

### 3.4 权限边界

- JMR 页面只调用：
  - `GET /api/v1/jmr/status`
  - `GET /api/v1/jmr/proposals`
  - `GET /api/v1/jmr/proposals/{id}`
  - `POST /api/v1/jmr/proposals/{id}/review`
  - `GET /api/v1/jmr/runs/{task_id}` 与 pause/resume/cancel（高级）
- 未新增写入 `memory_records` / `memory_candidates` 的路径。
- 未绕过 `JMRReviewBridge` / `LifecycleService`。
- 未启用 JMR 自动执行；`automatic_execution_authorized` 仍显示真实值（当前 false）。
- 未修改 `JME_P1_GOVERNANCE_ENABLED` 或调度状态。

---

## 4. 任务 B：关于 JarvisAI

### 4.1 页面

设置 → 关于 JarvisAI（`/about`）：

- 应用图标、产品名、产品介绍；
- 应用版本、Build 编号、运行平台、运行方式、构建类型；
- 产品能力：JME、JMR、本机 SQLite、Keychain、20 元预算门禁；
- 第三方开源许可入口（`/licenses`）；
- 技术信息：Expo SDK、package.json 版本、原生 Build、Expo Go 版本（仅 Expo Go）；
- 版权：`© <当前年份> JarvisAI · 个人项目`；
- “本应用为个人自用工具，不提供账号、云同步或多人协作服务”。

### 4.2 动态版本读取

实现：`src/services/appInfo.ts`

- 应用版本：`Constants.expoConfig.version`
- Build：`Constants.ios.buildNumber`（原生 Info.plist）优先，其次 `expoConfig.ios.buildNumber` / Android versionCode
- 运行环境：`Constants.executionEnvironment` + `expoGoConfig` / `appOwnership`
- Expo SDK：`expoConfig.sdkVersion`，缺失时回退 `package.json` 的 `expo` 依赖声明并标注“项目依赖”
- package.json 版本：静态导入，单独展示
- 开发/发布：`__DEV__`
- 缺失值：`未提供`，不虚构

**未硬编码任何应用版本号。** `app.json` 原版本为 `1.0.0`，本次只增加 `ios.buildNumber: "1"`，未擅自改产品版本。

### 4.3 版本变更验证

自动化测试覆盖：

- `1.2.3 / 42` → 关于页显示 `1.2.3`、`42`；
- `2.0.0 / 7` → 显示新值，旧值消失；
- `3.1.4 / 108` → 显示新值；
- 元数据缺失 → 显示“未提供”和“开发版本”；
- package.json 版本 `1.0.0` 与 Expo SDK `58.0.0` 独立展示。

真机侧“修改 app.json 后自动更新”仍需负责人在 Expo Go/开发构建中验证（独立构建需重新打包，这是平台行为）。

### 4.4 第三方开源许可

- 脚本 `deliverables/analysis/tools/_next01_licenses.py` 从 `node_modules` 读取 **19 个直接依赖** 的真实 `name/version/license/licenseText/homepage`。
- 生成 `src/constants/thirdPartyLicenses.ts`。
- 全部 19 个直接依赖的 `license` 字段均为 MIT（以包自身声明为准）。
- 18 个包随包提供许可证全文；`expo-router` 未提供全文，页面如实说明，不编造条款。
- 许可页面支持逐项查看全文；只覆盖直接依赖，不展开传递依赖（B 类，NEXT01-B08）。

---

## 5. 任务 C：62 条历史提案只读分析

### 5.1 结果

| 分类 | 历史报告 | 本次复核 |
|---|---:|---:|
| 真实冲突 | 31 | **1** |
| 重复表达 | 4 | **21** |
| 明确更新 | 2 | **0** |
| 不再可比或可能失效 | 25 | **40** |
| 合计 | 62 | **62** |

- 来源已 MERGED：9 条（审核必然 VOID）。
- 需要用户判断：1 条（`jmr-CONFLICT-7605dbde9359b9ed`，回答风格“简洁” vs “充分”）。
- 需要进一步核查：10 条（9 条来源合并 + 1 条真实偏好）。
- 62 条全部创建于同一微秒、同一 `task_id=DEVICE-JMR-20261117-1`、同一 `run_id=device-run-1`，是**一次设备测试批量运行**，不是 62 次独立积累。
- 61 条 CONFLICT 全部标为 `WORDING_DIFF`、`confidence=0.55`；标签与置信度无法用于区分真实冲突。
- 1 条 `STATUS_CHANGE`（Expo Go vs 3.0 语音方向）为明显误配对。

### 5.2 只读保证

- SQLite `mode=ro`；只执行 SELECT。
- 未调用任何审核/治理接口。
- 未执行 SQL 写入。
- 分析前后计数完全一致（见测试报告 §5）。
- 指纹重算 62/62 一致；确定性 ID 重算 62/62 一致。

### 5.3 交付

- `JMR-HISTORICAL-62-ANALYSIS.md`
- `JMR-HISTORICAL-62-DECISION-PLAN.md`
- `JMR-HISTORICAL-62-DETAILS.csv`（62 行 / 62 唯一 ID）

---

## 6. 修改文件

### 6.1 本轮新增

| 文件 | 说明 |
|---|---|
| `app/about.tsx` | 关于页路由 |
| `app/licenses.tsx` | 许可证路由 |
| `src/features/about/AboutScreen.tsx` | 关于页 |
| `src/features/about/LicensesScreen.tsx` | 许可证列表/全文 |
| `src/services/appInfo.ts` | 动态应用元数据 |
| `src/constants/thirdPartyLicenses.ts` | 生成的许可证数据 |
| `src/features/jmr/memoryCareModel.ts` | 整理中心纯模型 |
| `tests/unit/appInfo.test.ts` | 版本读取测试 |
| `tests/unit/aboutScreen.test.tsx` | 关于页测试 |
| `tests/unit/licensesScreen.test.tsx` | 许可证测试 |
| `tests/unit/memoryCareModel.test.ts` | 整理中心模型测试 |
| `JMR-HISTORICAL-62-ANALYSIS.md` | 分析报告 |
| `JMR-HISTORICAL-62-DECISION-PLAN.md` | 决策方案 |
| `JMR-HISTORICAL-62-DETAILS.csv` | 逐条明细 |
| `deliverables/analysis/` | 分析数据/脚本/统计 |
| `deliverables/evidence/jarvis-next-01/` | 测试与 bundle 证据 |
| `JARVIS-NEXT-01-*.md` | 本任务报告 |

### 6.2 本轮修改

| 文件 | 说明 |
|---|---|
| `app.json` | iOS `buildNumber: "1"` |
| `app/_layout.tsx` | 注册 about/licenses |
| `app/(tabs)/memory.tsx` | “整理”Tab + 委派整理中心 + 修正概览标签 |
| `app/(tabs)/settings.tsx` | 关于入口、动态版本、修正过时文案 |
| `src/features/jmr/JmrWorkspace.tsx` | 重写为智能记忆整理中心 |
| `src/stores/jmrStore.ts` | 增加已结束提案历史读取 |
| `SMALL-ISSUES-BACKLOG.md` | DEVICE-B01 解决；NEXT01-B01~B09 |
| `tests/unit/jmrWorkspace.test.tsx` | 重写为整理中心测试 |
| `tests/unit/memoryScreen.test.tsx` | 适配新 Tab/委派 |
| `tests/unit/settingsScreen.test.tsx` | 关于入口/动态版本 |
| `docs/IOS-UI-AND-INTERACTION.md` | 更新页面说明 |
| `docs/JMR.md` | 修正过时说明 |
| `jme/tests/test_jmr_review_bridge.py` | 增加 2 个权限/审计测试（未跟踪文件） |

> 许多文件在任务前已有未提交修改；本轮在其上追加，未覆盖前序任务内容。完整 dirty 列表见 Git 状态报告。

---

## 7. 接口、数据库与权限

### 7.1 接口

**没有新增或修改后端 HTTP 接口、请求/响应 schema、路由或数据库结构。**

前端新增/调整的调用均为现有接口：

- `GET /api/v1/jmr/proposals?status=APPROVED|REJECTED|VOID&page_size=20`（整理历史，3 个并发只读请求）
- `GET /api/v1/jmr/status`
- `GET /api/v1/jmr/proposals`
- `GET /api/v1/jmr/proposals/{id}`
- `POST /api/v1/jmr/proposals/{id}/review`（仅在用户二次确认后）
- 既有 JME：`/auto-govern/summary`、`/candidates`、`/health` 等

### 7.2 数据库

- Schema v6 冻结；未新增表/字段/索引；未迁移；未重建；未清空。
- 未写入 `memory_records` / `memory_candidates`。
- 62 条提案仍为 PENDING。
- 详见 §9 数据完整性。

### 7.3 权限安全检查

| 检查项 | 结果 |
|---|---|
| 1. 服务端是否真正验证审核者身份 | **否**；验证的是共享 API Token；客户端 actor 不作为身份 |
| 2. 是否仅凭 actor 字段就允许审核 | **否**；无 Token 返回 401；actor 只作为 claim |
| 3. 共享 Token 是否导致身份无法区分 | **是**；已知缺口，审计 `API_TOKEN_SHARED` / `NOT_VERIFIED` |
| 4. 普通用户是否能冒充管理员 | 无角色模型；Token 持有者即可审核；单用户边界；UI 明确披露 |
| 5. 审核是否有完整审计 | **是**；JMR_REVIEW + correction 审计；actor=服务端标签，claim 单独保存 |
| 6. 是否有竞态/重复提交 | 客户端防重 + 服务端 PENDING 检查 + lifecycle 条件更新；无二次写入测试；存在窄 TOCTOU（B 类） |
| 7. 是否仅靠 UI 隐藏按钮控制权限 | 否；服务端强制 Token 与审核桥接 |
| 8. JMR 是否越权写权威记忆 | 否；只写派生表 |
| 9. 是否启用自动执行/治理开关 | 否；保持关闭 |

---

## 8. 问题分级

### 8.1 A 类

**A-1：审核者身份不可验证（既有、未修复、已披露）**

- 事实：系统只有共享 API Token，没有人员身份；任何持有 Token 的客户端都可审核。
- 服务端不把 actor 当身份：`memory_audit_logs.actor` 写 `svc:jmr-review-bridge`，客户端字符串只进入 `client_actor_claim`，`authentication_level=API_TOKEN_SHARED`，`authorization_verification_result=NOT_VERIFIED`。
- 本轮隔离/披露：
  - 整理中心与详情明确写“共享 API Token / 身份未验证”；
  - 未新增任何基于客户端 actor 的授权；
  - 新增测试固定该行为，防止未来悄悄把 claim 当身份；
  - 未启用自动执行。
- 未修复原因：修复需要新增身份系统（登录/设备身份/角色）或数据库变化；任务书要求先提交方案，不得擅自扩权。
- 建议：单独立项“人员身份与角色授权”，在此之前不要把 JMR 审核当作可证明自然人的审批。

**没有发现本轮引入的 A 类功能阻断、数据损坏、越权写入或审核认证回归。**

### 8.2 B 类（已登记 `SMALL-ISSUES-BACKLOG.md`）

| 编号 | 摘要 |
|---|---|
| NEXT01-B01 | JMR 检测器把句式相似当同一事实，产生大量误配对 |
| NEXT01-B02 | JMR 列表不返回来源预览/处理时间，列表信息有限 |
| NEXT01-B03 | 未安装 expo-application，原生版本在 OTA 场景可能不同 |
| NEXT01-B04 | 历史中已处理提案只能显示“创建于” |
| NEXT01-B05 | TTL 到期不会自动落库为 VOID，需要运行/审核触发 |
| NEXT01-B06 | 冲突候选“保存新内容”不自动归档旧记忆 |
| NEXT01-B07 | 维护工具移入高级区，可发现性下降 |
| NEXT01-B08 | 许可证只覆盖直接依赖，未展开传递依赖 |
| NEXT01-B09 | `_revalidate` 与 LifecycleService 写入之间的窄 TOCTOU 窗口 |

---

## 9. 数据完整性

| 指标 | 任务前 | 任务后 | 结论 |
|---|---:|---:|---|
| Schema 最大版本 | 6 | 6 | 不变 |
| `memory_records` ACTIVE | 171 | 171 | 不变 |
| `memory_records` DELETED | 5 | 5 | 不变 |
| `memory_records` MERGED | 7 | 7 | 不变 |
| `memory_corrections` PENDING | 62 | 62 | 不变 |
| `memory_corrections` REJECTED | 1 | 1 | 不变 |
| `memory_corrections` RESOLVED | 5 | 5 | 不变 |
| `memory_corrections` VOID | 1 | 1 | 不变 |
| `memory_candidates` APPROVED | 12 | 12 | 不变 |
| `memory_candidates` PENDING_AUTHORIZATION | 2 | 2 | 不变 |
| `memory_candidates` REJECTED | 10 | 10 | 不变 |
| `memory_summaries` PENDING | 1 | 1 | 不变 |
| `memory_merges` CONFIRMED | 3 | 3 | 不变 |

- 62 条提案仍全部 PENDING。
- 没有新增 JMR_REVIEW 审计（本轮未审核）。
- 没有修改归档、遗忘、合并或候选状态。

---

## 10. 测试与真机

### 10.1 自动化

| 项目 | 任务前 | 任务后 |
|---|---:|---:|
| TypeScript | 0 errors | **0 errors** |
| Jest | 521 passed / 4 skipped | **548 passed / 4 skipped** |
| pytest | 1083 passed | **1085 passed / 0 failed** |
| Expo iOS bundle | 未执行 | **成功（1326 modules，3.4MB）** |

详见 `JARVIS-NEXT-01-TEST-REPORT.md`。

### 10.2 真机

- **未执行**：当前 Windows 环境没有可操作的 iPhone 14 Pro / iOS 模拟器。
- 不能把历史真机报告或 Jest 渲染测试当作当前 HEAD 的真机 PASS。
- 17 项验收清单见 `JARVIS-NEXT-01-DEVICE-ACCEPTANCE.md`。
- 真机验收期间禁止确认/忽略 62 条提案（本轮未授权处理）。

---

## 11. Git 最终状态

- 未 commit、未 push、未 deploy。
- 未 reset/clean/stash/checkout。
- 未切换分支、未改写历史。
- 工作区仍 dirty，包含前序任务与本任务改动。
- 完整列表见 `JARVIS-NEXT-01-GIT-STATUS.md`。

---

## 12. 子 Agent 与模型记录

| 项目 | 实际值 |
|---|---|
| 主 Agent 模型名称 | **DeepSeek V4.1 Flash 1017** |
| Model ID | **`deepseek-v4.1-flash`** |
| Provider | **`opencode-go`** |
| 模型版本 | **V4.1 Flash 1017** |
| 子 Agent | **未使用** |
| 子 Agent 模型 | **N/A** |
| 无法确认的信息 | 无（未虚构） |

说明：本轮未启用子 Agent，所有代码、测试、分析和报告由主 Agent 完成。没有并行工作区冲突。

---

## 13. 未完成事项

1. **iPhone 14 Pro 真机验收**（17 项，全部 NOT TESTED）。
2. **62 条提案的实际处理**：本轮只分析，不执行；等待负责人决策。
3. **人员身份/角色授权**：A-1，需要独立方案。
4. **精确原生版本**：未引入 `expo-application`，OTA 场景下版本可能与原生二进制不同。
5. **传递依赖许可证 NOTICE**：当前只覆盖 19 个直接依赖。
6. **JMR 检测器改进**：误配对的根因未修，只在 UI 层让用户可判断。
7. **真机性能/可访问性**：未测 FPS、内存、VoiceOver 全流程。
8. **真实 62 条列表的 UI 分页验收**：自动化使用 mock 数据，未连真实后端在设备上翻 7 页。

---

## 14. 剩余风险

| 风险 | 级别 | 说明 |
|---|---|---|
| 共享 Token 身份不可验证 | 中/高 | 任何 Token 持有者可审核；审计只能记录 NOT_VERIFIED |
| 62 条误分类 | 中 | 语义判断由单一分析者完成；若负责人直接按 CSV 批量处理，仍可能误关真实差异 |
| 窄 TOCTOU | 中 | 来源再验证与 Lifecycle 写入不在同一事务 |
| TTL 不自动落库 | 低 | 2026-12-17 后仍需运行/审核才会 VOID |
| 真机未验证 | 中 | 滚动、键盘、深浅色、网络异常、后台恢复均未在设备上确认 |
| 独立构建版本差异 | 低 | Expo config 版本 vs 原生二进制版本 |
| 检测器继续产生噪音 | 中 | 下一轮 JMR 运行可能再次生成类似误配对 |

---

## 15. 停止声明

本轮到此停止：

- 不自动处理 62 条历史提案；
- 不自动启用 JMR；
- 不自动启用 `JME_P1_GOVERNANCE_ENABLED`；
- 不自动提交、推送或部署；
- 不进行数据库迁移；
- 不开始下一任务。

等待负责人验收与决策。

**本任务完成不代表 JarvisAI 2.0 整体项目已经最终完工。**

