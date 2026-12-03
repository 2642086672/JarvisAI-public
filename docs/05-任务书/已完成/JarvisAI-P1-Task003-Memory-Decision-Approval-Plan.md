# JarvisAI 任务 003 · 智能记忆评估与用户授权系统 — 实施方案（待审核）

- 状态：**方案阶段，未实施任何代码 / 数据库 / 配置变更**
- 日期：2026-11-11
- 基线：`main` / `bd3361b`（JME-5 提交），工作区另有 JME-6 及 T1.5–T1.8 未提交变更
- 任务依据：《任务 003：智能记忆评估与用户授权系统》
- 触发本方案而非直接实施的原因：任务「开发限制」第 10 条 —— 涉及安全策略与不可逆操作时，先提出方案，等待用户与 ChatGPT 审核；本任务同时涉及安全策略（凭证 BLOCK、审批规则、隐私口径）、不可逆写入（长期记忆落库）和 SQLite 结构变更。

---

## 0. 本轮执行边界声明

只读复核的现有文件（均为读取，未修改）：

| 类别 | 文件 |
| --- | --- |
| JME-6 客户端 | `src/services/jme/jmeClient.ts`、`jmeProvider.ts`、`memoryExtractionService.ts`、`memoryRetrievalService.ts`、`memoryContextBuilder.ts` |
| 状态与页面 | `src/stores/jmeStore.ts`、`jmeManagementStore.ts`、`app/jme.tsx`、`app/(tabs)/settings.tsx`、`src/features/jme/JmeSettingsSection.tsx` |
| 聊天链路 | `src/stores/chatStore.ts`、`src/components/chat/MessageBubble.tsx`、`ChatList.tsx`、`src/features/chat/ChatScreen.tsx`、`src/types/chat.ts` |
| 数据层 | `src/services/database/migrate.ts`、`src/services/database/migrations/v001–v006.ts`、`src/services/repositories/contracts.ts` |
| 安全基线 | `src/utils/redact.ts`、`docs/spec/08-安全设计.md`、`deliverables/reports/JarvisAI-P1-JME-6-Independent-Review-Report.md`、`Security-Remediation-Report.md` |
| JME 服务端 | `jme/app/api/routes/extraction.py`、`jme/app/services/extraction/engine.py`、`jme/app/core/sensitive.py`、`jme/app/config.py`、`jme/app/database/migrations.py` |

本轮**未执行**：任何代码修改、SQLite 迁移、JME Python 修改、模型厂商/预算配置修改、历史记忆改写或删除、`git add .`、`git add`、`git commit`、`git reset`、Token 读取与输出。

本轮**唯一新增文件**：本报告 `deliverables/reports/JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md`。它使工作区未跟踪文件数由 135 变为 136，且**未被纳入**上一轮审计出的 161 条 A′ 候选清单；是否随后续提交纳入，需人工决定。

---

## 1. 现有架构复核（不推翻 JME）

### 1.1 已具备的能力（可直接复用，避免重做）

