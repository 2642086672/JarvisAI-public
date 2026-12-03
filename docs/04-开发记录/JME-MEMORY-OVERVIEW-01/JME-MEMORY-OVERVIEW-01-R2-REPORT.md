# JME-MEMORY-OVERVIEW-01-R2 安全整改报告

> 任务：记忆汇总功能安全整改与复审（R2）
> 触发：Sonnet 5.5 独立审计发现 2 项 A 级、6 项 B 级问题，结论「不通过」
> 结论：**A1 / A2 已修复并有攻击测试证据；B-2 / B-3 / B-6 / B-7 已处理；B-4 / B-5 已说明并等待裁定**
> 数据库：SQLite Schema **v6 未变**
> Git：**未 commit / 未 push**（工作区无法安全区分本任务与其他任务文件，详见 §10）

---

## 1. 一页摘要

| 项目 | 整改前 | 整改后 |
|---|---|---|
| A1 敏感信息绕过 | 5 类绕过全部成功（审计已探测） | **全部拦截**，另有 11 条扩展形态覆盖 |
| A2 编造事实 | 6 类编造全部通过 | **全部拒绝**，含中文数字、职务升级、预测 |
| 模型摘要二次泄漏 | 未校验，可回显手机号 | **AI 摘要单独过敏感门禁** |
| B-2 遗忘后旧摘要 | 继续展示旧文本 | **旧摘要直接隐藏**，只标记 stale |
| B-3 文案混淆 | 本地整理显示「已由服务端整理」 | **如实显示「由本地模型整理」** |
| B-6 万条上限 | 静默漏数据 | 返回明确状态 |
| B-7 并发整理 | 读后写竞态 | 同步互斥 + finally 释放 |
| 后端测试 | 1168 | **1259**（新增 91 例攻击回归） |
| 前端测试 | 623 | **657** |

---

## 2. A1：敏感信息过滤绕过

### 2.1 审计证据（整改前）

审计用以下输入探测 `sensitivity_reasons`，全部返回空：

| 输入 | 问题 |
|---|---|
| `手机 138 0013 8000` | 手机号正则要求连续 11 位 |
| `密码 hunter2 用于登录` | `password_cn` 要求「是/为/:/=」 |
| `用户的月薪是三万` | 财务关键词只有「工资/年薪」 |
| `user lives at 5 Main St` | 无英文地址模式 |
| `用户邮箱 a at b dot com` | 无混淆邮箱模式 |

### 2.2 修复方案

不是"加几个关键词"，而是**三层结构**：

**第一层：文本规范化**（`core/sensitive.py`）

```python
def normalize_for_scan(text):      # NFKC：全角 → 半角
def collapse_digit_separators(text):  # 138 0013 8000 → 13800138000
```

**第二层：宽松模式扫描**（`_TOLERANT_RULES`）

针对规范化和去分隔符后的文本，覆盖：

| 类别 | 覆盖形态 |
|---|---|
| `phone_sep` | `138 0013 8000`、`138-0013-8000`、全角数字 |
| `password_cn_tolerant` | `密码 hunter2`（无分隔符）、`passcode xxx` |
| `email_obfuscated` | `a at b dot com`、`foo [at] bar [dot] com`、`foo＠bar.com` |
| `id_card_sep` / `bank_card_sep` | 带分隔符的证件号、卡号 |
| `verification_code_tolerant` | 验证码 + 分隔符 |

**第三层：形状规则**（`core/personal_sensitivity.py` 的 `_SHAPE_RULES`）

不依赖关键词的句式识别：

| 类别 | 规则 |
|---|---|
| `home_address` | `5 Main St` / `12 Oak Avenue` / `xx路xx号` / `lives at ...` |
| `finance` | `月薪三万` / `月收入 3 万` / `30000 元` / `30k` / `年薪二十万` |

同时扩充关键词：月薪、月收入、年收入、月工资、到手工资、薪水、薪酬、奖金、分红、股票期权、净资产、欠款、花呗、借呗；英文 monthly pay / annual income / net worth / paycheck。

### 2.3 关键实现细节

**类别归属严格区分**：`password_cn_tolerant` 和 `verification_code_tolerant` 归入**凭据**，不计入 PII。这样排除原因能正确显示为 `credential` 而不是 `pii`。

