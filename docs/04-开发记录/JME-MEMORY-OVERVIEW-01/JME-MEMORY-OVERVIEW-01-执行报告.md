# JME-MEMORY-OVERVIEW-01 执行报告

> 任务：基于 JME 的智能记忆汇总功能
> 日期：2026-11-18 起，2026-11-19 完成服务端 AI 整理改造
> 结论：**功能完成，自动化验证全部通过；真机验收未执行**
> 数据库：SQLite Schema **v6 冻结未变**
> Git：**未 commit / 未 push / 未 deploy**

---

## 零、这次改动的最终形态

**记忆数据来自 JME 服务端，整理用 App 本地模型，结果存在手机本地。**

- 服务端只负责「读取 + 过滤 + 分类」，不做任何 AI 调用
- App 用自己的 Provider 和默认模型整理
- 整理结果按 `source_version` 缓存在 `app_settings`
- 可选按周期自动整理（默认 24 小时，默认关闭）

**推理模型不下发 `max_tokens`。** 这是最后一次修复的核心：推理模型会先消耗
token 思考再写正文，任何固定上限都可能让正文为空。现在对推理模型完全
不发送上限字段，由供应商使用自己的默认值。

---

## 一、这个功能现在是什么

iOS 记忆页在「记忆 / 整理」切换栏下方、统计卡片上方，多了一块**记忆汇总**卡片。

它展示 7 个分类的内容：个人画像、工作与职业、兴趣与偏好、长期项目、重要经历、人物与关系、近期重点。

- 默认显示 3 个分类，可展开全部
- 点任一条摘要，直接跳到对应的原始 JME 记忆
- 显示最近更新时间、本次依据多少条生效记忆、排除了多少条

数据来自 JME 真实的 ACTIVE 记忆。当前实测：**164 条可用 / 7 条排除**。

整理方式：**App 用自己配置的模型整理**，结果存在手机本地。
可以选择「进入页面时按周期自动整理」，也可以手动点「重新整理」。

---

## 二、数据是怎么流动的

### 2.1 默认路径（免费、快速）

```
iOS 记忆页
  → MemoryOverviewPanel
  → useJmeManagementStore.loadMemoryOverview()
  → JmeClient.getMemoryOverview(token)
  → GET /api/v1/memories/overview        (X-API-Token)
  → FastAPI 路由级令牌校验
  → MemoryOverviewService.build()
  → MemoryRepository.list(status="ACTIVE")   ← 只读
  → 过滤 → 分类 → 冲突检测 → 生成 source_version
  → 命中缓存则附带模型摘要（零调用）
  → JSON
```

整条链路**零写入**，没有任何 `add` / `commit` / `update` / `delete`。

### 2.2 模型整理路径（App 本地模型，结果本地缓存）

```
iOS 点「重新整理」
  → MemoryOrganizer（App 内，使用 App 已配置的默认模型）
  → 输入：服务端返回的已过滤摘录（单条截断 120 字符）
  → 四道校验
  → 通过 → 写入 categories[].ai_summary
  → 保存到 app_settings（按 source_version 标记版本）
```

**关键点**：记忆数据由服务端提供并完成敏感过滤，**推理发生在 App 本地配置的模型**上。
不需要在服务端配置 `JME_LLM_*`，也不需要把记忆交给第二处服务。

### 2.3 定期自动整理

```
进入记忆页
  → 取服务端最新汇总（source_version）
  → 读取本地缓存
  → 版本一致？
     是 → 直接用缓存，零模型调用
     否 → 检查是否到自动整理周期
           未到 → 展示旧摘要 + 提示可重新整理
           已到 → 后台静默整理一次（不阻塞界面）
```

自动整理只在「用户开启了开关」且「记忆真的变了」且「距离上次尝试超过周期」时触发。
三个条件缺一不可，因此日常浏览不会产生模型费用。

### 2.4 失效判断

```
新增 / 更新 / 合并 / 遗忘 / 过期某条记忆
        ↓
服务端 source_version 哈希变化（id + updated_at）
        ↓
本地缓存版本不匹配 → 视为过期
        ↓
展示旧摘要（标记过期）→ 按周期或用户点击重新整理
```

不需要额外的事件通知，也不需要后台任务：哈希本身就是变更信号。

---

## 三、我在这个任务里改了什么

### 3.1 后端新增