| 能力 | 位置 | 复用方式 |
| --- | --- | --- |
| 候选生成、去重、冲突检测 | `jme/app/services/extraction/engine.py:200-255` | 保留；决策服务只读取候选，不重写提取引擎 |
| 服务端本地策略：敏感内容直接 REJECTED、重复直接 REJECTED、高置信度且无冲突自动 APPROVED | `engine.py:208-227` | 保留为「服务端兜底」；App 侧新增显式四态决策并覆盖用户可见文案 |
| 自动保存阈值 `llm_auto_save_threshold = 0.85` | `jme/app/config.py:88` | 与 App 侧 `AUTO_SAVE` 阈值对齐，不修改默认值 |
| 12 类凭证/敏感模式规则（私钥、JWT、OpenAI key、GitHub token、AWS key、Slack token、Bearer、赋值型凭证、身份证、银行卡、手机号、邮箱） | `jme/app/core/sensitive.py:15-33` | App 侧镜像同一规则集，作为本地强制闸门 |
| 候选审批 HTTP 接口 `POST /candidates/{id}/approve` / `/reject` | `extraction.py:61-90` | 审批必须调用它们，真正改变服务端状态 |
| 服务端 PENDING 幂等保护 | `engine.py:359-363` | 非 PENDING 再次审批直接报错，天然防重复写入 |
| 候选 `metadata_json` 字段 | `jme/app/database/migrations.py:171-190`、`engine.py:247` | 存放 `decision_version` / `content_hash`，**无需改服务端表结构** |
| App 侧脱敏与敏感键识别 | `src/utils/redact.ts:10-31,43-47,112-128` | 复用于 BLOCK 判定与日志脱敏 |
| 现有检索链路 | `memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`chatEngine.ts` | **完全不改**（限制 3） |

### 1.2 需要补齐的缺口

1. 无 App 侧统一决策服务，也没有 `IGNORE / AUTO_SAVE / REQUIRE_APPROVAL / BLOCK` 四态与决策原因。
2. 服务端 `engine.py:208-227` 的策略是隐式状态（REJECTED / APPROVED / PENDING），既不返回可读原因，也不区分「无价值忽略」与「凭证禁止」。
3. `engine.py:365-386` 的 approve 分支**未重新做本地安全校验**，与本任务「批准后重新校验」要求不符。
4. 消息气泡无【批准】【拒绝】，`ChatMessage` 也无候选绑定；审批状态没有本地持久化，刷新后会丢。
5. 候选无版本绑定：内容变化后旧审批仍可能被复用。
6. 无审批审计记录（谁、何时、基于哪个版本、什么决策、什么规则命中）。
7. `app/(tabs)/settings.tsx:30-35` 的隐私说明只有 3 段，缺少长期记忆存储、自动写入条件、审批规则、删除/导出/修改权利、模型厂商传输口径等 7 项要求；且不能宣称「数据完全不离开设备」。

---

## 2. 拟修改 / 新增文件清单（精确路径）

### 2.1 新增（14 个）

| 路径 | 职责 |
| --- | --- |
| `src/services/jme/memoryDecisionTypes.ts` | 四态枚举、评估因子、决策结果、原因结构、审批记录类型；纯类型，无副作用 |
| `src/services/jme/memorySafetyPolicy.ts` | 本地强制安全闸门：凭证规则集、隐私风险分级、`assertWritable()`；纯函数，无网络、无日志输出原始值 |
| `src/services/jme/memoryDecisionService.ts` | 统一决策服务：聚合 9 类评估因子，按优先级产出最终决策与原因；LLM 结果只作为 `advisory` 输入 |
| `src/services/jme/memoryApprovalService.ts` | 审批编排：版本计算、批准后二次校验、调用 JME HTTP、幂等、重试、状态回读 |
| `src/services/repositories/sqliteMemoryApprovalRepository.ts` | 本地审批状态与审计读写（SQLite），只写哈希/状态/原因，不写候选原文中的凭证值 |
| `src/services/database/migrations/v007MemoryApproval.ts` | v7 迁移 SQL 常量（建表 + 索引） |
| `src/stores/memoryApprovalStore.ts` | Zustand 状态：按 `messageId` 索引候选、hydrate、乐观锁、卸载安全 |
| `src/components/chat/MemoryApprovalActions.tsx` | 气泡下方【批准】【拒绝】按钮与决策原因展示，绑定 `candidate_id + version` |
| `src/features/jme/privacyNoticeText.ts` | 隐私说明文案单一来源（供设置页与未来网页复用） |
| `tests/unit/memoryDecisionService.test.ts` | 决策规则单测（四态、原因、LLM 错误决策） |
| `tests/unit/memoryApprovalService.test.ts` | 审批幂等、二次校验、版本失效、网络重试 |
| `tests/unit/memoryApprovalScreen.test.tsx` | 气泡按钮、PENDING 保持、刷新恢复 |
| `tests/db/memoryApprovalMigration.test.js` | v7 迁移与回滚 SQL 在内存库上的验证 |
| `deliverables/reports/JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md` | 本报告（本轮已生成） |

### 2.2 修改（8 个，均为最小接线）

| 路径 | 改动内容 | 是否触及检索逻辑 |
| --- | --- | --- |
| `src/services/database/migrate.ts` | `CURRENT_SCHEMA_VERSION` 6→7；`REQUIRED_TABLES` 增加新表；各 `currentVersion` 分支追加 v007；事务与 `foreign_key_check` 逻辑不动 | 否 |
| `src/services/repositories/contracts.ts` | 新增 `MemoryApprovalRepository` 接口与 `isMemoryApprovalRepository()` 类型守卫 | 否 |
| `src/services/jme/memoryExtractionService.ts` | `run()` 在 `client.extractMemories()` 之后把候选交给 `memoryDecisionService`，按决策结果分流；`schedule()` / 去重 / 并发上限不变 | 否 |
| `src/services/jme/jmeClient.ts` | `reviewCandidate()` 增加可选 `payload.actor` / `payload.decision_version` / `payload.content_hash`，请求体向后兼容；其余方法不动 | 否 |
| `src/components/chat/MessageBubble.tsx` | 新增可选 `approval?: MemoryApprovalView` 属性，在非用户气泡的 metaRow 下渲染 `<MemoryApprovalActions />`；现有布局/样式不动 | 否 |
| `src/components/chat/ChatList.tsx` | 透传 `approvalsByMessageId` 给 `MessageBubble`；`keyExtractor` / 滚动逻辑不动 | 否 |
| `src/features/chat/ChatScreen.tsx` | 挂载时 `hydrate()` 审批状态并绑定批准/拒绝回调；聊天发送与重试逻辑不动 | 否 |
| `app/(tabs)/settings.tsx` | `showPrivacy()` 改为引用 `privacyNoticeText.ts`；「隐私与数据」分组补充 JME 长期记忆、审批规则、删除/导出权条目 | 否 |

### 2.3 明确不动

`memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`chatEngine.ts`、`chatEngineProvider.ts`、`jmeProvider.ts` 的 Runtime 装配、`app/jme.tsx` 的现有 UI、`src/stores/jmeManagementStore.ts` 的既有增删改接口、JME 服务端 Python 全部文件（阶段一）、模型 Provider 配置与预算代码、`docs/spec/05/09` 既有设计文档。

