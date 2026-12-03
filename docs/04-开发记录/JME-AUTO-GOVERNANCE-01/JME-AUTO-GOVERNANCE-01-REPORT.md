# JME-AUTO-GOVERNANCE-01 记忆自动治理升级报告

- 任务：JME-AUTO-GOVERNANCE-01
- 日期：2026-11-18
- 分支：`main`，基线 HEAD `71311ede10b160865ffcd42d3e5117a524fde452`
- 执行模型：DeepSeek V4.1 Flash 1017
- Provider：`opencode-chat`（模型 ID `deepseek-v4.1-flash`）
- 总结果：**PASS**（含 1 项真机复测后通过；无未隔离 A 类问题）

---

## 1. 产品原则落地

任务要求：**普通记忆自动处理，复杂记忆智能判断，敏感记忆用户授权，高风险操作严格保护。**

实现后 JME 的行为：

| 场景 | 行为 |
|---|---|
| 普通、明确、低风险事实 | 自动写入，无需逐条批准 |
| 同一事实的另一种说法 | 自动去重，不新增记录 |
| 用户明确修改（以后/现在/改成/不再/已完成） | 自动更新原记忆，保留旧值审计 |
| 多条高度等价记忆 | 自动合并为一条，其余标记 MERGED 并可追溯 |
| 同一单值属性出现不同值但无修改标记 | HOLD，候选进入「待处理」，不覆盖旧记忆 |
| 敏感信息 | PROTECTED，候选 `PENDING_AUTHORIZATION`，不写入 |
| 凭据 | DENIED，不产生候选、不落库 |
| 遗忘 | 保持两步确认与审计 |

---

## 2. 自动记忆完整调用链

```text
iOS 聊天完成
  → POST /api/v1/memories/auto-remember
  → detect_memory_intent（显式请求 / 第一人称事实 / 带年份职业经历 / 项目状态句）
  → is_fact_like（排除疑问、假设、转述、否定式记忆指令）
  → 凭据门禁 assert_writable / classify_candidate
  → 敏感性策略 personal_sensitivity.categories
  → 关系判定 relation(new, existing)：
        DUPLICATE / UPDATE / CONFLICT / INDEPENDENT
  → DUPLICATE：直接回执，不写库
  → UPDATE：LifecycleService.supersede_memory（内部作用域 auto_governance_update）
  → CONFLICT：创建 PENDING 候选，conflicts_with 指向旧记忆
  → INDEPENDENT：创建候选 → ApprovalService.review(approve)
  → 只有真实权威行存在才返回 SAVED/UPDATED
```

回执状态：`SAVED / UPDATED / MERGED / DUPLICATE / CONFLICT / PROTECTED / DENIED / NO_INTENT / NO_MEMORY / FAILED`。

---

## 3. 自动新增

### 3.1 识别范围

- 显式请求：`记住…`、`帮我记住…`、`保存到我的记忆…`、`以后记得…`、`更新我的个人信息…`、`把这个加入长期记忆…`
- 第一人称事实：`我叫…`、`我的职业是…`、`我喜欢/不喜欢…`、`我使用…`、`我平时/主要/最近/以后…`
- 带年份的职业经历：`我 2022 年起在…任职…`（仅命中职业动词时）
- 已有项目记忆的状态句：`JarvisAI 项目已完成`（必须存在同主题 ACTIVE 记忆，否则不写入）

### 3.2 明确排除

- 疑问：`吗/呢/什么/哪/谁/怎么/为什么/是否/？`
- 假设：`如果/假如/假设/要是/万一/比如/例如/可能/也许`
- 转述：`他说/她说/朋友说/听说/据说/网上说/别人说`
- 否定记忆指令：`不要记住/别保存`
- 关于记忆本身的疑问：`你还记得吗/能记住吗`

真实案例（本次修复）：`我喜欢喝什么咖啡` 曾被当成事实保存，现已返回 `NO_MEMORY`。

---

## 4. 自动去重

实现位置：`jme/app/core/auto_governance.py`。

- 先剥离填充词（平时/主要/现在/系统/用户…）与语气词（我/的/是/了…），再比较“值核心”。
- 值核心相同 → `DUPLICATE`（不新增行）。
- 一方值核心包含另一方 → `DUPLICATE`（补充细节不重复建行）。
- 姓名类先提取姓名值，姓名相同即同一事实，出生日期等附加信息不会造成误判。
- 不依赖单一关键词：`我的爱好是摄影` 与 `我平时爱好摄影` 判为同一事实。

效果：真实库中重复说法不再产生新行；设备复测确认。

---

## 5. 自动更新

### 5.1 判定条件（必须同时满足）

1. 新旧句共享**单值属性**（姓名、职业、所在地、项目状态、设备、饮品、沟通风格）之一；
2. 值核心不同；
3. 新句包含明确修改标记（以后/现在/目前/已经/改成/改为/换成/不再/更喜欢/更新为/离职/入职/完成/上线/取消…），或新句明确否定旧值（`不再喜欢…`）。

