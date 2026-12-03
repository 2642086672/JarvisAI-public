# JarvisAI P1 · JME-6 长期记忆引擎正式接入 · 交付报告

- 项目根目录：`D:\JarvisAI`
- JME 服务：`D:\JarvisAI\jme`（schema v5）
- 日期：2026-11-11
- 基线：JME-5 提交 `bd3361b`；主应用 T1.4 提交 `bb6c72a`
- 结论：**功能开发完成，自动化测试与真实 HTTP 集成测试全部通过；Git 提交暂停（见第 13 节）**

---

## 1. JME-5 Git 检查点信息

- JME-5 基线提交：`bd3361b feat(JME-5): memory reflection and lifecycle management`
- JME-4 检查点：`e549b3a chore(JME-4): checkpoint JME-4 baseline before JME-5 development`
- `jme/` 目录在 JME-6 开发前已完全干净（`git status --short -- jme` 为空）。
- JME-5 备份：`D:\JarvisAI\jme-backups\JME-5-pre-dev-20261111-112845`。

---

## 2. 修改文件清单

### 2.1 新增文件（JME-6 模块，20 个）

| 文件 | 作用 |
| --- | --- |
| `src/types/jme.ts` | JME 配置与传输模型（JmeSettings / JmeMemoryItem / JmeCandidate / JmeHealthStatus） |
| `src/services/jme/jmeClient.ts` | JME HTTP 客户端（Base URL / 超时 / Token 头 / 错误映射） |
| `src/services/jme/jmeProvider.ts` | 运行期单例装配、健康检查、ChatMemoryProvider 入口 |
| `src/services/jme/memoryContextBuilder.ts` | Persona 检索策略 + memoryContext 结构化构建 |
| `src/services/jme/memoryRetrievalService.ts` | 聊天前检索（短超时、失败降级、绝不阻断聊天） |
| `src/services/jme/memoryExtractionService.ts` | 聊天后异步提取（去重、短消息跳过、并发上限） |
| `src/stores/jmeStore.ts` | JME 设置与连接状态（SQLite app_settings + SecureStore） |
| `src/stores/jmeManagementStore.ts` | 候选审批 / 记忆管理状态 |
| `src/features/jme/JmeSettingsSection.tsx` | 设置页 JME 区块（连接状态、地址、Token、开关、入口） |
| `app/jme.tsx` | 长期记忆管理页（候选审批 + 记忆列表） |
| `tests/unit/jmeClient.test.ts` | 客户端 8 项 |
| `tests/unit/memoryContextBuilder.test.ts` | 上下文构建 6 项 |
| `tests/unit/memoryRetrievalService.test.ts` | 检索服务 7 项 |
| `tests/unit/memoryExtractionService.test.ts` | 提取服务 8 项 |
| `tests/unit/chatEngineMemory.test.ts` | ChatEngine 注入 3 项 |
| `tests/unit/chatStoreMemoryExtraction.test.ts` | 聊天后接线 3 项 |
| `tests/unit/jmeSettingsSection.test.tsx` | 设置页 UI 3 项 |
| `tests/db/jmeSettings.test.js` | 设置持久化 5 项 |
| `tests/integration/jmeHttp.test.js` | 真实 HTTP 集成 4 项（无 Token 时跳过） |

### 2.2 修改的现有文件（7 个，均为接线点）

| 文件 | JME-6 改动 |
| --- | --- |
| `src/services/security/apiKeyStore.ts` | 新增 `JmeTokenStore`（SecureStore，独立 key） |
| `src/services/repositories/contracts.ts` | ProviderRepository 增加 `getJmeSettings` / `setJmeSettings` |
| `src/services/repositories/sqliteProviderRepository.ts` | 在 `app_settings` 实现 JME 设置读写与归一化 |
| `src/services/ai/chatEngine.ts` | `ChatEngineDeps.memoryProvider`；检索并注入 memoryContext |
| `src/services/ai/chatEngineProvider.ts` | 注入 `getMemoryProvider()` |
| `src/stores/chatStore.ts` | 成功回复后异步调度记忆提取 |
| `app/(tabs)/settings.tsx` | 嵌入 `<JmeSettingsSection />` |

> 注意：以上 7 个文件同时包含主应用 T1.5–T1.8 的既有未提交修改，无法按文件干净拆分（见第 13 节）。

---

## 3. 新增 JME 客户端设计