---

## 3. 新增架构说明

### 3.1 数据流

```
用户消息 / 助手回复
  → MemoryExtractionService.schedule()（现有，去重/并发不变）
  → JME POST /api/v1/memories/extract（现有）
  → 候选列表（含 id / content / confidence / duplicate_of / conflicts_with）
  → MemoryDecisionService.evaluate(candidate, context)
        ├─ advisory：LLM 建议（可选，仅参考）
        └─ facts：本地规则计算的 9 类因子
  → 优先级闸门：BLOCK > IGNORE > REQUIRE_APPROVAL > AUTO_SAVE
  → MemorySafetyPolicy.assertWritable()  ← 所有写入前强制调用
  → AUTO_SAVE：调用服务端 approve（自动，需满足规则）
    REQUIRE_APPROVAL：落本地 PENDING → 气泡显示【批准】【拒绝】
    IGNORE / BLOCK：不落长期记忆，仅记录脱敏原因
  → 用户点击批准
      → 重新取服务端候选 → 重算 content_hash / version
      → 版本不一致 → 旧审批失效，回到 PENDING
      → MemorySafetyPolicy.assertWritable(strict=true)
      → JME POST /candidates/{id}/approve（真正改服务端状态）
      → 本地审计表记 APPROVED → 按钮消失
```

### 3.2 关键接口（拟）

```ts
// memoryDecisionTypes.ts
export type MemoryDecision =
  | 'IGNORE' | 'AUTO_SAVE' | 'REQUIRE_APPROVAL' | 'BLOCK';

export interface DecisionFactor {
  name: 'durability' | 'explicitPreference' | 'ongoingProject'
      | 'explicitRememberRequest' | 'repetition' | 'freshness'
      | 'confidence' | 'privacyRisk' | 'duplicateOrConflict';
  score: number;          // -1.0 ~ 1.0
  evidence: string;       // 脱敏后的短语，不含原始凭证值
}

export interface MemoryDecisionResult {
  decision: MemoryDecision;
  reasons: readonly string[];       // 面向用户的可读原因
  factors: readonly DecisionFactor[];
  riskLevel: 'none' | 'low' | 'medium' | 'high' | 'credential';
  contentHash: string;              // 版本绑定用
  decisionVersion: number;
  evaluatedAt: number;
  advisory: 'unknown' | 'save' | 'skip' | 'invalid';  // LLM 建议，不具写入权
}
```

