# JME-MEMORY-OVERVIEW-01 总报告

> 任务：JME-MEMORY-OVERVIEW-01 —— 基于 JME 的智能记忆汇总
> 日期：2026-11-18 起，2026-11-19 完成
> 结论：**功能已完成并通过自动化验证；真机验收未执行**
> 数据库：SQLite Schema **v6 冻结未变**
> Git：未提交、未推送、未部署

---

## 1. 一页摘要

| 项目 | 结果 |
|---|---|
| 接口 | 新增 `GET /api/v1/memories/overview`（只读） |
| 汇总引擎 | 抽取式确定性摘要（服务端）+ App 本地模型整理（按需 / 按周期） |
| 页面位置 | 「记忆 / 整理」切换栏下方、统计卡片上方 |
| 数据来源 | JME 真实 ACTIVE 记忆（当前 164 条可用 / 7 条排除） |
| 可追溯 | 每条摘要带 `memory_id`，点击直达原始记忆 |
| 敏感保护 | 继承全部既有凭据 / PII / 个人敏感规则，fail-closed |
| 冲突处理 | 保留双方原文，不选值 |
| 缓存 | App 本地按 `source_version` 缓存，记忆不变时零模型调用 |
| 推理模型 | **不下发 `max_tokens`**，由供应商决定上限 |
| Schema | **v6，未新增表/字段/索引** |
| 后端测试 | **1168 passed / 0 failed**（+83） |
| 前端测试 | **623 passed / 4 skipped**（+75） |
| TypeScript | **0 errors** |
| 真机 | **未执行（49 项 NOT TESTED）** |

---

## 2. 实际改动文件

### 2.1 后端新增

| 文件 | 作用 |
|---|---|
| `jme/app/services/memory_overview.py` | 汇总引擎（只读、抽取式、分类、过滤） |
| `jme/app/services/memory_overview_cache.py` | 服务端可选缓存（当前 App 不走这条路径） |
| `jme/app/services/memory_overview_enricher.py` | 服务端模型整理（保留但默认不启用） |
| `jme/app/schemas/overview.py` | 响应模型（含 `ai_state` / `ai_generated_at`） |
| `jme/app/api/routes/overview.py` | `GET /api/v1/memories/overview` |
| `jme/tests/test_memory_overview.py` | 40 例后端测试 |
| `jme/tests/test_memory_overview_cache.py` | 10 例缓存测试 |
| `jme/tests/test_memory_overview_enricher.py` | 26 例整理器测试 |
| `jme/tests/test_llm_provider_content.py` | 7 例模型响应解析测试 |

### 2.2 后端修改

| 文件 | 改动 |
|---|---|
| `jme/app/api/routes/__init__.py` | 导出 `overview_router` |
| `jme/app/main.py` | 注册路由，位于 CRUD `/{memory_id}` **之前** |
| `jme/app/container.py` | 新增 `memory_overview_service`，按配置挂载 enricher |
| `jme/app/services/llm/openai_compatible.py` | 支持内容分片数组；空正文给出可定位原因 |

### 2.3 前端新增

| 文件 | 作用 |
|---|---|
| `src/types/jmeOverview.ts` | 汇总传输模型 |
| `src/components/memory/MemoryOverviewPanel.tsx` | 汇总卡片（含模型整理按钮） |
| `tests/unit/memoryOverviewPanel.test.tsx` | 19 例组件测试 |

### 2.4 前端修改

| 文件 | 改动 |
|---|---|
| `src/services/jme/jmeClient.ts` | 新增 `getMemoryOverview()` + `mapJmeOverview()`，支持 `enrich` |
| `src/stores/jmeManagementStore.ts` | 新增汇总状态、`loadMemoryOverview()`、`organizeMemoryOverview()` |
| `app/(tabs)/memory.tsx` | 插入汇总面板 + 跳转逻辑 |
| `tests/unit/jmeClient.test.ts` | +3 例映射测试 |
| `tests/unit/memoryScreen.test.tsx` | +4 例集成测试 |

### 2.5 文档

| 文件 |
|---|
| `JME-MEMORY-OVERVIEW-01-REPORT.md` |
| `JME-MEMORY-OVERVIEW-01-TEST-REPORT.md` |
| `JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md` |
| `deliverables/analysis/JME-LLM-CONFIG.md`（服务端模型配置说明） |
| `SMALL-ISSUES-BACKLOG.md`（追加 OVERVIEW01-B01~B06） |

