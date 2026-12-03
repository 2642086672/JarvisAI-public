# JME-MEMORY-OVERVIEW-01 独立审计报告（修订版 2）

- 审核 Agent：Sonnet 5.5
- 类型：只读审计。没有修改任何代码、配置、数据库或测试，只新增或更新本报告。
- 修订说明：第二轮补读了 `openai_compatible.py` 的 diff、`jmeClient.ts`、`modelSelection.ts`、`memory.tsx`、`memoryOrganizer.test.ts` 等，并跑通了测试。此前版本里的 A4-b 和 B-1、B-4 的结论在这一版有调整，见各条说明。

## 1. 总体结论：不通过

存在 2 项 A 类问题（A1、A2），都已用探测验证。其余为 B/C 类。测试全部通过，但测试没有覆盖这两项缺陷。

## 2. 审核范围

**已读取：**
- 后端：`memory_overview.py`、`memory_overview_cache.py`、`memory_overview_enricher.py`、`routes/overview.py`、`container.py`、`main.py` 路由段、`personal_sensitivity.py`、`core/sensitive.py`、`openai_compatible.py`（diff）、`lifecycle_repository.py::set_forgotten`、`memory_repository.py`（部分）。
- App：`memoryOrganizer.ts`、`localOverviewCache.ts`、`modelSelection.ts`、`jmeManagementStore.ts`（概览相关）、`jmeClient.ts`（`getMemoryOverview`、`mapJmeOverview`）、`MemoryOverviewPanel.tsx`、`memory.tsx`（概览相关）。
- 测试：后端 3 个文件的用例名及若干正文；`memoryOrganizer.test.ts` 的 end-to-end 段前半部分。

**仍未逐行读：** `memoryOrganizer.test.ts` 后半部分、`memoryOverviewPanel.test.tsx` 与 `localOverviewCache.test.ts` 的正文（只看了用例结构）、各写路径对 `updated_at` 的完整核对（见 B-1）。

## 3. A 类问题

### A1 敏感信息过滤存在绕过（已验证）

- 位置：`memory_overview.py:115-134`、`core/personal_sensitivity.py`、`core/sensitive.py:49-60`。
- 探测结果：以下输入 `sensitivity_reasons` 返回空，会被放行：
  - `手机 138 0013 8000`：带空格，手机号正则不匹配。
  - `密码 hunter2 用于登录`：`password_cn` 需要"是/为/:/="。
  - `用户的月薪是三万`：关键词只有"工资/年薪"。
  - `user lives at 5 Main St`：英文地址不命中。
  - `用户邮箱 a at b dot com`：混淆邮箱不命中。
- 影响：这些内容会进入 `excerpt` 和 API 响应，并被发给模型。注意：App 端 `MemoryOrganizer` 的 prompt 也来自这些服务端 `excerpt`，所以问题对 App 路径同样成立。
- 说明：模块文档承认关键词策略不保证完整，是已知的设计局限，但任务书 A1 明确要求检查这种绕过。
- 建议：扫描前规范化文本（去空格和分隔符）；补充"月薪/月收入/住址"等词和英文地址模式；对外发模型给出显式确认。
- 立即修复：是。

### A2 AI 编造事实，校验几乎拦不住（已验证）

- 位置：`memory_overview_enricher.py:47-67, 149-164`；`memoryOrganizer.ts:225-253`（镜像逻辑）。
- 探测：源摘录"用户在物流行业做理赔，2020 年入职"时，下列摘要都被 `validate_row` 接受：
  - `用户是物流公司的高级总监`
  - `用户五年前入职`
  - `用户入职于二零二零年，月薪三万`
  - `用户在2020年入职后升任主管，并且一定会继续晋升`
- 原因：只校验 id 归属、长度、以及"源里没有的 2 位以上阿拉伯数字"。中文数字、单个数字和事实性内容不校验。
- 测试盲区：`memoryOrganizer.test.ts` 的"编造"用例只用了阿拉伯数字 `2019`（`keeps the deterministic summary when the model invents a fact`），所以拦得住的只有这一种。
- 影响：编造摘要被缓存，在面板上优先于原文显示（`MemoryOverviewPanel.tsx:282` 用 `ai_summary ?? summary`），只有一句"由本地模型整理"，没有"可能有误"的提示。
- 建议：显示时加"AI 生成，可能有误"并提供原文对照；加规则（中文数字规范化、禁止升级词）；或只展示原文摘录。
- 立即修复：是。

## 4. B 类问题

| 编号 | 问题 | 状态 |
|---|---|---|
| B-1 | `source_version` 由 `id:updated_at` 哈希得到。已核对：`set_forgotten`（遗忘与合并共用）会同时把 status 改 `DELETED` 并更新 `updated_at`，`modification_service.py:576`、`memory_service.py:265`、`memory_repository.py:157` 也更新。被遗忘的记忆本身会从 ACTIVE 集合中消失，所以即使 `updated_at` 漏更新，版本也会变。风险较低；我没有穷举所有写路径 | 基本验证，风险低 |
| B-2 | 服务端在记忆变化后仍返回旧 AI 摘要（`ai_state=stale`），可能含已遗忘的事实；服务端测试只断言 `stale`，没有断言旧摘要被隐藏。App 本地缓存版本不一致时不套用，两条路径行为不一致 | 真实风险 |
| B-3 | 服务端缓存（`ai_state`）与 App 本地缓存是两套机制。App 的 `ai_state` 不会反映本地缓存状态，`applyLocalSummary` 把 `ai_enhanced` 置 true，但面板"已由服务端整理"文案（`MemoryOverviewPanel.tsx:155`）会在本地整理后也显示，文案不准确 | 展示错误 |
| B-4 | 服务端 enrich 路径：路由同步、无限流、无 single-flight，每次请求重建 enricher 并读最多 10000 条。**修订：** App 的 `getMemoryOverview` 调用没有传 `enrich` 或 `refresh`（`jmeManagementStore.ts:342`），所以 App 不会触发服务端模型调用，实际风险限于直接调接口的其他客户端，且服务端用 `JME_LLM_*` 自己的 `BudgetGuard`，不进 App 成本统计。我把它从 A 降为 B | 修订为 B |
| B-5 | App 整理的模型选择：`new MemoryOrganizer({...})` 没传 `preferredModelId`，`resolveChatSelection` 因此回退到"默认模型"，再到默认 Provider 的首个启用模型。这满足"用 App 配置的模型"，但不是"当前会话所选模型"，也没有静默切换其他 Provider 以外的行为。取决于你对"当前模型"的定义 | 需你确认 |
| B-6 | 读取固定 `page_size=10_000` 且无分页，超过后静默漏记忆 | 规模风险 |
| B-7 | App 防重入标志 `memoryOverviewOrganizing` 是读后写，非原子 | 潜在风险 |