```ts
// memorySafetyPolicy.ts
export function scanCredentials(text: string): readonly CredentialHit[];
export function assertWritable(input: {
  content: string;
  decision: MemoryDecision;
  approvedByUser: boolean;
  strict: boolean;               // 批准后为 true
}): { ok: true } | { ok: false; code: string; reason: string };
```

```ts
// memoryDecisionService.ts
export function evaluate(input: {
  content: string;
  confidence: number;
  extractedAt: number;
  duplicateOf: string | null;
  conflictsWith: string | null;
  llmSuggestion?: unknown;
  settings: JmeSettings;
  historyHits: number;
  explicitRemember: boolean;
}): MemoryDecisionResult;
```

### 3.3 写入权归属（硬性）

- `finalDecision` 只由本地规则计算；`llmSuggestion` 解析失败、越界、返回未知枚举时统一记为 `advisory='invalid'`，并按 `evaluate()` 的本地默认分支继续，**绝不因 LLM 输出直接产生写入**。
- 任何进入长期记忆的路径（AUTO_SAVE 与用户批准）都必须通过 `assertWritable()`；`BLOCK` 在 `strict=true` 下仍为 BLOCK，用户批准普通候选不会连带放行凭证。
- 服务端 `engine.py:208-227` 的策略保留为第二道兜底；不把服务端状态当作 App 侧唯一真相。

---

## 4. 数据库迁移说明（含回滚）

### 4.1 App 侧 SQLite v7（新增，不改任何既有表）

`src/services/database/migrations/v007MemoryApproval.ts`：

```sql
CREATE TABLE IF NOT EXISTS memory_decision_candidates (
  candidate_id      TEXT PRIMARY KEY,
  message_id        TEXT NOT NULL,
  conversation_id   TEXT,
  decision          TEXT NOT NULL,          -- IGNORE/AUTO_SAVE/REQUIRE_APPROVAL/BLOCK
  status            TEXT NOT NULL DEFAULT 'PENDING',  -- PENDING/APPROVED/REJECTED/EXPIRED
  decision_version  INTEGER NOT NULL DEFAULT 1,
  content_hash      TEXT NOT NULL,
  risk_level        TEXT NOT NULL,
  reasons_json      TEXT NOT NULL,
  factors_json      TEXT NOT NULL,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  decided_at        INTEGER,
  UNIQUE (candidate_id, content_hash)
);
CREATE INDEX IF NOT EXISTS idx_mdc_message ON memory_decision_candidates(message_id);
CREATE INDEX IF NOT EXISTS idx_mdc_status  ON memory_decision_candidates(status);

CREATE TABLE IF NOT EXISTS memory_approval_audit (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id      TEXT NOT NULL,
  content_hash      TEXT NOT NULL,
  decision_version  INTEGER NOT NULL,
  action            TEXT NOT NULL,          -- REQUESTED/APPROVED/REJECTED/REVALIDATED/EXPIRED/RETRY_FAILED
  actor             TEXT NOT NULL,         -- 'user' | 'policy' | 'system'
  reason            TEXT NOT NULL,         -- 脱敏原因，绝不含凭证值
  server_status     TEXT,                 -- 回读到的 JME 候选状态
  created_at        INTEGER NOT NULL,
  UNIQUE (candidate_id, content_hash, action)
);
CREATE INDEX IF NOT EXISTS idx_maa_candidate ON memory_approval_audit(candidate_id);
```

不修改 `messages` 表：`ChatMessage` 结构保持不变，气泡通过 `message_id → memory_decision_candidates` 关联，降低迁移面。

### 4.2 迁移注册

`migrate.ts`：`CURRENT_SCHEMA_VERSION = 7`；`currentVersion 0..5` 各分支末尾追加 `V007_MEMORY_APPROVAL_SQL`；新增 `currentVersion === 6` 分支只执行 v007；`REQUIRED_TABLES` 增加两表；`PRAGMA user_version = 7`。现有「单事务 + `foreign_key_check` + 失败抛 `MIGRATION_FAILED`」机制不变（`migrate.ts:117-157`）。

### 4.3 回滚方案（人工执行，不自动触发）