**fail-closed**：`contains_sensitive()` 现在同时检查精确扫描和宽松扫描，任一命中即拒绝。

**脱敏不残留**：新增 `_TOLERANT_REDACT`，匹配**整个跨度**（含分隔符），所以 `redact("手机 138 0013 8000")` 输出 `手机 [REDACTED]`，不会留下数字。

**模型摘要二次门禁**（整改中发现的新缺陷）：

审计未覆盖这一点。模型是**不可信的写作者**——它可以复述一条已被过滤记忆里的手机号，或自己编一个。所以 `_sanitize_ai_summaries()` 对每个 `ai_summary` 施加与记忆相同的门禁，命中即移除并回退到确定性原文。

### 2.4 攻击测试证据

**文件**：`jme/tests/test_sensitive_bypass_r2.py`（11 个测试函数，含参数化共 30+ 用例）

审计的 5 个原始绕过输入全部被标记：

```
'手机 138 0013 8000'      → pii= ['phone_sep']
'密码 hunter2 用于登录'    → cred= ['password_cn_tolerant']
'用户的月薪是三万'          → pers= ['finance']
'user lives at 5 Main St'  → pers= ['home_address']
'用户邮箱 a at b dot com'  → pii= ['email_obfuscated']
```

扩展形态（空格、短横、点号、全角、`[at]`、`[dot]`）全部拦截。

**误过滤验证**：7 条普通记忆（跑步、物流理赔、喝咖啡、记账工具、爬山、养猫、学游泳）全部返回空类别，没有过度过滤。

**端到端验证**（`jme/tests/test_memory_overview_r2_leak.py`）：

| 验证项 | 结果 |
|---|---|
| 敏感记忆不出现在 categories | 通过 |
| 敏感记忆计入 excluded_count | 通过 |
| API 响应体不含绕过值 | 通过 |
| 普通记忆仍为 eligible | 通过 |
| 缓存摘要含敏感值时被拦截 | 通过 |
| 排除原因不含具体值 | 通过 |

**生产库实测**（`deliverables/analysis/tools/_r2_leak_check.py`）：

```
excluded_count=11 reasons={'personal_sensitive': 11}
leak patterns found: 0
enrich leak patterns found: 0
no token: 401
```

排除数从整改前的 7 条升至 11 条 —— 新增 4 条是之前漏掉的。

### 2.5 日志

不输出敏感原文：
- `sensitivity_reasons()` 只返回类别名
- `_sanitize_ai_summaries()` 只记录"丢弃了 N 条"，不记录内容
- `LLMError` 文本由 provider 构造，不含记忆内容

---

## 3. A2：AI 摘要编造事实

### 3.1 审计证据（整改前）

源记忆：`用户在物流行业做理赔，2020 年入职`

| 被接受的编造 | 为什么漏掉 |
|---|---|
| `用户是物流公司的高级总监` | 无阿拉伯数字 |
| `用户五年前入职` | 中文数字不校验 |
| `用户入职于二零二零年，月薪三万` | 中文数字不校验 |
| `用户在2020年入职后升任主管` | 2020 在源中出现，职务词不校验 |
| `用户未来一定会继续晋升` | 预测不校验 |
| `用户年薪超过30万元` | 30 是单位数，旧规则只查 ≥2 位 |

### 3.2 修复方案

新增模块 `jme/app/services/summary_fact_check.py`（服务端）与
`src/services/ai/summaryFactCheck.ts`（App 端，逻辑镜像）。

三项独立检查，任一命中即拒绝：

**1. 数字按值比对，中文数字也解析**

```python
def chinese_numeral_value(run):  # 三万 → 30000，二零二零 → 2020
```

支持两种形式：
- **单位形式**：`三万` / `二十` / `一千零五`
- **逐位形式**：`二零二零` = 2020（年份常这样写）

这一点很重要：如果只算术形式，`二零二零` 会被算成 0，日期就绕过了。

**2. 职务升级**

摘要声称职级词（总监、主管、经理、总裁、升任、晋升、提拔、senior、director…）
但源记忆一个职级词都没有 → 拒绝。

**3. 未来预测**

`一定会` / `必将` / `未来将` / `必定` / `will definitely` 等 → 直接拒绝。
记忆摘要不允许预测。

