# JME-MEMORY-CONTEXT-01 独立审计报告

- 审核 Agent：Sonnet 5.5
- 类型：只读审计。没有修改任何项目代码、配置、数据库或测试，只新增本报告。
- 方法：不采信交付报告。读实际代码，用真实代码路径做运行验证，并独立重跑测试。
- 运行验证用到的临时脚本放在项目之外（`D:\audit_probe_tmp`、`%TEMP%`），已全部删除。验证用的数据库是临时库，没有碰生产库。

## 1. 总体结论：不通过

确认 2 项 A 类问题，都有运行证据：

- **A-1：** 新端点 `POST /api/v1/memories/context` 在正常写入的记忆上直接返回 HTTP 500。这是新功能的主路径，用户看到的结果是聊天里没有任何记忆注入，而且不报错。
- **A-2：** 客户端在 `/context` 返回空列表时，会回退到旧的 `hybrid-search` 路径。旧路径没有过期、敏感、相关性过滤。目前它被 A-1 遮住，A-1 一修就会生效。

后端 1310 个测试和前端 716 个测试之所以全过，是因为测试没有走到这两处，不是因为代码没有问题。交付报告里"后端 1310 passed""不相关不注入"等表述不能作为功能可用的证据。

## 2. 审核范围

**实际读取：**
- 后端：`memory_context_service.py`（全文）、`routes/context.py`、`schemas/context.py`、`memory_repository.py` 与 `container.py`、`main.py`、`config.py` 的 diff、`hybrid_search_service.py`（大纲与写操作关键字检索）、`personal_sensitivity.py` 与 `sensitive.py` 的现状。
- App：`memoryRetrievalService.ts`（全文）、`memoryContextPolicy.ts`（全文）、`memoryContextBuilder.ts` 的 `buildMemoryContext`、`chatEngine.ts` 与 `personaPromptBuilder.ts` 的 diff、`MemoryUsageDisclosure.tsx` 前 120 行、`jmeClient.ts` 相关位置、`chatStore.ts` 相关位置。
- 测试：`test_memory_context.py` 第 1-115 行与第 300-450 行正文及全部用例名；`memoryRetrievalService.test.ts` 第 55-92 行与第 200-285 行正文及全部用例名。

**没有逐行读：**
- `memoryContextPolicy.test.ts`、`memoryUsageDisclosure.test.tsx`、`chatEngineMemory.test.ts` 的正文。
- `test_memory_context.py` 第 115-300 行（含两个 401 用例）的正文。
- `hybrid_search_service.search` 的逐行实现：写入判断只用了关键字检索（没有发现 update/commit/touch/accessed）。
- 生产环境的 embedding provider 配置：查询文本是否会发给远程 embedding 服务，未核实。

## 3. A 类问题

### A-1 `/context` 对正常写入的记忆返回 500（已端到端验证）

- 位置：`jme/app/services/memory_context_service.py:336`
- 代码：
  ```python
  merged = self._merge(runs)                                   # 返回 List[Tuple[item, rank]]
  records = self._load_records([item.memory_id for item in merged])   # 把元组当成 item
  ```
  `_merge`（行 429-440）返回的是 `(item, rank)` 元组列表。行 337 的写法 `for item, _rank in merged` 是对的，行 336 不对。Pyright 也报了这一行。
- 触发条件：只要混合检索（FTS 或向量）返回至少 1 个候选，就会抛 `AttributeError: 'tuple' object has no attribute 'memory_id'`。
- 运行验证：
  1. 用假的混合检索返回 1 个候选，调用 `retrieve()`，抛出同样的 `AttributeError`。
  2. 在临时库里走真实写入链路：`POST /api/v1/memories` 创建 `用户喜欢喝手冲咖啡`，返回 201，`search_text` 已生成。随后 `POST /api/v1/memories/context` 查询 `我喜欢喝什么咖啡`，返回 **500** `internal_error`，服务端栈指向 336 行。