```sql
-- 回滚前必须先备份数据库文件；回滚会丢弃全部审批状态与审计记录。
PRAGMA foreign_keys = OFF;
BEGIN;
DROP TABLE IF EXISTS memory_approval_audit;
DROP TABLE IF EXISTS memory_decision_candidates;
DROP INDEX IF EXISTS idx_mdc_message;
DROP INDEX IF EXISTS idx_mdc_status;
DROP INDEX IF EXISTS idx_maa_candidate;
PRAGMA user_version = 6;
COMMIT;
PRAGMA foreign_key_check;
PRAGMA foreign_keys = ON;
```

配套代码回滚：把 `CURRENT_SCHEMA_VERSION` 改回 6、移除 v007 分支与 `REQUIRED_TABLES` 新增项、回退 8 个接线文件。**注意**：已由 AUTO_SAVE 或用户批准写入 JME 的长期记忆不在 App 回滚范围内，需通过 JME 既有「遗忘」（软删除）人工处理；本方案不提供自动删除历史记忆的能力（限制 6）。

### 4.4 JME 服务端

阶段一**不改 Python、不改表结构**：`decision_version` 与 `content_hash` 写入既有 `memory_candidates.metadata_json`（`engine.py:247`）。阶段二若审核通过，才考虑服务端 `review()` 增加二次本地校验与版本校验（新增迁移 v6 + 回滚），作为纵深防御；该项列为待审核决策点，不擅自实施。

---

## 5. 记忆决策规则说明

### 5.1 九类评估因子（全部本地可计算）

| 因子 | 信号来源 | 判定 |
| --- | --- | --- |
| 长期有效性 | 时态词（「暂时/今天/本次」vs「一直/以后/长期」）、有效期字段 | 临时信息 → IGNORE 权重 +0.6 |
| 用户明确长期偏好 | 「我更喜欢/我习惯/以后都」等显式表达 | 加权 +0.8，原因标注「用户明确表达的长期偏好」 |
| 重要项目与持续任务 | 项目名 + 持续状态词、会话内重复出现的项目上下文 | 加权 +0.6 |
| 用户明确要求记住 | 「记住/记下来/别忘了」 | 加权 +0.9，但仍须过安全闸门 |
| 重复出现且有长期价值 | `historyHits >= 2` 且跨会话 | 加权 +0.5 |
| 信息时效性 | `extractedAt` 与当前时间差、含明确截止日期 | 过期 → IGNORE 权重 +0.5 |
| 内容置信度 | 服务端 `confidence`（0–1）与 `llm_auto_save_threshold = 0.85` 对齐 | `confidence < 0.55` → REQUIRE_APPROVAL 或 IGNORE |
| 隐私与敏感风险 | `scanCredentials()` + `redact.ts` 敏感键表 + 身份证/银行卡/手机号/邮箱规则 | 凭证 → BLOCK；其他 PII → REQUIRE_APPROVAL |
| 相同或冲突记忆 | `duplicateOf != null`、`conflictsWith != null` | 相同 → IGNORE；冲突 → REQUIRE_APPROVAL（禁止自动覆盖） |

### 5.2 决策优先级（先命中先生效）

| 序 | 条件 | 决策 | 用户可见原因示例 |
| --- | --- | --- | --- |
| 1 | 命中凭证规则（密码 / API Key / Token / 验证码 / 私钥 / 认证凭证） | **BLOCK** | 「检测到凭证类内容，已禁止写入长期记忆」 |
| 2 | 命中其他敏感个人信息（身份证、银行卡、手机号、邮箱等） | **REQUIRE_APPROVAL** | 「包含个人敏感信息，需要你确认」 |
| 3 | `duplicateOf` 非空 | **IGNORE** | 「已存在相同记忆，无需重复保存」 |
| 4 | `conflictsWith` 非空 | **REQUIRE_APPROVAL** | 「与现有记忆冲突，需你确认后处理」 |
| 5 | 短期/过期/空泛寒暄/纯助手回复 | **IGNORE** | 「没有长期价值或已过期」 |
| 6 | 显式「记住」+ 长期偏好 + 高置信度 + 无风险 + 无重复 | **AUTO_SAVE** | 「用户明确要求记住，且通过本地安全校验」 |
| 7 | 其余有长期价值但置信度不足 / 规则不充分 | **REQUIRE_APPROVAL** | 「可能值得长期保存，请确认」 |