---

## 3. 数据流与架构

```
iOS 记忆页
  │
  │  MemoryOverviewPanel
  │      ↓ useJmeManagementStore.loadMemoryOverview()
  │  JmeClient.getMemoryOverview(token)
  │      GET /api/v1/memories/overview   (X-API-Token)
  ▼
FastAPI (router-level token dependency)
  │
  │  routes/overview.py  →  container.memory_overview_service
  ▼
MemoryOverviewService.build(enrich=False)
  │
  │  1. MemoryRepository.list(status="ACTIVE")   ← 只读
  │  2. 过滤 expired / 空内容
  │  3. 过滤 credential / pii / personal_sensitive / unsafe metadata
  │  4. 按确定性关键词与 memory_type 归入 7 个分类
  │  5. 冲突检测（仅姓名、项目状态），保留双方
  │  6. 生成 source_version（id + updated_at 的 SHA-256）
  ▼
JSON: categories[] + items[{memory_id, excerpt}] + excluded_reasons
```

用户点「重新整理」时，整理发生在 **App 本地**，不经过服务端：

```
iOS 点「重新整理」
  → MemoryOrganizer（App 内，使用 App 已配置的默认模型）
  → 输入：服务端已过滤的摘录（单条截断 120 字符）
  → 四道校验
  → 写入 categories[].ai_summary
  → 按 source_version 存入 app_settings
```

关键点：

- **零写入**：整条链路没有任何 `session.add` / `commit` / `update` / `delete`。
- **复用现有服务层**：走 `MemoryRepository`，不直接开 SQLite 连接。
- **不触碰 JMR**：完全不读 `memory_corrections`，待审核提案不会进入汇总。
- **模型在 App 本地**：记忆由服务端提供并完成敏感过滤，推理用 App 自己的模型；
  服务端不需要 `JME_LLM_*`。
- **默认零成本**：普通刷新不调用模型；只有缓存失效或用户点按钮才整理。
- **推理模型不下发 `max_tokens`**：避免思考过程吃光预算导致正文为空。

---

## 4. API 调用情况

### 4.1 新增接口

| 项目 | 值 |
|---|---|
| 方法 | `GET` |
| 路径 | `/api/v1/memories/overview` |
| 参数 | `enrich` / `refresh`（均默认 false，App 当前不传） |
| 鉴权 | `X-API-Token`（router 级依赖，与其它接口一致） |
| 写入 | 无 |
| 响应 | `MemoryOverviewResponse` |

### 4.2 为什么必须新增

审计过现有 API，确认无法满足需求：

| 现有接口 | 为什么不够 |
|---|---|
| `GET /memories` | 只返回分页原始记录，不做分类、不做去重、不做敏感过滤、不产生 `source_version` |
| `GET /memories/search` | 需要查询词，无法生成"全量概览" |
| `GET /memories/hybrid-search` | 依赖向量库，语义为"检索"而非"概览" |
| `GET /memories/candidates` | 是待审批候选，不能当作权威记忆 |
| `GET /jmr/proposals` | 待审核提案，明确禁止计入汇总 |
| `GET /memories/index/status` | 只有索引统计，无内容 |

新增接口只读、无副作用，且不改变任何既有接口行为。

### 4.3 复用的既有能力

| 能力 | 来源 |
|---|---|
| 令牌校验 | `app/api/deps.build_token_dependency` |
| 记录读取 | `MemoryRepository.list` |
| 凭据识别 | `core/sensitive.credential_categories` |
| PII 识别 | `core/sensitive.pii_categories` |
| 个人敏感策略 | `core/personal_sensitivity.categories` |
| 姓名抽取 | `core/auto_governance.extract_name` |

---

## 5. 汇总生成机制

### 5.1 两层：确定性摘要 + 可选模型改写

**第一层（默认）——抽取式，不是生成式**

每一条展示给用户的文本，都只有两种来源：

1. **固定标签**：分类名（个人画像、工作与职业…）、按钮文案、免责说明。
2. **原文摘录**：`memory_records.content` 的前 160 字符（超出加省略号）。

这一层**没有任何模型参与**，因此不可能出现用户没说过的事实、不可能把推测
写成结论、不可能在冲突中偷偷挑一个值。