普通多值偏好（摄影、徒步）不会互相覆盖。

### 5.2 写入路径

`LifecycleService.supersede_memory()`：

- 只允许 `ACTIVE`（拒绝 DELETED/MERGED）；
- 在 `internal_write("auto_governance_update")` 作用域内写 `memory_records`；
- 写入前值快照进入 `memory_audit_logs`（action=`AUTO_UPDATE`，含 before/after/reason/source）；
- 写后重建 FTS 文本并重建向量索引；
- 失败时返回 `FAILED`，原记忆保持不变。

真机证据：`以后我更喜欢喝手冲咖啡` 更新成功；新会话问「我喜欢喝什么咖啡？」回答手冲。
真实库审计：`AUTO_UPDATE` 3 条（含 1 条缺陷修复回滚记录）。

---

## 6. 自动合并

实现：`AutoMemoryService.auto_merge()` + `LifecycleService.auto_merge_duplicates()`。

- 以“关系判定为 DUPLICATE 且属性集合相同且值核心相同”为门槛；
- 组内 2–4 条，超过则跳过；
- 合并结果取组内信息最完整的原文，不生成新事实；
- 每条来源标记 `MERGED` + `merged_into`，写 `AUTO_MERGE_SOURCE` 审计；
- 写入 `memory_merges`（CONFIRMED）记录来源与内容；
- 产品侧默认先 dry-run 预览，再二次确认执行。

真实库证据：`AUTO_MERGE_CONFIRM` 3 组、`AUTO_MERGE_SOURCE` 7 条、`MERGED` 记忆 7 条。
设备复测：两条“摄影”记忆合并为一条。

---

## 7. 过期待治理

- 只处理**自身带明确 `expires_at` 且已过期**的 ACTIVE 记忆；
- 没有 `expires_at` 的记忆永远不会因为“时间过去”被处理（任务明确禁止凭时间删除旧记忆）；
- 归档通过 `internal_write("auto_governance_expire")`，写 `AUTO_EXPIRE` 审计与归档记录，可从历史恢复；
- 默认 dry-run，产品侧需确认后才执行。

真实库现状：0 条记忆带 `expires_at`，因此当前无可处理对象（如实记录，不制造测试数据）。

---

## 8. 冲突处理

| 情况 | 处理 |
|---|---|
| 明确纠正/修改 | UPDATE（自动） |
| 单值属性不同值、无修改标记 | CONFLICT，候选 `PENDING`，不动旧记忆 |
| 多个候选同样接近 | CONFLICT（`conflict_ambiguous`），不猜 |
| 多值偏好不同 | INDEPENDENT，各自保存 |
| 旧记忆置信度更高 | 不自动覆盖（保留为冲突） |

冲突候选集中在记忆页「待处理」，可一键选择“保留旧/采用新”。

---

## 9. 敏感与凭据边界

- 健康、住址、财务、性、宗教、政治：`PROTECTED`，候选 `PENDING_AUTHORIZATION`，不写权威记忆；
- 住址策略本轮收紧为 fail-closed：`住在/居住/定居/搬家到` 都进入保护（无法可靠区分城市与门牌）；
- 凭据：`DENIED`，候选 0 行；
- 敏感内容永不进入 UPDATE 路径（先敏感性判定，后关系判定）；
- 既有 PII 双授权机制未放宽。

---

## 10. JME / JMR 权限边界

- JMR 后端、调度、审核桥接未修改；
- 自动治理全部在 JME 内完成，写 `memory_records` 只经 ApprovalService 或 LifecycleService 的内部作用域；
- JMR 62 条待审核提案**未做任何状态变更**（分析见测试报告）；
- `JME_P1_GOVERNANCE_ENABLED` 未启用，JMR 自动执行保持关闭。

---

## 11. 数据库状态

| 项目 | 值 |
|---|---|
| schema 版本 | v6 |
| 表数量 | 33（未新增） |
| 新增字段/索引/迁移 | 无 |
| ACTIVE 记忆 | 171 |
| MERGED | 7 |
| DELETED | 5 |
| 待审核 correction | 62（与任务开始时一致） |

本轮新增的是**代码级内部写作用域**（`auto_governance_update / merge / expire`），不是数据库结构。

---

## 12. iOS 交互调整（本轮追加）

用户反馈“每次提示写入很麻烦、界面繁杂”，已按以下方式改造：

1. **聊天不再弹出记忆横幅**。写入结果改为回答下方一行小字：`· 已记住` / `· 已更新记忆` / `· 已整理记忆` / `· 敏感内容未保存` / `· 记忆待确认`。
2. **记忆页合并为两栏**：`记忆` 与 `待处理`。
   - `记忆`：总数、自动写入、自动更新、搜索、列表、修改、两步遗忘；
   - `待处理`：待确认冲突（保留旧/采用新）、整理重复、清理过期、JMR 提案与人工审核。