### 5.3 凭证禁止清单（默认，不可被批准覆盖）

与 `jme/app/core/sensitive.py:15-33` 对齐并在 App 侧镜像：PEM 私钥块、JWT、`sk-` 密钥、`gh[pousr]_` token、`AKIA` AWS key、`xox*` Slack token、`Bearer` 长串、`password/passwd/pwd/api_key/api_secret/access_token/secret_key/private_key/auth_token` 赋值型；补充「验证码 / OTP / 动态口令」中文与 4–8 位数字组合规则。命中即 `BLOCK`，**不生成候选按钮、不进入审批队列、不写原文、不写日志**，审计只记 `category + 长度 + 哈希`。

### 5.4 不得越权

- 用户批准普通候选不会把同会话其他候选一并放行；每次批准只针对 `candidate_id + content_hash`。
- `assertWritable(strict=true)` 在批准后重跑；若内容已变成凭证，直接拒绝写入并把候选标记为 `EXPIRED`。
- 不自动修改或删除任何历史记忆；IGNORE / BLOCK 只影响新候选。

---

## 6. 审批流程说明

1. 决策服务产出 `REQUIRE_APPROVAL` → 本地表插入 `PENDING` 记录（`candidate_id`、`message_id`、`content_hash`、`decision_version=1`、原因、因子），审计记 `REQUESTED`。
2. `ChatScreen` 挂载时 `memoryApprovalStore.hydrate()` 从 SQLite 读取并按 `message_id` 建索引；`MessageBubble` 在对应助手气泡下方渲染【批准】【拒绝】。
3. 按钮 `onPress` 携带 `{ candidateId, contentHash, decisionVersion }`，禁用态由本地 `inFlight` 集合 + `status !== 'PENDING'` 双重控制，重复点击直接返回。
4. 批准前：调用 `GET /candidates/{id}` 回读服务端候选 → 用 `expo-crypto` 的 `digestStringAsync`（项目已依赖，**零新增依赖**）按规范化内容重算 `content_hash`。不一致 → 本地状态置 `EXPIRED`、审计记 `EXPIRED`、重新生成 `decision_version+1` 的 PENDING 记录并要求重新审批。
5. 版本一致 → `assertWritable(strict=true)` 二次本地安全校验；失败 → 记 `BLOCK`，不发写入请求。
6. 校验通过 → `POST /candidates/{id}/approve`，请求体带 `actor='user'`、`decision_version`、`content_hash`（附加字段，服务端 `body.get()` 忽略未知键，向后兼容）；JME 在 `engine.py:365-386` 创建记忆并把候选改为 `APPROVED`。
7. 本地事务：`memory_decision_candidates.status = APPROVED` + 审计记 `APPROVED`（唯一约束 `candidate_id, content_hash, action` 保证幂等）。
8. 拒绝 → `POST /candidates/{id}/reject`（带脱敏原因）→ 本地 `REJECTED` + 审计；不写入长期记忆。
9. 网络异常 / 超时 / 重放：请求失败保持 `PENDING`，只追加 `RETRY_FAILED` 审计；重试前先回读服务端状态，若已是 `APPROVED`/`REJECTED`（服务端 `engine.py:359-363` 会拒绝重复审批）则以服务端状态为准收敛本地，不重复写入。

状态机：`PENDING → APPROVED | REJECTED | EXPIRED`，单向、不可逆、无自动批准。未操作永远保持 `PENDING`。

**幂等与可追溯保证**：本地 `UNIQUE(candidate_id, content_hash)` + 审计 `UNIQUE(candidate_id, content_hash, action)` + 服务端 PENDING 守卫 + 批准后回读收敛；刷新或重进聊天通过 `hydrate()` 从 SQLite 恢复，服务端状态以 `GET /candidates/{id}` 为最终裁决。

---

## 7. 隐私说明更新草案（`src/features/jme/privacyNoticeText.ts`）