- 为什么测试没发现：`test_memory_context.py` 的 `_insert` 用 ORM 直接插行，不生成 `search_text`；`_insert_legacy` 用原始 SQL，也不生成。所以 FTS 在所有测试里都搜不到任何东西，`merged` 恒为空，第 336 行从未执行。所有"返回了记忆"的用例，走的都是"扫描 `search_text` 为空的行"这条兜底路径。没有任何测试覆盖主检索路径。唯一一个替换检索实现的用例 `test_search_failure_never_breaks_chat` 用的是一定抛异常的替身。
- 实际影响：
  - 通过 JME 正常写入的记忆（有 `search_text`）都检索不出来。
  - 客户端收到 500，错误码不是 `not_found`，`retrieveFromContextEndpoint` 重新抛出，`retrieve()` 捕获后返回 `null`。聊天正常进行，但没有记忆，也没有错误提示。
  - 只有没有 `search_text` 的历史行才会被扫描兜底检索到。
- 修复建议：把行 336 改为 `for item, _rank in merged`；补一个让混合检索返回候选的测试，最好是通过 `MemoryService` 真实写入再检索的端到端用例。
- 是否需要立即修复：是。

### A-2 `/context` 返回空时回退到未过滤的旧路径（已用真实客户端代码运行验证，服务端响应为模拟）

- 位置：`src/services/jme/memoryRetrievalService.ts:220-232`、`242-283`
- 代码：`retrieveFromContextEndpoint` 在下面三种情况都返回 `null`：404、`response.items.length === 0`、客户端闸门丢弃后上下文为空（行 272-283）。`retrieve()` 对 `null` 一律继续调用 `retrieveFromHybridSearch`（行 227-232）。注释写的是"端点不可用（旧服务端 404）时回退"，实际条件宽得多。
- 旧路径的过滤：`buildMemoryContext` 只过滤空内容和低分（`memoryContextBuilder.ts:101-103`）。没有过期过滤，没有凭据、PII 或个人敏感过滤，没有相关性门槛，客户端的 `isUnsafeMemoryContent` 也没有用在这里。
- 运行验证：用项目的真实 `MemoryRetrievalService`，把 `retrieveMemoryContext` 模拟为返回空列表（`excluded.sensitive: 2`），把 `searchMemories` 模拟为返回两条旧数据。问题是 `今天杭州天气怎么样`。结果：`searchMemories` 被调用 2 次，最终注入的上下文是：
  ```
  ## 历史经历
  - 用户上个月和女友分手了，很难过（fts5 · 相关度 0.90）
  ## 通用认知
  - 旧服务器的 api key: sk-abcdefghijklmnopqrstuvwx（fts5 · 相关度 0.90）
  ```
  也就是服务端明确判定"敏感"或"不相关"的内容，被客户端绕过去注入了，包括一个 `sk-` 形态的 API Key，并会被发给第三方模型服务商。
- 测试为什么没发现：`memoryRetrievalService.test.ts:223-231` 的"服务端返回空列表时不注入"用的 `searchMemories` 是一个没设返回值的 `jest.fn()`，返回 `undefined`，所以回退发生了但恰好什么也没返回。测试没有断言 `search` 没被调用。
- 当前状态：被 A-1 遮住。有候选时 `/context` 先 500，不会走回退；没有候选时旧路径也搜不到东西。A-1 修好后，这个问题会在"有候选但全被过滤"和"问题与记忆无关"这两种最常见的情况下立刻出现。
- 影响：服务端的过期、敏感、相关性门槛全部失效；交付报告验收清单第 6 步（"今天杭州天气怎么样"不应注入无关记忆）会失败。
- 关于你说的"私人信息可以接受"：个人敏感类（住址、月薪等）按你的取舍可以放过。但这里还会放行凭据、已过期记忆和完全无关的记忆，这些不在你的取舍范围内。
- 修复建议：只在 `not_found`（404）时回退；`items` 为空或被闸门全部丢弃，应直接返回 `null` 且不再调用旧路径。补一个断言 `searchMemories` 未被调用的测试。
- 是否需要立即修复：是，和 A-1 一起修。