| 文件 | 作用 |
|---|---|
| `jme/app/services/memory_overview.py` | 汇总引擎（只读、抽取式、分类、过滤） |
| `jme/app/services/memory_overview_cache.py` | 服务端可选缓存（当前 App 不走这条路径） |
| `jme/app/services/memory_overview_enricher.py` | 服务端模型整理（保留但默认不启用） |
| `jme/app/schemas/overview.py` | 响应模型（`ai_state` / `ai_generated_at`） |
| `jme/app/api/routes/overview.py` | `GET /api/v1/memories/overview` |
| `jme/tests/test_memory_overview.py` | 40 例 |
| `jme/tests/test_memory_overview_cache.py` | 10 例 |
| `jme/tests/test_memory_overview_enricher.py` | 26 例 |
| `jme/tests/test_llm_provider_content.py` | 7 例 |

### 3.2 后端修改

| 文件 | 改动 |
|---|---|
| `jme/app/api/routes/__init__.py` | 导出 `overview_router` |
| `jme/app/main.py` | 注册路由，放在 CRUD `/{memory_id}` **之前** |
| `jme/app/container.py` | 新增 `memory_overview_service`，按配置挂载 enricher |
| `jme/app/services/llm/openai_compatible.py` | 支持内容分片数组；空正文给出可定位原因 |

### 3.3 前端新增

| 文件 | 作用 |
|---|---|
| `src/types/jmeOverview.ts` | 汇总传输模型（含 `ai_state` / `ai_generated_at`） |
| `src/components/memory/MemoryOverviewPanel.tsx` | 汇总卡片（含重新整理按钮） |
| `src/services/ai/memoryOrganizer.ts` | 本地整理器（四道防编造校验） |
| `src/services/ai/localOverviewCache.ts` | 本地摘要缓存 + 周期判断 |
| `tests/unit/memoryOverviewPanel.test.tsx` | 21 例 |
| `tests/unit/memoryOrganizer.test.ts` | 20 例 |
| `tests/unit/localOverviewCache.test.ts` | 22 例 |

### 3.4 前端修改

| 文件 | 改动 |
|---|---|
| `src/services/jme/jmeClient.ts` | 新增 `getMemoryOverview()` + `mapJmeOverview()`，支持 `enrich` |
| `src/stores/jmeManagementStore.ts` | 汇总状态 + `loadMemoryOverview()` + `organizeMemoryOverview()` |
| `app/(tabs)/memory.tsx` | 插入汇总面板、跳转逻辑 |
| `app/(tabs)/settings.tsx` | 关于页入口（前序任务遗留，本次未动） |

### 3.5 文档

- `JME-MEMORY-OVERVIEW-01-REPORT.md`
- `JME-MEMORY-OVERVIEW-01-TEST-REPORT.md`
- `JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md`
- `deliverables/analysis/JME-LLM-CONFIG.md`
- `SMALL-ISSUES-BACKLOG.md`（追加 OVERVIEW01-B01~B07）

---

## 四、AI 整理的安全边界

这是整个任务里我最在意的部分。

### 4.1 模型不许编造

服务端强制四道校验，任一不通过就丢弃该分类：

1. **ID 必须真实** — 引用的 `memory_id` 必须存在于该分类，编造的直接丢
2. **不许出现新数字** — 摘要里不能有摘录中没有的数字串（长度 ≥ 2），防止编造日期、金额、年龄
3. **长度上限 220 字**
4. **必须至少引用一个 `memory_id`**

### 4.2 失败一律降级

无模型、超时、401、429、返回非 JSON、JSON 结构不对、全部分类被拒 →
**一律返回确定性摘要**，`ai_enhanced=false`，接口仍是 200。

用户永远能看到内容，不会因为模型抽风而白屏。

### 4.3 敏感信息不外流

| 机制 | 位置 |
|---|---|
| 凭据识别 | `core/sensitive.credential_categories` |
| PII 识别 | `core/sensitive.pii_categories` |
| 个人敏感类别 | `core/personal_sensitivity.categories` |
| metadata 递归扫描 | 6 层 |
| Token 脱敏 | 构造提示词前先替换 |

被排除的记忆**不会进入提示词**，模型根本看不到。排除原因只返回类别名，从不返回原文。

当前 7 条被排除，全部是 `personal_sensitive`：健康（血糖、心率、GLP-1）、财务（逾期、还款）、明确的住址隐私要求。

---

## 五、API 情况

### 5.1 新增接口