> **隐私与数据说明**
>
> 1. **聊天记录**：会话、消息、人格与 Provider 配置保存在本机的 SQLite 数据库；应用不提供自动上传聊天全文到本应用之外的服务。
> 2. **JME 长期记忆**：通过本机 JME 服务保存在其 SQLite 数据库与本地向量索引中；只有与当前问题相关的记忆条目会被注入到发给模型的上下文。JME 服务地址可配置为局域网地址，此时记忆检索请求会经过本机网络。
> 3. **AI 模型厂商**：发起对话时，当前消息、必要历史上下文、人格设定，以及命中的长期记忆片段，会发送到你在 Provider 中配置的模型服务商或其 API 端点，用于生成回复；这些数据会离开设备，其留存与使用遵循该服务商的政策。本应用不宣称第三方调用的数据不会离开设备。
> 4. **记忆自动写入条件**：只有同时满足「本地规则判定具有长期价值」「未命中凭证禁止规则」「不与既有记忆重复或冲突」「置信度达到阈值」「通过本地安全校验」时，才会自动写入长期记忆。默认建议先全部进入人工审批，自动写入开关由用户在设置中显式开启。
> 5. **敏感信息审批规则**：密码、API Key、Token、验证码、私钥及其他认证凭证一律禁止写入，不提供批准入口；其他敏感个人信息（如证件号、银行卡号、手机号、邮箱）默认进入【批准】/【拒绝】人工审批，批准后会重新执行本地安全校验。批准只作用于该条候选的当前版本，内容变化需重新批准。
> 6. **你的权利**：可在「长期记忆」页面查看、归档、恢复、遗忘（软删除）记忆；JME 提供导出能力，导出文件由你自行保管。审批记录包含时间、决策、原因摘要与内容指纹，便于追溯。
> 7. **API Key 与 Token 保护**：模型厂商 API Key 与 JME API Token 只写入系统安全存储（iOS Keychain / SecureStore），不写入 SQLite、普通日志、测试快照或明文配置；仅在请求发送瞬间加入请求头，错误信息经脱敏后才展示。

同时把「隐私与数据」分组补充 3 行：`JME 长期记忆`（本机 JME SQLite + 向量索引）、`记忆审批`（凭证禁止 / 敏感信息人工确认）、`记忆权利`（查看 / 归档 / 遗忘 / 导出）。文案中不得出现「完全不会离开设备」「绝对不会上传」等表述。

---

## 8. 测试计划（**未执行，无测试报告**）

| 任务要求 | 拟落文件 | 断言要点 |
| --- | --- | --- |
| 普通记忆自动写入 | `memoryDecisionService.test.ts` | 显式「记住」+ 高置信 → `AUTO_SAVE`，且 `assertWritable` 通过 |
| 无价值内容忽略 | 同上 | 寒暄/临时信息 → `IGNORE`，无候选按钮 |
| 敏感信息进入审批流程 | 同上 | 手机号/邮箱 → `REQUIRE_APPROVAL`，非 BLOCK |
| 凭证直接阻止 | `memorySafetyPolicy` 用例 | 6 类凭证 + 验证码 → `BLOCK`，无审批入口 |
| 批准后写入 | `memoryApprovalService.test.ts` | 二次校验通过后才调 approve，服务端状态改变 |
| 拒绝后禁止写入 | 同上 | 调 reject，长期记忆条数不变 |
| 重复批准幂等 | 同上 | 连点 / 重放只产生一次写入与一条审计 |
| 候选修改后旧审批失效 | 同上 | hash 不一致 → `EXPIRED` → 新版本 PENDING |
| 网络异常与重试 | 同上 | 失败保持 PENDING；重试前回读服务端收敛 |
| 页面刷新后状态恢复 | `memoryApprovalScreen.test.tsx` | 卸载重挂载 hydrate 后按钮状态一致 |
| 未授权候选无法进入长期记忆 | `memoryApprovalService.test.ts` | PENDING 期间无任何 approve 请求 |
| LLM 返回错误决策时本地规则仍有效 | `memoryDecisionService.test.ts` | `llmSuggestion` 为非法值/注入文本时仍按本地规则产出 BLOCK/IGNORE |

补充：`tests/db/memoryApprovalMigration.test.js` 验证 v7 建表、索引、`user_version=7`、回滚 SQL 可恢复到 6 且 `foreign_key_check` 为空；回归需重跑 `npm test` 与 `npm run typecheck`。

**当前状态**：以上用例均**未编写、未运行**；「测试报告」须在实施完成并真实执行后补齐，本报告不提供任何测试通过结论。