`JmeClient`（`src/services/jme/jmeClient.ts`）统一封装：

- Base URL 归一化（必须 http/https，去掉尾部 `/`）。
- 超时：构造时配置，单次调用可覆盖（聊天前检索用 3s 短超时）。
- Token：每次调用显式传入，只在发送瞬间写入 `X-API-Token` 头（`Object.defineProperty`），**不保存在实例字段**。
- 错误映射：`401→unauthorized`、`403→forbidden`、`404→not_found`、`422→invalid`、`5xx→server`、`TimeoutError→timeout`、其余→`network`、空 Token→`missing_token`。
- 错误消息经 `redact()` 脱敏，且绝不包含请求头或完整记忆库。
- 接口：`health` / `searchMemories`（混合检索）/ `extractMemories` / `listCandidates` / `reviewCandidate` / `createMemory` / `listMemories` / `archiveMemory` / `restoreMemory` / `deleteMemory` / `exportMemories` / `importMemories`。

---

## 4. ChatEngine 接入方式

- `ChatEngineDeps` 新增可选 `memoryProvider?: ChatMemoryProvider`。
- `RealChatEngine.run()` 在构建 Persona 系统提示词前：
  1. 取历史中最后一条用户消息；
  2. 非空时调用 `memoryProvider.retrieve({ userMessage, persona })`；
  3. 将返回的 `context` 传给 `buildPersonaSystemPrompt({ memoryContext })`；
  4. 任何异常都被捕获并降级为 `null`。
- `personaPromptBuilder` 已有 `[JME 长期记忆上下文]` 段，追加在系统安全规则、工具授权、基础指令、Persona 之后，**不覆盖安全规则**。
- `chatEngineProvider` 动态注入 `getMemoryProvider()`；未配置 JME 时返回 null，不阻断请求。
- 现有 Provider、SSE、预算、OpenCode Go Session Header、流式与停止机制均未改动。

---

## 5. Persona 协同方式

`policyForPersona()`（`memoryContextBuilder.ts`）按 Persona 调整检索策略，所有 Persona 共用同一 JME：

| Persona | 条数 | 字符预算 | 相关度阈值 | 类型权重 |
| --- | --- | --- | --- | --- |
| JARVIS | 8 | 3000 | 0 | PROFILE/PROJECT/EPISODIC 加权 |
| 技术专家 | 8 | 2800 | 0.10 | PROJECT 1.35、SEMANTIC 1.2、WORKING 1.1 |
| 商业顾问 | 8 | 2800 | 0.10 | PROJECT 1.35、SEMANTIC 1.1 |
| 知心伙伴 | 8 | 3000 | 0.05 | EPISODIC 1.35、PROFILE 1.2 |
| 极简助手 | 3 | 1200 | 0.25 | 无 |
| 自定义 | 6 | 2400 | 0.10 | 无 |

Persona 只影响记忆使用方式，不绕过安全规则；Persona Prompt Builder 未重写。

---

## 6. 记忆检索流程

1. 用户消息 → `lastUserMessage(history)`。
2. 检查 `settings.enabled && settings.memorySearchEnabled`；任一为假直接返回 null。
3. 从 SecureStore 读取 Token；缺失返回 null。
4. 按 Persona 策略调用 JME `/api/v1/memories/hybrid-search`（FTS5 + 向量 RRF，仅 ACTIVE）。
5. 按相关度阈值过滤、按 `score × 类型权重 × importance` 排序、限条数。
6. 按类型分组（用户事实 / 项目上下文 / 历史经历 / 通用认知 / 工作记忆 / 反思总结），保留类型、检索来源与相关度。
7. 按 `maxContextChars` 截断，生成 `memoryContext`。
8. 注入系统提示词尾部，再发起模型请求。

失败降级：JME 未启动、Token 错误、超时、5xx、网络异常一律返回 null 并记录脱敏错误码（`logger.warn` 只记录 code），普通聊天继续，不伪造检索成功。

---

## 7. 记忆提取流程

- `chatStore` 在成功回复并持久化后，异步调用 `scheduleMemoryExtraction`（`void`，非阻塞）。
- `MemoryExtractionService`：
  - `dedupeKey` = assistant message id，内存去重集合，重复提交直接跳过；
  - 并发上限 2，防止重复提交压满队列；
  - 短消息（< `minExtractLength`，默认 20 字）跳过；
  - 读取设置与 Token，调用 JME `/api/v1/memories/extract`（默认 `local` 模式）；
  - 失败只记录，不影响已完成的聊天；
  - 候选进入 JME 审批，不自动覆盖历史记忆。