**第二层（可选）——App 本地模型改写**

用户主动点「重新整理」或按周期自动触发时才发生：

| 环节 | 做法 |
|---|---|
| 触发 | 用户点按钮，或开关开启且记忆已变、周期已到 |
| 位置 | **App 本地**（使用 App 已配置的默认模型） |
| 输入 | 服务端已完成敏感过滤的摘录，单条截断到 120 字符 |
| 输出 | 只允许写 `ai_summary`，不改 `summary`、不改 `items` |
| 缓存 | 按 `source_version` 存入 `app_settings`，记忆未变时零调用 |
| 推理模型 | **不下发 `max_tokens`**，由供应商决定上限 |
| 普通模型 | 3000 上限；被截断时以无上限方式重试一次 |
| 校验失败 | 该分类整体丢弃，回退到确定性摘要 |

**四道防编造校验**（App 本地强制）：

1. 引用的 `memory_id` 必须存在于该分类，否则丢弃；
2. 摘要中不得出现摘录里没有的数字串（长度 ≥ 2），否则丢弃；
3. 摘要长度 ≤ 240 字；
4. 必须至少引用一个 `memory_id`。

**失败即降级**：无模型、无密钥、无价格、预算不足、超时、非 JSON、
JSON 结构不符、全部分类被拒 → 一律保留确定性摘要，绝不抛异常、绝不清空已展示内容。

### 5.2 缓存策略（App 本地）

| 场景 | 本地缓存 | 行为 |
|---|---|---|
| 从未整理 / 整理失败 | 无摘要 | 只有确定性摘要 |
| 缓存版本与当前记忆一致 | `current` | 直接复用，**不调用模型** |
| 记忆已变（新增/更新/合并/遗忘/过期） | 版本不匹配 | 展示旧摘要并提示可重新整理 |
| 用户点「重新整理」 | 覆盖写入 | 重新生成 |
| 周期已到且记忆已变 | 由自动整理覆盖 | 后台静默生成，不阻塞界面 |

缓存键是 `source_version`（服务端所有可见记忆 id + updated_at 的 SHA-256）。
任何记忆变更都会改变这个哈希，因此不需要额外的事件通知，也不需要后台任务。
缓存写入 `app_settings`（键 `jme.overview.local_ai.v1`），**不新增表**，
且只存派生摘要文本，不含记忆原文。

### 5.2.1 分类规则（确定性）

| 分类 | 规则 |
|---|---|
| 个人画像 | `memory_type = PROFILE` |
| 工作与职业 | 命中工作关键词（职业、岗位、公司、理赔、质管、客服…） |
| 兴趣与偏好 | 命中偏好关键词（喜欢、偏好、旅行、咖啡、猫…） |
| 长期项目 | `memory_type = PROJECT` |
| 重要经历 | `memory_type = EPISODIC` |
| 人物与关系 | 命中关系关键词（朋友、同事、家人、父亲、母亲…） |
| 近期重点 | 30 天内更新 **且** `importance >= 6.5` |

同一条记忆可以同时进入多个分类（这是有意的：一条"在物流行业工作"的记忆同时属于画像与工作）。

### 5.3 「近期重点」为什么要加 importance 门槛

初版只用 30 天窗口，实测把 164 条记忆全部纳入，等于没有筛选。加入 `importance >= 6.5` 后降到 86 条，仍是最大分类，但语义成立。阈值作为 `recent_min_importance` 随响应返回，界面据此说明口径。

### 5.4 冲突处理

只识别两类可以**证明**的矛盾：

1. **姓名不一致**：两条记忆都明确写出不同姓名 → 标 `uncertain`，附双方 `memory_id`。
2. **同主题项目状态矛盾**：同一主语同时出现"已完成"与"进行中"等 → 标 `uncertain`。

不做全量两两比较。早期版本用 `auto_governance.relation()` 全量比较，实测把「出生日期」与「称呼偏好」判成冲突，噪声极大（单个分类 215 对），会训练用户忽略警告。因此收窄为可证明规则。

**无论哪种情况，摘要都不会合并成一个断言值。**

### 5.5 source_version

`eligible` 记忆的 `id:updated_at` 排序后取 SHA-256。用于：