3. **减少点击**：治理动作只保留“整理重复/清理过期”两个按钮，均先预览后确认。
4. 普通记忆不再出现任何逐条批准按钮。

---

## 13. 真机验收发现并修复的问题

| 问题 | 等级 | 处理 |
|---|---|---|
| `我喜欢喝什么咖啡` 被当作事实保存 | A | 增加疑问词过滤；错误行经两步遗忘流程删除并审计 |
| `我更喜欢喝拿铁` 覆盖了无关的 SQLite 偏好记忆 | A | UPDATE 现在要求共享单值属性；被覆盖内容已用正式服务恢复并留审计 |
| `改善岗` 中的“改”被误判为替换信号，可能覆盖职业经历 | A（上线前发现） | 否定/替换改为短语匹配 |
| 两个不同爱好被判为冲突 | B | 多值属性改为 INDEPENDENT |
| 问句检索不到咖啡记忆 | A | 去疑问词二次检索 + 关键词加权 + 扩大候选池 |
| 62 条 JMR 提案看起来全是同一 ID | B | 已在上轮修复（哈希尾段显示） |

修复后真机复测：自动保存、去重、更新、合并、敏感保护、问句召回全部通过。

---

## 14. A/B 类问题

**A 类：无未隔离问题。** 上述 A 类均已修复并复测通过。

**B 类**（已登记 `SMALL-ISSUES-BACKLOG.md`）：

- GOV-B01 自动合并阈值保守（真实近似簇可能被跳过）
- GOV-B02 自动过期依赖写入时显式设置 expires_at
- GOV-B03 合并/过期需先预览再确认
- GOV-B04 职业经历等历史事实并列保存
- GOV-B05 回答下方记忆小字不持久化，重启 App 后消失
- GOV-B06 待处理冲突卡片最多展示 3 条，其余提示“稍后处理”
- GOV-B07 敏感记忆仍无 App 内授权入口（保持 HOLD）

---

## 15. 变更文件

### 后端

新增：

- `jme/app/core/auto_governance.py`
- `jme/tests/test_auto_governance.py`

修改：

- `jme/app/core/approved_protection.py`（新增 3 个内部作用域名）
- `jme/app/core/personal_sensitivity.py`（住址 fail-closed）
- `jme/app/core/search.py`（OR 操作符、疑问词剥离）
- `jme/app/services/hybrid_search_service.py`（长问句回退检索）
- `jme/app/services/lifecycle_service.py`（supersede / auto_merge_duplicates / auto_archive_expired）
- `jme/app/services/auto_memory.py`（治理主流程、合并、过期、摘要）
- `jme/app/schemas/extraction.py`（`merged_ids`）
- `jme/app/api/routes/extraction.py`（auto-govern merge/expire/summary）
- `jme/tests/test_auto_memory.py`（冲突用例改为同属性）
- `jme/tests/test_hybrid_search.py`（长问句检索用例）

### 前端

- `src/types/jme.ts`（UPDATED/MERGED、治理类型）
- `src/types/cost.ts` 等未改
- `src/services/jme/jmeClient.ts`（治理摘要/合并/过期）
- `src/services/jme/memoryRetrievalService.ts`（问句去噪、关键词加权、候选池）
- `src/services/ai/personaPromptBuilder.ts`（禁止声称“无法记住”）
- `src/stores/chatStore.ts`（小字备注、移除横幅状态依赖）
- `src/stores/jmeManagementStore.ts`（governance 状态与动作）
- `src/components/chat/ChatList.tsx` / `MessageBubble.tsx`（回答下方小字）
- `src/features/chat/ChatScreen.tsx`（移除记忆横幅）
- `app/(tabs)/memory.tsx`（记忆/待处理两栏、冲突审批、治理入口）
- `tests/unit/memoryScreen.test.tsx`
- `tests/unit/memoryRetrievalService.test.ts`

---

## 16. 未完成 / 明确未实现

1. 62 条 JMR 提案未处理：任务只授权分析，未授权批量批准/拒绝。
2. 敏感记忆 App 内授权 UI：仍保持 HOLD（需要完整授权机制后才可实现）。
3. 自动过期当前无作用对象（真实库 0 条带 expires_at）。
4. 自动合并不会合并“细节不同”的近似记忆（安全优先）。
5. 回答小字不写入数据库，重启后不保留。

---

## 17. Git 与模型

- 未执行 commit / push / reset --hard / clean / checkout / stash；
- 工作区包含本任务与上一任务未提交改动；
- 数据库 v6 未被修改；
- 执行模型：DeepSeek V4.1 Flash 1017，Provider `opencode-chat`；
- 本任务未启用子 Agent，未产生子 Agent 模型元数据缺口。

任务到此停止，等待负责人验收。