| 项目 | 值 |
|---|---|
| 方法 | `GET` |
| 路径 | `/api/v1/memories/overview` |
| 参数 | `enrich`（bool，默认 false） |
| 鉴权 | `X-API-Token` |
| 写入 | 无 |
| 响应 | `MemoryOverviewResponse` |

### 5.2 为什么必须新增

审计过现有 API，都满足不了：

| 现有接口 | 为什么不够 |
|---|---|
| `GET /memories` | 只返回分页原始记录，不分类、不去重、不做敏感过滤 |
| `GET /memories/search` | 需要查询词，做不了"全量概览" |
| `GET /memories/hybrid-search` | 依赖向量库，语义是"检索"不是"概览" |
| `GET /memories/candidates` | 待审批候选，不是权威记忆 |
| `GET /jmr/proposals` | 待审核提案，明确禁止计入汇总 |
| `GET /memories/index/status` | 只有统计，无内容 |

---

## 六、测试结果

| 项目 | 结果 |
|---|---|
| 后端 pytest | **1168 passed / 0 failed / 0 skipped** |
| 前端 Jest | **623 passed / 4 skipped**（81 套通过 + 1 套跳过） |
| TypeScript `tsc --noEmit` | **0 errors** |
| 基线对比 | 后端 +83，前端 +75 |

**没有删除、跳过或降低任何既有断言。**

### 6.1 端到端实测

| 检查 | 结果 |
|---|---|
| `GET /overview`（默认） | 200，`ai_state=none`（服务端不整理） |
| `GET /overview?enrich=true` | 200，无模型时静默降级 |
| `GET /overview?refresh=true` | 200，强制路径同样降级 |
| enrich / refresh 是否改变数据面 | `eligible_count` / `excluded_count` / `source_version` **完全一致** |
| 7 个分类的引用 ID | 全部 32 位真实 ID，无占位符 |
| 凭据标记扫描 | **0 命中** |
| 无 Token 访问 | **401** |

### 6.2 本地整理验证

本地整理器的 31 例测试覆盖：

- 采纳合法摘要
- 拒绝编造数字、拒绝编造 ID、拒绝超长
- 无密钥 / 无模型 / 无价格 / 预算不足 / 请求失败 / 空正文 **全部降级**
- **推理模型不下发 `max_tokens`**，且不重试
- 普通模型被截断时，用无上限方式重试一次
- 空记忆不调用模型
- 不改动原始 items

本地缓存的 22 例测试覆盖：损坏数据回退、序列化往返、版本匹配、
周期判断（首次即到期 / 未到 / 已到 / 周期为 0）、持久化、清空、存储失败容错。

缓存行为（current / stale / 强制刷新 / 失败不污染缓存 / 遗忘后失效）
由 10 例单元测试覆盖，使用假 enricher 验证，不依赖真实模型。

### 6.2 只读性

对 8 张表做全表快照比对，调用接口前后完全一致：

`memory_records` 183 / `memory_candidates` 24 / `memory_corrections` 69 /
`memory_summaries` 1 / `memory_merges` 3 / `memory_audit_logs` 467 /
`memory_sources` 2 / `memory_forget_requests` 2

Schema 最大版本 **6**，表 33 个、索引 38 个，未新增。

---

## 七、过程中修掉的自身问题

这部分我如实记录，因为都是我自己造成的。

| 问题 | 处理 |
|---|---|
| 初版用 `relation()` 全量比较，产生假冲突（单分类 215 对） | 收窄为姓名 / 项目状态两类可证明规则 |
| 初版「近期重点」把全部 164 条纳入 | 增加 importance ≥ 6.5 门槛 |
| 运行中的服务没加载新路由，`/overview` 被当成 `memory_id` | 重启服务后验证通过 |
| 页面无法上下滚动 | 汇总面板在 FlatList 外，移到 `ListHeaderComponent` |
| **模型整理放在客户端，后改服务端，又改回客户端** | 最终定为**客户端**：记忆由服务端提供并过滤，推理用 App 自己的模型，结果存本地 |
| **输出上限 900 token 导致 JSON 被截断** | 普通模型提到 3000 |
| **`content` 是分片数组时被当成空** | 服务端与客户端都支持拼接 |
| **空正文只显示「空内容」** | 现在区分 token 耗尽 / 只有推理 / 正文为空 / 结构错乱 |
| **推理模型 3000 token 全被思考吃掉，正文为空** | 推理模型**完全不下发 `max_tokens`**，由供应商决定上限 |
| 客户端整理器与服务端实现重复 | 删除服务端整理路径的调用，只保留客户端一条路径 |