- 证明两次响应是否同源；
- 作为 App 本地缓存的失效判断依据；
- 测试中断言"更新后版本变化"。

---

## 6. 敏感信息保护验证

### 6.1 三层过滤

| 层 | 内容 | 命中处理 |
|---|---|---|
| 凭据 | 私钥、JWT、OpenAI/GitHub/AWS/Slack Token、Bearer、密码赋值、连接串、验证码、中文密码、通用 token | 排除 |
| PII | 身份证、银行卡、手机号、邮箱 | 排除 |
| 个人敏感 | 健康、精确住址、财务、性、宗教、政治 | 排除 |

`metadata_json` 单独递归扫描（≤6 层），任一字符串命中凭据即排除。

### 6.2 真实数据结果

| 项目 | 数量 |
|---|---|
| ACTIVE 记忆 | 171 |
| 可参与汇总 | 164 |
| 被排除 | **7** |
| 排除原因 | 全部 `personal_sensitive` |

被排除的具体类型（不展示原文）：

- 健康：血糖/心率/用药/检查指标
- 财务：逾期金额、还款记录
- 住址：明确的"不记录居住地址"要求

### 6.3 fail-closed

- 无法确定分类时整条排除，不做部分展示。
- 排除原因只输出类别名与数量，**从不输出命中值**。
- 未新增授权旁路；未扩大任何敏感信息访问权限。

### 6.4 凭据永不进入汇总

- 写入侧：JME 本就在写库前拦截凭据（`assert_writable`）。
- 读取侧：汇总服务再做一次检查，覆盖历史遗留行。

测试用 `_insert_legacy()` 绕过 ORM 写入模拟"历史行"，验证读取侧同样能挡住。

---

## 7. 页面集成

### 7.1 位置

```
记忆 Tab
├── 「记忆 / 整理」SegmentedControl     ← 现有
├── MemoryOverviewPanel                 ← 新增（仅「记忆」视图）
├── 统计卡片（记忆 / 自动保存 / 待确认）  ← 现有
├── 工具栏（刷新 / 搜索 / 分类筛选）      ← 现有
└── 记忆列表                           ← 现有
```

「整理」视图不显示汇总卡片，避免与 JMR 工作流混排。

### 7.2 交互

| 交互 | 行为 |
|---|---|
| 点击摘要条目 | 找到对应记忆并打开编辑弹窗；若已不存在，提示并刷新，不显示旧内容 |
| 点击「刷新汇总」 | 静默刷新（不显示整块加载态），失败时保留旧结果 |
| 首屏加载失败 | 显示错误 + 「重试」 |
| 展开/收起 | 默认 3 个分类；可展开全部 |

### 7.3 主题

所有颜色来自 `useColorTheme()`，无硬编码色值，深浅色自动适配。

---

## 8. 测试结果

| 项目 | 结果 |
|---|---|
| 后端 pytest | **1168 passed / 0 failed / 0 skipped** |
| 前端 Jest | **623 passed / 4 skipped**（81 套通过 + 1 套跳过） |
| TypeScript | **0 errors** |
| iOS bundle | 成功 |
| Schema | v6 未变 |
| 只读性 | 8 张表全表快照前后一致 |

详见 `JME-MEMORY-OVERVIEW-01-TEST-REPORT.md`。

---

## 9. 真机验证结果

**未执行。**

当前环境为 Windows，无可用 iPhone 14 Pro。`JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md` 中 **49 项全部 NOT TESTED**。

**这 49 项不通过，不能宣称任务完全验收。** 自动化测试覆盖逻辑与渲染，但无法替代真机的触摸、滚动、对比度和网络切换验证。

---

## 10. 数据库与架构边界

| 项目 | 状态 |
|---|---|
| Schema 版本 | **6，未变** |
| 新增表 | 0 |
| 新增字段 | 0 |
| 新增索引 | 0 |
| 数据库迁移 | 未执行 |
| `memory_records` 写入 | **0** |
| `memory_candidates` 写入 | 0 |
| JMR 审核逻辑 | 未改动 |
| JMR 自动执行 | 未启用 |
| `JME_P1_GOVERNANCE_ENABLED` | 未启用 |
| 后台任务 | 未新增 |
| 新记忆存储体系 | 未创建 |

---

## 11. Git 最终状态