## 5. C 类问题

- 分类关键词易误匹配（"岗"、"猫/狗"）。
- `RECENT_MIN_IMPORTANCE = 6.5` 硬编码。
- 项目状态冲突主题只取 24 个字符，容易漏报或误报。
- 深色主题、触摸区域、真机体验未检查。

## 6. 安全审计

| 项目 | 结论 |
|---|---|
| 敏感信息过滤 | 过滤先于 enricher 与任何模型请求，顺序正确；覆盖不全，见 A1 |
| 凭据保护 | 服务端 prompt 经 `redact(..., extra_tokens=...)`；metadata 递归检查凭据，深度超 6 拒绝；App 端 `requestRaw` 把 Token 只在请求头里使用 |
| API 授权 | 路由挂 `token_dependency`，`test_api_requires_token` 断言 401；空和错误 Token 无专门测试 |
| AI 输入 | 只发 `excerpt`（≤120 字符，≤40 条/分类）、`memory_id`、`title` |
| AI 输出 | 见 A2 |
| 缓存 | 服务端内存单槽，只存摘要；App 缓存只存摘要和版本；解析失败降级为空，设计合理 |
| 日志 | 服务端只记异常类型和 `LLMError` 文本；`openai_compatible.py` 新增的 `_describe_empty` 只返回 finish_reason、token 数、是否有 reasoning，不回显记忆内容。App 端日志记录阶段、耗时 |
| Provider | App 路径用已配置 Provider；服务端路径用 `JME_LLM_*`，见 B-4 |
| 预算与成本 | App 端 `budget.reserve/settle`，失败降级；note=`memory_overview` |

## 7. 数据完整性审计

- `MemoryOverviewService` 只调用 `repo.list`，没有写入，没有调用 lifecycle，没有触碰 `memory_candidates` 和 JMR proposals。
- `git diff` 显示 `database/`、`repositories/` 无改动，与 Schema v6 冻结一致。`core/` 下被改的 `approved_protection.py`、`search.py` 属于前序任务，我没有审它们。
- `test_api_is_read_only` 只比较 `memory_records`，不覆盖 `memory_candidates` 和 JMR 表。
- 遗忘与删除：主列表正确排除（`set_forgotten` 改 status）；AI 摘要见 B-2。

## 8. 测试审计

| 类别 | 结果 |
|---|---|
| **实际运行：后端全量** | `jme/.venv` 下 `pytest` 全量：1168 收集，1168 通过，0 失败。上一版里我说被门禁拦住，是因为只跑了 3 个文件，门禁要求全量，不是测试有问题 |
| **实际运行：RN** | `jest` 跑 `memoryOrganizer`、`localOverviewCache`、`memoryOverviewPanel` 三个文件：3 套件、68 用例通过 |
| 探测 | 对纯函数做只读攻击探测（A1、A2 证据） |
| 测试类型 | 后端有真实 SQLite 的服务层测试和 `TestClient` 的 API 测试；RN 测试的 Provider、预算、适配器均为 Mock，没有真实 Provider 集成 |
| **通过的测试没有覆盖：** | 中文数字或夸大编造；A1 中的绕过输入；空和错误 Token；`memory_candidates`、JMR 只读断言；遗忘后旧摘要隐藏；并发整理；超 10000 条；真机与深色主题 |

结论：测试绿，但它们验证的是"已想到的情形"，两项 A 类缺陷都在测试盲区里。不能据此判定安全。

## 9. 最终验收意见

- 是否允许进入下一阶段：否。
- 必须修复：A1、A2。建议同时处理 B-2、B-3。
- 需你决定：B-4（服务端 enrich 路径是否保留）、B-5（"当前模型"的定义）。
- 需要复审：是。需要真机验收：是，目前没有真机证据。
- 未完成：`memoryOrganizer.test.ts` 后半、其余两个 RN 测试正文、`updated_at` 全路径核对。

## 10. Git 状态

- 分支 `main`，HEAD `71311ed`。
- 工作区 dirty：56 个已修改文件，另有大量未跟踪文件。
- 本任务文件均为未跟踪：`memory_overview*.py`、`schemas/overview.py`、`routes/overview.py`、`memoryOrganizer.ts`、`localOverviewCache.ts`、`MemoryOverviewPanel.tsx`、`jmeOverview.ts` 及对应测试。
- 同一工作区混有 JMR、JARVIS-NEXT-01、COST-UI 等前序任务的改动，无法仅凭 Git 区分。
- 本次没有执行任何 Git 写操作。
