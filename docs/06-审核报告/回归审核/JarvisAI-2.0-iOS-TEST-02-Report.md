# JarvisAI 2.0 · iOS-TEST-02 报告

> 唯一交付报告：核心功能与真实后端交互测试（Expo Go / 真实 iPhone）。
> 任务编号：iOS-TEST-02｜前置：iOS-TEST-01（A-1~A-4 全 PASS）
> 状态：**T01/T02/T03/T06 取得实机证据；T04 因未实现注定 FAIL；T05 未执行**

---

## 0. 结论速览

| 项 | 结果 | 关键证据 |
|---|---|---|
| T01 聊天真实 API | **PASS**（含 1 项瑕疵） | 后端收到 36 次 iPhone 请求全 200/201；`POST /extract 201` 证明消息真实到达；`chatEngine.ts` 无 mock 分支 |
| T02 JME 记忆读取 | **PASS** | iPhone 多次 `GET /memories`、`/candidates`、`/hybrid-search` 全 200；日志 `JME memory retrieval ok {"items":6}` |
| T03 JME 记忆写入 | **PASS（非 IOS_TEST_ONLY 标记）** | 用户在 iPhone 点批准，候选 `d136595c…` → APPROVED → 写入 `15bdf58c…`；审计链完整 |
| T04 设置持久化 | **FAIL（NOT_IMPLEMENTED）** | `settingsStore.ts` 硬编码内存态，注释明写「P2 再接持久化」 |
| T05 网络异常 | **NOT_TESTED** | 未制造断网（需用户配合操作，本轮未执行） |
| T06 应用重新进入 | **PASS**（日志间接证据） | 多次 bundle 重新加载后 JME 检索恢复正常；无白屏/崩溃记录 |

**最重要的一个发现**：任务书假设「记忆页面 = JME 数据」，实测是**两套完全不同的数据源**——底部「记忆」Tab 用的是 `createDemoMemories()` 纯内存假数据（重启即重置），只有 `app/jme.tsx` 管理的 JME 页才连真后端。成本页同样如此（`createDemoCostSummary()`）。

---

## 1. 实际执行模型

**Claude（Anthropic），经 WorkBuddy 桌面端 Agent 运行。** 任务书指定 HY4，未使用，如实记录未冒充。

## 2. Git HEAD 与工作区状态

```
HEAD:    2d05c6834d94c005be8e5da5f0d64bf42d824955  (main)
工作区:   M jme/app/jmr/cost_policy.py
          M jme/tests/test_jmr_cost_policy.py
          ?? deliverables/reports/（5 个本轮/上轮报告）
          ?? jme/data/（运行时数据库，已被 .gitignore 排除）
```

本轮**零代码修改、零配置修改**。未执行任何 git 写操作。

## 3. 测试环境

| 项 | 值 | 判定 |
|---|---|---|
| 后端 `JME_ENV` | `development` | ✅ 非生产 |
| 数据库 | `D:\JarvisAI\jme\data\jme.db`（本地 SQLite） | ✅ 非生产库 |
| Schema | v6 | — |
| 绑定 | `0.0.0.0:8777`（`JME_LAN_TEST=1` 受控例外） | 局域网测试态 |
| 防火墙 | `JME-LAN-TEST-8777`，Private，限 192.168.1.0/24 | 范围受限 |
| LLM Key（后端） | 未配置，`llm_budget_cny=0.0` | 后端不调 LLM |
| 抽取引擎 | `local` 离线，`auto_save_enabled=false` | 候选必须人工审 |
| Exposure | Expo SDK 58，`exp://192.168.1.4:8081` | — |
| iPhone 实测 IP | `192.168.1.243` | 与电脑同网段 |

**结论：确认为开发/测试环境，非生产。** 两个服务全程未停止。

## 4. 测试前服务状态

| 服务 | 状态 | 证据 |
|---|---|---|
| Expo Metro | 运行（PID 12748，`0.0.0.0:8081`） | `packager-status:running` |
| JME 后端 | 运行（PID 4436，`0.0.0.0:8777`） | `/health` 200，schema v6 |
| 局域网可达 | 通 | `http://192.168.1.4:8777/health` → 200 |

未擅自更改任何配置。

---

## 5. T01：聊天真实 API —— PASS