### 3.3 关键实现细节

**避免误杀**：`一定` / `一起` / `一些` / `第一` 是词不是数量，`_is_idiomatic()` 会跳过单字。
否则每条摘要都会被拒，功能永远不可用。

**同值不同写法不误判**：`2020` 与 `二零二零` 同为 2020，不视为编造。
但 `二零一九` 与源中的 `2020` 不同，正确拒绝。

**提示词同步加强**：给模型的指令新增三条硬性规则（禁止职务升级、禁止中文数字、禁止预测）。

### 3.4 攻击测试证据

**文件**：`jme/tests/test_summary_fact_check_r2.py`（15 个测试函数，参数化共 40+ 用例）

```
'用户是物流公司的高级总监'      → title_escalation
'用户五年前入职'                → unsupported_numeral
'用户入职于二零二零年，月薪三万'  → unsupported_numeral
'用户在2020年入职后升任主管'     → title_escalation
'用户未来一定会继续晋升'         → prediction
'用户年薪超过30万元'            → unsupported_numeral
```

**合法摘要正常通过**：

```
'用户在物流行业从事理赔工作'              → None
'用户于 2020 年入职，在物流行业做理赔'     → None
'用户的工作与物流理赔相关'                → None
```

**App 端**：`tests/unit/summaryFactCheck.test.ts`，同一批审计用例全部拒绝。

### 3.5 展示层保护

- UI 新增提示：**「AI 整理内容，可能存在误差，请以原始记忆为准」**
- 原始记忆查看入口保留（点击任一摘要跳到对应 `memory_id`）
- 验证失败时回退到确定性原文摘录
- 缓存不保存无效摘要（校验在写入前完成）
- 未放宽任何验证规则

---

## 4. B-2：遗忘后旧摘要

### 4.1 修复

**服务端**（`memory_overview.py`）：

整改前：`stale` 状态仍套用旧摘要文本。
整改后：`stale` 状态**只标记，不套用**。旧摘要一律隐藏。

```python
elif cache_entry is not None and not cache_entry.is_current(source_version):
    ai_state = "stale"     # 标记
    # 不再 attach 旧摘要
```

**App 端**（`localOverviewCache.ts`）：

`applyLocalSummary()` 增加版本校验：版本不一致直接返回原 overview，不套用任何旧文本。

### 4.2 测试证据

**文件**：`jme/tests/test_memory_overview_forget_r2.py`

| 测试 | 断言 |
|---|---|
| `test_forgotten_memory_hides_the_cached_summary` | 遗忘后 `ai_summary` 完全不存在，`item_count == 0` |
| `test_reorganising_after_forget_cannot_cite_the_forgotten_id` | 重新整理时模型输入不含已遗忘 id |
| `test_forget_changes_the_source_version` | 遗忘改变 `source_version` |

App 端：`tests/unit/localOverviewCache.test.ts` 新增「refuses to apply a summary from a different memory version」。

---

## 5. B-3：整理来源文案

### 5.1 整改前

`MemoryOverviewPanel.tsx` 显示「已由服务端整理」，但实际是 App 本地模型整理。

### 5.2 整改后

四种状态如实区分：

| 状态 | 界面显示 |
|---|---|
| 本地模型整理完成 | 「由本地模型整理（模型名）」+「AI 整理内容，可能存在误差」 |
| 服务端整理（当前不走） | 「由服务端模型整理」 |
| 缓存命中 | 沿用上述来源标签 |
| 缓存失效 | 「记忆已有更新，旧摘要已隐藏，可点『重新整理』」 |
| 未整理 | 只显示确定性摘要，无来源标签、无免责提示 |

`LocalOverviewSummary` 新增 `source: 'local' | 'server'` 字段，默认 `local`。

### 5.3 测试证据

`tests/unit/memoryOverviewPanel.test.tsx` 新增：
- `shows the AI accuracy disclaimer whenever a summary is model-written`
- `does not claim a source when only the deterministic excerpt is shown`

`tests/unit/localOverviewCache.test.ts` 断言 `source === 'local'`。

---

## 6. B-4：架构说明（不擅自删除）

### 6.1 App 当前实际调用路径