- 重新生成（regenerate）走同一入口，生成新的 assistant message id，因此会再次提取（新回复对应新内容）。

---

## 8. Token 安全处理

- `JmeTokenStore` 使用 `expo-secure-store`（iOS Keychain），独立 key `jarvisai.jme.token`。
- `apiKeyStore.ts` 仍是唯一允许 import `expo-secure-store` 的模块。
- Token 不写入 SQLite、Zustand 持久化状态、日志或错误信息；测试断言错误消息不含 Token。
- 前端不硬编码 Token；设置页只提供输入框与保存/清除。
- JME 客户端只把 Token 放入请求头，异常路径不引用请求头。
- 检索只发送当前用户消息与少量命中片段；完整记忆库不会被发送给 AI Provider。
- JME 保持 localhost-only（127.0.0.1:8777）；未开放公网端口。

---

## 9. 自动化测试结果

- 全量：**384 passed / 4 skipped / 388 total，60 suites passed / 1 skipped**（基线 341 passed）。
- 新增 47 项测试：
  - `jmeClient` 8（健康、检索映射、提取、缺 Token、非法地址、401/403/404/422/5xx、超时、Token 不泄露）
  - `memoryContextBuilder` 6（Persona 策略、分组、过滤、权重、截断、空结果）
  - `memoryRetrievalService` 7（开关、Token、成功、失败降级、空查询、条数上限）
  - `memoryExtractionService` 8（开关、短消息、Token、成功、去重、并发、失败吞掉）
  - `chatEngineMemory` 3（注入顺序、失败降级、未注入不检索）
  - `chatStoreMemoryExtraction` 3（成功调度、失败不调度、未初始化不调度）
  - `jmeSettingsSection` 3（渲染、开关持久化、Token 写入）
  - `jmeSettings` DB 5（默认值、往返、非法值收敛、Token 不入 JSON、Token 删除）
  - `jmeHttp` 4（真实 HTTP，见第 10 节）
- 覆盖任务要求的：正常连接、未启动、Token 错误、超时、检索成功、检索失败继续聊天、Persona × memoryContext、上下文长度限制、提取候选、重复不重复提取、自动提取关闭不调用、Token 不泄露。
- 流式与停止生成：既有 `chatStore` / `adapterStreaming` / `openCodeGoSessionHeader` 测试全部通过，未回归。

---

## 10. 真实 HTTP 集成测试结果

`tests/integration/jmeHttp.test.js` 通过 Node `http/https` 直接发起真实请求（jest-expo 会替换全局 fetch），对隔离的 JME 服务副本（`127.0.0.1:8778`，真实 schema v5 数据）执行 4 项，**4/4 PASS**：

| 项 | 结果 |
| --- | --- |
| health reports schema v5 | PASS |
| hybrid search returns a list | PASS |
| memory lifecycle create→archive→restore→delete | PASS |
| extract (local mode) produces candidates | PASS |

 Token 只从环境变量 `JME_TEST_TOKEN` 读取，未写入代码或报告；未设置时整组自动跳过。

---

## 11. iPhone 真机测试步骤

1. Windows 主机启动 JME：`cd D:\JarvisAI\jme; .\.venv\Scripts\python.exe -m app`（默认 127.0.0.1:8777）。
2. 确认 JME 仅监听回环：`netstat -ano | findstr 8777` 应显示 `127.0.0.1:8777`。
3. iPhone 与 Windows 同一 Wi-Fi；在 Windows 上执行 `ipconfig` 取 IPv4（例如 192.168.1.20）。
4. JarvisAI → 设置 → 长期记忆 · JME：
   - 服务地址填 `http://192.168.1.20:8777`（**不要填 localhost**）；
   - 粘贴 JME Token（`data\.jme_token`），保存；
   - 打开「启用 JME」「聊天前检索记忆」；
   - 点击「连接状态」应显示「已连接」。
5. 回到聊天，发送一条消息，确认流式回复与停止生成正常。
6. 打开「长期记忆 → 候选审批」，确认能看到提取候选，批准/拒绝可用。
7. 打开「记忆管理」，确认记忆列表、归档、恢复、遗忘可用。
8. 关闭 Windows 上的 JME 服务，再发一条消息：聊天应照常完成，设置页状态变为「无法连接」。
9. 完成后关闭 JME 的局域网暴露（JME 默认只绑定回环；如需局域网需在 `.env` 显式配置并自行评估风险）。