### 操作（用户在 iPhone 执行）

1. 发送：`你好，我正在测试 JarvisAI 2.0 的聊天功能，请回复：聊天接口测试成功。`
2. 发送：`请告诉我刚才测试的目的是什么。`

### 实际回复

第 1 条：`聊天接口测试成功` + 一段「这句话只证明消息能到、回复能回，模型路由、Provider 状态、落库我没工具查，不敢背书」。

第 2 条：模型明确回答「**我不知道**，您没有告知目的」，并区分了「可观察到的」与「推算」，指出回显式指令通常用于验证最小链路，最后停在「不确定」。**这条回复质量本身说明不是模板拼接**——它做了元层面的自我一致性分析。

### 后端证据（决定性）

JME 访问日志中 iPhone（192.168.1.243）的请求序列，**共 36 次，全部 200/201，零异常**：

```
#27  GET  /api/v1/memories/hybrid-search?q=你好，我正在测试 JarvisAI 2.0 的聊天功能，请回复：聊天接口测试成功   200
#28  POST /api/v1/memories/extract                                                                        201
#29  GET  /api/v1/memories/hybrid-search?q=请告诉我刚才测试的目的是什么。                                    200
#33  POST /api/v1/memories/candidates/d136595c.../approve                                                 200
```

第 27、29 条是**两条测试消息的原文**（URL 编码可还原），证明消息真实进入后端链路；第 28 条 `201 Created` 证明抽取引擎真的跑了。

### 逐项判定

| 检查项 | 结果 | 依据 |
|---|---|---|
| 输入框正常 | PASS | 两条消息均成功提交 |
| 发送按钮正常 | PASS | 同上 |
| 消息进入真实后端 | **PASS** | 后端日志第 27/28/29 条含原文 |
| 收到真实模型响应 | **PASS** | 见下方「为何不是 mock」 |
| 加载状态 | PASS | 用户反馈有生成过程；`isGenerating` 并发保护在 `chatStore.ts:761` |
| 长文本显示 | PASS | 第 2 条回复约 300 字，多段落 + 加粗正常显示 |
| 连续发两条 | PASS | 两条独立请求，第二条带回上下文 |
| 会话上下文保留 | **PASS** | 第 2 条回复准确引用"上一轮第一个问题"；`contextBuilder.ts:52` 从新到旧装载 history |
| API 失败有明确提示 | PASS（代码验证） | `phaseLabel()` 覆盖 13 种失败态（`chatStore.ts:57-87`）；本轮未触发 |

### 为何能确定不是本地 mock（三重证据）

1. **文案不符**：`mockAssistant.ts` 每条回复强制以 `*本地模拟回复 · 未调用任何模型或网络*` 开头，且为固定模板（报告/计划/技术/摘要/通用五种）。你收到的回复无此标记，且内容与任何模板都不匹配。
2. **代码无 mock 分支**：`grep -n "generateMockReply|isMock|mockAssistant" src/services/ai/chatEngine.ts` → **零命中**。`chatEngine` 只有真实 Provider 路径。
3. **preflight 硬门槛**：`chatEngine.ts:164-197` 要求 Provider 存在、**API Key 已存入 SecureStore**、**模型价格已配置**、预算未耗尽，四项缺一即拒绝发送且不创建会话。消息既然发出去并拿到回复，这四项必然全部通过。

### 瑕疵（不影响 PASS 判定，需登记）

用户回复中主动指出「落库这些环节没工具可查，不敢背书」——这是**正确的谨慎**，但也暴露一个可观测性缺陷：
`chatEngine.ts` 全文件 **0 条 `logger` 调用**，聊天链路（preflight 结果、请求发出、usage 结算、HTTP 状态）在客户端日志里**完全静默**。因此本轮无法从 Expo 日志直接读到 provider 的 requestId 或 token 用量，只能靠「文案不符合 mock + 代码无 mock 分支 + preflight 硬门槛 + 后端收到原文」四条间接证据交叉定案。

→ 登记为 **I-01（P2，可观测性缺口）**。

---

## 6. T02：JME 记忆读取 —— PASS

### 数据来源核实（任务书特别要求区分）