---

## 9. 未解决风险清单

| # | 风险 | 影响 | 拟缓解 / 待决 |
| --- | --- | --- | --- |
| R1 | 服务端 `engine.py:365-386` 的 approve 未做二次本地校验 | 若绕过 App 直接调 HTTP，凭证候选仍可被写入 | 阶段二服务端加固（需审核）；阶段一以 App 侧强制闸门 + 服务端既有 `sensitive_categories` 兜底 |
| R2 | `metadata_json` 里的版本不被服务端校验 | 审批与写入之间内容被改（TOCTOU） | 批准前回读 + hash 比对；服务端版本校验列为阶段二 |
| R3 | LLM 建议可能含提示注入 | 诱导误判 | 建议仅作 advisory，且只接受枚举值；不进入 reasons 原文 |
| R4 | 本地 SQLite 未加密 | 审批原因/指纹可被本机读取 | 不存候选原文与凭证值，只存脱敏原因与哈希；符合 `docs/spec/08` 的 V1 方案 |
| R5 | 审批审计表只记 App 侧动作 | 服务端 `decided_by` 与本地可能短暂不一致 | 以服务端 `GET /candidates/{id}` 为最终状态，重试时收敛 |
| R6 | 自动写入属于不可逆写入 | 误写入后只能软删除 | 默认关闭 AUTO_SAVE，先全量人工审批；待用户确认默认值 |
| R7 | v7 迁移不可逆，回滚会丢审批数据 | 回滚后按钮状态丢失 | 回滚前强制备份；回滚 SQL 人工执行 |
| R8 | 当前工作区有 161 条未提交候选、Git 审核未闭环 | 叠加开发会放大提交范围 | 建议先固化 A′ 基线再开发；见阻止条件 |
| R9 | 隐私文案涉及第三方数据口径 | 措辞不当会构成错误声明 | 文案需用户与 ChatGPT 逐句审核 |
| R10 | App 侧规则与 `jme/app/core/sensitive.py` 双份维护 | 规则漂移 | 用同一组测试用例同时校验两侧，测试夹具中只放虚构值 |

---

## 10. 阻止实施与提交的条件

1. 任务限制 10：安全策略与不可逆操作须经**用户与 ChatGPT 审核通过**后方可实施；当前未获审核结论。
2. 上一轮 Git 盘点结论仍为「等待用户与 ChatGPT 审核」，161 条 A′ 候选未提交；在未固化基线上叠加功能开发会造成提交范围不可控。
3. SQLite v7 结构变更与回滚方案需明确批准（限制 7）。
4. `AUTO_SAVE` 默认开关取值需用户决定（建议默认关闭）。
5. 是否允许阶段二修改 JME 服务端 Python（`review()` 二次校验与版本校验）需用户决定。
6. 隐私说明文案需逐句确认（限制 6、任务第六节）。
7. `BLOCK` 规则集与「其他敏感信息进审批」边界需确认。
8. 任何提交均须使用显式文件清单，禁止 `git add .`（限制 9）；本轮未做任何暂存。
9. 真机验收（JME-6 与 P0/P1 遗留项、T1.5–T1.8 真机项）尚未完成；自动化测试通过不等于验收通过。

---

## 11. 待审核决策点（请逐项给出结论）

| 编号 | 决策点 | 建议默认值 |
| --- | --- | --- |
| D1 | 是否先固化当前 A′ 基线再开发任务 003 | 是 |
| D2 | `AUTO_SAVE` 是否默认开启 | 否，先全量 REQUIRE_APPROVAL |
| D3 | 是否接受新增两张 SQLite 表与 v7 迁移 | 待定 |
| D4 | 是否允许阶段二修改 JME 服务端 Python | 允许但单独评审，不与阶段一混合 |
| D5 | 隐私说明文案是否按第 7 节定稿 | 待定 |
| D6 | 审批按钮是否只出现在助手气泡下方、是否同时保留 `/jme` 候选页 | 两处并存，`/jme` 现有 UI 不改 |
| D7 | 本报告是否纳入后续提交 | 待定 |

**结论：本轮仅交付方案与风险清单，未实施、未测试、未提交，等待用户与 ChatGPT 审核。**