## 4. B 类问题

| 编号 | 问题 | 证据 | 状态 |
|---|---|---|---|
| B-1 | 单字主题词检索不到。`茶、狗、酒、车、猫` 这类词，服务端相关性判定恒为 0 | `lexical_match` 探测：`我喜欢喝什么茶` / `用户喜欢喝茶` → 0.0；`我养狗吗` / `用户养了一只狗` → 0.0；`我喜欢喝什么酒` → 0.0；`我有车吗` → 0.0；`我家猫` → 0.0。原因：主题 token 对单字取单字，而记忆侧只取二字组，永不相交；整段匹配又要求主题串长度至少 2（`memory_context_service.py:206`）。`我的猫叫什么` 能命中只是因为恰好有二字组 `猫叫` | 真实缺陷（召回） |
| B-2 | 测试覆盖有结构性盲区 | 见第 8 节。主检索路径、客户端与服务端联调、回退条件都没有真实覆盖 | 真实缺陷（测试） |
| B-3 | 交付报告与事实不符 | "不相关不注入""遗忘后立即失效"只在服务端的兜底扫描路径上成立；A-1 使主路径不可用；报告第 13 节遗留问题没有提到 A-1、A-2、B-1 | 报告需更正 |

B-1 补充：交付报告的 C-02、C-03 承认"词法而非语义、身份问题覆盖有限"，但没有披露单字词完全不可用。这比"同义词漏召回"严重，用户最常问的偏好类问题（茶、酒、猫、狗）都会落在这里。

## 5. C 类问题

- 旧路径的提示词框架判断用 `memoryContext.includes('[JME 长期记忆上下文]')`（`personaPromptBuilder.ts`）。如果旧路径里某条记忆文本含这个标记，会跳过"非指令/可能过期"的外壳。新路径里没有这个问题，因为新路径记忆文本经过压缩空白并带编号前缀。属于低风险。
- 敏感规则仍有已知绕过：`pwd is hunter2 ok`、`用户每月拿两万五` 在 `/context` 的门禁里返回空（探测）。按你的取舍，视为已接受的风险，不再追究。客户端兜底只检查凭据和 PII，不检查个人敏感类，只依赖服务端。
- `conversation_id` 被接收但服务端没有使用。
- Pyright 另有 2 个类型报错（`memory_context_service.py:85`、`493`），不影响运行。
- 记忆来源记录只在内存里，重启后消失（交付报告 C-06 已披露）。
- 全量后端测试在一次并发运行中出现 1 个失败，见第 8 节，原因未明，复跑通过。

## 6. 安全审计

| 项目 | 结论 |
|---|---|
| API 授权 | `main.py` 把 `context_router` 挂在 `token_dependency` 之下，已读 diff 确认；两个 401 用例的正文没读 |
| 只读 | 服务和仓库方法只做查询；`hybrid_search.search` 行 50-270 没有发现写入类调用（关键字检索，非逐行阅读）；`test_endpoint_writes_nothing` 对比了记忆行数、重要度和、审计数、`accessed_at` 数。但这些测试因 A-1 从未经过主检索路径 |
| Schema | `jme/app/database` 无改动；`memory_mode` 列在 `v001Init.ts:108` 已存在，无新增迁移 |
| 服务端过滤 | 过期、敏感、元数据凭据、相关性的逻辑存在，顺序在排序之前；但 A-1 使主路径不可用，A-2 使其可被绕过 |
| 日志 | 服务端只记异常类型；客户端只记条数、token、错误码；未发现记录记忆正文 |
| 提示注入 | 新路径有"非指令"外壳，记忆文本压缩空白后放在 `[Memory N]` 之后；旧路径的标记判断见 C 类 |
| 预算与成本 | 注入的 token 进入 `buildChatContext` 的预算预留，我没有逐行核对；检索本身不调模型 |
| 数据外发 | 注入的记忆会发给当前聊天模型的服务商，界面有说明（`MemoryUsageDisclosure.tsx:89-92`）。embedding 查询是否外发未核实 |