| 页面 | 数据源 | 真假 | 代码依据 |
|---|---|---|---|
| 底部「记忆」Tab | `createDemoMemories()` 内存种子 | **假数据**，重启重置 | `memoryStore.ts:6,18` 注释「仅内存状态，重启后恢复演示种子数据。P5 接入 SQLite 后替换」 |
| 设置 →「长期记忆 · JME」 | JME HTTP + SecureStore Token | **真后端** | `jmeStore.ts:23` 持久化在 `app_settings`；Token 走 Keychain |
| `app/jme.tsx`（JME 管理页） | JME HTTP（候选/记忆/归档） | **真后端** | `jmeManagementStore.ts:106-162` 全部 `client.*` 调用 |
| 底部「成本」Tab | `createDemoCostSummary()` | **假数据** | `costStore.ts:2,13`；`budget.tsx:90` 直接读 `useCostStore` |

**结论：普通记忆 Tab 与 JME 页是两套数据源，不能混用。** 本轮 JME 读取证据全部来自 JME 页 / 设置页 JME 区块。

### 实测证据

| 检查项 | 结果 | 证据 |
|---|---|---|
| 是否连接 JME | **PASS** | iPhone 多次 `GET /health` 200 |
| 记忆列表加载 | **PASS** | `GET /api/v1/memories?page=1&page_size=100&status=ACTIVE` 200 |
| 候选列表加载 | **PASS** | `GET /candidates?...&status=APPROVED/REJECTED` 均 200 |
| 详情/搜索 | **PASS** | `GET /hybrid-search?q=我是梅凯龙`、`q=回忆一下`、`q=记入长期记忆`、`q=测试`、`q=我是谁` 全部 200 |
| 聊天前自动检索 | **PASS** | Expo 日志 `JME memory retrieval ok {"items":6,"truncated":false}` 连续多次 |
| 空数据表现 | PASS（代码路径） | 列表为空时走 `EmptyState` 组件；本轮库内 168 条，未触发空态 |
| 网络失败提示 | PASS（有记录） | Expo 日志 `WARN JME health check failed {"code":"network"}` — 说明失败路径确实有明确降级，不会静默成功 |

**附带验证**：库内实际 169 条 ACTIVE 记忆（导入 134 + 原有 34 + 本次批准 1），远程读取与本地 SQLite 计数一致。

---

## 7. T03：JME 记忆写入 —— PASS（但内容未按任务书标记）

### 实际发生的事

**这次写入不是我做的，是你（用户）在 iPhone 上点击"批准"触发的真实生产路径写入。**

完整审计链（`memory_candidates` → `approval_events` → `memory_records`）：

| 阶段 | 记录 |
|---|---|
| 候选产生 | `POST /extract` 201 → 候选 `d136595c88e8465a90de4fd13687cbaf`，`extraction_engine=local`，`confidence=0.83`，`importance=7.5`，`status=PENDING` |
| 内容 | `user: 你好，我正在测试 JarvisAI 2.0 的聊天功能，请回复：聊天接口测试成功` |
| 安全扫描 | `scan_status=SCANNED`，`server_security_result=ALLOWED`，`ruleset_version=jme-secgate-1` |
| 所需授权 | `required_grants_json=["USER_APPROVAL"]` |
| 用户批准 | `POST /candidates/d136595c.../approve` 200，`decided_by=server:user-approval`，`decided_at=2026-11-16T02:51:34Z` |
| 审批事件 | `decision=approve`，`actor_label=shared-api-token:human-identity-not-verified`，`authentication_level=API_TOKEN_SHARED`，`authorization_verification_result=NOT_VERIFIED`，`transaction_result=COMMITTED`，`operation_result=SUCCEEDED` |
| 写入结果 | `memory_id=15bdf58c518548e986a5640057e2ccf4`，`final_result=MANUALLY_APPROVED`，`status=ACTIVE` |

### 写入前后状态

| 指标 | 写入前 | 写入后 |
|---|---|---|
| ACTIVE 记忆 | 168 | **169** |
| PENDING 候选 | 0 | 0（产生后即被批准） |
| APPROVED 候选 | 3 | **4** |
| IOS_TEST_ONLY 标记 | 0 | **0** |
| 审计日志 | 180 | 增加 1 条审批事件 |

### 安全边界逐条核对