```
iOS 记忆页
  → JmeManagementStore.loadMemoryOverview()
  → JmeClient.getMemoryOverview(token)          ← 不传 enrich / refresh
  → GET /api/v1/memories/overview
  → MemoryOverviewService.build(enrich=False)
  → 只读 + 过滤 + 分类，零模型调用
  → 返回确定性摘要
App 本地整理
  → MemoryOrganizer（App 已配置的默认模型）
  → 四道 + 三项校验
  → 存 app_settings
```

**App 是主路径，服务端 enrich 不被 App 调用。**

### 6.2 服务端 enrich 路径的用途

`?enrich=true` / `?refresh=true` 目前是**供其他客户端或将来改用服务端整理时使用**的能力。

### 6.3 安全性检查

| 项目 | 状态 |
|---|---|
| 敏感过滤执行顺序 | 过滤在 enricher 之前，正确 |
| 模型输入 | 只发 `excerpt`（≤120 字符）、`memory_id`、标题 |
| 模型输出校验 | 已加 A2 三项检查 |
| 摘要二次敏感门禁 | 已加（§2.3） |
| 预算控制 | 用服务端 `JME_LLM_*` 自己的 BudgetGuard |
| 鉴权 | 路由级 `X-API-Token` |
| 限流 | **无** |
| single-flight | **无** |

### 6.4 重复实现的风险与建议

**现状**：同一套校验规则存在两份实现（Python + TypeScript），必须手工保持同步。

**建议**（等待授权，不擅自执行）：
- 若确定 App 本地整理是唯一路径 → 删除服务端 enricher 与缓存，减少一半维护面
- 若将来要多设备共享整理结果 → 保留服务端路径，删除 App 端整理
- **不建议两条路径长期并存**

---

## 7. B-5：模型选择

| 要求 | 实现 |
|---|---|
| 使用 App 默认模型 | `resolveChatSelection(repo, null)` → 会话模型 → 默认模型 → 首个启用模型 |
| 显示实际模型 | 界面「由本地模型整理（DeepSeek Chat）」 |
| 记录选择来源 | `resolveChatSelection` 的优先级链是确定的；`OrganizeOutcome.model` 携带实际名称 |
| 失败明确降级 | `no_model` / `no_api_key` / `price_missing` / `budget` / `request_failed` / `invalid_output` 各有独立文案 |
| 不静默切换模型 | 未实现任何 fallback 到其他 Provider 的逻辑 |
| 费用进成本统计 | `budget.reserve()` + `budget.settle(error.note='memory_overview')` |

**待你确认**：审计提出的「当前模型」定义问题。当前实现是「默认模型」，不是「当前会话所选模型」。如果你希望跟随会话，需要改一行传入 `preferredModelId`。

---

## 8. B-6 / B-7

### 8.1 B-6：10000 条上限

**当前限制**：`MemoryOverviewService._active_records()` 用固定 `page_size=10_000`，无分页。

**整改**：达到上限时返回明确状态，不静默漏数据。

```python
"truncated": len(records) >= MAX_RECORDS_SCAN,
"max_records_scan": MAX_RECORDS_SCAN,
```

**规模风险**（写入报告，不进行大规模分页重构）：
- 当前 183 条记忆，远低于上限
- 超过 10000 条时，`truncated=true` 会提示界面
- 真正的分页/增量方案需要独立任务授权

### 8.2 B-7：并发整理

**整改前**：`if (get().memoryOverviewOrganizing) return;` 是读后写，两个并发调用可能同时通过。

**整改后**：模块级同步布尔标志 `organizeInFlight`。

```ts
if (organizeInFlight) return;
organizeInFlight = true;
try { ... } finally { organizeInFlight = false; }
```

所有退出路径都释放：
- 正常成功 → finally
- 模型失败 → catch + finally
- **开关未开启 → 提前 return 前显式释放**
- 汇总未加载 → 在设置标志前 return

`memoryOverviewOrganizing` 仍保留，用于界面禁用按钮。

---

## 9. 修改文件清单

### 9.1 后端新增

| 文件 | 作用 |
|---|---|
| `jme/app/services/summary_fact_check.py` | A2 三项检查（数字/职务/预测） |
| `jme/tests/test_sensitive_bypass_r2.py` | A1 攻击回归（11 函数 / 30+ 用例） |
| `jme/tests/test_summary_fact_check_r2.py` | A2 攻击回归（15 函数 / 40+ 用例） |
| `jme/tests/test_memory_overview_r2_leak.py` | 端到端泄漏验证 |
| `jme/tests/test_memory_overview_forget_r2.py` | B-2 遗忘语义 |