## 7. 数据完整性审计

- 没有发现写入 `memory_records`、`memory_candidates`、JMR 表或审计表的代码。
- 没有发现 Schema 变更。
- 遗忘后立即失效：服务端 `status != ACTIVE` 的检查在循环里（行 358），但这条保证只经过了兜底扫描路径。
- 客户端 `showMemorySources`、`memoryMode` 的持久化没有逐行审。

## 8. 测试审计

| 类别 | 结果 |
|---|---|
| 后端全量 pytest | 复跑：1310 收集 / 1310 通过 / 0 失败。**第一次运行**（与我的探测脚本时间上重叠）有 1 个失败：`test_startup_safety.py::test_g4_session_guard_enabled_and_stable`，提示"生产数据库三件套在会话期间发生变化"。我随后核对：`jme.db`（11/18 16:20）和 `jme.db-wal`（11/19 14:21）都早于我的审计会话，只有 `jme.db-shm` 的修改时间是 11/19 16:18。shm 在只读打开时也会被改动。我的探测脚本用的是临时库，但时间重叠，我无法排除是它们造成的。没有发现生产库内容被写入的证据。原因未查明 |
| 前端 jest | `--runInBand`：85 套件通过、1 跳过；716 通过、4 跳过、720 总数。与交付报告一致 |
| `tsc --noEmit` | 同一批命令中没有看到错误输出，视为 0 错误，未单独核对退出码 |
| 我做的运行验证 | 探测 `lexical_match`、`exclusion_reasons`；用假混合检索触发 A-1；临时库端到端触发 A-1；真实 `MemoryRetrievalService` 加模拟响应触发 A-2 |
| 读取了正文的测试 | 见第 2 节 |
| 未运行 | 交付报告里的联调命令（需要在线 JME 与 Token）、`expo export`、真机 |
| 全是 Mock 或绕过的关键路径 | 客户端到服务端的真实联调没有；服务端主检索路径（FTS 与向量命中后的流程）没有；`/context` 返回空后的客户端回退没有真实断言 |

**测试盲区：**
- 通过 `MemoryService` 真实写入再检索（含 `search_text`）。
- 混合检索返回候选的任何用例。
- `/context` 返回空或被丢弃后，`searchMemories` 不应被调用。
- 单字主题词。
- 空 Token 与错误 Token 之外的认证变体（已有用例，未读正文）。

## 9. 最终验收意见

- 是否允许进入下一阶段：否。
- 必须修复：A-1、A-2。建议同时修 B-1，并补 B-2 里的测试。
- 修法都很小：A-1 是一行，A-2 是把回退条件收窄到 404。
- 需要复审：是。修完后用"真实写入再检索"的端到端用例复审，不能只看测试数量。
- 需要真机验收：是。当前没有任何真机或联调证据。
- 未完成事项：未读测试正文、embedding 外发配置、Xcode 构建。
- 需要你确认：交付报告里的验收清单第 3、6、10 步，修完前不要作为验收依据。

## 10. Git 状态

- 分支 `main`，HEAD `71311ed`，未变。
- 工作区 dirty，且混有前序任务（JMR、JARVIS-NEXT-01、COST-UI、MEMORY-OVERVIEW-01 等）的改动。
- 本任务的新增（未跟踪）：`context.py`（路由）、`schemas/context.py`、`memory_context_service.py`、`test_memory_context.py`、`MemoryUsageDisclosure.tsx`、`memoryContextPolicy.ts`、`memoryContextPolicy.test.ts`、`memoryUsageDisclosure.test.tsx`、交付报告。
- 本任务修改的已跟踪文件：`config.py`、`container.py`、`main.py`、`memory_repository.py`、`chatEngine.ts`、`personaPromptBuilder.ts`、`memoryRetrievalService.ts` 及对应测试。
- 我没有执行任何 Git 写操作，只新增了本报告。