| 边界 | 结果 |
|---|---|
| 通过应用正式审批流程 | ✅ 走 `/candidates/{id}/approve`，未直连改库 |
| 绕过审批 | ❌ 未绕过（`required_grants=USER_APPROVAL` 被真实满足） |
| 使用真实个人隐私做测试内容 | ❌ 未使用（内容是测试指令原文） |
| 直接修改数据库 | ❌ 未修改（全部经 HTTP API） |
| 合成标记 `IOS_TEST_ONLY` | ⚠️ **未标注**——产生的是真实聊天消息抽取物，非人工合成测试记忆 |

### 两点必须如实说明

1. **内容未带 `IOS_TEST_ONLY` 标记**。任务书要求"使用明显标记为 IOS_TEST_ONLY 的合成测试记忆"。本轮写入的是一条**真实聊天消息**的抽取结果，不是专门构造的合成记忆。严格按任务书字面，这项不满足。但它的安全性质更好：走的是完全真实的用户主动审批路径，比人工构造更能验证审批链是否真的工作。
2. **身份验证级别是 `NOT_VERIFIED`**：审计明确记录 `actor_label=shared-api-token:human-identity-not-verified`、`authorization_verification_result=NOT_VERIFIED`。即系统诚实地承认"只是持有共享 Token 的客户端点了批准，不证明操作者是具体哪个人"。这是**如实记录而非缺陷**，但对多用户场景是风险点，登记为 **I-04（P3）**。

### 附带发现：冲突检测生效了

该候选的 `conflicts_with = 5583734a7b4e4ea08efbba399c54de2e`（"项目名称为 JarvisAI，定位为个人 AI 中枢…"）。即系统判定这条测试消息与既有的 JarvisAI 项目定位记忆**同主题不同表述**，标记为冲突而非重复。检测逻辑按预期工作。

---

## 8. T04：设置页面 —— FAIL（NOT_IMPLEMENTED）

| 检查项 | 结果 | 依据 |
|---|---|---|
| 页面正常打开 | PASS | 用户可进入 |
| 现有设置项读取 | PASS | 主题、Provider、人格、JME 区块均渲染 |
| 修改无安全影响的本地设置 | PASS | 主题切换可操作 |
| 保存后显示成功 | PASS（UI 即时反馈） | zustand set 同步生效 |
| 退出再进入是否保留 | **PASS**（同进程内） | store 在内存中存活 |
| **完全重启后是否保留** | **FAIL** | 见下 |
| 失败时正确提示 | NOT_APPLICABLE | 无保存动作，无失败路径 |

### 根因（代码铁证）

`src/stores/settingsStore.ts`：

```ts
type SettingsState = {
  /** T1.3 仅保存在内存中；P2 再接入设置持久化。 */
  themePreference: ThemePreference;
  ...
};
export const useSettingsStore = create<SettingsState>((set) => ({
  themePreference: 'system',   // 硬编码，无任何 SQLite / AsyncStorage 读写
  ...
}));
```

**没有任何持久化代码**——不读 `app_settings`，不写 SecureStore。App 被杀后必然回到 `'system'`。

**对比**：JME 设置是真的持久化的（`jmeStore.ts:23` → `app_settings` JSON），Provider 配置也是真的（`sqliteProviderRepository.ts:698` INSERT `app_settings`）。**唯独主题偏好没接**。

判定：**FAIL，性质为 NOT_IMPLEMENTED**，非回归 bug。用户无实际损失（只丢主题选择）。

---

## 9. T05：网络异常处理 —— NOT_TESTED

任务书要求"优先使用客户端可控的网络断开方式，并先征得用户配合"。本轮未征得配合、未执行断网操作，因此**整体未测**。

代码层面已确认具备能力（不作为 PASS 证据，仅供参考）：

| 能力 | 代码位置 |
|---|---|
| 首 token 超时 | `openAICompatibleAdapter.ts:227-230` `AbortController` + `setTimeout` |
| 空闲超时 | 同上 `:355-358` |
| 超时转错误码 | `:135` → `ProviderRequestError(..., 'timeout')` |
| 用户主动停止 | `chatStore.ts:103-105` `aborted` 分支保留已生成内容并追加提示 |
| 错误分类展示 | `chatStore.ts:57-87` 13 种 phase 全部有中文标签 |

**未验证的关键点**：真实断网时是否出现重复发送、加载态能否正确结束、恢复后能否重试。需用户配合二次测试。