---

## 12. 已知问题

- JME 服务默认仅回环；iPhone 真机需使用局域网 IP + 显式允许（本轮未开启任何公网端口）。
- `check:secrets` 脚本退出码 2（INCOMPLETE），为既有状态；新 JME Token 处理代码会触发启发式「Token assignment」提示，均为函数名/字段名误报，无真实密钥。
- 提取默认 `local` 模式，不产生外部模型费用；`llm`/`auto` 需用户在 JME 端配置并自行承担费用。
- 候选审批与记忆管理页在 JME 未启用时显示错误提示，不执行操作。
- 主应用 T1.5–T1.8 的未提交修改与 JME-6 接线位于同一批文件，无法按文件拆分（见第 13 节）。

---

## 13. Git 状态和提交信息

### 13.1 当前状态

- 分支：`main`
- 最近提交：
  - `bd3361b feat(JME-5): memory reflection and lifecycle management`
  - `e549b3a chore(JME-4): checkpoint JME-4 baseline before JME-5 development`
- `jme/`：干净（JME-5 已提交）。
- 主应用：存在大量既有未提交修改（T1.5–T1.8），JME-6 代码叠加在其上，**未提交**。

### 13.2 为什么暂停提交

任务要求「不得覆盖主应用其他未提交工作」「如果无法安全区分文件，暂停提交并报告」。实际情况：

- 4 个**已跟踪修改**文件同时包含 T1.5–T1.8 与 JME-6 改动：
  - `app/(tabs)/settings.tsx`（既有约 37 行变更 + JME 区块）
  - `src/services/repositories/contracts.ts`（既有约 85 行新增接口 + JME 两方法）
  - `src/stores/chatStore.ts`（既有约 469 行变更 + JME 提取调度）
- 4 个**未跟踪**接线文件整文件属于 T1.5 新增，JME-6 在其内部追加：
  - `src/services/ai/chatEngine.ts`
  - `src/services/ai/chatEngineProvider.ts`
  - `src/services/repositories/sqliteProviderRepository.ts`
  - `src/services/security/apiKeyStore.ts`

因此无法按文件干净拆分：

- 只提交新模块 → 得到一个无法独立编译的检查点（依赖未提交的接线）。
- 提交接线文件 → 会把约 1300 行既有 T1.5–T1.8 工作一并计入 JME-6 提交。

按任务指令，暂停提交并报告。未执行 `git add .`、`git reset --hard`、`git clean`。

### 13.3 可选提交方案

方案 A（完整检查点，推荐）：把 JME-6 新文件 + 7 个接线文件 + 本报告一起提交，并在提交信息中注明「同时纳入 T1.5–T1.8 既有未提交工作」。

```
git add src/types/jme.ts \
  src/services/jme src/stores/jmeStore.ts src/stores/jmeManagementStore.ts \
  src/features/jme app/jme.tsx \
  src/services/security/apiKeyStore.ts \
  src/services/repositories/contracts.ts \
  src/services/repositories/sqliteProviderRepository.ts \
  src/services/ai/chatEngine.ts src/services/ai/chatEngineProvider.ts \
  src/stores/chatStore.ts 'app/(tabs)/settings.tsx' \
  tests/unit/jmeClient.test.ts tests/unit/memoryContextBuilder.test.ts \
  tests/unit/memoryRetrievalService.test.ts tests/unit/memoryExtractionService.test.ts \
  tests/unit/chatEngineMemory.test.ts tests/unit/chatStoreMemoryExtraction.test.ts \
  tests/unit/jmeSettingsSection.test.tsx tests/db/jmeSettings.test.js \
  tests/integration/jmeHttp.test.js \
  deliverables/reports/JarvisAI-P1-JME-6-Memory-Integration-Report.md
git commit -m "feat(JME-6): integrate JME long-term memory into JarvisAI"
```

方案 B（仅新模块）：只提交第 2.1 节列出的 20 个新文件；该提交单独 checkout 时无法编译，仅作模块快照。

### 13.4 结论

JME-6 功能已完成并通过全部自动化测试与真实 HTTP 集成测试；是否提交、以哪种方案提交，请确认后执行。