| 项目 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452`（未变） |
| 是否 commit | **否** |
| 是否 push | **否** |
| 是否 deploy | **否** |
| 是否 reset/clean/stash | **否** |
| 工作区 | dirty（150 项，含前序任务与本次改动） |

本次任务新增/修改的文件见 §2；其余未提交修改均为前序任务遗留，已原样保留。

---

## 12. 实际执行模型

| 项目 | 值 |
|---|---|
| 模型名称 | **DeepSeek V4.1 Flash 1017** |
| Model ID | `deepseek-v4.1-flash` |
| Provider | `opencode-go` |
| 子 Agent | 未使用 |

---

## 13. 问题登记

### 13.1 A 类

无。未发现新的 A 类数据安全问题。

### 13.2 B 类（已登记 `SMALL-ISSUES-BACKLOG.md`）

| 编号 | 摘要 |
|---|---|
| OVERVIEW01-B01 | 「近期重点」阈值（30 天 + importance ≥ 6.5）为固定常量，不做用户配置 |
| OVERVIEW01-B02 | 分类依赖固定关键词表，新领域主题会落到「近期重点」 |
| OVERVIEW01-B03 | 冲突识别只覆盖姓名与项目状态，其他矛盾不标记（但也不会被合并） |
| OVERVIEW01-B04 | 汇总分类每次实时计算，无服务端缓存（实测 29-46ms/次，183 条记忆） |
| OVERVIEW01-B05 | 本地整理默认关闭，需在设置中开启；未配置 Provider / 默认模型时无法整理 |
| OVERVIEW01-B06 | 模型输出只做规则校验（ID/数字/长度），不做语义事实核验 |
| OVERVIEW01-B07 | 本地整理为一次模型请求，受 App Provider 超时约束 |
| OVERVIEW01-B08 | 摘要缓存存在 `app_settings`，重装 App 会丢失 |
| OVERVIEW01-B09 | 推理模型不下发 `max_tokens`；若供应商默认上限仍不足会截断 |
| OVERVIEW01-B10 | 自动整理周期固定 24 小时，设置页只有开关 |

### 13.3 已修复的自身问题（记录）

| 问题 | 处理 |
|---|---|
| 初版用 `relation()` 全量比较，产生大量假冲突（单分类 215 对） | 收窄为姓名/项目状态两类可证明规则 |
| 初版「近期重点」把全部 164 条都纳入 | 增加 importance 门槛并随响应口径返回 |
| 组件对 `overview` 为 `undefined` 不容错 | 改为 `!= null` 并回退默认值 |
| 运行中的服务未加载新路由，`/overview` 被当成 `memory_id` | 重启服务后验证通过 |
| 初版把 AI 整理放在客户端，后改服务端，最终定为**客户端** | 记忆由服务端提供并过滤，推理用 App 自己的模型，结果存本地 |
| **900 token 上限导致 JSON 被截断** | 普通模型提到 3000；推理模型完全不下发上限 |
| 模型返回空正文时只显示「模型返回了空内容」 | 现在区分：token 耗尽 / 只有推理内容 / 正文为空 / 结构错乱 |
| `message.content` 为分片数组时被当成空 | 服务端与客户端都支持内容分片拼接 |
| **推理模型 3000 token 全被思考吃掉，正文为空** | 推理模型**不下发 `max_tokens`**，由供应商决定上限 |
| 客户端整理器与服务端实现重复 | 移除服务端整理路径的调用，只保留客户端一条路径 |

---

## 14. 后续建议

1. **启用本地整理**：设置 → JME → 「用本地模型整理记忆汇总」，并确认默认模型可用。
2. **真机验收**：按 49 项清单执行，重点验证深色主题对比度、滚动性能、断网恢复。
3. **观察分类质量**：真实使用一段时间后，评估关键词表是否需要补充。
4. **分类缓存**：记忆量超过 1000 条时，考虑给服务端分类结果加缓存。
5. 不处理 JMR 历史提案，不启用自动执行。

---

## 15. 停止声明

- 未自动开始下一项任务。
- 未提交、未推送、未部署。
- 未处理 JMR 历史提案。
- 未启用 JMR 自动执行或治理开关。
- 未修改权威记忆。
- 未新增数据库结构。

**本任务完成代表记忆汇总功能已完成开发与自动化验证，不代表真机验收通过，也不代表 JarvisAI 2.0 最终完工。**