### 9.2 后端修改

| 文件 | 改动 |
|---|---|
| `jme/app/core/sensitive.py` | 规范化 + 宽松扫描 + 宽松脱敏；恢复 `categories()` |
| `jme/app/core/personal_sensitivity.py` | 财务关键词扩充 + 地址/薪资形状规则 |
| `jme/app/services/memory_overview.py` | B-2 隐藏旧摘要；A1 摘要二次门禁；B-6 截断标记 |
| `jme/app/services/memory_overview_enricher.py` | 接入 A2 检查；提示词新增三条禁令 |
| `jme/app/schemas/overview.py` | `truncated` / `max_records_scan` 字段 |
| `jme/tests/test_memory_overview_cache.py` | B-2 断言更新 |

### 9.3 App 新增

| 文件 | 作用 |
|---|---|
| `src/services/ai/summaryFactCheck.ts` | A2 三项检查（镜像实现） |
| `tests/unit/summaryFactCheck.test.ts` | A2 前端攻击回归 |

### 9.4 App 修改

| 文件 | 改动 |
|---|---|
| `src/services/ai/memoryOrganizer.ts` | 接入 A2 检查；提示词新增三条禁令 |
| `src/services/ai/localOverviewCache.ts` | B-2 版本校验；B-3 来源字段 |
| `src/components/memory/MemoryOverviewPanel.tsx` | B-3 如实来源；「可能存在误差」提示；stale 文案 |
| `src/stores/jmeManagementStore.ts` | B-7 同步互斥 |
| `tests/unit/memoryOverviewPanel.test.tsx` | 新增免责与来源测试 |
| `tests/unit/localOverviewCache.test.ts` | 新增版本校验测试 |

---

## 10. 全量测试结果

### 10.1 真实执行

| 命令 | 结果 |
|---|---|
| `jme\.venv\Scripts\python.exe -m pytest -q` | **1259 passed / 0 failed / 0 skipped** |
| `npx jest --runInBand --silent` | **82 suites passed / 1 skipped；657 tests passed / 4 skipped / 661 total** |
| `npx tsc --noEmit` | **0 errors** |
| `npx expo export --platform ios` | **成功**，`entry-*.hbc` **3.5MB** |

### 10.2 后端

后端全量门禁要求 `collect_only=False`，因此单文件运行会被 P0-03A 拒绝。最终全量结果见 `deliverables/evidence/jarvis-next-01/R2-pytest6.log`。

**1259 collected / 1259 executed / 1259 passed / 0 failed / 0 skipped**
（P0-03A 门禁专项 67/67 通过）

### 10.3 攻击测试专门结果

| 测试文件 | 用例数 | 结果 |
|---|---|---|
| `test_sensitive_bypass_r2.py` | 30+ | 全部通过 |
| `test_summary_fact_check_r2.py` | 40+ | 全部通过 |
| `test_memory_overview_r2_leak.py` | 9 | 全部通过 |
| `test_memory_overview_forget_r2.py` | 3 | 全部通过 |
| `summaryFactCheck.test.ts` | 20 | 全部通过 |

### 10.4 生产库实测

`deliverables/analysis/tools/_r2_leak_check.py`：

```
plain overview: 200
excluded_count=11 reasons={'personal_sensitive': 11}
leak patterns found: 0
enrich overview: 200 ai_state=none
enrich leak patterns found: 0
no token: 401 (expect 401)
```

---

## 11. Git 状态