另外：我在调试时误停过一次 JME 服务，中断了你的 iPhone 连接，随后立即重启恢复。

---

## 八、没做完的部分

### 8.1 真机验收：49 项全部 NOT TESTED

当前环境是 Windows，没有可连接的 iPhone 14 Pro。**这 49 项不通过，不能宣称任务完全验收。**

清单在 `JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md`，重点需要验证：

- 深色 / 浅色主题对比度
- 滚动性能（汇总卡片 + 长列表）
- 断网后的错误提示与重试
- 本地整理的等待体验

### 8.2 本地整理需要手动开启

默认关闭（`overviewAiEnabled: false`），避免用户不知情时产生模型费用。
开启方式：设置 → JME → 「用本地模型整理记忆汇总」。

开启后还需要 App 已配置好 Provider、API Key 和默认模型。

整理后的摘要按 `source_version` 存在手机本地，记忆未变时零调用。

---

## 九、数据库与架构边界

| 项目 | 状态 |
|---|---|
| Schema 版本 | **6，未变** |
| 新增表 / 字段 / 索引 | 0 |
| 数据库迁移 | 未执行 |
| `memory_records` 写入 | **0** |
| JMR 审核逻辑 | 未改动 |
| JMR 自动执行 | 未启用 |
| `JME_P1_GOVERNANCE_ENABLED` | 未启用 |
| 后台任务 | 未新增 |
| 重复的记忆存储体系 | 未创建 |

---

## 十、Git 最终状态

| 项目 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452`（未变） |
| commit / push / deploy | **均未执行** |
| reset / clean / stash | **均未执行** |
| 工作区 | dirty，158 项（含前序任务与本次改动） |

前序任务的修改全部原样保留，未清理、未覆盖。

---

## 十一、实际执行模型

| 项目 | 值 |
|---|---|
| 模型名称 | **DeepSeek V4.1 Flash** |
| Model ID | `deepseek-v4.1-flash` |
| Provider | `jarvis-gateway` |
| 子 Agent | 未使用 |

---

## 十二、B 类问题登记

| 编号 | 摘要 | 严重度 |
|---|---|---|
| OVERVIEW01-B01 | 「近期重点」阈值固定，不可配置 | 轻微 |
| OVERVIEW01-B02 | 分类依赖固定中文关键词表 | 轻微 |
| OVERVIEW01-B03 | 冲突识别只覆盖姓名与项目状态 | 中 |
| OVERVIEW01-B04 | 汇总分类每次实时计算，无服务端缓存 | 轻微 |
| OVERVIEW01-B05 | 本地整理默认关闭，需在设置中开启；未配置 Provider / 默认模型时无法整理 | 中 |
| OVERVIEW01-B06 | 模型输出只做规则校验，不做语义事实核验 | 中 |
| OVERVIEW01-B07 | 本地整理为一次模型请求，受 App Provider 超时约束 | 轻微 |
| OVERVIEW01-B08 | 摘要缓存存在 `app_settings`，重装 App 会丢失 | 轻微 |
| OVERVIEW01-B09 | 推理模型不下发 `max_tokens`；若供应商默认上限仍不足会截断 | 中 |
| OVERVIEW01-B10 | 自动整理周期固定 24 小时，设置页只有开关 | 轻微 |

**A 类：无。** 未发现新的数据安全问题。

---

## 十三、现在需要你做的事

**1. 在 App 里开启本地整理**

设置 → JME → 打开「用本地模型整理记忆汇总」。

开启后，进入记忆页会按周期自动整理；也可以随时点「重新整理」。

**2. 确认用于整理的模型**

使用 App 里已配置的默认模型。如果还没配 Provider 或没设默认模型，
点「重新整理」会提示具体缺什么，不会静默失败。

**3. 可选：调整自动整理周期**

默认 24 小时。记忆没变时不会重复整理，所以日常浏览不产生费用。
如需修改周期，告诉我期望值，我加一个设置项。

---

## 十四、下一步建议

1. 在 App 里开启「用本地模型整理记忆汇总」，验证一次真实整理
2. 在 iPhone 14 Pro 上执行 49 项验收
3. 真实使用一段时间后，评估关键词表是否需要扩充
4. 记忆量超过 1000 条时，考虑给服务端分类结果加缓存

---

**本任务到此结束，等待验收。不会自动开始下一项任务。**