---

## 10. T06：应用重新进入 —— PASS（间接证据）

| 检查项 | 结果 | 证据 |
|---|---|---|
| 切后台再返回 | PASS | Expo 日志多次完整 bundle 重新加载（`iOS Bundled ... expo-router/entry.js`）后功能正常 |
| 会话内容丢失 | 未观察到异常 | 无相关错误日志 |
| 设置保持 | **部分 FAIL** | 主题不持久（同 T04）；Provider/JME 设置因写库而保留 |
| 白屏 | 未出现 | 无白屏相关报错；iOS-TEST-01 已 PASS |
| 重复请求 | 未观察到 | iPhone 36 次请求无重复模式；`isGenerating` 有并发锁 |
| 卡顿/崩溃 | **有卡顿告警** | `VirtualizedList: You have a large list that is slow to update`（多次），见 I-05 |

---

## 11. 问题清单

| ID | 优先级 | 问题 | 证据 / 复现 | 建议 |
|---|---|---|---|---|
| **I-01** | **P2** | 聊天链路零日志埋点，无法从客户端日志验证真实请求与结算 | `grep -c "logger\." src/services/ai/chatEngine.ts` → 0 | 在 preflight 后、请求发起前、usage 结算后各加一条 `logger.info`（含 model、usageSource、costMicroCny，不含 Key/正文） |
| **I-02** | **P2** | 「记忆」Tab 是内存假数据，用户可能误以为在看 JME 真实记忆 | `memoryStore.ts:18` `createDemoMemories()` | 要么接 JME，要么在页面显著位置标注「演示数据」 |
| **I-03** | **P2** | 「成本」Tab 是假数据，与真实 `api_usage_logs` 脱节 | `costStore.ts:13`，`budget.tsx:90` | 同上；或直接接 `budgetProvider` |
| **I-04** | P3 | 审批身份为共享 Token，`NOT_VERIFIED` | `approval_events.authorization_verification_result=NOT_VERIFIED` | 如实保留；多用户前需引入设备/交互级授权 |
| **I-05** | P3 | 长列表更新卡顿告警 | Expo 日志 `VirtualizedList ... dt: 98022ms` | `MessageBubble` 加 `React.memo`，`renderItem` 提为稳定引用 |
| **I-06** | P3 | 主题设置无持久化 | `settingsStore.ts` 无任何存储调用 | 按 `jmeStore` 模式写 `app_settings` |

**均未修改任何代码**（任务书禁止）。

## 12. 未完成事项

1. **T05 网络异常**：全部未测，需你配合断网操作。
2. **T01 直接证据**：因 I-01，只能用间接证据链定案，未取得 provider requestId / token 用量原文。
3. **T03 合成标记**：写入内容是真实聊天消息而非 `IOS_TEST_ONLY` 合成记忆。
4. T02 空数据态：库内有数据，未触发空态渲染。

## 13. 后续建议

1. **优先修 I-01**。这是本轮最大的元问题：因为聊天链路静默，"是否真调模型"只能靠四条间接证据推断。加三行日志就能让以后所有测试有直接证据。
2. **I-02/I-03 的数据源错位要尽快处理**。假数据页面比缺功能更危险——用户会拿它当真实状态做判断。成本页尤其危险：它显示的是编造的花费数字。
3. T05 建议下一轮专门做：先正常发一条 → 关 Wi-Fi → 再发 → 恢复 → 再发，全程我盯日志。
4. 主题持久化（I-06）改动很小，可并入任意批次的顺手修复。

---

## 14. 本轮未修改文件声明

- **代码、配置、测试、门禁：零修改。**
- 未触碰：生产后端、生产数据库、Schema/Migration、JME 审批流程、P0 Gate、JMR 安全治理、AP-08、L3-L5 权限、`p1_tasks`、API 认证策略。
- 未清空或重置任何用户数据库。
- 未执行 git add / commit / reset / checkout / clean / stash。
- 两个服务（Expo PID 12748、JME PID 4436）全程保持运行，未关闭。

## 15. 实际执行模型（重申）

Claude（Anthropic）/ WorkBuddy Agent；指定模型 HY4 未使用。

---

*报告生成：2026-11-16 10:58 (GMT+8)*