| 项目 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452`（未变） |
| 工作区 | 168 项 dirty，混有 JMR / JARVIS-NEXT-01 / COST-UI 等前序任务改动 |
| 本次 commit | **未执行** |
| 本次 push | **未执行** |

### 11.1 为什么没有提交

任务书第八条要求「本任务整改完成且测试通过后，整理本任务独立 Commit」。

**无法安全区分**：工作区中以下文件同时被多个前序任务修改过，无法仅凭 Git 判断哪些行属于本任务：

| 文件 | 混入的其他任务 |
|---|---|
| `SMALL-ISSUES-BACKLOG.md` | NEXT01 / CLEANUP01 / CORE-FINISH |
| `app/(tabs)/memory.tsx` | NEXT01（整理流程重命名） |
| `src/stores/jmeManagementStore.ts` | NEXT01 |
| `src/services/jme/jmeClient.ts` | NEXT01 |
| `src/types/jme.ts` | NEXT01 |
| `src/services/providers/openAICompatibleAdapter.ts` | 前序 chat 任务 |
| `src/services/repositories/sqliteProviderRepository.ts` | 前序任务 |

**本任务独占的未跟踪文件**（可安全提交）：

```
jme/app/services/summary_fact_check.py
jme/app/services/memory_overview.py
jme/app/services/memory_overview_cache.py
jme/app/services/memory_overview_enricher.py
jme/app/schemas/overview.py
jme/app/api/routes/overview.py
jme/tests/test_sensitive_bypass_r2.py
jme/tests/test_summary_fact_check_r2.py
jme/tests/test_memory_overview_r2_leak.py
jme/tests/test_memory_overview_forget_r2.py
jme/tests/test_memory_overview*.py
src/services/ai/summaryFactCheck.ts
src/services/ai/memoryOrganizer.ts
src/services/ai/localOverviewCache.ts
src/components/memory/MemoryOverviewPanel.tsx
src/types/jmeOverview.ts
tests/unit/summaryFactCheck.test.ts
tests/unit/memoryOrganizer.test.ts
tests/unit/localOverviewCache.test.ts
tests/unit/memoryOverviewPanel.test.tsx
```

**但**：`memory_overview.py` 等文件虽未跟踪，其内容依赖已修改的 `core/sensitive.py`、`core/personal_sensitivity.py`（这两个文件也可能被其他任务改过）。只提交新增文件会导致 A1 修复不完整。

**按任务书第八条第 8 款：「如果无法安全区分本任务和其他任务文件，暂停 Git 操作并报告。」**

### 11.2 需要你的决定

1. 是否授权我按上述文件清单做**部分提交**（新增文件 + 本次修改的 4 个 core/service 文件），接受 core 文件可能包含其他任务改动的风险？
2. 还是先由你整理工作区，再由我提交？

---

## 12. 未解决问题

| 编号 | 问题 | 状态 |
|---|---|---|
| R2-1 | 服务端 enrich 与 App 本地整理双实现 | 等待你裁定（§6.4） |
| R2-2 | 「当前模型」定义（默认 vs 会话） | 等待你确认（§7） |
| R2-3 | 服务端 enrich 无速率限制、无 single-flight | 未修复（App 不走该路径，风险限于直接调接口的客户端） |
| R2-4 | 10000 条上限未分页 | 已标记 `truncated`，未重构（§8.1） |
| R2-5 | 真机验收 | **未执行**（当前 Windows 环境无 iPhone 14 Pro） |
| R2-6 | 中文数字覆盖不完整 | 支持常见量级与年份；极复杂表达（如「三千五百二十一万」）未穷举 |
| R2-7 | 敏感规则仍非完备 | 三层结构大幅收窄，但任何规则集都无法穷举自然语言 |

---

## 13. 是否建议进入独立复审

**建议：是。**

理由：

1. A1 / A2 都有可复现的攻击测试，不是「改了就说好了」
2. 整改过程中发现并修复了审计未覆盖的**第三个缺陷**（模型摘要二次泄漏）
3. B-2 的语义从「标记过期」改成「隐藏旧摘要」，这是行为变更，需要独立确认
4. 双实现架构（R2-1）需要架构层裁定
5. 真机验收仍未执行

**不建议**基于本报告自行宣布最终验收通过。

---

## 14. 停止声明

- 未修改 Schema v6
- 未执行数据库迁移
- 未修改 JMR 相关表或逻辑
- 未将 overview 摘要写入正式记忆
- 未修改无关功能
- 未删除用户已有工作
- 未部署
- 未自动 commit / push
- 未伪造测试结果
- 未通过放宽验证规则来提高 AI 摘要成功率
- 未自行宣布验收通过

**本任务完成代表 A1 / A2 整改与自动化验证完成，等待 Sonnet 5.5 独立复审。**
